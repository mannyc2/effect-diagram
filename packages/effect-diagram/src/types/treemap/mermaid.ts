/**
 * Treemap, part 4 of 4: the Mermaid grammar and codec. `treemap-beta` (or `treemap`), then a node a line, each in
 * the nearest section above it that is indented less: a section `"Name"`, a leaf `"Name": 12` (or `, 12`), quoted
 * in `"` or `'`, then `:::class`; `classDef name fill:#f96,stroke:#333` as a look rule on the class; `title`,
 * `accTitle:` and `accDescr:` (a line, or `{ ... }`). Front matter's `config.treemap` gives `valueFormat`,
 * `showValues`, and the size: ten times `nodeWidth` by ten times `nodeHeight`.
 *
 * Ids: the name made a part id (characters other than letters, digits, `_`, `.` and `-` become `_`; a repeat gets
 * `_2`, `_3`), the name kept when it differs. The text has no ids, so the writer cannot keep a model's own.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/treemap/parser.ts, model.ts), Copyright (c) 2026 kepano, MIT
 * License; the licence's text is in test/corpus/LICENSE-pele.
 *
 * @since 1.0.0
 */
import * as Grammar from "../../Grammar.ts"
import * as Keys from "../../internal/keys.ts"
import * as Reader from "../../internal/reader.ts"
import * as Tree from "../../internal/treeReader.ts"
import type * as Look from "../../Look.ts"
import * as Mermaid from "../../Mermaid.ts"
import { Treemap } from "./index.ts"
import type { Treemap as Model } from "./model.ts"

type Node = { -readonly [K in keyof Model["nodes"][number]]: Model["nodes"][number][K] }
type P = Grammar.Pattern<Model>

const stateOf = /*#__PURE__*/ Tree.state<Node>()

const ROW = /^("[^"]*"|'[^']*')\s*(?:[:,]\s*([\d_.,]+))?\s*(?::::([A-Za-z_]\w*))?\s*(?:%%.*)?$/s
const DEF = /^classDef\s+([A-Za-z_]\w+)(?:\s+([^;\n]*))?;?\s*$/
const META = /^(?:title\s+(.*)|accTitle\s*:\s*(.*)|accDescr\s*(?::\s*(.*)|\{([^}]*)\}))$/s

/** A look rule as a `classDef` line, when it is one: on one class only, and its CSS reads back as the same style. */
const lineOf = (r: Look.Rule): string | undefined => {
  const c = r.when.class ?? ""
  const css = Reader.cssOf(r.set, true)
  const same = Object.keys(r.when).length === 1 && /^[A-Za-z_]\w+$/.test(c) && css !== undefined
  return same && Keys.same(Reader.styleOf(css), r.set) ? `classDef ${c} ${css};` : undefined
}

const header: P = /*#__PURE__*/ Reader.header("treemap-beta", "treemap")

const readNode = (t: string, cx: Grammar.Context<Model>): Array<Node> => {
  const [, quoted, num, c] = ROW.exec(t) ?? []
  if (quoted === undefined) throw new Error("expected a quoted node, a classDef or a title")
  const [s, name, level] = [stateOf(cx), quoted.slice(1, -1), cx.span.column - 1]
  const [id, parent] = Tree.push(s, level, name, num === undefined)
  const n: Node = { id }
  if (name !== id) n.name = name
  if (parent !== undefined) n.parent = parent
  if (num !== undefined) n.value = Number.parseFloat(num.replace(/,/g, ""))
  if (!Number.isFinite(n.value ?? 0)) throw new Error(`${num} is not a number`)
  if (c !== undefined) n.class = c
  s.items.push(n)
  return s.items
}

const line: P = {
  pattern: "{s:Rest}",
  slots: {},
  read: (m, v, cx) => {
    const t = String(v["s"] ?? "").trim()
    const meta = META.exec(t)
    if (meta !== null) {
      const [, title, acc, said, block] = meta
      return title !== undefined || acc !== undefined
        ? { ...m, title: (title ?? acc ?? "").trim() }
        : { ...m, description: (said ?? block ?? "").trim().replace(/\n\s+/g, "\n") }
    }
    const def = DEF.exec(t)
    if (def !== null) {
      const rule = { when: { class: def[1] ?? "" }, set: Reader.styleOf(def[2] ?? "", cx) }
      return { ...m, look: { ...m.look, rules: [...(m.look?.rules ?? []), rule] } }
    }
    return { ...m, nodes: readNode(t, cx) }
  }
}

/** A number as Mermaid reads it: digits and a point, never an exponent. */
const decimal = (v: number) =>
  /e/.test(String(v)) ? v.toLocaleString("en-US", { useGrouping: false, maximumFractionDigits: 20 }) : String(v)

/** The treemap grammar: the header, then a node a line indented under its section, then the classes. */
export const grammar: Grammar.Grammar<Model> = /*#__PURE__*/ Grammar.make<Model>({
  keyword: "treemap-beta",
  aliases: ["treemap"],
  empty: () => ({ nodes: [] }),
  patterns: [header, line],
  lines: (text) => Tree.joinLines(text, (t) => /^\s*accDescr\s*\{/.test(t) && !t.includes("}")),
  readFront: (m, path, value) => {
    const key = path.startsWith("config.treemap.") ? path.slice(15) : ""
    const size = typeof value === "number" && value >= 1 ? Math.round(Math.min(value, 400) * 10) : undefined
    if (key === "valueFormat" && typeof value === "string") return { ...m, valueFormat: value }
    if (key === "showValues" && typeof value === "boolean") return { ...m, showValues: value }
    if (key === "nodeWidth" && size !== undefined) return { ...m, width: size }
    return key === "nodeHeight" && size !== undefined ? { ...m, height: size } : undefined
  },
  writeFront: (m) => {
    const config = {
      ...(m.valueFormat === undefined ? {} : { valueFormat: m.valueFormat }),
      ...(m.showValues === undefined ? {} : { showValues: m.showValues }),
      ...(m.width === undefined ? {} : { nodeWidth: m.width / 10 }),
      ...(m.height === undefined ? {} : { nodeHeight: m.height / 10 })
    }
    return Tree.front(m, {
      ...(Object.keys(config).length === 0 ? {} : { config: { treemap: config } }),
      look: Reader.carry(m.look, lineOf).look
    })
  },
  rows: (m, report) => {
    const nodes = Tree.treeRows<Model, Node>(m.nodes, (n, walk, next) => {
      const lossy = (what: string) =>
        report({ code: "lossy", severity: "info", at: `/nodes/${n.id}`, message: `${n.id}${what}` })
      const name = n.name ?? n.id
      const said = /\n/.test(name) || (name.includes("\"") && name.includes("'")) ? name.replace(/["\n]/g, " ") : name
      if (said !== name) lossy(`'s name is written as ${said}`)
      Tree.checkId(next(said), n.id, "nodes", report)
      const children = walk()
      const value = n.value === undefined || children.length > 0 ? "" : `: ${decimal(n.value)}`
      if (n.value !== undefined && (children.length > 0 || Number(value.slice(2)) !== n.value)) {
        lossy("'s value is not kept")
      }
      const c = n.class !== undefined && /^[A-Za-z_]\w*$/.test(n.class) ? `:::${n.class}` : ""
      if (n.class !== undefined && c === "") lossy(`'s class ${n.class} is not kept: Mermaid takes one class name`)
      const s = `${said.includes("\"") ? `'${said}'` : `"${said}"`}${value}${c}`
      return { pattern: line, values: { s }, children }
    })
    const defs = Reader.carry(m.look, lineOf).lines.map((s) => ({ pattern: line, values: { s } }))
    return [{ pattern: header, values: { kw: "treemap-beta" }, children: [...nodes, ...defs] }]
  }
})

export const mermaid = /*#__PURE__*/ Mermaid.make(Treemap, grammar)
