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
import * as Tree from "../../internal/treeReader.ts"
import type * as Look from "../../Look.ts"
import * as Mermaid from "../../Mermaid.ts"
import { Treemap } from "./index.ts"
import type { Treemap as Model } from "./model.ts"

type Node = { -readonly [K in keyof Model["nodes"][number]]: Model["nodes"][number][K] }
type Style = { -readonly [K in keyof Look.Style]: Look.Style[K] }
type P = Grammar.Pattern<Model>

const stateOf = /*#__PURE__*/ Tree.state<Node>()

const ROW = /^("[^"]*"|'[^']*')\s*(?:[:,]\s*([\d_.,]+))?\s*(?::::([A-Za-z_]\w*))?\s*(?:%%.*)?$/s
const DEF = /^classDef\s+([A-Za-z_]\w+)(?:\s+([^;\n]*))?;?\s*$/
const META = /^(?:title\s+(.*)|accTitle\s*:\s*(.*)|accDescr\s*(?::\s*(.*)|\{([^}]*)\}))$/s

// dprint-ignore: a table
const CSS: Readonly<Record<string, string>> = {
  fill: "fill", stroke: "stroke", strokeWidth: "stroke-width", color: "color",
  dash: "stroke-dasharray", opacity: "opacity", weight: "font-weight"
}

const styleOf = (css: string, report?: Grammar.Report): Style => {
  const out: Style = {}
  const left: Array<string> = []
  for (const raw of css.split(/(?<!\\),/)) {
    const part = raw.replace(/\\,/g, ",").trim()
    if (!part) continue
    const at = part.indexOf(":")
    const k = part.slice(0, at).trim()
    const v = part.slice(at + 1).trim()
    const n = Number.parseFloat(v)
    if (k === "fill" || k === "stroke" || k === "color") out[k] = v
    else if (k === "stroke-width" && Number.isFinite(n)) out.strokeWidth = n
    else if (k === "stroke-dasharray") out.dash = v.split(/[\s,]+/).map(Number).filter(Number.isFinite)
    else if (k === "opacity" && Number.isFinite(n)) out.opacity = n
    else if (k === "font-weight") out.weight = v === "bold" || n >= 550 ? 700 : 400
    else left.push(part)
  }
  if (left.length > 0) report?.({ code: "lossy", severity: "info", at: "", message: `${left.join(", ")} is not kept` })
  return out
}

/** A look rule as a `classDef` line, when it is one: on one class only, and its CSS reads back as the same style. */
const lineOf = (r: Look.Rule): string | undefined => {
  const c = r.when.class ?? ""
  const css = Object.entries(r.set).map(([k, v]) =>
    `${CSS[k] ?? "?"}:${Array.isArray(v) ? v.join(" ") : k === "strokeWidth" ? `${v}px` : v}`.replace(/,/g, "\\,")
  ).join(",")
  const same = Object.keys(r.when).length === 1 && /^[A-Za-z_]\w+$/.test(c) && css !== ""
  return same && Keys.same(styleOf(css), r.set) ? `classDef ${c} ${css};` : undefined
}

const header: P = { pattern: "{kw}", slots: { kw: { _tag: "Word", of: ["treemap-beta", "treemap"] } }, read: (m) => m }

/** Where the rules a `classDef` line holds start: every rule after it is one, so the order reads back. */
const cut = (rules: ReadonlyArray<Look.Rule>) => {
  let k = rules.length
  while (k > 0 && lineOf(rules[k - 1] ?? { when: {}, set: {} }) !== undefined) k--
  return k
}

const line: P = {
  pattern: "{s:Rest}",
  slots: {},
  read: (m, v, cx) => {
    const t = String(v["s"] ?? "").trim()
    const meta = META.exec(t)
    if (meta !== null) {
      const [, title, acc, said, block] = meta
      const name = title ?? acc
      return name !== undefined
        ? { ...m, title: name.trim() }
        : { ...m, description: (said ?? block ?? "").trim().replace(/\n\s+/g, "\n") }
    }
    const def = DEF.exec(t)
    if (def !== null) {
      const rule = { when: { class: def[1] ?? "" }, set: styleOf(def[2] ?? "", cx.report) }
      return { ...m, look: { ...m.look, rules: [...(m.look?.rules ?? []), rule] } }
    }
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
    return { ...m, nodes: s.items }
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
    const k = path.startsWith("config.treemap.") ? path.slice(15) : ""
    if (k === "valueFormat" && typeof value === "string") return { ...m, valueFormat: value }
    if (k === "showValues" && typeof value === "boolean") return { ...m, showValues: value }
    if ((k === "nodeWidth" || k === "nodeHeight") && typeof value === "number" && value >= 1) {
      return { ...m, [k === "nodeWidth" ? "width" : "height"]: Math.round(Math.min(value, 400) * 10) }
    }
  },
  writeFront: (m) => {
    const config = {
      ...(m.valueFormat !== undefined && { valueFormat: m.valueFormat }),
      ...(m.showValues !== undefined && { showValues: m.showValues }),
      ...(m.width !== undefined && { nodeWidth: m.width / 10 }),
      ...(m.height !== undefined && { nodeHeight: m.height / 10 })
    }
    const { rules = [], ...rest } = m.look ?? {}
    const k = cut(rules)
    const look = k === 0 ? rest : { ...rest, rules: rules.slice(0, k) }
    return {
      ...(m.title !== undefined && { title: m.title }),
      ...(m.description !== undefined && { description: m.description }),
      ...(Object.keys(config).length > 0 && { config: { treemap: config } }),
      look: Object.keys(look).length === 0 ? undefined : look
    }
  },
  rows: (m, report) => {
    const nodes = Tree.treeRows<Model, Node>(m.nodes, (n, walk, next) => {
      const lossy = (what: string) =>
        report({ code: "lossy", severity: "info", at: `/nodes/${n.id}`, message: `${n.id}${what}` })
      const name = n.name ?? n.id
      const said = /\n/.test(name) || (name.includes("\"") && name.includes("'")) ? name.replace(/["\n]/g, " ") : name
      if (said !== name) lossy(`'s name is written as ${said}`)
      const id = next(said)
      if (id !== n.id) lossy(` reads back as ${id}`)
      const children = walk()
      const value = n.value === undefined || children.length > 0 ? "" : `: ${decimal(n.value)}`
      if (n.value !== undefined && (children.length > 0 || Number(value.slice(2)) !== n.value)) {
        lossy("'s value is not kept")
      }
      const c = n.class !== undefined && /^[A-Za-z_]\w*$/.test(n.class) ? `:::${n.class}` : ""
      if (n.class !== undefined && c === "") lossy(`'s class ${n.class} is not kept: Mermaid takes one class name`)
      return {
        pattern: line,
        values: { s: `${said.includes("\"") ? `'${said}'` : `"${said}"`}${value}${c}` },
        children
      }
    })
    const rules = m.look?.rules ?? []
    const defs = rules.slice(cut(rules)).map((r) => ({ pattern: line, values: { s: lineOf(r) ?? "" } }))
    return [{ pattern: header, values: { kw: "treemap-beta" }, children: [...nodes, ...defs] }]
  }
})

export const mermaid = /*#__PURE__*/ Mermaid.make(Treemap, grammar)
