/**
 * effect-diagram/check-make: runs a flowchart's checks in the editor. A `Flowchart.make({...})` call written as a
 * literal is read as the value it is, made into the flowchart, and checked by its type, as `Type.problems` checks
 * one: what it says, what its layout names, and what its drawing shows, at Geist's widths. Each problem is reported at the property
 * its path names, such as the node whose box sits on another's, and a problem whose fix is one change carries
 * it as the editor's fix. A call with anything but literals in it, such as a variable or a spread, is left to
 * `effect-diagram check` at build, which imports the module and sees the value.
 */
import { Effect, JsonPointer, Option } from "effect"
import { Diagnostic, type ESTree, Rule, RuleContext, Visitor } from "effect-oxlint"
import * as Type from "../src/draw/Type.ts"
import * as Problem from "../src/model/Problem.ts"
import * as Flowchart from "../src/types/Flowchart.ts"

/** A literal read from the source, with the node it was written at, and where each key or item inside it is. */
type Located = Readonly<{
  value: unknown
  node: ESTree.Node
  keys?: ReadonlyMap<string, Readonly<{ property: ESTree.Node; located: Located }>>
  items?: ReadonlyArray<Located>
}>

const keyName = (property: ESTree.ObjectProperty): Option.Option<string> => {
  const key = property.key
  if (!property.computed && key.type === "Identifier") return Option.some(key.name)
  if (key.type === "Literal" && (typeof key.value === "string" || typeof key.value === "number")) return Option.some(String(key.value))
  return Option.none()
}

/** The value a node writes, where it writes nothing but literals: objects, arrays, strings, numbers, true, false and null. */
const read = (node: ESTree.Node): Option.Option<Located> => {
  switch (node.type) {
    case "Literal":
      return typeof node.value === "string" || typeof node.value === "number" || typeof node.value === "boolean" || node.value === null
        ? Option.some({ value: node.value, node })
        : Option.none()
    case "TemplateLiteral":
      return node.expressions.length === 0 ? Option.some({ value: node.quasis.map((quasi) => quasi.value.cooked ?? "").join(""), node }) : Option.none()
    case "UnaryExpression":
      return node.operator === "-" && node.argument.type === "Literal" && typeof node.argument.value === "number"
        ? Option.some({ value: -node.argument.value, node })
        : Option.none()
    case "ParenthesizedExpression":
    case "TSAsExpression":
    case "TSSatisfiesExpression":
      return read(node.expression)
    case "ArrayExpression": {
      const items: Array<Located> = []
      for (const element of node.elements) {
        if (element === null || element.type === "SpreadElement") return Option.none()
        const item = read(element)
        if (Option.isNone(item)) return Option.none()
        items.push(item.value)
      }
      return Option.some({ value: items.map((item) => item.value), node, items })
    }
    case "ObjectExpression": {
      const keys = new Map<string, Readonly<{ property: ESTree.Node; located: Located }>>()
      for (const property of node.properties) {
        if (property.type !== "Property" || property.kind !== "init" || property.method) return Option.none()
        const name = keyName(property)
        const located = read(property.value)
        if (Option.isNone(name) || Option.isNone(located)) return Option.none()
        keys.set(name.value, { property, located: located.value })
      }
      return Option.some({ value: Object.fromEntries([...keys].map(([key, entry]) => [key, entry.located.value])), node, keys })
    }
    default:
      return Option.none()
  }
}

/** The lists `make` writes as objects by id, so a diagram's `nodes[2]` is the spec's third key of `nodes`. */
const BY_ID = new Set(["nodes", "groups", "lanes", "bands", "kinds"])

/** A diagram's path in the spec's terms: an index into a list `make` writes by id becomes that id. */
const specPath = (spec: Located, path: Problem.Path): ReadonlyArray<string | number> => {
  const segments = [...path]
  const [head, index] = segments
  if (typeof head === "string" && BY_ID.has(head) && typeof index === "number") {
    const id = [...(spec.keys?.get(head)?.located.keys?.keys() ?? [])][index]
    if (id !== undefined) segments[1] = id
  }
  return segments
}

type Found = Readonly<{ node: ESTree.Node; located: Located | undefined; rest: ReadonlyArray<string | number> }>

/** The deepest part of the spec the path reaches: the property or item it names, and what's left of the path past it. */
const find = (spec: Located, path: ReadonlyArray<string | number>): Found => {
  let here: Located = spec
  let node: ESTree.Node = spec.node
  for (let index = 0; index < path.length; index++) {
    const segment = path[index]
    const entry = typeof segment === "string" ? here.keys?.get(segment) : undefined
    const item = typeof segment === "number" ? here.items?.[segment] : undefined
    if (entry !== undefined) {
      node = entry.property
      here = entry.located
    } else if (item !== undefined) {
      node = item.node
      here = item
    } else return { node, located: index === 0 ? spec : here, rest: path.slice(index) }
  }
  return { node, located: here, rest: [] }
}

/** A value written as a TypeScript literal, keys bare where they're names. */
const literal = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map(literal).join(", ")}]`
  if (typeof value === "object" && value !== null) {
    const entries = Object.entries(value).filter(([, item]) => item !== undefined)
    return entries.length === 0 ? "{}" : `{ ${entries.map(([key, item]) => `${/^[A-Za-z_$][\w$]*$/.test(key) ? key : JSON.stringify(key)}: ${literal(item)}`).join(", ")} }`
  }
  return JSON.stringify(value) ?? "undefined"
}

/** The problem's change as an edit to the source: the value it names written over, or a key added to the object that should hold it. */
const fixOf = (spec: Located, problem: Problem.Problem): Option.Option<Diagnostic.Diagnostic["fix"]> => {
  const change = problem.change
  if (change === undefined || change.op === "remove") return Option.none()
  // The edit's JSON pointer, a token of digits a list's place, as a check writes one.
  const steps = change.path.split("/").slice(1).map((token) => (/^\d+$/.test(token) ? Number(token) : JsonPointer.unescapeToken(token)))
  const found = find(spec, specPath(spec, steps))
  if (found.rest.length === 0 && found.located !== undefined) {
    return Option.some(Diagnostic.replaceText(found.located.node, literal(change.value)))
  }
  const [key, ...deeper] = found.rest
  const target = found.located
  if (typeof key !== "string" || target?.keys === undefined || target.node.type !== "ObjectExpression") return Option.none()
  const value = deeper.reduceRight<unknown>((inner, segment) => (typeof segment === "string" ? { [segment]: inner } : [inner]), change.value)
  const property = `${/^[A-Za-z_$][\w$]*$/.test(key) ? key : JSON.stringify(key)}: ${literal(value)}`
  const last = target.node.properties[target.node.properties.length - 1]
  return Option.some(
    last === undefined
      ? Diagnostic.replaceText(target.node, `{ ${property} }`)
      : Diagnostic.insertAfter(last, `, ${property}`)
  )
}

const isMake = (node: ESTree.CallExpression): boolean =>
  node.callee.type === "MemberExpression" && !node.callee.computed && node.callee.object.type === "Identifier"
  && node.callee.object.name === "Flowchart" && node.callee.property.type === "Identifier" && node.callee.property.name === "make"

const messageOf = (problem: Problem.Problem): string =>
  `${problem.severity === "warning" ? "(warning) " : ""}${problem.what}. ${problem.why}. Fix: ${problem.fix}. [${problem.code}]`

export const checkMake = Rule.define({
  name: "check-make",
  meta: Rule.meta({
    type: "problem",
    description: "Run a literal Flowchart.make call's checks, and report each problem at the property it's about.",
    fixable: "code",
    hasSuggestions: true
  }),
  create: function*() {
    const ctx = yield* RuleContext
    return Visitor.on("CallExpression", (node) => {
      const argument = node.arguments[0]
      if (!isMake(node) || argument === undefined || argument.type === "SpreadElement") return Effect.void
      const spec = read(argument)
      if (Option.isNone(spec)) return Effect.void
      let problems: ReadonlyArray<Problem.Problem>
      try {
        // A spec the type checker rejects can still reach here; the check reports what it can of it.
        problems = Type.problems(Flowchart.type, Flowchart.make(spec.value.value as Parameters<typeof Flowchart.make>[0]))
      } catch {
        return Effect.void
      }
      return Effect.forEach(problems, (problem) => {
        const found = find(spec.value, specPath(spec.value, Problem.stepsOf(problem.path)))
        const diagnostic = Diagnostic.make({ node: found.node, message: messageOf(problem) })
        const fix = fixOf(spec.value, problem)
        return ctx.report(
          Option.isSome(fix) && fix.value !== undefined
            ? Diagnostic.withSuggestions(Diagnostic.withFix(diagnostic, fix.value), [{ desc: problem.fix, fix: fix.value }])
            : diagnostic
        )
      }, { discard: true })
    })
  }
})
