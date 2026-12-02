/**
 * Mind map, part 4 of 4: the Mermaid grammar and codec. `mindmap`, then an idea a line, its depth its indent: the
 * first is the root, and a node branches from the nearest node above it indented less, as Mermaid reads it. A node
 * is its words, or `id[words]`, `id(words)`, `id((words))`, `id)words(`, `id))words((` or `id{{words}}`, the words
 * plain, quoted or a markdown string (`"`...`"`, its lines kept); `::icon(name)` and `:::classes` on the next line
 * decorate it. A second root is refused, as Mermaid refuses it. Front matter `config.mindmap.maxNodeWidth` sets where
 * words wrap.
 *
 * Ids: Mermaid's id, else the words, made a part id (characters other than letters, digits, `_`, `.` and `-` become
 * `_`; a repeat gets `_2`, `_3`), the words the label when they differ. The writer writes a node without a shape as
 * its words when they give its id back, else as `id(-words-)`, which Mermaid also reads as a node without a shape.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/mindmap/parser.ts), Copyright (c) 2026 kepano, MIT License; the
 * licence's text is in test/corpus/LICENSE-pele.
 *
 * @since 1.0.0
 */
import * as Grammar from "../../Grammar.ts"
import * as Mermaid from "../../Mermaid.ts"
import { Mindmap } from "./index.ts"
import type { Mindmap as Model } from "./model.ts"

type Node = { -readonly [K in keyof Model["nodes"][number]]: Model["nodes"][number][K] }
type P = Grammar.Pattern<Model>
type Shape = NonNullable<Node["shape"]>

/** A read's nodes (the model's, as they grow), the open branches by level, and the ids given. */
interface State {
  headed: boolean
  base: number
  readonly nodes: Array<Node>
  readonly open: Array<{ readonly id: string; readonly level: number }>
  readonly ids: Set<string>
}
const isState = (u: unknown): u is State => typeof u === "object" && u !== null && "open" in u
const stateOf = (cx: Grammar.Context<Model>): State => {
  const s = cx.state["mindmap"]
  if (isState(s)) return s
  const fresh: State = { headed: false, base: 0, nodes: [], open: [], ids: new Set() }
  cx.state["mindmap"] = fresh
  return fresh
}

/** Id, opening bracket, the words (markdown, quoted or plain) and the closing bracket; any opening pairs with any closing. */
const NODE =
  /^([^([){}]*)(\(\(|\)\)|\{\{|\(-|-\)|[[()])(?:"`([^`"]*)`"|"([^"]*)"|([^)\](}"][^)\](}]*))(\)\)|\(\(|\(-|\}\}|-\)|[\])(])$/su
const OPENS: Readonly<Record<string, Shape>> = {
  "[": "square",
  "((": "circle",
  ")": "cloud",
  "))": "bang",
  "{{": "hexagon"
}
const BRACKETS: Readonly<Record<Shape, readonly [string, string]>> = {
  rounded: ["(", ")"],
  square: ["[", "]"],
  circle: ["((", "))"],
  cloud: [")", "("],
  bang: ["))", "(("],
  hexagon: ["{{", "}}"]
}
/** Words Mermaid reads back as a node's id and words: no brackets, quotes or line breaks, nothing another line is. */
const BARE = /^(?!:::|%%|mindmap$)[^\s([){}"](?:[^([){}"\n]*[^\s([){}"])?$/i
/** Words that need no quotes in brackets. */
const PLAIN = /^[^)\](}"\n]+$/

const slug = (s: string): string => s.trim().replace(/[^\p{L}\p{N}_.-]+/gu, "_").replace(/^-/, "_") || "_"

/** Logical lines: a quoted label opened in brackets runs on until its quote closes, as Mermaid's strings do. */
const lines = (text: string): Array<Grammar.Line> => {
  const raw = text.split(/\r?\n/)
  const out: Array<Grammar.Line> = []
  for (let i = 0; i < raw.length; i++) {
    const start = i
    let t = raw[i] ?? ""
    while (/[[(){]"[^"]*$/.test(t) && i + 1 < raw.length) t += "\n" + raw[++i]
    out.push({ line: start + 1, text: t, endLine: i + 1 })
  }
  return out
}

const header: P = {
  pattern: "{kw}",
  slots: { kw: { _tag: "Word", of: ["mindmap"] } },
  read: (m, _, cx) => {
    const s = stateOf(cx)
    if (s.headed) throw new Error("mindmap is the header, not a node")
    s.headed = true
    return m
  }
}

const node: P = {
  pattern: "{s:Rest}",
  slots: {},
  read: (m, v, cx) => {
    const s = stateOf(cx)
    const t = String(v["s"] ?? "")
    if (!s.headed) throw new Error("a mind map starts with mindmap")
    const b = NODE.exec(t)
    if (b === null && /[([){}]/.test(t)) {
      throw new Error(`${t.slice(0, 60)} is not a node: write id[words], id(words), id((words)), id))words((, or words`)
    }
    const [, raw = t, start = "", md, quoted, plain, end = ""] = b ?? []
    const words = (md ?? quoted ?? plain ?? raw.trim()).replace(/#quot;/g, "\"")
    const level = cx.span.column - 1
    if (s.nodes.length === 0) s.base = level
    while ((s.open.at(-1)?.level ?? -Infinity) >= level - s.base) s.open.pop()
    const parent = s.open.at(-1)?.id
    if (parent === undefined && s.nodes.length > 0) {
      throw new Error(`there can be only one root, and no node above ${words.slice(0, 40)} is indented less`)
    }
    let id = slug(b !== null && raw.trim() !== "" ? raw : words)
    for (let k = 2, first = id; s.ids.has(id); k++) id = `${first}_${k}`
    s.ids.add(id)
    s.open.push({ id, level: level - s.base })
    const shape = start === "(" ? (end === ")" ? "rounded" : "cloud") : OPENS[start]
    const n: Node = { id }
    if (words !== id) n.label = words
    if (parent !== undefined) n.parent = parent
    if (shape !== undefined) n.shape = shape
    s.nodes.push(n)
    return { ...m, nodes: s.nodes }
  }
}

/** `::icon(name)` or `:::classes`: on the last node read. */
const decoration = (field: "icon" | "class"): P => ({
  pattern: field === "icon" ? "::icon({v:Rest})" : ":::{v:Rest}",
  slots: {},
  read: (m, v, cx) => {
    const last = stateOf(cx).nodes.at(-1)
    const value = String(v["v"] ?? "").trim()
    if (last !== undefined && value !== "") last[field] = value
    return m
  }
})
const icon = /*#__PURE__*/ decoration("icon")
const classes = /*#__PURE__*/ decoration("class")

const text = (n: Node, report: Grammar.Report): string => {
  const words = n.label ?? n.id
  if (n.shape === undefined && slug(words) === n.id && BARE.test(words)) return words
  const [open, close] = n.shape === undefined ? ["(-", "-)"] : BRACKETS[n.shape]
  if (words.includes("\n") && !/[`"]/.test(words)) return `${n.id}${open}"\`${words}\`"${close}`
  if (words.includes("\n")) {
    report({ code: "lossy", severity: "info", at: `/nodes/${n.id}/label`, message: `${n.id}'s line breaks are <br/>` })
  }
  // Plain words in `(-...-)` would keep its `-`, as Mermaid's would.
  const inner = PLAIN.test(words) && n.shape !== undefined
    ? words
    : `"${words.replace(/"/g, "#quot;").replace(/\n/g, "<br/>")}"`
  return `${n.id}${open}${inner}${close}`
}

/** The mind map grammar: `mindmap`, an idea a line indented under its parent, icons and classes, front matter. */
export const grammar: Grammar.Grammar<Model> = /*#__PURE__*/ Grammar.make<Model>({
  keyword: "mindmap",
  empty: () => ({ nodes: [] }),
  patterns: [header, classes, icon, node],
  lines,
  ignoreCase: true,
  readFront: (m, path, value) =>
    path === "config.mindmap.maxNodeWidth" && typeof value === "number" && value >= 1
      ? { ...m, maxNodeWidth: Math.min(value, 2000) }
      : undefined,
  writeFront: (m) => ({
    ...(m.title === undefined ? {} : { title: m.title }),
    ...(m.description === undefined ? {} : { description: m.description }),
    ...(m.maxNodeWidth === undefined ? {} : { config: { mindmap: { maxNodeWidth: m.maxNodeWidth } } })
  }),
  rows: (m, report) => {
    const ids = new Set(m.nodes.map((n) => n.id))
    const kids = new Map<string | undefined, Array<Node>>()
    for (const n of m.nodes) {
      const p = n.parent !== undefined && ids.has(n.parent) ? n.parent : undefined
      kids.set(p, [...(kids.get(p) ?? []), n])
    }
    const row = (n: Node): Grammar.Row<Model> => ({
      pattern: node,
      values: { s: text(n, report) },
      children: [
        ...(n.icon === undefined ? [] : [{ pattern: icon, values: { v: n.icon } }]),
        ...(n.class === undefined ? [] : [{ pattern: classes, values: { v: n.class } }]),
        ...(kids.get(n.id) ?? []).map(row)
      ]
    })
    return [{ pattern: header, values: { kw: "mindmap" }, children: (kids.get(undefined) ?? []).map(row) }]
  }
})

export const mermaid = /*#__PURE__*/ Mermaid.make(Mindmap, grammar)
