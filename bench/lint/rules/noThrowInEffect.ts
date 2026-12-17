/**
 * `no-throw-in-effect` (PAT-06): a function an Effect runs fails with a value; a `throw` there is a defect, which no
 * `catchTag` sees and no signature declares.
 */
import type { ESTree, Scope } from "@oxlint/plugins"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Diagnostic from "../oxlint/diagnostic.ts"
import * as Rule from "../oxlint/rule.ts"
import { RuleContext } from "../oxlint/ruleContext.ts"
import * as Scopes from "../oxlint/scope.ts"
import * as SourceCode from "../oxlint/sourceCode.ts"
import * as Visitor from "../oxlint/visitor.ts"
import { isEffectModule, staticCallee } from "./effectImport.ts"

/** The constructors that catch what their function throws and turn it into a typed failure. */
const CATCHING: ReadonlyArray<string> = ["try", "tryPromise"]

/** The constructors whose call returns the function that takes the body: `Effect.fn("name")(function*() {…})`. */
const CURRIED: ReadonlyArray<string> = ["fn", "fnUntraced"]

type FunctionNode = ESTree.Function | ESTree.ArrowFunctionExpression

const isFunction = (node: ESTree.Node): node is FunctionNode =>
  node.type === "FunctionDeclaration" || node.type === "FunctionExpression" ||
  node.type === "ArrowFunctionExpression"

const isWrapper = (node: ESTree.Node): boolean =>
  node.type === "ParenthesizedExpression" ||
  node.type === "TSAsExpression" ||
  node.type === "TSSatisfiesExpression" ||
  node.type === "TSNonNullExpression" ||
  node.type === "TSTypeAssertion"

/** Walks past parenthesized and TypeScript type-wrapper expressions around `node`. */
const unwrapUp = (node: ESTree.Node): readonly [child: ESTree.Node, parent: ESTree.Node | null] => {
  let child = node
  let parent: ESTree.Node | null = child.parent
  while (parent !== null && isWrapper(parent)) {
    child = parent
    parent = child.parent
  }
  return [child, parent]
}

/** The innermost function enclosing `node`. */
const enclosingFunction = (node: ESTree.Node): Option.Option<FunctionNode> => {
  const parent: ESTree.Node | null = node.parent
  if (parent === null || parent.type === "Program") return Option.none()
  return isFunction(parent) ? Option.some(parent) : enclosingFunction(parent)
}

/**
 * Whether `name` in `scope` refers to Effect's `Effect` module: any import of `"effect/Effect"` or
 * `import { Effect as … } from "effect"`, falling back to the bare identifier `Effect` when unbound (as in snippets).
 */
const isEffectNamespace = (scope: Scope, name: string): boolean =>
  Option.match(Scopes.findVariableUp(scope, name), {
    onNone: () => name === "Effect",
    onSome: () => isEffectModule(scope, name, "Effect")
  })

/** The member an `Effect.<member>(…)` call names (including aliased Effect imports). */
const effectMember = (call: ESTree.CallExpression, scope: Scope): Option.Option<string> =>
  Option.map(
    Option.filter(staticCallee(call), (callee) => isEffectNamespace(scope, callee.object)),
    (callee) => callee.member
  )

type PropertyNode = Extract<ESTree.Node, { readonly type: "Property" }>

const keyName = (property: PropertyNode): string =>
  !property.computed && property.key.type === "Identifier" ? property.key.name : ""

type Role = "effect" | "caught" | "callback" | "stop"

const callRole = (
  call: ESTree.CallExpression,
  child: ESTree.Node,
  scope: Scope
): Role => {
  if (call.callee === child) return "callback"
  if (!Array.some(call.arguments, (argument) => argument === child)) return "stop"
  const member = effectMember(call, scope)
  if (Option.isSome(member)) return Array.contains(CATCHING, member.value) ? "caught" : "effect"
  if (
    call.callee.type === "CallExpression" &&
    Option.exists(effectMember(call.callee, scope), (name) => Array.contains(CURRIED, name))
  ) {
    return "effect"
  }
  return "callback"
}

const propertyRole = (
  property: PropertyNode,
  scope: Scope,
  call: ESTree.CallExpression
): Role => {
  const member = effectMember(call, scope)
  if (Option.isSome(member)) {
    return Array.contains(CATCHING, member.value) && keyName(property) === "try" ? "caught" : "effect"
  }
  return "callback"
}

/**
 * Classifies `fn` relative to its caller (unwrapping parens and TS assertions):
 * - `"effect"`: directly run by an Effect combinator that does not catch throws
 * - `"caught"`: the `try` callback of `Effect.try` / `Effect.tryPromise`
 * - `"callback"`: an IIFE or synchronous callback / options-object callback passed to a call expression
 * - `"stop"`: a standalone declaration, variable-bound closure, class method, or returned object
 */
const roleOf = (fn: FunctionNode): Effect.Effect<Role, never, RuleContext> => {
  const [child, parent] = unwrapUp(fn)
  if (parent === null) return Effect.succeed("stop")
  if (parent.type === "CallExpression") {
    return Effect.map(SourceCode.getScope(parent), (scope) => callRole(parent, child, scope))
  }
  if (parent.type !== "Property" || parent.value !== child) return Effect.succeed("stop")
  const options = parent.parent
  if (options?.type !== "ObjectExpression") return Effect.succeed("stop")
  const [optChild, call] = unwrapUp(options)
  if (call?.type !== "CallExpression" || !Array.some(call.arguments, (argument) => argument === optChild)) {
    return Effect.succeed("stop")
  }
  return Effect.map(SourceCode.getScope(call), (scope) => propertyRole(parent, scope, call))
}

/** PAT-06: an Effect's callback fails with `Effect.fail` (or a yielded error), never `throw`. */
export const noThrowInEffect = Rule.define({
  name: "no-throw-in-effect",
  meta: Rule.meta({
    type: "problem",
    description:
      "PAT-06: Disallow `throw` in a function an Effect runs (Effect.gen, Effect.fn, Effect.map, …); Effect.try and Effect.tryPromise are allowed.",
    messages: {
      throwInEffect:
        "PAT-06: A `throw` inside a function Effect runs is a defect: no catchTag sees it and no signature declares it. Fail with `Effect.fail(…)` (or wrap throwing code in `Effect.try`)."
    }
  }),
  create: function*() {
    const ctx = yield* RuleContext
    return Visitor.on("ThrowStatement", (node) =>
      Effect.gen(function*() {
        let current = enclosingFunction(node)
        while (Option.isSome(current)) {
          const fn = current.value
          const role = yield* roleOf(fn)
          if (role === "effect") {
            yield* ctx.report(Diagnostic.fromId({ node, messageId: "throwInEffect" }))
            return
          }
          if (role !== "callback") return
          current = enclosingFunction(fn)
        }
      }))
  }
})
