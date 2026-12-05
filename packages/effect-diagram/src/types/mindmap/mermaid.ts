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
import * as Tree from "../../internal/treeReader.ts"
import * as Mermaid from "../../Mermaid.ts"
import { Mindmap } from "./index.ts"
import type { Mindmap as Model } from "./model.ts"

type Node = { -readonly [K in keyof Model["nodes"][number]]: Model["nodes"][number][K] }
type P = Grammar.Pattern<Model>
type Shape = NonNullable<Node["shape"]>

const stateOf = /*#__PURE__*/ Tree.state<Node>()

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

const header: P = /*#__PURE__*/ Tree.onceHeader(["mindmap"], stateOf, "a node")

const parseNode = (t: string) => {
  const b = NODE.exec(t)
  if (b === null && /[([){}]/.test(t)) {
    throw new Error(`${t.slice(0, 60)} is not a node: write id[words], id(words), id((words)), id))words((, or words`)
  }
  const [, raw = t, start = "", md, quoted, plain, end = ""] = b ?? []
  const words = (md ?? quoted ?? plain ?? raw.trim()).replace(/#quot;/g, "\"")
  const shape = start === "(" ? (end === ")" ? "rounded" : "cloud") : OPENS[start]
  return { raw: b !== null && raw.trim() !== "" ? raw : words, words, shape }
}

const node: P = {
  pattern: "{s:Rest}",
  slots: {},
  read: (m, v, cx) => {
    const s = stateOf(cx)
    if (s.headed !== true) throw new Error("a mind map starts with mindmap")
    const { raw, words, shape } = parseNode(String(v["s"] ?? ""))
    const level = cx.span.column - 1
    s.base ??= level
    const [id, parent] = Tree.push(s, level - s.base, raw)
    if (parent === undefined && s.items.length > 0) {
      throw new Error(`there can be only one root, and no node above ${words.slice(0, 40)} is indented less`)
    }
    const n: Node = { id }
    if (words !== id) n.label = words
    if (parent !== undefined) n.parent = parent
    if (shape !== undefined) n.shape = shape
    s.items.push(n)
    return { ...m, nodes: s.items }
  }
}

/** `::icon(name)` or `:::classes`: on the last node read. */
const decoration = (field: "icon" | "class"): P => ({
  pattern: field === "icon" ? "::icon({v:Rest})" : ":::{v:Rest}",
  slots: {},
  read: (m, v, cx) => {
    const last = stateOf(cx).items.at(-1)
    const value = String(v["v"] ?? "").trim()
    if (last !== undefined && value !== "") last[field] = value
    return m
  }
})
const icon = /*#__PURE__*/ decoration("icon")
const classes = /*#__PURE__*/ decoration("class")

const text = (n: Node, report: Grammar.Report): string => {
  const words = n.label ?? n.id
  if (n.shape === undefined && Tree.slug(words) === n.id && BARE.test(words)) return words
  const [open, close] = n.shape === undefined ? ["(-", "-)"] : BRACKETS[n.shape]
  if (words.includes("\n") && !/[`"]/.test(words)) return `${n.id}${open}"\`${words}\`"${close}`
  if (words.includes("\n")) {
    report({ code: "lossy", severity: "info", at: `/nodes/${n.id}/label`, message: `${n.id}'s line breaks are <br/>` })
  }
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
  lines: (text) => Tree.joinLines(text, (t) => /[[(){]"[^"]*$/.test(t)),
  ignoreCase: true,
  readFront: (m, path, value) =>
    path === "config.mindmap.maxNodeWidth" && typeof value === "number" && value >= 1
      ? { ...m, maxNodeWidth: Math.min(value, 2000) }
      : undefined,
  writeFront: (m) =>
    Tree.front(m, m.maxNodeWidth === undefined ? {} : { config: { mindmap: { maxNodeWidth: m.maxNodeWidth } } }),
  rows: (m, report) => [{
    pattern: header,
    values: { kw: "mindmap" },
    children: Tree.treeRows<Model, Node>(m.nodes, (n, walk) => ({
      pattern: node,
      values: { s: text(n, report) },
      children: [
        ...(n.icon === undefined ? [] : [{ pattern: icon, values: { v: n.icon } }]),
        ...(n.class === undefined ? [] : [{ pattern: classes, values: { v: n.class } }]),
        ...walk()
      ]
    }))
  }]
})

export const mermaid = /*#__PURE__*/ Mermaid.make(Mindmap, grammar)
