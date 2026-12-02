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
import type * as Look from "../../Look.ts"
import * as Mermaid from "../../Mermaid.ts"
import { Treemap } from "./index.ts"
import type { Treemap as Model } from "./model.ts"

type Node = { -readonly [K in keyof Model["nodes"][number]]: Model["nodes"][number][K] }
type Style = { -readonly [K in keyof Look.Style]: Look.Style[K] }
type P = Grammar.Pattern<Model>

/** A read's nodes (the model's, as they grow), the open sections by indent, and the ids given. */
interface State {
  readonly nodes: Array<Node>
  readonly open: Array<{ readonly id: string; readonly level: number }>
  readonly ids: Set<string>
}
const isState = (u: unknown): u is State => typeof u === "object" && u !== null && "open" in u
const stateOf = (cx: Grammar.Context<Model>): State => {
  const s = cx.state["treemap"]
  if (isState(s)) return s
  const fresh: State = { nodes: [], open: [], ids: new Set() }
  cx.state["treemap"] = fresh
  return fresh
}

const ROW = /^("[^"]*"|'[^']*')\s*(?:[:,]\s*([\d_.,]+))?\s*(?::::([A-Za-z_]\w*))?\s*(?:%%.*)?$/s
const DEF = /^classDef\s+([A-Za-z_]\w+)(?:\s+([^;\n]*))?;?\s*$/
const META = /^(?:title\s+(.*)|accTitle\s*:\s*(.*)|accDescr\s*(?::\s*(.*)|\{([^}]*)\}))$/s
const slug = (s: string): string => s.trim().replace(/[^\p{L}\p{N}_.-]+/gu, "_").replace(/^-/, "_") || "_"

// dprint-ignore: a table
const CSS: ReadonlyArray<readonly [keyof Look.Style, string]> = [
  ["fill", "fill"], ["stroke", "stroke"], ["strokeWidth", "stroke-width"], ["color", "color"],
  ["dash", "stroke-dasharray"], ["opacity", "opacity"], ["weight", "font-weight"]
]

/** Mermaid's CSS (`\,` a comma inside a value) as a look style; what a style cannot hold is lossy. */
const styleOf = (css: string, report?: Grammar.Report): Style => {
  const [out, left]: [Style, Array<string>] = [{}, []]
  for (const part of css.split(/(?<!\\),/).map((p) => p.replace(/\\,/g, ",").trim()).filter(Boolean)) {
    const at = part.indexOf(":")
    const [k, v] = [part.slice(0, at).trim(), part.slice(at + 1).trim()]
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
  const css = Object.entries(r.set).map(([k, v]) => {
    const name = CSS.find(([key]) => key === k)?.[1] ?? "?"
    return `${name}:${Array.isArray(v) ? v.join(" ") : k === "strokeWidth" ? `${v}px` : v}`.replace(/,/g, "\\,")
  }).join(",")
  const same = Object.keys(r.when).length === 1 && /^[A-Za-z_]\w+$/.test(c) && css !== ""
  return same && Keys.same(styleOf(css), r.set) ? `classDef ${c} ${css};` : undefined
}
/** Where the rules a `classDef` line holds start: every rule after it is one, so the order reads back. */
const cut = (rules: ReadonlyArray<Look.Rule>) => {
  let k = rules.length
  while (k > 0 && lineOf(rules[k - 1] ?? { when: {}, set: {} }) !== undefined) k--
  return k
}

/** A line each, but `accDescr {` runs on to its `}`. */
const lines = (text: string): Array<Grammar.Line> => {
  const raw = text.split(/\r?\n/)
  const out: Array<Grammar.Line> = []
  for (let i = 0; i < raw.length; i++) {
    const start = i
    let t = raw[i] ?? ""
    if (/^\s*accDescr\s*\{/.test(t)) { while (!t.includes("}") && i + 1 < raw.length) t += `\n${raw[++i]}` }
    out.push({ line: start + 1, text: t, endLine: i + 1 })
  }
  return out
}

const header: P = { pattern: "{kw}", slots: { kw: { _tag: "Word", of: ["treemap-beta", "treemap"] } }, read: (m) => m }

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
      const rule = { when: { class: def[1] ?? "" }, set: styleOf(def[2] ?? "", cx.report) }
      return { ...m, look: { ...m.look, rules: [...(m.look?.rules ?? []), rule] } }
    }
    const [, quoted, num, c] = ROW.exec(t) ?? []
    if (quoted === undefined) throw new Error("expected a quoted node, a classDef or a title")
    const [s, name, level] = [stateOf(cx), quoted.slice(1, -1), cx.span.column - 1]
    while ((s.open.at(-1)?.level ?? -1) >= level) s.open.pop()
    let id = slug(name)
    for (let k = 2, first = id; s.ids.has(id); k++) id = `${first}_${k}`
    s.ids.add(id)
    const n: Node = { id }
    if (name !== id) n.name = name
    const parent = s.open.at(-1)?.id
    if (parent !== undefined) n.parent = parent
    if (num === undefined) s.open.push({ id, level })
    else n.value = Number.parseFloat(num.replace(/,/g, ""))
    if (!Number.isFinite(n.value ?? 0)) throw new Error(`${num} is not a number`)
    if (c !== undefined) n.class = c
    s.nodes.push(n)
    return { ...m, nodes: s.nodes }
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
  lines,
  readFront: (m, path, value) => {
    const key = path.startsWith("config.treemap.") ? path.slice(15) : ""
    const size = typeof value === "number" && value >= 1 ? Math.round(Math.min(value, 400) * 10) : undefined
    if (key === "valueFormat" && typeof value === "string") return { ...m, valueFormat: value }
    if (key === "showValues" && typeof value === "boolean") return { ...m, showValues: value }
    if (key === "nodeWidth" && size !== undefined) return { ...m, width: size }
    return key === "nodeHeight" && size !== undefined ? { ...m, height: size } : undefined
  },
  writeFront: (m) => {
    const { rules = [], ...rest } = m.look ?? {}
    const look = cut(rules) === 0 ? rest : { ...rest, rules: rules.slice(0, cut(rules)) }
    const config = {
      ...(m.valueFormat === undefined ? {} : { valueFormat: m.valueFormat }),
      ...(m.showValues === undefined ? {} : { showValues: m.showValues }),
      ...(m.width === undefined ? {} : { nodeWidth: m.width / 10 }),
      ...(m.height === undefined ? {} : { nodeHeight: m.height / 10 })
    }
    return {
      ...(m.title === undefined ? {} : { title: m.title }),
      ...(m.description === undefined ? {} : { description: m.description }),
      ...(Object.keys(config).length === 0 ? {} : { config: { treemap: config } }),
      look: Object.keys(look).length === 0 ? undefined : look
    }
  },
  rows: (m, report) => {
    const ids = new Set(m.nodes.map((n) => n.id))
    const given = new Set<string>()
    const kids = new Map<string | undefined, Array<Node>>()
    for (const n of m.nodes) {
      const p = n.parent !== undefined && n.parent !== n.id && ids.has(n.parent) ? n.parent : undefined
      kids.set(p, [...(kids.get(p) ?? []), n])
    }
    const row = (n: Node): Grammar.Row<Model> => {
      const lossy = (what: string) =>
        report({ code: "lossy", severity: "warning", at: `/nodes/${n.id}`, message: `${n.id}${what}` })
      const name = n.name ?? n.id
      // A name with both quotes, or a line break, has no quoting Mermaid reads.
      const said = /\n/.test(name) || (name.includes("\"") && name.includes("'")) ? name.replace(/["\n]/g, " ") : name
      // The id the reader gives back, in the written order; the text has no ids.
      let id = slug(said)
      for (let k = 2, first = id; given.has(id); k++) id = `${first}_${k}`
      given.add(id)
      if (said !== name) lossy(`'s name is written as ${said}`)
      if (id !== n.id) lossy(` reads back as ${id}`)
      const list = kids.get(n.id) ?? []
      const value = n.value === undefined || list.length > 0 ? "" : `: ${decimal(n.value)}`
      if (n.value !== undefined && (list.length > 0 || Number(value.slice(2)) !== n.value)) {
        lossy("'s value is not kept")
      }
      const c = n.class !== undefined && /^[A-Za-z_]\w*$/.test(n.class) ? `:::${n.class}` : ""
      if (n.class !== undefined && c === "") lossy(`'s class ${n.class} is not kept: Mermaid takes one class name`)
      const s = `${said.includes("\"") ? `'${said}'` : `"${said}"`}${value}${c}`
      return { pattern: line, values: { s }, children: list.map(row) }
    }
    const rules = m.look?.rules ?? []
    const defs = rules.slice(cut(rules)).map((r) => ({ pattern: line, values: { s: lineOf(r) } }))
    return [{
      pattern: header,
      values: { kw: "treemap-beta" },
      children: [...(kids.get(undefined) ?? []).map(row), ...defs]
    }]
  }
})

export const mermaid = /*#__PURE__*/ Mermaid.make(Treemap, grammar)
