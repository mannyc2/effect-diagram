/**
 * `no-module-let` (PAT-14): a module keeps no mutable state. Ported from shopify-dvr's `@dvr/lint`.
 */
import type { ESTree } from "@oxlint/plugins"
import * as Effect from "effect/Effect"
import * as Diagnostic from "../oxlint/diagnostic.ts"
import * as Rule from "../oxlint/rule.ts"
import { RuleContext } from "../oxlint/ruleContext.ts"
import * as Visitor from "../oxlint/visitor.ts"

const isModuleLevel = (node: ESTree.VariableDeclaration): boolean =>
  node.parent.type === "Program" ||
  (node.parent.type === "ExportNamedDeclaration" && node.parent.parent.type === "Program")

/** PAT-14: what a module holds follows from its source; nothing in it changes as diagrams are drawn. */
export const noModuleLet = Rule.define({
  name: "no-module-let",
  meta: Rule.meta({
    type: "problem",
    description: "PAT-14: No module-level `let`: a module keeps no mutable state.",
    messages: {
      moduleLet:
        "PAT-14: A module-level `let` is state shared by every diagram, board and session that loads the module. A table built on first use is a lazily built constant (`Function.memoize` over what it is built from); state belongs to a service, a Ref inside a layer, or the value that owns it. See docs/patterns.md (PAT-14)."
    }
  }),
  create: function*() {
    const ctx = yield* RuleContext
    return Visitor.on(
      "VariableDeclaration",
      (node) =>
        node.kind === "let" && isModuleLevel(node)
          ? ctx.report(Diagnostic.fromId({ node, messageId: "moduleLet" }))
          : Effect.void
    )
  }
})
