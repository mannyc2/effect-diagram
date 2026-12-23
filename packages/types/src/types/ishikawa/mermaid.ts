/**
 * Mermaid `ishikawa`: the effect on a line, then a cause a line, indented under the one it explains.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/ishikawa/parser.ts, db.ts), Copyright (c) 2026 kepano, MIT License; the
 * licence's text is in test/corpus/LICENSE-pele.
 *
 * @since 1.0.0
 */
import * as K from "@effect-diagram/core/kit/Mermaid"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import * as F from "@effect-diagram/grammar/Grammar"
import * as Array from "effect/Array"
import * as String from "effect/String"
import { Ishikawa } from "./index.ts"

const lines = /*#__PURE__*/ F.of(Ishikawa)
const WORDS: F.As = { re: ".+", read: globalThis.String, write: globalThis.String }
/** A cause less indented than the first is as deep as it. */
const split = (text: string): ReadonlyArray<F.Line> => {
  const all = K.lines(text)
  const [, , first] = Array.filter(all, (l) => /^\s*(?!%%)\S/.test(l.text))
  const base = /^\s*/.exec(first?.text ?? "")?.[0] ?? ""
  return Array.map(all, (l) => (String.startsWith(l.text, base) ? l : { ...l, text: base + String.trimStart(l.text) }))
}
const effect = /*#__PURE__*/ lines.own(/*#__PURE__*/ F.text("effect", WORDS))

export const grammar: K.Form = /*#__PURE__*/ (() => ({
  keyword: "ishikawa-beta",
  aliases: ["ishikawa"],
  ignoreCase: true,
  plain: true,
  expects: "the effect, then a cause a line",
  lines: split,
  whole: /^/,
  statements: [
    { ...effect, read: (got, cx) => (cx.model["effect"] === undefined ? effect.read(got, cx) : false) },
    lines.group("causes", K.words("label", WORDS), { tree: true })
  ]
}))()

export const mermaid = /*#__PURE__*/ Mermaid.make(Ishikawa, grammar)
