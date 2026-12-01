/**
 * The package's own oxlint rule over src, `effect-diagram-src/throws`: each refusal written as a throw, a `throw`
 * statement or a call of `getOrThrow` or `getOrThrowWith`. A refusal is a value: a `Result` the caller reads, or an
 * Effect's failure. `scripts/lint-counts.json` holds how many there are, so the count only falls. `.oxlintrc.json`
 * loads it through `jsPlugins`; it isn't in `effect-diagram/lint`, whose rules are for a package's diagrams.
 */
import { Effect } from "effect"
import { Diagnostic, type ESTree, Plugin, Rule, RuleContext, Visitor } from "effect-oxlint"

const MESSAGE = "A refusal is a value: return a Result, or fail the Effect, in place of throwing"

/** Whether a call is `getOrThrow(...)` or `getOrThrowWith(...)`, by itself or on a module such as `Result`. */
const isGetOrThrow = (node: ESTree.CallExpression): boolean => {
  const callee = node.callee
  const name = callee.type === "Identifier"
    ? callee.name
    : callee.type === "MemberExpression" && !callee.computed && callee.property.type === "Identifier"
    ? callee.property.name
    : undefined
  return name === "getOrThrow" || name === "getOrThrowWith"
}

export const throws = Rule.define({
  name: "throws",
  meta: Rule.meta({ type: "suggestion", description: "Find each refusal written as a throw: a throw statement, or a getOrThrow or getOrThrowWith call." }),
  create: function*() {
    const ctx = yield* RuleContext
    const report = (node: ESTree.Node) => ctx.report(Diagnostic.make({ node, message: MESSAGE }))
    return Visitor.merge(
      Visitor.on("ThrowStatement", report),
      Visitor.on("CallExpression", (node) => (isGetOrThrow(node) ? report(node) : Effect.void))
    )
  }
})

export default Plugin.define({ name: "effect-diagram-src", rules: { throws } })
