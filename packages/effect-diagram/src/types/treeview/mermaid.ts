/**
 * Tree view, part 4 of 4: the Mermaid grammar and codec. `treeView-beta`, then an entry a line, indented under its
 * directory or drawn with `├──`, `└──` and `│` as `tree` prints them; a name bare or quoted (`"..."`, `'...'`), a
 * closing slash for a directory, then `:::class`, `icon(pack:name)` and `## a note`; `title`, `accTitle:` and
 * `accDescr:` before the first entry. An `icon(...)` is kept as written (`icon(none)` is none); the front matter's
 * icon settings (`showIcons` and the rest) pick icons the drawing does not draw, so they are said `lossy`.
 *
 * Ids: the name made a part id (characters other than letters, digits, `_`, `.` and `-` become `_`; a repeat gets
 * `_2`, `_3`), the name kept when it differs. The text has no ids, so the writer cannot keep a model's own.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/treeview/parser.ts, boxDrawing.ts), Copyright (c) 2026 kepano, MIT
 * License; the licence's text is in test/corpus/LICENSE-pele.
 *
 * @since 1.0.0
 */
import * as Grammar from "../../Grammar.ts"
import * as Mermaid from "../../Mermaid.ts"
import { TreeView } from "./index.ts"
import type { TreeView as Model } from "./model.ts"

type Entry = { -readonly [K in keyof Model["entries"][number]]: Model["entries"][number][K] }
type P = Grammar.Pattern<Model>

/** A read's entries (the model's, as they grow), the open directories by indent, and the ids given. */
interface State {
  readonly entries: Array<Entry>
  readonly open: Array<{ readonly id: string; readonly level: number }>
  readonly ids: Set<string>
}
const isState = (u: unknown): u is State => typeof u === "object" && u !== null && "open" in u
const stateOf = (cx: Grammar.Context<Model>): State => {
  const s = cx.state["treeView"]
  if (isState(s)) return s
  const fresh: State = { entries: [], open: [], ids: new Set() }
  cx.state["treeView"] = fresh
  return fresh
}

/** A name, quoted or bare up to its first annotation, then the annotations. */
const LINE = /^(?:("[^"]*"|'[^']*')|(.+?))((?:\s+(?::::\s*[A-Za-z_][\w-]*|icon\([\w-]*(?::[\w-]+)?\)|##.*))*)$/s
const ANNOTATION = /:::\s*([A-Za-z_][\w-]*)|icon\(([^)]*)\)|##(.*)/g
const META = /^(?:title\s|accTitle\s*:|(accDescr)\s*:)\s*(.*)$/
/** A name the bare form would read otherwise: quotes, an annotation, a title line, blanks at either end. */
const QUOTE = /^["']|^icon\(|^:::|^##|^(?:title\s|acc(?:Title|Descr)\s*:)|\s(?::::|icon\(|##)|^\s|\s$|^$/
const BRANCH = /[└┗├┣]/
const slug = (s: string): string => s.trim().replace(/[^\p{L}\p{N}_.-]+/gu, "_").replace(/^-/, "_") || "_"

/** Box drawing (`├── name`) as the indent it stands for, four spaces a level, as Mermaid rewrites it. */
const lines = (text: string): Array<Grammar.Line> => {
  const raw = text.split(/\r?\n/)
  const boxed = raw.some((t) => BRANCH.test(t))
  const flat = boxed ? raw.map((t) => t.replace(/\t/g, "    ")) : raw
  const unit = flat.map((t) => BRANCH.exec(t)?.index ?? 0).find((i) => i > 0) ?? 4
  return flat.map((t, i) => {
    const b = boxed ? BRANCH.exec(t) : null
    const text = b !== null
      ? " ".repeat(4 * Math.round(b.index / unit) + 4) + t.slice(b.index + 1).replace(/^[─━]*\s*/, "")
      : boxed && /^[\s─━│┃]+$/.test(t)
      ? ""
      : t
    return { line: i + 1, text, endLine: i + 1 }
  })
}

const header: P = { pattern: "treeView-beta", slots: {}, read: (m) => m }

const entry: P = {
  pattern: "{s:Rest}",
  slots: {},
  read: (m, v, cx) => {
    const s = stateOf(cx)
    const t = String(v["s"] ?? "")
    const meta = s.entries.length === 0 ? META.exec(t) : null
    if (meta !== null) {
      return meta[1] === undefined
        ? { ...m, title: meta[2] ?? "" }
        : { ...m, description: meta[2] ?? "" }
    }
    const [, quoted, bare = "", marks = ""] = LINE.exec(t) ?? []
    const written = quoted === undefined ? bare.trim() : quoted.slice(1, -1)
    const name = written.endsWith("/") ? written.slice(0, -1) : written
    const level = cx.span.column - 1
    while ((s.open.at(-1)?.level ?? -1) >= level) s.open.pop()
    let id = slug(name)
    for (let k = 2, first = id; s.ids.has(id); k++) id = `${first}_${k}`
    s.ids.add(id)
    const e: Entry = { id }
    if (name !== id) e.name = name
    const parent = s.open.at(-1)?.id
    if (parent !== undefined) e.parent = parent
    if (written.endsWith("/")) e.kind = "directory"
    for (const [, c, icon, note = ""] of marks.matchAll(ANNOTATION)) {
      if (c !== undefined) e.class = c
      else if (icon !== undefined) {
        if (icon === "" || icon === "none") delete e.icon
        else e.icon = icon
      } else if (note.trim() !== "") e.note = note.trim()
    }
    s.open.push({ id, level })
    s.entries.push(e)
    return { ...m, entries: s.entries }
  }
}

/** The written line: the name (quoted when the bare form would read otherwise), then its annotations. */
const text = (e: Entry): string => {
  const name = `${e.name ?? e.id}${e.kind === "directory" ? "/" : ""}`
  const written = QUOTE.test(name) ? (name.includes("\"") ? `'${name}'` : `"${name}"`) : name
  const c = e.class === undefined ? "" : ` :::${e.class}`
  return `${written}${c}${e.icon === undefined ? "" : ` icon(${e.icon})`}${e.note === undefined ? "" : ` ## ${e.note}`}`
}

/** The tree view grammar: `treeView-beta`, an entry a line indented under its directory or drawn with box lines. */
export const grammar: Grammar.Grammar<Model> = /*#__PURE__*/ Grammar.make<Model>({
  keyword: "treeView-beta",
  empty: () => ({ entries: [] }),
  patterns: [header, entry],
  lines,
  writeFront: (m) => ({
    ...(m.title === undefined ? {} : { title: m.title }),
    ...(m.description === undefined ? {} : { description: m.description })
  }),
  rows: (m, report) => {
    const ids = new Set(m.entries.map((e) => e.id))
    const given = new Set<string>()
    const kids = new Map<string | undefined, Array<Entry>>()
    for (const e of m.entries) {
      const p = e.parent !== undefined && e.parent !== e.id && ids.has(e.parent) ? e.parent : undefined
      kids.set(p, [...(kids.get(p) ?? []), e])
    }
    const row = (e: Entry): Grammar.Row<Model> => {
      // The id the reader gives back, in the written order; the text has no ids.
      let id = slug(e.name ?? e.id)
      for (let k = 2, first = id; given.has(id); k++) id = `${first}_${k}`
      given.add(id)
      if (id !== e.id) {
        report({ code: "lossy", severity: "warning", at: `/entries/${e.id}`, message: `${e.id} reads back as ${id}` })
      }
      return { pattern: entry, values: { s: text(e) }, children: (kids.get(e.id) ?? []).map(row) }
    }
    return [{ pattern: header, values: {}, children: (kids.get(undefined) ?? []).map(row) }]
  }
})

export const mermaid = /*#__PURE__*/ Mermaid.make(TreeView, grammar)
