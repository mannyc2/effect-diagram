/**
 * Info, part 4 of 4: the Mermaid grammar and codec. `info`, then `showInfo` (on its line or a later one) to ask for
 * the version, then `title`, `accTitle:` (the title) and `accDescr:` (the description, a line or `{ ... }`).
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/info/parser.ts), Copyright (c) 2026 kepano, MIT License; the
 * licence's text is in test/corpus/LICENSE-pele.
 *
 * @since 1.0.0
 */
import * as Grammar from "../../Grammar.ts"
import * as Mermaid from "../../Mermaid.ts"
import { Info } from "./index.ts"
import type { Info as Model } from "./model.ts"

const META = /^(?:title\s+(.*)|accTitle\s*:\s*(.*)|accDescr\s*(?::\s*(.*)|\{([^}]*)\}))$/s

const line: Grammar.Pattern<Model> = {
  pattern: "{s:Rest}",
  slots: {},
  read: (m, v) => {
    const t = String(v["s"] ?? "").trim()
    if (/^(?:info|(?:info\s+)?showInfo)$/.test(t)) return t.endsWith("showInfo") ? { ...m, showInfo: true } : m
    const [meta, title, acc, said, block] = META.exec(t) ?? []
    if (meta === undefined) throw new Error("expected showInfo, a title or a description")
    return title !== undefined || acc !== undefined
      ? { ...m, title: (title ?? acc ?? "").trim() }
      : { ...m, description: (said ?? block ?? "").trim().replace(/\n\s+/g, "\n") }
  }
}

/** The info grammar: the header, with `showInfo` when the model asks for the version. */
export const grammar: Grammar.Grammar<Model> = /*#__PURE__*/ Grammar.make<Model>({
  keyword: "info",
  empty: () => ({}),
  patterns: [line],
  writeFront: ({ title, description }) => ({
    ...(title === undefined ? {} : { title }),
    ...(description === undefined ? {} : { description })
  }),
  rows: (m) => [{ pattern: line, values: { s: m.showInfo === true ? "info showInfo" : "info" } }]
})

export const mermaid = /*#__PURE__*/ Mermaid.make(Info, grammar)
