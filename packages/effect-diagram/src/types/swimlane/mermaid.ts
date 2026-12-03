/**
 * Swimlane, part 4 of 4: the Mermaid grammar and codec. Mermaid's swimlane text is a flowchart's under the
 * `swimlane-beta` header, its subgraphs the lanes, so the grammar is flowchart's with that header: it reads what
 * flowchart's reads, keeps what it keeps, and reports what it reports.
 *
 * @since 1.0.0
 */
import * as Grammar from "../../Grammar.ts"
import * as Mermaid from "../../Mermaid.ts"
import { grammar as flowchart } from "../flowchart/mermaid.ts"
import { Swimlane } from "./index.ts"
import type { Swimlane as Model } from "./model.ts"

const KEYWORD = "swimlane-beta"

/** Flowchart's grammar, its header (the first pattern, and the first row it writes) the word `swimlane-beta`. */
export const grammar: Grammar.Grammar<Model> = /*#__PURE__*/ (() =>
  Grammar.make<Model>({
    ...flowchart,
    keyword: KEYWORD,
    aliases: [],
    patterns: flowchart.patterns.map((p, i): Grammar.Pattern<Model> =>
      i === 0 ? { ...p, slots: { kw: { _tag: "Word", of: [KEYWORD] } } } : p
    ),
    rows: (m, report) =>
      (flowchart.rows?.(m, report) ?? []).map((r, i) => (i === 0 ? { ...r, values: { ...r.values, kw: KEYWORD } } : r))
  }))()

export const mermaid = /*#__PURE__*/ Mermaid.make(Swimlane, grammar)
