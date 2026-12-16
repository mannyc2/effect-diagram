/**
 * `no-raw-context-provide` (PAT-01): an Effect run later is given the services it needs, not the whole context it was
 * captured in. Ported from shopify-dvr's `@dvr/lint`.
 */
import type { ESTree } from "@oxlint/plugins"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as AST from "../oxlint/ast.ts"
import * as Diagnostic from "../oxlint/diagnostic.ts"
import * as Rule from "../oxlint/rule.ts"
import { RuleContext } from "../oxlint/ruleContext.ts"
import * as Scope from "../oxlint/scope.ts"
import * as SourceCode from "../oxlint/sourceCode.ts"
import * as Visitor from "../oxlint/visitor.ts"

const unparenthesized = (node: ESTree.Node): ESTree.Node =>
  node.type === "ParenthesizedExpression" ? unparenthesized(node.expression) : node

/** `yield* Effect.context<R>()`, or `Effect.context<R>()` itself. */
const isRawContext = (node: ESTree.Node): boolean => {
  const inner = unparenthesized(node)
  if (inner.type === "YieldExpression" && inner.delegate && inner.argument !== null) {
    return isRawContext(inner.argument)
  }
  return inner.type === "CallExpression" && AST.isCallOf(inner, "Effect", "context")
}

const boundToRawContext = (node: ESTree.Node, name: string) =>
  Effect.map(
    SourceCode.getScope(node),
    (scope) =>
      Option.exists(Scope.findVariableUp(scope, name), (variable) =>
        Array.some(
          variable.defs,
          (def) => def.node.type === "VariableDeclarator" && def.node.init !== null && isRawContext(def.node.init)
        ))
  )

/** `Effect.provideContext(context)` (data-last) or `Effect.provideContext(effect, context)` (data-first). */
const isProvideContext = (node: ESTree.CallExpression): boolean =>
  AST.isCallOf(node, "Effect", "provideContext") && (node.arguments.length === 1 || node.arguments.length === 2)

/** PAT-01: a captured context is pinned to the services an Effect needs before it is provided again. */
export const noRawContextProvide = Rule.define({
  name: "no-raw-context-provide",
  meta: Rule.meta({
    type: "problem",
    description:
      "PAT-01: Never pass a raw `yield* Effect.context()` to Effect.provideContext; pin the services the effect needs.",
    messages: {
      rawContext:
        "PAT-01: This provides the whole captured fiber context (its Scope, its span, every reference set around the capture), which leaks into whatever runs it later. Pin the services the effect needs: `Context.pick(Service, …)` of the captured context, or `Context.make`, with Effect.scoped innermost. See docs/patterns.md (PAT-01)."
    }
  }),
  create: function*() {
    const ctx = yield* RuleContext
    const check = (node: ESTree.CallExpression, argument: ESTree.Node) => {
      const context = unparenthesized(argument)
      const isRaw = context.type === "Identifier"
        ? boundToRawContext(context, context.name)
        : Effect.succeed(isRawContext(context))
      return Effect.flatMap(
        isRaw,
        (raw) => raw ? ctx.report(Diagnostic.fromId({ node, messageId: "rawContext" })) : Effect.void
      )
    }
    // The context is the call's last argument: the first of one (data-last), the second of two (data-first).
    return Visitor.on("CallExpression", (node) =>
      Option.match(Array.last(node.arguments), {
        onNone: () => Effect.void,
        onSome: (argument) => check(node, argument)
      }), isProvideContext)
  }
})
