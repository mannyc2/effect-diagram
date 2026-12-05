/**
 * Ishikawa, part 4 of 4: the Mermaid grammar and codec. `ishikawa` or `ishikawa-beta`, then the effect on its own
 * line, then a cause a line, nested by its indent from the first cause (so the effect may sit deeper than the
 * categories): the shallowest causes are the categories. A blank line or a `%%` comment is skipped.
 *
 * Ids: the words made a part id (characters other than letters, digits, `_`, `.` and `-` become `_`; a repeat gets
 * `_2`, `_3`), the words kept as the label when they differ. The text has no ids, so the writer cannot keep a
 * model's own.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/ishikawa/parser.ts, db.ts), Copyright (c) 2026 kepano, MIT License;
 * the licence's text is in test/corpus/LICENSE-pele.
 *
 * @since 1.0.0
 */
import * as Grammar from "../../Grammar.ts"
import * as Tree from "../../internal/treeReader.ts"
import * as Mermaid from "../../Mermaid.ts"
import { Ishikawa } from "./index.ts"
import type { Ishikawa as Model } from "./model.ts"

type Cause = { -readonly [K in keyof Model["causes"][number]]: Model["causes"][number][K] }
type P = Grammar.Pattern<Model>

const stateOf = /*#__PURE__*/ Tree.state<Cause>()
const header: P = /*#__PURE__*/ Tree.onceHeader(["ishikawa-beta", "ishikawa"], stateOf, "a cause")

const cause: P = {
  pattern: "{s:Rest}",
  slots: {},
  read: (m, v, cx) => {
    const s = stateOf(cx)
    const words = String(v["s"] ?? "").trim()
    if (m.effect === undefined) return { ...m, effect: words }
    const raw = cx.span.column - 1
    s.base ??= raw
    const [id, parent] = Tree.push(s, Math.max(raw - s.base + 1, 1), words)
    const c: Cause = { id }
    if (words !== id) c.label = words
    if (parent !== undefined) c.parent = parent
    s.items.push(c)
    return { ...m, causes: s.items }
  }
}

/** The Ishikawa grammar: the header, the effect, then each cause indented under the one it explains. */
export const grammar: Grammar.Grammar<Model> = /*#__PURE__*/ Grammar.make<Model>({
  keyword: "ishikawa",
  aliases: ["ishikawa-beta"],
  empty: () => ({ causes: [] }),
  patterns: [header, cause],
  ignoreCase: true,
  writeFront: (m) => Tree.front(m),
  rows: (m, report) => {
    const effect = m.effect === undefined ? [] : [{ pattern: cause, values: { s: m.effect } }]
    const causes = Tree.treeRows<Model, Cause>(m.causes, (c, walk, next) => {
      Tree.checkId(next(c.label ?? c.id), c.id, "causes", report)
      return { pattern: cause, values: { s: c.label ?? c.id }, children: walk() }
    })
    return [{ pattern: header, values: { kw: "ishikawa-beta" }, children: [...effect, ...causes] }]
  }
})

export const mermaid = /*#__PURE__*/ Mermaid.make(Ishikawa, grammar)
