/**
 * `hoist-schema-codecs` (PAT-04): a Schema codec or guard built from module-level schemas is built once, at module
 * level. Ported from shopify-dvr's `@dvr/lint`.
 */
import type { ESTree, Reference, Scope } from "@oxlint/plugins"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Diagnostic from "../oxlint/diagnostic.ts"
import * as Rule from "../oxlint/rule.ts"
import { RuleContext } from "../oxlint/ruleContext.ts"
import * as Scopes from "../oxlint/scope.ts"
import * as SourceCode from "../oxlint/sourceCode.ts"
import * as Token from "../oxlint/token.ts"
import * as Visitor from "../oxlint/visitor.ts"
import { isEffectModule, staticCallee } from "./effectImport.ts"

// The effect 4.2 `Schema` exports that compile a schema into a decoder, encoder or guard. `decode`, `encode`,
// `decodeTo`, `encodeTo` and `encodeKeys` build schemas, and `asserts` takes its input in the same call, so neither
// can be hoisted.
const CODEC_BUILDERS: ReadonlyArray<string> = [
  "decodeEffect",
  "decodeExit",
  "decodeOption",
  "decodePromise",
  "decodeResult",
  "decodeSync",
  "decodeUnknownEffect",
  "decodeUnknownExit",
  "decodeUnknownOption",
  "decodeUnknownPromise",
  "decodeUnknownResult",
  "decodeUnknownSync",
  "encodeEffect",
  "encodeExit",
  "encodeOption",
  "encodePromise",
  "encodeResult",
  "encodeSync",
  "encodeUnknownEffect",
  "encodeUnknownExit",
  "encodeUnknownOption",
  "encodeUnknownPromise",
  "encodeUnknownResult",
  "encodeUnknownSync",
  "is"
]

interface Span {
  readonly start: number
  readonly end: number
}

const within = (inner: Span, outer: Span): boolean => inner.start >= outer.start && inner.end <= outer.end

const overlaps = (a: Span, b: Span): boolean => a.start < b.end && b.start < a.end

const insideFunction = (scope: Scope): boolean =>
  scope.type === "function" || Option.exists(Scopes.upper(scope), insideFunction)

const referencesWithin = (scope: Scope, span: Span): ReadonlyArray<Reference> =>
  Array.appendAll(
    Array.filter(scope.references, (reference) => within(reference.identifier, span)),
    Array.flatMap(
      Array.filter(scope.childScopes, (child) => overlaps(child.block, span)),
      (child: Scope) => referencesWithin(child, span)
    )
  )

// A reference the hoisted call could not see: a binding of an enclosing function or block. Globals, module bindings
// and bindings declared inside the arguments themselves are fine.
const readsLocal = (span: Span) => (reference: Reference): boolean =>
  reference.resolved !== null &&
  reference.resolved.scope.type !== "module" &&
  reference.resolved.scope.type !== "global" &&
  !within(reference.resolved.scope.block, span)

// The plain pre-check: `X.<builder>(…)` with at least one argument.
const isCodecCall = (node: ESTree.CallExpression): boolean =>
  node.arguments.length > 0 &&
  Option.exists(staticCallee(node), (callee) => Array.contains(CODEC_BUILDERS, callee.member))

/** PAT-04: a codec or guard built inside a function from module-level schemas is rebuilt on every call. */
export const hoistSchemaCodecs = Rule.define({
  name: "hoist-schema-codecs",
  meta: Rule.meta({
    type: "suggestion",
    description:
      "PAT-04: Build Schema codecs and guards from module-level schemas once, at module level, not inside a function.",
    messages: {
      hoist:
        "PAT-04: Schema.{{name}}(…) inside a function rebuilds the codec on every call. Build it once at module level (`const decodeX = /*#__PURE__*/ Schema.{{name}}(X)`) and call that here. See docs/patterns.md (PAT-04)."
    }
  }),
  create: function*() {
    const ctx = yield* RuleContext
    return Visitor.on("CallExpression", (node) =>
      Effect.gen(function*() {
        const callee = staticCallee(node)
        if (Option.isNone(callee) || !Array.isReadonlyArrayNonEmpty(node.arguments)) return
        const scope = yield* SourceCode.getScope(node)
        if (!insideFunction(scope) || !isEffectModule(scope, callee.value.object, "Schema")) return
        const span = { start: Array.headNonEmpty(node.arguments).start, end: node.end }
        const tokens = yield* SourceCode.getTokens(node)
        const readsThis = Array.some(
          tokens,
          (token) => Token.isKeyword(token, "this") || Token.isKeyword(token, "super")
        )
        if (readsThis || Array.some(referencesWithin(scope, span), readsLocal(span))) return
        yield* ctx.report(Diagnostic.fromId({ node, messageId: "hoist", data: { name: callee.value.member } }))
      }), isCodecCall)
  }
})
