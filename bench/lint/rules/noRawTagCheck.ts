/**
 * `no-raw-tag-check` (PAT-04): a tagged union is told apart through Effect, not by reading its `_tag` by hand.
 *
 * A tag is `x._tag`, `x?._tag` or `x["_tag"]`, or a name bound to one (`const t = x._tag`, `const { _tag } = x`,
 * `({ _tag: t }) => …`), found through the file's scopes. The rule reports a tag that chooses what runs:
 *
 * - compared to anything but `undefined` or `null`: a name, a conditional, a variable (`Predicate.isTagged`), or
 *   another value's tag (which narrows neither: match one, guard the other);
 * - switched on;
 * - looked for in a fixed set of names (a module-level `new Set([...])` or array of names: a union's guard);
 * - used as the key into a fixed table (a module-level object, or one written in place), called or read: a match
 *   with its cases by hand, exhaustive only where the table's type happens to say so;
 * - `"_tag" in x`.
 *
 * A tag printed, logged, sent or used as a key of data built at run time (a count by kind, a map) chooses nothing and is
 * left alone, as is one looked for in data (an engine's `honors`, a skip list given as an option).
 */
import type { ESTree, Scope, Variable } from "@oxlint/plugins"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Diagnostic from "../oxlint/diagnostic.ts"
import * as Rule from "../oxlint/rule.ts"
import { RuleContext } from "../oxlint/ruleContext.ts"
import * as Scopes from "../oxlint/scope.ts"
import * as SourceCode from "../oxlint/sourceCode.ts"
import * as Visitor from "../oxlint/visitor.ts"

const EQUALITY = new Set(["===", "!==", "==", "!="])

/** `x._tag`, `x?._tag` or `x["_tag"]`. */
const isTagRead = (node: ESTree.Node): boolean => {
  const member = node.type === "ChainExpression" ? node.expression : node
  if (member.type !== "MemberExpression") return false
  const property = member.property
  return member.computed
    ? property.type === "Literal" && property.value === "_tag"
    : property.type === "Identifier" && property.name === "_tag"
}

/** `undefined` or `null`: a tag that is there or not, which tells no kind apart. */
const isNothing = (node: ESTree.Node): boolean =>
  (node.type === "Identifier" && node.name === "undefined") || (node.type === "Literal" && node.value === null)

/** A string, as a literal or a template with nothing in it. */
const isName = (node: ESTree.Node): boolean =>
  (node.type === "Literal" && typeof node.value === "string") ||
  (node.type === "TemplateLiteral" && node.expressions.length === 0)

/** An expression without its `as` or `satisfies`. */
const bare = (node: ESTree.Node): ESTree.Node =>
  node.type === "TSAsExpression" || node.type === "TSSatisfiesExpression" ? bare(node.expression) : node

/** Whether a key is `_tag`: `_tag` or `"_tag"`. */
const isTagKey = (key: ESTree.Node): boolean =>
  (key.type === "Identifier" && key.name === "_tag") || (key.type === "Literal" && key.value === "_tag")

/** Whether an object pattern binds its `_tag` to `name`: `{ _tag }`, `{ _tag: name }`, `{ _tag = "A" }`. */
const bindsTag = (pattern: ESTree.Node, name: string): boolean => {
  const p0 = pattern.type === "AssignmentPattern" ? pattern.left : pattern
  if (p0.type !== "ObjectPattern") return false
  const properties: ReadonlyArray<ESTree.Node> = p0.properties
  return Array.some(properties, (p) => {
    if (p.type !== "Property" || p.computed || !isTagKey(p.key)) return false
    const value = p.value.type === "AssignmentPattern" ? p.value.left : p.value
    return value.type === "Identifier" && value.name === name
  })
}

/** Whether a variable holds a tag: declared from one, or bound to one by a pattern (a declaration's or a parameter's). */
const holdsTag = (variable: Variable): boolean =>
  Array.some(variable.defs, (def) => {
    const node: ESTree.Node = def.node
    if (node.type === "VariableDeclarator") {
      return (node.id.type === "Identifier" && node.init != null && isTagRead(bare(node.init))) ||
        bindsTag(node.id, variable.name)
    }
    if (def.type === "Parameter" && "params" in node) {
      return Array.some(node.params as ReadonlyArray<ESTree.Node>, (p) => bindsTag(p, variable.name))
    }
    return false
  })

/** The variable an identifier reads, through the scopes around it. */
const variableOf = (node: ESTree.Node): Effect.Effect<Option.Option<Variable>, never, RuleContext> =>
  node.type !== "Identifier"
    ? Effect.succeedNone
    : Effect.map(SourceCode.getScope(node), (scope: Scope) => Scopes.findVariableUp(scope, node.name))

/** Whether a node is a tag: read off a value, or a name that holds one. */
const isTag = (node: ESTree.Node): Effect.Effect<boolean, never, RuleContext> =>
  isTagRead(bare(node))
    ? Effect.succeed(true)
    : Effect.map(variableOf(bare(node)), Option.exists(holdsTag))

/** Whether a node could be a tag, before any scope is read: a tag read, or a name. */
const mayBeTag = (node: ESTree.Node): boolean => isTagRead(bare(node)) || bare(node).type === "Identifier"

/** A module-level constant's name, by the repo's convention: `SHAPES`, `CATEGORY_OF`. */
const isConstantName = (name: string): boolean => /^[A-Z][A-Z0-9_]*$/.test(name)

/** A fixed set of names: `new Set(["A", "B"])` or `["A", "B"]`, or a set made of a constant (`new Set(LEAVES)`). */
const isNameSet = (init: ESTree.Node | null | undefined): boolean => {
  if (init == null) return false
  const b = bare(init)
  const array = b.type === "NewExpression" && b.callee.type === "Identifier" && b.callee.name === "Set"
    ? b.arguments[0]
    : b
  if (array !== undefined && array.type === "Identifier") return isConstantName(array.name)
  return array !== undefined && array.type === "ArrayExpression" && array.elements.length > 0 &&
    Array.every(array.elements, (e) => e !== null && e.type !== "SpreadElement" && isName(e))
}

/** A table written as an object: `{ A: …, B: … }`, maybe behind `as` or `satisfies`. */
const isTable = (init: ESTree.Node | null | undefined): boolean =>
  init != null && bare(init).type === "ObjectExpression"

/** Whether a node names a module-level constant whose value `test` keeps, or is such a value written in place. */
const isModuleConstant = (
  node: ESTree.Node,
  test: (init: ESTree.Node | null | undefined) => boolean
): Effect.Effect<boolean, never, RuleContext> => {
  if (test(node)) return Effect.succeed(true)
  const target = node.type === "MemberExpression" && !node.computed ? node.object : node
  if (node.type === "MemberExpression" && !node.computed) {
    // `Types.CATEGORY_OF`: a namespace's member, read as the module-level constant it is.
    return Effect.succeed(
      target.type === "Identifier" && node.property.type === "Identifier" &&
        /^[A-Z][A-Z0-9_]*$/.test(node.property.name)
    )
  }
  return Effect.map(
    variableOf(target),
    Option.exists((variable) =>
      (variable.scope.type === "module" || variable.scope.type === "global") &&
      Array.some(variable.defs, (def) =>
        // Imported, it is another module's: a constant by its name, as the file that declares it can't be read here.
        def.type === "ImportBinding"
          ? isConstantName(variable.name)
          : def.node.type === "VariableDeclarator" && test(def.node.init))
    )
  )
}

/** The set and the tag of `SET.has(tag)`, `LIST.includes(tag)`, `Array.contains(LIST, tag)`; none for another call. */
const membershipOf = (node: ESTree.CallExpression): Option.Option<readonly [ESTree.Node, ESTree.Node]> => {
  const callee = node.callee
  if (callee.type !== "MemberExpression" || callee.computed || callee.property.type !== "Identifier") {
    return Option.none()
  }
  const method = callee.property.name
  const [first, second] = node.arguments
  if ((method === "has" || method === "includes") && first !== undefined && first.type !== "SpreadElement") {
    return Option.some([callee.object, first] as const)
  }
  if (
    method === "contains" && callee.object.type === "Identifier" && callee.object.name === "Array" &&
    first !== undefined && second !== undefined && first.type !== "SpreadElement" && second.type !== "SpreadElement"
  ) {
    return Option.some([first, second] as const)
  }
  return Option.none()
}

/** Whether a member expression is read, not written: not an assignment's target, nor `delete`'s. */
const isRead = (node: ESTree.MemberExpression): boolean => {
  const parent = (node as { parent?: ESTree.Node }).parent
  if (parent === undefined) return true
  if (parent.type === "AssignmentExpression" && parent.left === node) return false
  if (parent.type === "UpdateExpression") return false
  return !(parent.type === "UnaryExpression" && parent.operator === "delete")
}

const ADVICE = "Use Option/Result/Exit's guards and matchers, Data.taggedEnum's $is and $match for a closed union, " +
  "a hoisted Match.typeTags for a Schema-owned or cross-package one, Predicate.isTagged for a tag given at run time, " +
  "or Effect.filterOrFail / catchTag on an Effect's channels. A measured hot loop goes on the PAT-04 fence in " +
  ".oxlintrc.json, naming its bench. See docs/patterns.md (PAT-04)."

/** PAT-04: a `_tag` that chooses what runs, read by hand. */
export const noRawTagCheck = Rule.define({
  name: "no-raw-tag-check",
  meta: Rule.meta({
    type: "suggestion",
    description: "PAT-04: Disallow telling a tagged union apart by its `_tag` by hand; tell it apart through Effect.",
    messages: {
      comparison: `PAT-04: This compares a \`_tag\` by hand. ${ADVICE}`,
      same: "PAT-04: This compares two `_tag`s by hand, which narrows neither value: match one through its $match " +
        "or Match.typeTags and guard the other in each case ($is). See docs/patterns.md (PAT-04).",
      switch: `PAT-04: This switches on a \`_tag\` by hand. ${ADVICE}`,
      membership: `PAT-04: This looks for a \`_tag\` in a fixed set of names: a union's guard by hand. ${ADVICE}`,
      table: `PAT-04: This picks from a fixed table by \`_tag\`: a match by hand, its cases neither narrowed nor ` +
        `held exhaustive. ${ADVICE}`,
      has: "PAT-04: `\"_tag\" in x` checks for a tag by hand: use Predicate.hasProperty, Predicate.isTagged or a " +
        "Schema guard. See docs/patterns.md (PAT-04)."
    }
  }),
  create: function*() {
    const ctx = yield* RuleContext
    const report = (node: ESTree.Node, messageId: string) => ctx.report(Diagnostic.fromId({ node, messageId }))
    return Visitor.merge(
      Visitor.on(
        "BinaryExpression",
        (node) =>
          Effect.gen(function*() {
            const left = yield* isTag(node.left)
            const right = yield* isTag(node.right)
            if (left && right) return yield* report(node, "same")
            if (!left && !right) return
            if (isNothing(left ? node.right : node.left)) return
            yield* report(node, "comparison")
          }),
        (node) => EQUALITY.has(node.operator) && (mayBeTag(node.left) || mayBeTag(node.right))
      ),
      Visitor.on(
        "SwitchStatement",
        (node) =>
          Effect.flatMap(isTag(node.discriminant), (tag) => tag ? report(node.discriminant, "switch") : Effect.void),
        (node) => mayBeTag(node.discriminant)
      ),
      Visitor.on(
        "CallExpression",
        (node) =>
          Option.match(membershipOf(node), {
            onNone: () => Effect.void,
            onSome: ([set, tag]) =>
              Effect.gen(function*() {
                if ((yield* isTag(tag)) && (yield* isModuleConstant(set, isNameSet))) yield* report(node, "membership")
              })
          }),
        (node) => Option.exists(membershipOf(node), ([, tag]) => mayBeTag(tag))
      ),
      Visitor.on(
        "MemberExpression",
        (node) =>
          Effect.gen(function*() {
            if ((yield* isTag(node.property)) && (yield* isModuleConstant(node.object, isTable))) {
              yield* report(node, "table")
            }
          }),
        (node) => node.computed && mayBeTag(node.property) && isRead(node)
      ),
      Visitor.on(
        "BinaryExpression",
        (node) => report(node, "has"),
        (node) => node.operator === "in" && node.left.type === "Literal" && node.left.value === "_tag"
      )
    )
  }
})
