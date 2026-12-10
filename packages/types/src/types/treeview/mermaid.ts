/**
 * Tree view, part 4 of 4: the Mermaid grammar and codec. `treeView-beta`, then an entry a line, indented under its
 * directory or drawn with `├──`, `└──` and `│` as `tree` prints them.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/treeview/parser.ts, boxDrawing.ts), Copyright (c) 2026 kepano, MIT
 * License; the licence's text is in test/corpus/LICENSE-pele.
 *
 * @since 1.0.0
 */
import * as R from "@effect-diagram/core/kit/Mermaid"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import * as Grammar from "@effect-diagram/grammar/Grammar"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as String from "effect/String"
import { TreeView } from "./index.ts"
import type { TreeView as Model } from "./model.ts"

type Entry = { -readonly [K in keyof Model["entries"][number]]: Model["entries"][number][K] }
type State = R.TreeState<Entry>

const LINE = /^(?:("[^"]*"|'[^']*')|(.+?))((?:\s+(?::::\s*[A-Za-z_][\w-]*|icon\([\w-]*(?::[\w-]+)?\)|##.*))*)$/s
const ANNOTATION = /:::\s*([A-Za-z_][\w-]*)|icon\(([^)]*)\)|##(.*)/g
const META = /^(?:title\s|accTitle\s*:|(accDescr)\s*:)\s*(.*)$/
const QUOTE = /^["']|^icon\(|^:::|^##|^(?:title\s|acc(?:Title|Descr)\s*:)|\s(?::::|icon\(|##)|^\s|\s$|^$/
const BRANCH = /[└┗├┣]/

/** Box drawing (`├── name`) as the indent it stands for, four spaces a level, as Mermaid rewrites it. */
const lines = (text: string): Array<Grammar.Line> => {
  const raw = String.split(text, /\r?\n/)
  const boxed = Array.some(raw, (t) => BRANCH.test(t))
  // pattern-exception: PAT-04 — a boxed text's tabs as spaces, for every line read (bench: treeview parse 1.037 with this and the box-drawing replace through effect/String, 0.998 native)
  // oxlint-disable-next-line effecttsgo/prefer-effect-string
  const flat = boxed ? Array.map(raw, (t) => t.replace(/\t/g, "    ")) : raw
  // The indent of the first branch drawn: a level's width.
  const unit = Option.getOrElse(
    Array.findFirst(Array.map(flat, (t) => BRANCH.exec(t)?.index ?? 0), Number.isGreaterThan(0)),
    () => 4
  )
  return Array.map(flat, (t, i) => {
    const b = boxed ? BRANCH.exec(t) : null
    // pattern-exception: PAT-04 — a branch's box drawing taken off, for every boxed line read (bench: treeview parse 1.037 with this and the tab replace through effect/String, 0.998 native)
    // oxlint-disable-next-line effecttsgo/prefer-effect-string
    const rest = b === null ? "" : String.slice(t, b.index + 1).replace(/^[─━]*\s*/, "")
    const line = b !== null
      ? String.repeat(" ", 4 * Math.round(b.index / unit) + 4) + rest
      : boxed && /^[\s─━│┃]+$/.test(t)
      ? ""
      : t
    return { line: i + 1, text: line, endLine: i + 1 }
  })
}

const annotate = (e: Entry, marks: string): void => {
  for (const [, c, icon, note = ""] of String.matchAll(marks, ANNOTATION)) {
    if (c !== undefined) e.class = c
    else if (icon !== undefined) {
      if (icon === "" || icon === "none") delete e.icon
      else e.icon = icon
    } else if (String.trim(note) !== "") e.note = String.trim(note)
  }
}

const entry: Grammar.Pattern<State> = {
  pattern: "{s:Rest}",
  read: (s, v, cx) => {
    const t = globalThis.String(v["s"] ?? "")
    const meta = s.items.length === 0 ? META.exec(t) : null
    if (meta !== null) {
      if (meta[1] === undefined) s.title = meta[2] ?? ""
      else s.description = meta[2] ?? ""
      return
    }
    const [, quoted, bare = "", marks = ""] = LINE.exec(t) ?? []
    const written = quoted === undefined ? String.trim(bare) : String.slice(quoted, 1, -1)
    const name = String.endsWith(written, "/") ? String.slice(written, 0, -1) : written
    const [id, parent] = R.pushTree(s, cx.span.column - 1, name)
    const e: Entry = { id }
    if (name !== id) e.name = name
    if (parent !== undefined) e.parent = parent
    if (String.endsWith(written, "/")) e.kind = "directory"
    annotate(e, marks)
    cx.track("entries", s.items.push(e) - 1)
  }
}

const textOf = (e: Entry): string => {
  const name = `${e.name ?? e.id}${e.kind === "directory" ? "/" : ""}`
  const written = QUOTE.test(name) ? (String.includes(name, "\"") ? `'${name}'` : `"${name}"`) : name
  const c = e.class === undefined ? "" : ` :::${e.class}`
  return `${written}${c}${e.icon === undefined ? "" : ` icon(${e.icon})`}${e.note === undefined ? "" : ` ## ${e.note}`}`
}

/** The tree view grammar: `treeView-beta`, an entry a line indented under its directory or drawn with box lines. */
export const grammar: Grammar.Grammar<Model> = /*#__PURE__*/ Grammar.make<Model, State>({
  keyword: "treeView-beta",
  init: R.initTree,
  header: /*#__PURE__*/ R.header("treeView-beta"),
  patterns: [entry],
  lines,
  finish: (s) => ({ ...R.plainFront(s), entries: s.items }),
  writeFront: R.plainFront,
  write: (m, w, report) =>
    w.block("treeView-beta", () =>
      R.writeTree(m.entries, (e, kids, hasKids, next) => {
        R.checkId(next(e.name ?? e.id), e.id, "entries", report)
        if (hasKids) w.block(textOf(e), kids)
        else w.line(textOf(e))
      }))
})

export const mermaid = /*#__PURE__*/ Mermaid.make(TreeView, grammar)
