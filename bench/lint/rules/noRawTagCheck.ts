/**
 * `no-raw-tag-check` (PAT-04): a tagged union is told apart through Effect, not by comparing its `_tag` by hand.
 */
import type { ESTree } from "@oxlint/plugins"
import * as Diagnostic from "../oxlint/diagnostic.ts"
import * as Rule from "../oxlint/rule.ts"
import { RuleContext } from "../oxlint/ruleContext.ts"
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

/** A string, as a literal or a template with nothing in it. */
const isTagName = (node: ESTree.Node): boolean =>
  (node.type === "Literal" && typeof node.value === "string") ||
  (node.type === "TemplateLiteral" && node.expressions.length === 0)

/** `x._tag === "A"`, either way round, or `!==`. */
const isTagComparison = (node: ESTree.BinaryExpression): boolean =>
  EQUALITY.has(node.operator) &&
  ((isTagRead(node.left) && isTagName(node.right)) || (isTagName(node.left) && isTagRead(node.right)))

const ADVICE = "Use Option/Result/Exit's guards and matchers, Data.taggedEnum's $is and $match for a closed union, " +
  "a hoisted Match.typeTags for a Schema-owned or cross-package one, or Effect.filterOrFail / catchTag on an " +
  "Effect's channels. A measured hot loop goes on the PAT-04 fence in .oxlintrc.json, naming its bench. " +
  "See docs/patterns.md (PAT-04)."

/** PAT-04: `switch (x._tag)` and `x._tag === "A"` are a `Match`, a `$match` or a guard. */
export const noRawTagCheck = Rule.define({
  name: "no-raw-tag-check",
  meta: Rule.meta({
    type: "suggestion",
    description:
      "PAT-04: Disallow comparing a `_tag` to a name or switching on one; tell a tagged union apart through Effect.",
    messages: {
      comparison: `PAT-04: This compares a \`_tag\` to a name by hand. ${ADVICE}`,
      switch: `PAT-04: This switches on a \`_tag\` by hand. ${ADVICE}`
    }
  }),
  create: function*() {
    const ctx = yield* RuleContext
    return Visitor.merge(
      Visitor.on(
        "BinaryExpression",
        (node) => ctx.report(Diagnostic.fromId({ node, messageId: "comparison" })),
        isTagComparison
      ),
      Visitor.on(
        "SwitchStatement",
        (node) => ctx.report(Diagnostic.fromId({ node: node.discriminant, messageId: "switch" })),
        (node) => isTagRead(node.discriminant)
      )
    )
  }
})
