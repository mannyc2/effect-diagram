/**
 * `bounded-concurrency` (PAT-18): every concurrent batch names its bound. Ported from shopify-dvr's `@dvr/lint`.
 */
import type { ESTree } from "@oxlint/plugins"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Predicate from "effect/Predicate"
import * as Diagnostic from "../oxlint/diagnostic.ts"
import * as Rule from "../oxlint/rule.ts"
import { RuleContext } from "../oxlint/ruleContext.ts"
import * as Visitor from "../oxlint/visitor.ts"

const UNBOUNDED: ReadonlyArray<string> = ["unbounded", "inherit"]

/** A property of an object literal, a method included (oxlint 1.96 types the two apart). */
type Property = ESTree.ObjectProperty | ESTree.ObjectMethodProperty

const keyName = (node: Property): string => {
  if (node.computed) return ""
  if (node.key.type === "Identifier") return node.key.name
  return node.key.type === "Literal" && Predicate.isString(node.key.value) ? node.key.value : ""
}

/** PAT-18: `concurrency` is a number, never `"unbounded"` or `"inherit"`. */
export const boundedConcurrency = Rule.define({
  name: "bounded-concurrency",
  meta: Rule.meta({
    type: "problem",
    description: "PAT-18: `concurrency` is an explicit number, never \"unbounded\" or \"inherit\".",
    messages: {
      unbounded:
        "PAT-18: concurrency \"{{value}}\" has no bound. Give an explicit number sized to the work: the files read, frames rastered or builds run at once. See docs/patterns.md (PAT-18)."
    }
  }),
  create: function*() {
    const ctx = yield* RuleContext
    const check = (property: Property) =>
      keyName(property) === "concurrency" && property.value.type === "Literal" &&
        Predicate.isString(property.value.value) && Array.contains(UNBOUNDED, property.value.value)
        ? ctx.report(
          Diagnostic.fromId({ node: property.value, messageId: "unbounded", data: { value: property.value.value } })
        )
        : Effect.void
    return Visitor.on(
      "ObjectExpression",
      (node) =>
        Effect.forEach(
          node.properties,
          (property) => (property.type === "Property" ? check(property) : Effect.void),
          { concurrency: 1, discard: true }
        ),
      (node) =>
        Array.some(node.properties, (property) => property.type === "Property" && keyName(property) === "concurrency")
    )
  }
})
