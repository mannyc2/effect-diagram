/**
 * `no-unbounded-module-collection` (PAT-14): a module-level Map, Set, array or plain object cache that functions add
 * to grows with every call, for as long as the module is loaded.
 */
import type { ESTree, Variable } from "@oxlint/plugins"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Diagnostic from "../oxlint/diagnostic.ts"
import * as Rule from "../oxlint/rule.ts"
import { RuleContext } from "../oxlint/ruleContext.ts"
import * as Scopes from "../oxlint/scope.ts"
import * as SourceCode from "../oxlint/sourceCode.ts"
import * as Visitor from "../oxlint/visitor.ts"

/** The calls that add an entry to a Map, Set or array. */
const GROWING: ReadonlyArray<string> = ["set", "add", "push", "unshift"]

/** What a bounded cache reads or calls on its collection: its size, or an eviction. */
const BOUNDING: ReadonlyArray<string> = ["size", "clear", "delete", "shift", "pop", "splice"]

/** `Object.*` inspectors that measure a plain object's own keys. */
const OBJECT_SIZE_CALLS: ReadonlyArray<string> = ["keys", "entries", "values", "getOwnPropertyNames"]

type CollectionKind = "map-set" | "array" | "object"

const unwrapped = (node: ESTree.Node): ESTree.Node =>
  node.type === "ParenthesizedExpression" || node.type === "TSAsExpression" || node.type === "TSSatisfiesExpression"
    ? unwrapped(node.expression)
    : node

// `Object.create(null)`
const isObjectCreateNull = (node: ESTree.Node): boolean =>
  node.type === "CallExpression" &&
  node.callee.type === "MemberExpression" &&
  !node.callee.computed &&
  node.callee.object.type === "Identifier" &&
  node.callee.object.name === "Object" &&
  node.callee.property.type === "Identifier" &&
  node.callee.property.name === "create" &&
  node.arguments.length === 1 &&
  node.arguments[0]?.type === "Literal" &&
  node.arguments[0].value === null

// `new Map(…)`, `new Set(…)`, `new Array(…)`, an array literal, or an empty plain object (`{}` / `Object.create(null)`).
const collectionKind = (init: ESTree.Node | null): Option.Option<CollectionKind> => {
  if (init === null) return Option.none()
  const value = unwrapped(init)
  if (value.type === "ArrayExpression") return Option.some("array")
  if ((value.type === "ObjectExpression" && value.properties.length === 0) || isObjectCreateNull(value)) {
    return Option.some("object")
  }
  if (value.type === "NewExpression" && value.callee.type === "Identifier") {
    if (value.callee.name === "Array") return Option.some("array")
    if (value.callee.name === "Map" || value.callee.name === "Set") return Option.some("map-set")
  }
  return Option.none()
}

const isFunction = (node: ESTree.Node): boolean =>
  node.type === "FunctionDeclaration" || node.type === "FunctionExpression" ||
  node.type === "ArrowFunctionExpression"

const insideFunction = (node: ESTree.Node): boolean => {
  const parent: ESTree.Node | null = node.parent
  return parent !== null && (isFunction(parent) || insideFunction(parent))
}

// `name.member` read statically: the collection's name and what is read or called on it.
const staticMember = (
  node: ESTree.MemberExpression
): Option.Option<{ readonly name: string; readonly member: string }> =>
  !node.computed && node.object.type === "Identifier" && node.property.type === "Identifier"
    ? Option.some({ name: node.object.name, member: node.property.name })
    : Option.none()

// `collection.set(…)` and the like, inside a function.
const growth = (node: ESTree.CallExpression) =>
  node.callee.type === "MemberExpression"
    ? Option.filter(staticMember(node.callee), ({ member }) => Array.contains(GROWING, member))
    : Option.none()

// `Object.keys(name)` and the like: measures a plain object's size.
const objectSizeTarget = (node: ESTree.CallExpression): Option.Option<string> => {
  if (node.callee.type !== "MemberExpression") return Option.none()
  const ok = Option.exists(
    staticMember(node.callee),
    ({ member, name }) => name === "Object" && Array.contains(OBJECT_SIZE_CALLS, member)
  )
  const first = node.arguments[0]
  return ok && first?.type === "Identifier" ? Option.some(first.name) : Option.none()
}

// A module-level collection: declared at the top of the file as one.
const moduleCollectionKind = (variable: Variable): Option.Option<CollectionKind> =>
  variable.scope.type !== "module" && variable.scope.type !== "global"
    ? Option.none()
    : Array.findFirst(
      variable.defs,
      (def) => (def.node.type === "VariableDeclarator" ? collectionKind(def.node.init) : Option.none())
    )

// `arr[arr.length]` — pushing to an array by assigning at its `.length`.
const isLengthAppend = (member: ESTree.MemberExpression, arrayName: string): boolean =>
  member.computed &&
  member.property.type === "MemberExpression" &&
  Option.exists(staticMember(member.property), ({ member: prop, name }) => name === arrayName && prop === "length")

type Grown =
  | {
    readonly _tag: "Call"
    readonly node: ESTree.CallExpression
    readonly variable: Variable
    readonly name: string
    readonly member: string
  }
  | {
    readonly _tag: "Index"
    readonly node: ESTree.AssignmentExpression
    readonly variable: Variable
    readonly name: string
    readonly kind: "array" | "object"
  }

/** `Grown`'s variants, matched by tag. */
const { $match: matchGrown } = /*#__PURE__*/ Data.taggedEnum<Grown>()

/** PAT-14: a module-level collection that functions add to and nothing bounds. */
export const noUnboundedModuleCollection = Rule.define({
  name: "no-unbounded-module-collection",
  meta: Rule.meta({
    type: "problem",
    description:
      "PAT-14: Disallow adding to a module-level Map, Set, array or plain object from inside a function unless the file bounds or evicts it.",
    messages: {
      unbounded:
        "PAT-14: `{{name}}.{{member}}(…)` adds to a module-level collection on every call, and nothing in the file bounds or evicts it (no `.size`, `.delete`, `.clear`, `.shift`, `.pop` or `.splice`). Put it in a service or Ref, cap it, or use a WeakMap/WeakSet.",
      unboundedIndex:
        "PAT-14: `{{name}}[…] = …` adds to a module-level {{kind}} on every call, and nothing in the file bounds or evicts it. Put it in a service or Ref, cap it, or use a WeakMap/WeakSet."
    }
  }),
  create: function*() {
    const ctx = yield* RuleContext
    // What the file adds to its module-level collections, and the exact collection variables it bounds.
    const grown: Array<Grown> = []
    const bounded = new Set<Variable>()

    const recordBound = (node: ESTree.Node, name: string, accepts: (kind: CollectionKind) => boolean) =>
      Effect.map(SourceCode.getScope(node), (scope) => {
        Option.map(Scopes.findVariableUp(scope, name), (variable) => {
          if (Option.exists(moduleCollectionKind(variable), accepts)) bounded.add(variable)
        })
      })

    return Visitor.merge(
      Visitor.on(
        "CallExpression",
        (node) =>
          Effect.gen(function*() {
            const g = growth(node)
            if (Option.isSome(g) && insideFunction(node)) {
              const scope = yield* SourceCode.getScope(node)
              Option.map(Scopes.findVariableUp(scope, g.value.name), (variable) => {
                if (Option.exists(moduleCollectionKind(variable), (k) => k === "map-set" || k === "array")) {
                  grown.push({ _tag: "Call", node, variable, name: g.value.name, member: g.value.member })
                }
              })
            }
            const objTarget = objectSizeTarget(node)
            if (Option.isSome(objTarget)) yield* recordBound(node, objTarget.value, (k) => k === "object")
          }),
        (node) => (Option.isSome(growth(node)) && insideFunction(node)) || Option.isSome(objectSizeTarget(node))
      ),
      Visitor.on(
        "AssignmentExpression",
        (node) =>
          Effect.gen(function*() {
            if (node.left.type !== "MemberExpression" || node.left.object.type !== "Identifier") return
            const name = node.left.object.name
            const scope = yield* SourceCode.getScope(node)
            const found = Scopes.findVariableUp(scope, name)
            if (Option.isNone(found)) return
            const variable = found.value
            const kind = moduleCollectionKind(variable)
            if (Option.isNone(kind)) return
            // `arr.length = n` bounds/truncates the array.
            if (
              kind.value === "array" &&
              Option.exists(staticMember(node.left), ({ member }) => member === "length")
            ) {
              bounded.add(variable)
              return
            }
            if (!insideFunction(node)) return
            if (node.operator !== "=") return
            if (kind.value === "array" && isLengthAppend(node.left, name)) {
              grown.push({ _tag: "Index", node, variable, name, kind: "array" })
            } else if (kind.value === "object" && node.left.computed) {
              grown.push({ _tag: "Index", node, variable, name, kind: "object" })
            }
          }),
        (node) => node.left.type === "MemberExpression" && node.left.object.type === "Identifier"
      ),
      Visitor.on(
        "MemberExpression",
        (node) =>
          Option.match(staticMember(node), {
            onNone: () => Effect.void,
            onSome: ({ name }) => recordBound(node, name, (k) => k === "map-set" || k === "array")
          }),
        (node) => Option.exists(staticMember(node), ({ member }) => Array.contains(BOUNDING, member))
      ),
      Visitor.on(
        "UnaryExpression",
        (node) =>
          node.argument.type === "MemberExpression" && node.argument.object.type === "Identifier"
            ? recordBound(node, node.argument.object.name, (k) => k === "object")
            : Effect.void,
        (node) =>
          node.operator === "delete" &&
          node.argument.type === "MemberExpression" &&
          node.argument.object.type === "Identifier"
      ),
      Visitor.on("Program:exit", () =>
        Effect.forEach(
          Array.filter(grown, ({ variable }) => !bounded.has(variable)),
          (entry) =>
            matchGrown(entry, {
              Call: (call) =>
                ctx.report(Diagnostic.fromId({
                  node: call.node,
                  messageId: "unbounded",
                  data: { name: call.name, member: call.member }
                })),
              Index: (index) =>
                ctx.report(Diagnostic.fromId({
                  node: index.node,
                  messageId: "unboundedIndex",
                  data: { name: index.name, kind: index.kind }
                }))
            }),
          { concurrency: 1, discard: true }
        ))
    )
  }
})
