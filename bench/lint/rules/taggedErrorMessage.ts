/**
 * `tagged-error-message` (PAT-06): a tagged error says what went wrong in its `message`.
 */
import type { ESTree } from "@oxlint/plugins"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Diagnostic from "../oxlint/diagnostic.ts"
import * as Rule from "../oxlint/rule.ts"
import { RuleContext } from "../oxlint/ruleContext.ts"
import * as SourceCode from "../oxlint/sourceCode.ts"
import * as Visitor from "../oxlint/visitor.ts"
import { isEffectModule, staticCallee } from "./effectImport.ts"

/** The error a class is, its fields written in place: `Schema.TaggedError<Self>()("Tag", { … })`. */
const taggedError = (node: ESTree.Class) => {
  const made = node.superClass
  if (made?.type !== "CallExpression" || made.callee.type !== "CallExpression") return Option.none()
  const fields = made.arguments[1]
  if (fields?.type !== "ObjectExpression") return Option.none()
  const maker = Option.filter(staticCallee(made.callee), (callee) => callee.member === "TaggedError")
  return Option.map(maker, (callee) => ({ schema: callee.object, fields }))
}

const isMessage = (key: ESTree.Node): boolean =>
  (key.type === "Identifier" && key.name === "message") || (key.type === "Literal" && key.value === "message")

/** Whether the error has a `message`, among its fields or its members; fields spread in may hold one. */
const saysWhy = (node: ESTree.Class, fields: ESTree.ObjectExpression): boolean =>
  Array.some(fields.properties, (field) => field.type === "SpreadElement" || isMessage(field.key)) ||
  Array.some(node.body.body, (member) => "key" in member && isMessage(member.key))

/** PAT-06: a log, a test and an uncaught failure print an error's `message`, so an error without one says nothing. */
export const taggedErrorMessage = Rule.define({
  name: "tagged-error-message",
  meta: Rule.meta({
    type: "problem",
    description: "PAT-06: A Schema.TaggedError class has a `message`: a getter over its fields, or a field.",
    messages: {
      message:
        "PAT-06: This error's `message` is empty, and that is what a log, a test and an uncaught failure print. Say what went wrong with `override get message() { … }` over its fields, or make `message` one of them. See docs/patterns.md (PAT-06)."
    }
  }),
  create: function*() {
    const ctx = yield* RuleContext
    return Visitor.on("ClassDeclaration", (node) =>
      Effect.gen(function*() {
        const error = taggedError(node)
        if (Option.isNone(error) || saysWhy(node, error.value.fields)) return
        const scope = yield* SourceCode.getScope(node)
        if (!isEffectModule(scope, error.value.schema, "Schema")) return
        yield* ctx.report(Diagnostic.fromId({ node: node.id ?? node, messageId: "message" }))
      }), (node) => Option.isSome(taggedError(node)))
  }
})
