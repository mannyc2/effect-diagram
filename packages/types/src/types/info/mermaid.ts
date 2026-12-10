/**
 * Info, part 4 of 4: the Mermaid grammar and codec. `info`, optional `showInfo`, `title`, `accTitle:` and `accDescr:`.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/info/parser.ts), Copyright (c) 2026 kepano, MIT License; the
 * licence's text is in test/corpus/LICENSE-pele.
 *
 * @since 1.0.0
 */
import * as R from "@effect-diagram/core/kit/Mermaid"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import * as Grammar from "@effect-diagram/grammar/Grammar"
import * as String from "effect/String"
import { Info } from "./index.ts"
import type { Info as Model } from "./model.ts"

const line: Grammar.Pattern<Model> = {
  pattern: "{s:Rest}",
  read: (m, v, cx) => {
    const t = String.trim(globalThis.String(v["s"] ?? ""))
    if (/^(?:info|(?:info\s+)?showInfo)$/.test(t)) return String.endsWith(t, "showInfo") ? { ...m, showInfo: true } : m
    return R.readMeta(m, t) ?? cx.fail("expected showInfo, a title or a description")
  }
}

/** The info grammar: the header, with `showInfo` when the model asks for the version. */
export const grammar: Grammar.Grammar<Model> = /*#__PURE__*/ Grammar.make<Model>({
  keyword: "info",
  empty: () => ({}),
  patterns: [line],
  writeFront: R.plainFront,
  write: (m, w) => w.line(m.showInfo === true ? "info showInfo" : "info")
})

export const mermaid = /*#__PURE__*/ Mermaid.make(Info, grammar)
