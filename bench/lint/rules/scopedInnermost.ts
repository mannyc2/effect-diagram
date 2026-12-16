/**
 * `scoped-innermost` (PAT-01): each run opens and closes its own Scope, so `Effect.scoped` sits inside
 * `Effect.provideContext`. Ported from shopify-dvr's `@dvr/lint`.
 */
import type { ESTree } from "@oxlint/plugins"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as AST from "../oxlint/ast.ts"
import * as Diagnostic from "../oxlint/diagnostic.ts"
import * as Rule from "../oxlint/rule.ts"
import { RuleContext } from "../oxlint/ruleContext.ts"
import * as Visitor from "../oxlint/visitor.ts"

const isPipeline = (node: ESTree.CallExpression): boolean =>
  (node.callee.type === "Identifier" && (node.callee.name === "pipe" || node.callee.name === "flow")) ||
  (node.callee.type === "MemberExpression" && !node.callee.computed && node.callee.property.type === "Identifier" &&
    node.callee.property.name === "pipe")

const isProvideContext = (node: ESTree.Node): boolean =>
  node.type === "CallExpression" && AST.isCallOf(node, "Effect", "provideContext")

const isScoped = (node: ESTree.Node): boolean =>
  node.type === "MemberExpression" && AST.isMember(node, "Effect", "scoped")

/** PAT-01: in a pipe or flow, `Effect.scoped` comes before (inside) `Effect.provideContext`. */
export const scopedInnermost = Rule.define({
  name: "scoped-innermost",
  meta: Rule.meta({
    type: "problem",
    description:
      "PAT-01: In a pipe or flow, Effect.scoped comes before (inside) Effect.provideContext, never after it.",
    messages: {
      scopedOutside:
        "PAT-01: Effect.scoped after Effect.provideContext wraps the provided context instead of the effect, so what the effect acquires is added to the captured Scope and outlives the run. Put Effect.scoped first, closest to the effect. See docs/patterns.md (PAT-01)."
    }
  }),
  create: function*() {
    const ctx = yield* RuleContext
    return Visitor.on("CallExpression", (node) => {
      const steps: ReadonlyArray<ESTree.Node> = node.arguments
      return Option.match(Array.findFirstIndex(steps, isProvideContext), {
        onNone: () => Effect.void,
        onSome: (provideAt) =>
          Effect.forEach(
            Array.filter(Array.drop(steps, provideAt + 1), isScoped),
            (scoped) => ctx.report(Diagnostic.fromId({ node: scoped, messageId: "scopedOutside" })),
            { concurrency: 1, discard: true }
          )
      })
    }, (node) => isPipeline(node) && Array.some(node.arguments, isProvideContext))
  }
})
