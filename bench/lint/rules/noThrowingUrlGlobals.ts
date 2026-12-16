/**
 * `no-throwing-url-globals` (PAT-06): native URL parsing throws on its input; Effect's URL helpers return the failure
 * as a value. Ported from shopify-dvr's `@dvr/lint`.
 */
import type { ESTree } from "@oxlint/plugins"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as Diagnostic from "../oxlint/diagnostic.ts"
import * as Rule from "../oxlint/rule.ts"
import { RuleContext } from "../oxlint/ruleContext.ts"
import * as Visitor from "../oxlint/visitor.ts"
import { moduleBindings } from "./moduleBindings.ts"

const DECODERS: ReadonlyArray<string> = ["decodeURIComponent", "decodeURI"]
const CONSTRUCTORS: Record.ReadonlyRecord<string, string> = {
  URL: "url",
  URLSearchParams: "searchParams"
}

const NAMES: ReadonlyArray<string> = [...DECODERS, ...Record.keys(CONSTRUCTORS)]

// The name a callee reaches, `URL` or `globalThis.URL`, where it is one of the globals the rule bans: a plain test,
// before the file's own bindings are read.
const calleeName = (callee: ESTree.Node): Option.Option<string> => {
  if (callee.type === "Identifier") return Array.contains(NAMES, callee.name) ? Option.some(callee.name) : Option.none()
  return callee.type === "MemberExpression" && !callee.computed && callee.object.type === "Identifier" &&
      callee.object.name === "globalThis" && Array.contains(NAMES, callee.property.name)
    ? Option.some(callee.property.name)
    : Option.none()
}

/** PAT-06: `decodeURI*`, `new URL` and `new URLSearchParams` throw on their input; Effect's helpers do not. */
export const noThrowingUrlGlobals = Rule.define({
  name: "no-throwing-url-globals",
  meta: Rule.meta({
    type: "problem",
    description:
      "PAT-06: Disallow decodeURIComponent/decodeURI, new URL and new URLSearchParams: use Effect's URL helpers.",
    messages: {
      decode:
        "PAT-06: `{{name}}` throws URIError on malformed input. Decode with `Schema.decodeUnknownEffect(Schema.StringFromUriComponent)` (or its Option or Result form). See docs/patterns.md (PAT-06).",
      url:
        "PAT-06: `new URL(…)` throws on an invalid URL. Parse with `Url.fromString(url, base?)` from `effect/http/Url`, which returns a Result. See docs/patterns.md (PAT-06).",
      searchParams:
        "PAT-06: Write `UrlParams` from `effect/http/UrlParams` instead of `URLSearchParams`: `UrlParams.fromInput(…)`, `UrlParams.toString(…)`, and `Url.urlParams(url)` to read a URL's query. See docs/patterns.md (PAT-06)."
    }
  }),
  create: function*() {
    const ctx = yield* RuleContext
    // The file's top-level bindings, read once a file and only once a banned name turns up.
    let bound: ReadonlySet<string> | undefined
    const bindings = () => (bound ??= moduleBindings(ctx.sourceCode.ast))
    // `URL` (unless the file binds its own) or `globalThis.URL`: the global, however it is reached.
    const global = (callee: ESTree.Node) =>
      Option.filter(calleeName(callee), (name) => callee.type !== "Identifier" || !bindings().has(name))
    const report = (node: ESTree.Node, messageId: string, name: string) =>
      ctx.report(Diagnostic.fromId({ node, messageId, data: { name } }))
    return Visitor.merge(
      Visitor.on(
        "CallExpression",
        (node) =>
          Option.match(Option.filter(global(node.callee), (name) => Array.contains(DECODERS, name)), {
            onNone: () => Effect.void,
            onSome: (name) => report(node, "decode", name)
          }),
        (node) => Option.isSome(calleeName(node.callee))
      ),
      Visitor.on(
        "NewExpression",
        (node) =>
          Option.match(Option.flatMap(global(node.callee), (name) => Record.get(CONSTRUCTORS, name)), {
            onNone: () => Effect.void,
            onSome: (messageId) => report(node, messageId, "")
          }),
        (node) => Option.isSome(calleeName(node.callee))
      )
    )
  }
})
