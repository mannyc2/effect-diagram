/**
 * Architecture diagram, part 4 of 4: the Mermaid grammar and codec.
 *
 * Lines: `architecture-beta`, `title`, `accTitle` (the title too) and `accDescr`; `group id(icon)[title] in parent`,
 * `service id(icon)[title] in group` (or `service id"words"[title]`) and `junction id in group`, each but the id
 * optional; edges `a:R -- L:b` with an end's side (`L`, `R`, `T`, `B`), an arrowhead into it (`<--`, `-->`), a title
 * (`-[title]-`) and `{group}` after a name for the border of the group round it; `align row a b c` and
 * `align column a b`, `Align` layout rules. Groups, services, junctions and edges keep the order written; a part's
 * group may be declared after it.
 *
 * @since 1.0.0
 */
import * as Grammar from "../../Grammar.ts"
import * as R from "../../internal/reader.ts"
import type * as Layout from "../../Layout.ts"
import * as Mermaid from "../../Mermaid.ts"
import { ArchitectureDiagram } from "./index.ts"
import type { ArchitectureDiagram as Model } from "./model.ts"

type Mut<T> = { -readonly [K in keyof T]: T[K] }
type Edge = Mut<Model["edges"][number]>
type Side = Edge["fromSide"]
type P = Grammar.Pattern<Model>
type Row = Grammar.Row<Model>

// dprint-ignore: a table
const SIDES: Readonly<Record<string, Side>> = { L: "left", R: "right", T: "top", B: "bottom" }
const LETTER: Readonly<Record<Side, string>> = { left: "L", right: "R", top: "T", bottom: "B" }
const ID = "[\\w][-\\w]*"
const TITLE = "\\[(\"[^\"]*\"|'[^']*'|[^[\\]]*)\\]"
/** A group, service or junction: its id, an icon in `( )` or words in quotes, a title in `[ ]`, the group it is in. */
const PART = /*#__PURE__*/ new RegExp(
  `^(${ID})\\s*(?:\\(([\\w:-]+)\\)|"([^"]*)")?\\s*(?:${TITLE})?\\s*(?:\\s+in\\s+(${ID}))?\\s*$`
)
/** An edge: a name, `{group}`, a side, `<`, the line (with a title), `>`, a side, a name, `{group}`. */
const EDGE = /*#__PURE__*/ new RegExp(
  `^(${ID})(\\{group\\})?\\s*:\\s*([LRTB])\\s*(<)?\\s*(?:--|-${TITLE}-)\\s*(>)?\\s*([LRTB])\\s*:\\s*(${ID})(\\{group\\})?$`
)
/** A title as the model keeps it: trimmed, a quoted one unquoted. */
const titleOf = (raw: string): string => {
  const t = raw.trim()
  return /^(".*"|'.*')$/.test(t) ? t.slice(1, -1).trim() : t
}

const header = /*#__PURE__*/ R.header<Model>("architecture-beta")
const title: P = { pattern: "title {t:Rest}", slots: {}, read: (m, v) => ({ ...m, title: String(v["t"]).trim() }) }
const accTitle = /*#__PURE__*/ R.accTitle<Model>()
const accDescr = /*#__PURE__*/ R.accDescr<Model>()

const declared = (word: "group" | "service" | "junction"): P => ({
  pattern: `${word} {rest:Rest}`,
  slots: {},
  read: (m, v) => {
    const [, id = "", icon, text, raw, inside] = PART.exec(String(v["rest"]).trim()) ?? R.fail(`a ${word}`)
    const label = raw === undefined ? {} : { label: titleOf(raw) }
    const at = inside === undefined ? {} : word === "group" ? { parent: inside } : { group: inside }
    if (word === "group") return { ...m, groups: [...(m.groups ?? []), { id, ...label, ...(icon && { icon }), ...at }] }
    if (word === "junction") return { ...m, junctions: [...(m.junctions ?? []), { id, ...at }] }
    const said = text === undefined ? {} : { text }
    return { ...m, services: [...m.services, { id, ...label, ...(icon && { icon }), ...said, ...at }] }
  }
})
const group = /*#__PURE__*/ declared("group")
const service = /*#__PURE__*/ declared("service")
const junction = /*#__PURE__*/ declared("junction")

const align: P = {
  pattern: "align {way:Word} {ids:Rest}",
  slots: { way: { _tag: "Word", of: ["row", "column"] } },
  read: (m, v) => {
    // A row lines up its parts' tops, so their icons sit in line; a column, their middles.
    const targets = String(v["ids"]).trim().split(/\s+/)
    const rule: Layout.Rule = v["way"] === "row"
      ? { _tag: "Align", targets, axis: "y", at: "start" }
      : { _tag: "Align", targets, axis: "x" }
    return { ...m, layout: { ...m.layout, rules: [...(m.layout?.rules ?? []), rule] } }
  }
}

const edge: P = {
  pattern: "{s:Rest}",
  slots: {},
  read: (m, v) => {
    const r = EDGE.exec(String(v["s"]).trim()) ?? R.fail(`an edge, found "${String(v["s"]).trim().slice(0, 32)}"`)
    const [, from = "", fg, fs = "L", into, raw, out, ts = "R", to = "", tg] = r
    const e: Edge = { from, fromSide: SIDES[fs] ?? "left", to, toSide: SIDES[ts] ?? "right" }
    if (raw !== undefined && titleOf(raw) !== "") e.label = titleOf(raw)
    if (into !== undefined || out !== undefined) {
      e.arrow = into === undefined
        ? "to"
        : out === undefined
        ? "from"
        : "both"
    }
    if (fg !== undefined) e.fromGroup = true
    if (tg !== undefined) e.toGroup = true
    return { ...m, edges: [...m.edges, e] }
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------------------------------------------

const NAME = /*#__PURE__*/ new RegExp(`^${ID}$`)
/** The ids of an `Align` rule an `align` line holds (a row's tops, a column's middles): two or more names; else none. */
const alignIds = (r: Layout.Rule): ReadonlyArray<string> | undefined =>
  r._tag === "Align" && (r.axis === "y" ? r.at === "start" : (r.at ?? "center") === "center") &&
    Array.isArray(r.targets) && r.targets.length > 1 &&
    r.targets.every((t: string) => NAME.test(t)) ?
    r.targets :
    undefined
const titled = (label: string | undefined) =>
  label === undefined ? "" : /[[\]"]|^\s|\s$/.test(label) && !label.includes("\"") ? `["${label}"]` : `[${label}]`

const rows = (m: Model): Array<Row> => {
  const say = (s: string): Row => ({ pattern: edge, values: { s } })
  const lines: Array<Row> = []
  if (m.description !== undefined && !m.description.includes("\n")) lines.push(say(`accDescr: ${m.description}`))
  const icon = (p: { readonly icon?: string | undefined }) => (p.icon === undefined ? "" : `(${p.icon})`)
  const inside = (g: string | undefined) => (g === undefined ? "" : ` in ${g}`)
  for (const g of m.groups ?? []) {
    lines.push({ pattern: group, values: { rest: `${g.id}${icon(g)}${titled(g.label)}${inside(g.parent)}` } })
  }
  for (const s of m.services) {
    const words = s.icon === undefined && s.text !== undefined ? `"${s.text}"` : icon(s)
    lines.push({ pattern: service, values: { rest: `${s.id}${words}${titled(s.label)}${inside(s.group)}` } })
  }
  for (const j of m.junctions ?? []) lines.push({ pattern: junction, values: { rest: `${j.id}${inside(j.group)}` } })
  const edgeRow = (e: Model["edges"][number]): Row => {
    const [into, out] = [
      e.arrow === "from" || e.arrow === "both" ? "<" : "",
      e.arrow === "to" || e.arrow === "both" ? ">" : ""
    ]
    const line = e.label === undefined ? "--" : `-${titled(e.label)}-`
    const [a, b] = [`${e.from}${e.fromGroup ? "{group}" : ""}`, `${e.to}${e.toGroup ? "{group}" : ""}`]
    return say(`${a}:${LETTER[e.fromSide]} ${into}${line}${out} ${LETTER[e.toSide]}:${b}`)
  }
  lines.push(...m.edges.map(edgeRow))
  for (const r of m.layout?.rules ?? []) {
    const ids = alignIds(r)
    if (ids !== undefined && r._tag === "Align") {
      lines.push({ pattern: align, values: { way: r.axis === "y" ? "row" : "column", ids: ids.join(" ") } })
    }
  }
  return [{ pattern: header, values: { kw: "architecture-beta" }, children: lines }]
}

/** The architecture grammar. */
export const grammar: Grammar.Grammar<Model> = /*#__PURE__*/ Grammar.make<Model>({
  keyword: "architecture-beta",
  empty: () => ({ services: [], edges: [] }),
  patterns: [header, title, accTitle, accDescr, group, service, junction, align, edge],
  writeFront: (m) => {
    const rules = (m.layout?.rules ?? []).filter((r) => alignIds(r) === undefined)
    const { rules: _, ...rest } = m.layout ?? {}
    const layout = rules.length === 0 ? rest : { ...rest, rules }
    return {
      ...(m.title === undefined ? {} : { title: m.title }),
      ...(m.description?.includes("\n") === true ? { description: m.description } : {}),
      layout: Object.keys(layout).length === 0 ? undefined : layout,
      look: m.look
    }
  },
  rows
})

export const mermaid = /*#__PURE__*/ Mermaid.make(ArchitectureDiagram, grammar)
