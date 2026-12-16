/**
 * `no-option-ternary` (PAT-04): an Option is matched or mapped, not unwrapped by hand in a ternary. Ported from
 * shopify-dvr's `@dvr/lint`.
 */
import type { ESTree } from "@oxlint/plugins"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as AST from "../oxlint/ast.ts"
import * as Diagnostic from "../oxlint/diagnostic.ts"
import * as Rule from "../oxlint/rule.ts"
import { RuleContext } from "../oxlint/ruleContext.ts"
import * as SourceCode from "../oxlint/sourceCode.ts"
import * as Token from "../oxlint/token.ts"
import * as Visitor from "../oxlint/visitor.ts"
import { isEffectModule, staticCallee } from "./effectImport.ts"

interface OptionTest {
  readonly module: string
  readonly guard: "isSome" | "isNone"
  readonly subject: ESTree.Node
}

const isPath = (node: ESTree.Node): boolean =>
  node.type === "Identifier" || (node.type === "MemberExpression" && Option.isSome(AST.memberPath(node)))

// `Option.isSome(x)` or `Option.isNone(x)`, where `x` is a name or a member path.
const optionTest = (node: ESTree.Expression): Option.Option<OptionTest> => {
  if (node.type !== "CallExpression" || node.arguments.length !== 1) return Option.none()
  const [subject] = node.arguments
  return Option.flatMap(
    staticCallee(node),
    ({ object, member }) =>
      (member === "isSome" || member === "isNone") && subject !== undefined && isPath(subject)
        ? Option.some({ module: object, guard: member, subject })
        : Option.none()
  )
}

// Whether `tokens` hold `<path>.value` with nothing chained in front of the path.
const readsValue = (tokens: ReadonlyArray<string>, path: ReadonlyArray<string>): boolean => {
  const needle = Array.appendAll(path, [".", "value"])
  return Array.some(
    Array.makeBy(tokens.length, (start) => start),
    (start) =>
      tokens[start - 1] !== "." &&
      tokens[start - 1] !== "?." &&
      Array.every(needle, (value, offset) => tokens[start + offset] === value)
  )
}

/** PAT-04: `Option.isSome(x) ? … x.value … : …` unwraps an Option by hand; match or map it instead. */
export const noOptionTernary = Rule.define({
  name: "no-option-ternary",
  meta: Rule.meta({
    type: "suggestion",
    description:
      "PAT-04: Disallow a ternary that tests Option.isSome/isNone and reads `.value`; use Option.match, Option.map or Option.getOrElse.",
    messages: {
      optionTernary:
        "PAT-04: This ternary tests Option.{{guard}}({{subject}}) and reads {{subject}}.value by hand. Use Option.match({{subject}}, { onNone, onSome }), or Option.map with Option.getOrElse. See docs/patterns.md (PAT-04)."
    }
  }),
  create: function*() {
    const ctx = yield* RuleContext
    return Visitor.on("ConditionalExpression", (node) =>
      Effect.gen(function*() {
        const test = optionTest(node.test)
        if (Option.isNone(test)) return
        const { guard, module, subject } = test.value
        const scope = yield* SourceCode.getScope(node)
        if (!isEffectModule(scope, module, "Option")) return
        const subjectTokens = yield* SourceCode.getTokens(subject)
        const branchTokens = yield* SourceCode.getTokens(guard === "isSome" ? node.consequent : node.alternate)
        if (!readsValue(Array.map(branchTokens, Token.value), Array.map(subjectTokens, Token.value))) return
        const text = yield* SourceCode.getNodeText(subject)
        yield* ctx.report(Diagnostic.fromId({ node, messageId: "optionTernary", data: { guard, subject: text } }))
      }), (node) => Option.isSome(optionTest(node.test)))
  }
})
