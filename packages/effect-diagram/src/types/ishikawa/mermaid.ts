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
import * as Mermaid from "../../Mermaid.ts"
import { Ishikawa } from "./index.ts"
import type { Ishikawa as Model } from "./model.ts"

type Cause = { -readonly [K in keyof Model["causes"][number]]: Model["causes"][number][K] }
type P = Grammar.Pattern<Model>

/** A read's causes (the model's, as they grow), the open causes by level, the first cause's indent and the ids. */
interface State {
  base: number | undefined
  headed: boolean
  readonly causes: Array<Cause>
  readonly open: Array<{ readonly id: string; readonly level: number }>
  readonly ids: Set<string>
}
const isState = (u: unknown): u is State => typeof u === "object" && u !== null && "open" in u
const stateOf = (cx: Grammar.Context<Model>): State => {
  const s = cx.state["ishikawa"]
  if (isState(s)) return s
  const fresh: State = { base: undefined, headed: false, causes: [], open: [], ids: new Set() }
  cx.state["ishikawa"] = fresh
  return fresh
}
const slug = (s: string): string => s.trim().replace(/[^\p{L}\p{N}_.-]+/gu, "_").replace(/^-/, "_") || "_"

const header: P = {
  pattern: "{kw}",
  slots: { kw: { _tag: "Word", of: ["ishikawa-beta", "ishikawa"] } },
  read: (m, _, cx) => {
    const s = stateOf(cx)
    if (s.headed) throw new Error("ishikawa is the header, not a cause")
    s.headed = true
    return m
  }
}

const cause: P = {
  pattern: "{s:Rest}",
  slots: {},
  read: (m, v, cx) => {
    const s = stateOf(cx)
    const words = String(v["s"] ?? "").trim()
    if (m.effect === undefined) return { ...m, effect: words }
    const raw = cx.span.column - 1
    s.base ??= raw
    const level = Math.max(raw - s.base + 1, 1)
    while ((s.open.at(-1)?.level ?? 0) >= level) s.open.pop()
    let id = slug(words)
    for (let k = 2, first = id; s.ids.has(id); k++) id = `${first}_${k}`
    s.ids.add(id)
    const c: Cause = { id }
    if (words !== id) c.label = words
    const parent = s.open.at(-1)?.id
    if (parent !== undefined) c.parent = parent
    s.open.push({ id, level })
    s.causes.push(c)
    return { ...m, causes: s.causes }
  }
}

/** The Ishikawa grammar: the header, the effect, then each cause indented under the one it explains. */
export const grammar: Grammar.Grammar<Model> = /*#__PURE__*/ Grammar.make<Model>({
  keyword: "ishikawa",
  aliases: ["ishikawa-beta"],
  empty: () => ({ causes: [] }),
  patterns: [header, cause],
  ignoreCase: true,
  writeFront: (m) => ({
    ...(m.title === undefined ? {} : { title: m.title }),
    ...(m.description === undefined ? {} : { description: m.description })
  }),
  rows: (m, report) => {
    const ids = new Set(m.causes.map((c) => c.id))
    const given = new Set<string>()
    const kids = new Map<string | undefined, Array<Cause>>()
    for (const c of m.causes) {
      const p = c.parent !== undefined && c.parent !== c.id && ids.has(c.parent) ? c.parent : undefined
      kids.set(p, [...(kids.get(p) ?? []), c])
    }
    const row = (c: Cause): Grammar.Row<Model> => {
      // The id the reader gives back, in the written order; the text has no ids.
      let id = slug(c.label ?? c.id)
      for (let k = 2, first = id; given.has(id); k++) id = `${first}_${k}`
      given.add(id)
      if (id !== c.id) {
        report({ code: "lossy", severity: "warning", at: `/causes/${c.id}`, message: `${c.id} reads back as ${id}` })
      }
      return { pattern: cause, values: { s: c.label ?? c.id }, children: (kids.get(c.id) ?? []).map(row) }
    }
    const effect = m.effect === undefined ? [] : [{ pattern: cause, values: { s: m.effect } }]
    return [{
      pattern: header,
      values: { kw: "ishikawa-beta" },
      children: [...effect, ...(kids.get(undefined) ?? []).map(row)]
    }]
  }
})

export const mermaid = /*#__PURE__*/ Mermaid.make(Ishikawa, grammar)
