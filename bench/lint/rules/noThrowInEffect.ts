/**
 * `no-throw-in-effect` (PAT-06): a function an Effect runs fails with a value; a `throw` there is a defect, which no
 * `catchTag` sees and no signature declares.
 */
import type { ESTree } from "@oxlint/plugins"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Diagnostic from "../oxlint/diagnostic.ts"
import * as Rule from "../oxlint/rule.ts"
import { RuleContext } from "../oxlint/ruleContext.ts"
import * as Visitor from "../oxlint/visitor.ts"
import { staticCallee } from "./effectImport.ts"

/** The constructors that catch what their function throws and turn it into a typed failure. */
const CATCHING: ReadonlyArray<string> = ["try", "tryPromise"]

/** The constructors whose call returns the function that takes the body: `Effect.fn("name")(function*() {…})`. */
const CURRIED: ReadonlyArray<string> = ["fn", "fnUntraced"]

type Function = ESTree.Function | ESTree.ArrowFunctionExpression

const isFunction = (node: ESTree.Node): node is Function =>
  node.type === "FunctionDeclaration" || node.type === "FunctionExpression" ||
  node.type === "ArrowFunctionExpression"

/** The function whose body holds `node`: a throw belongs to the innermost one, never one around it. */
const enclosingFunction = (node: ESTree.Node): Option.Option<Function> => {
  const parent: ESTree.Node | null = node.parent
  if (parent === null || parent.type === "Program") return Option.none()
  return isFunction(parent) ? Option.some(parent) : enclosingFunction(parent)
}

/** The member an `Effect.<member>(…)` call names. */
const effectMember = (call: ESTree.CallExpression): Option.Option<string> =>
  Option.map(Option.filter(staticCallee(call), (callee) => callee.object === "Effect"), (callee) => callee.member)

const keyName = (property: ESTree.ObjectProperty | ESTree.ObjectMethodProperty): string =>
  !property.computed && property.key.type === "Identifier" ? property.key.name : ""

/**
 * Whether `fn` is a function an Effect runs: an argument of `Effect.<member>(…)` (the `try` of `Effect.try` and
 * `Effect.tryPromise` aside), of `Effect.fn(…)(…)`, or a callback in an options object given to one
 * (`Effect.match(e, { onFailure: () => … })`).
 */
const runByEffect = (fn: Function): boolean => {
  const parent: ESTree.Node = fn.parent
  if (parent.type === "CallExpression" && Array.some(parent.arguments, (argument) => argument === fn)) {
    const member = effectMember(parent)
    if (Option.isSome(member)) return !Array.contains(CATCHING, member.value)
    return parent.callee.type === "CallExpression" &&
      Option.exists(effectMember(parent.callee), (name) => Array.contains(CURRIED, name))
  }
  if (parent.type !== "Property" || parent.value !== fn) return false
  const options = parent.parent
  const call = options.parent
  if (options.type !== "ObjectExpression" || call?.type !== "CallExpression") return false
  return Option.exists(
    effectMember(call),
    (member) => !(Array.contains(CATCHING, member) && keyName(parent) === "try")
  )
}

/** PAT-06: an Effect's callback fails with `Effect.fail` (or a yielded error), never `throw`. */
export const noThrowInEffect = Rule.define({
  name: "no-throw-in-effect",
  meta: Rule.meta({
    type: "problem",
    description:
      "PAT-06: Disallow `throw` in a function an Effect runs (Effect.gen, Effect.fn, Effect.map, …); Effect.try and Effect.tryPromise catch theirs.",
    messages: {
      throwInEffect:
        "PAT-06: A `throw` inside a function Effect runs is a defect: no catchTag sees it and no signature declares it. Fail with a value (`return yield* new MyError(…)`, `Effect.fail(…)`), or wrap the throwing call in Effect.try. See docs/patterns.md (PAT-06)."
    }
  }),
  create: function*() {
    const ctx = yield* RuleContext
    return Visitor.on(
      "ThrowStatement",
      (node) => ctx.report(Diagnostic.fromId({ node, messageId: "throwInEffect" })),
      (node) => Option.exists(enclosingFunction(node), runByEffect)
    )
  }
})
