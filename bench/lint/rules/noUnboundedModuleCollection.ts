/**
 * `no-unbounded-module-collection` (PAT-14): a module-level Map, Set or array that functions add to grows with every
 * call, for as long as the module is loaded.
 */
import type { ESTree, Variable } from "@oxlint/plugins"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Diagnostic from "../oxlint/diagnostic.ts"
import * as Rule from "../oxlint/rule.ts"
import { RuleContext } from "../oxlint/ruleContext.ts"
import * as Scopes from "../oxlint/scope.ts"
import * as SourceCode from "../oxlint/sourceCode.ts"
import * as Visitor from "../oxlint/visitor.ts"

/** The calls that add an entry. */
const GROWING: ReadonlyArray<string> = ["set", "add", "push", "unshift"]

/** What a bounded cache reads or calls on its collection: its size, or an eviction. */
const BOUNDING: ReadonlyArray<string> = ["size", "clear", "delete", "shift", "pop", "splice"]

/** The collections that grow without bound: WeakMap and WeakSet let their keys go, so they are not among them. */
const COLLECTIONS: ReadonlyArray<string> = ["Map", "Set", "Array"]

const unwrapped = (node: ESTree.Node): ESTree.Node =>
  node.type === "ParenthesizedExpression" || node.type === "TSAsExpression" || node.type === "TSSatisfiesExpression"
    ? unwrapped(node.expression)
    : node

// `new Map(…)`, `new Set(…)`, `new Array(…)` or an array literal.
const isCollection = (init: ESTree.Node | null): boolean => {
  if (init === null) return false
  const value = unwrapped(init)
  return value.type === "ArrayExpression" ||
    (value.type === "NewExpression" && value.callee.type === "Identifier" &&
      Array.contains(COLLECTIONS, value.callee.name))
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

// A module-level collection: declared at the top of the file as one.
const isModuleCollection = (variable: Variable): boolean =>
  (variable.scope.type === "module" || variable.scope.type === "global") &&
  Array.some(variable.defs, (def) => def.node.type === "VariableDeclarator" && isCollection(def.node.init))

interface Grown {
  readonly node: ESTree.CallExpression
  readonly name: string
  readonly member: string
}

/** PAT-14: a module-level collection that functions add to and nothing bounds. */
export const noUnboundedModuleCollection = Rule.define({
  name: "no-unbounded-module-collection",
  meta: Rule.meta({
    type: "problem",
    description:
      "PAT-14: Disallow adding to a module-level Map, Set or array from inside a function unless the file bounds it (reads its size or evicts).",
    messages: {
      unbounded:
        "PAT-14: `{{name}}.{{member}}(…)` adds to a module-level collection on every call, and nothing in the file reads its size or evicts from it, so it grows for as long as the module is loaded. Key it weakly (WeakMap, WeakSet), bound it (check `.size`, evict), or keep it in a service or the value that owns it. See docs/patterns.md (PAT-14)."
    }
  }),
  create: function*() {
    const ctx = yield* RuleContext
    // What the file adds to its module-level collections, and the names it bounds; reported once the file is read.
    const grown: Array<Grown> = []
    const bounded = new Set<string>()
    return Visitor.merge(
      Visitor.on(
        "CallExpression",
        (node) =>
          Option.match(growth(node), {
            onNone: () => Effect.void,
            onSome: ({ member, name }) =>
              Effect.map(SourceCode.getScope(node), (scope) => {
                if (Option.exists(Scopes.findVariableUp(scope, name), isModuleCollection)) {
                  grown.push({ node, name, member })
                }
              })
          }),
        (node) => Option.isSome(growth(node)) && insideFunction(node)
      ),
      Visitor.on(
        "MemberExpression",
        (node) =>
          Effect.sync(() => {
            Option.map(staticMember(node), ({ name }) => bounded.add(name))
          }),
        (node) => Option.exists(staticMember(node), ({ member }) => Array.contains(BOUNDING, member))
      ),
      Visitor.on("Program:exit", () =>
        Effect.forEach(
          Array.filter(grown, ({ name }) => !bounded.has(name)),
          ({ member, name, node }) =>
            ctx.report(Diagnostic.fromId({ node, messageId: "unbounded", data: { name, member } })),
          { concurrency: 1, discard: true }
        ))
    )
  }
})
