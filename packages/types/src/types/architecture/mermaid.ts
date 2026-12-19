/**
 * Architecture diagram, part 4 of 4: the Mermaid grammar and codec (`architecture-beta`).
 *
 * @since 1.0.0
 */
import * as R from "@effect-diagram/core/kit/Mermaid"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import * as Grammar from "@effect-diagram/grammar/Grammar"
import type * as Layout from "@effect-diagram/layout/Layout"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as String from "effect/String"
import * as Struct from "effect/Struct"
import { ArchitectureDiagram } from "./index.ts"
import type { ArchitectureDiagram as Model } from "./model.ts"

const { $is: ruleIs } = /*#__PURE__*/ Data.taggedEnum<Layout.Rule>()
const isAlign = /*#__PURE__*/ ruleIs("Align")

type Edge = R.Mut<Model["edges"][number]>
type Side = Edge["fromSide"]

// dprint-ignore: tables
const SIDES: Readonly<Record<string, Side>> = { L: "left", R: "right", T: "top", B: "bottom" }
const LETTER: Readonly<Record<Side, string>> = { left: "L", right: "R", top: "T", bottom: "B" }
const ID = "[\\w][-\\w]*"
const TITLE = "\\[(\"[^\"]*\"|'[^']*'|[^[\\]]*)\\]"
const PART = /*#__PURE__*/ new RegExp(
  `^(${ID})\\s*(?:\\(([\\w:-]+)\\)|"([^"]*)")?\\s*(?:${TITLE})?\\s*(?:\\s+in\\s+(${ID}))?\\s*$`
)
const EDGE = /*#__PURE__*/ new RegExp(
  `^(${ID})(\\{group\\})?\\s*:\\s*([LRTB])\\s*(<)?\\s*(?:--|-${TITLE}-)\\s*(>)?\\s*([LRTB])\\s*:\\s*(${ID})(\\{group\\})?$`
)
const NAME = /*#__PURE__*/ new RegExp(`^${ID}$`)

const titleOf = (raw: string): string => {
  const t = String.trim(raw)
  return /^(".*"|'.*')$/.test(t) ? String.trim(String.slice(t, 1, -1)) : t
}

const declared = (word: "group" | "service" | "junction") =>
  R.rest<Model>(word, (m, raw, cx) => {
    const hit = PART.exec(String.trim(raw))
    if (hit === null) return R.expected(cx, `a ${word}`)
    const [, id = "", icon, text, lbl, inside] = hit
    const label = lbl === undefined ? {} : { label: titleOf(lbl) }
    const at = inside === undefined ? {} : word === "group" ? { parent: inside } : { group: inside }
    if (word === "group") return { ...m, groups: [...(m.groups ?? []), { id, ...label, ...(icon && { icon }), ...at }] }
    if (word === "junction") return { ...m, junctions: [...(m.junctions ?? []), { id, ...at }] }
    return {
      ...m,
      services: [...m.services, { id, ...label, ...(icon && { icon }), ...(text !== undefined && { text }), ...at }]
    }
  })

const align: Grammar.Pattern<Model> = {
  pattern: "align {way:Word} {ids:Rest}",
  slots: { way: { _tag: "Word", of: ["row", "column"] } },
  read: (m, v) => {
    const targets = String.split(String.trim(globalThis.String(v["ids"])), /\s+/)
    const rule: Layout.Rule = v["way"] === "row"
      ? { _tag: "Align", targets, axis: "y", at: "start" }
      : { _tag: "Align", targets, axis: "x" }
    const layout: Layout.Settings = m.layout ?? {}
    return { ...m, layout: { ...layout, rules: [...(layout.rules ?? []), rule] } }
  }
}

const edge = /*#__PURE__*/ R.stmt<Model>((m, raw, cx) => {
  const t = String.trim(raw)
  const r = EDGE.exec(t)
  if (r === null) return R.expected(cx, `an edge, found "${String.slice(t, 0, 32)}"`)
  const [, from = "", fg, fs = "L", into, lbl, out, ts = "R", to = "", tg] = r
  const e: Edge = { from, fromSide: SIDES[fs] ?? "left", to, toSide: SIDES[ts] ?? "right" }
  if (lbl !== undefined && titleOf(lbl) !== "") e.label = titleOf(lbl)
  if (into !== undefined || out !== undefined) e.arrow = into === undefined ? "to" : out === undefined ? "from" : "both"
  if (fg !== undefined) e.fromGroup = true
  if (tg !== undefined) e.toGroup = true
  return { ...m, edges: [...m.edges, e] }
})

const alignIds = (r: Layout.Rule): ReadonlyArray<string> | undefined =>
  isAlign(r) && (r.axis === "y" ? r.at === "start" : (r.at ?? "center") === "center") &&
    Array.isArray<Layout.Targets>(r.targets) && r.targets.length > 1 && Array.every(r.targets, (t) => NAME.test(t))
    ? r.targets
    : undefined

const titled = (label: string | undefined) =>
  label === undefined
    ? ""
    : /[[\]"]|^\s|\s$/.test(label) && !String.includes(label, "\"")
    ? `["${label}"]`
    : `[${label}]`

/** The architecture grammar. */
export const grammar: Grammar.Grammar<Model> = /*#__PURE__*/ Grammar.make<Model>({
  keyword: "architecture-beta",
  empty: () => ({ services: [], edges: [] }),
  header: /*#__PURE__*/ R.header("architecture-beta"),
  patterns: [
    /*#__PURE__*/ R.title((t) => String.trim(t)),
    /*#__PURE__*/ R.accTitle(),
    /*#__PURE__*/ R.accDescr(),
    /*#__PURE__*/ declared("group"),
    /*#__PURE__*/ declared("service"),
    /*#__PURE__*/ declared("junction"),
    align,
    edge
  ],
  writeFront: (m) => {
    const rules = Array.filter(m.layout?.rules ?? [], (r) => alignIds(r) === undefined)
    const { rules: _, ...rest } = m.layout ?? {}
    const layout = rules.length === 0 ? rest : { ...rest, rules }
    return {
      ...(m.title === undefined ? {} : { title: m.title }),
      ...(m.description !== undefined && String.includes(m.description, "\n") ? { description: m.description } : {}),
      layout: Struct.keys(layout).length === 0 ? undefined : layout,
      look: m.look
    }
  },
  write: (m, w) =>
    w.block("architecture-beta", () => {
      R.writeDescr(m, w)
      const icon = (p: { readonly icon?: string | undefined }) => (p.icon === undefined ? "" : `(${p.icon})`)
      const inside = (g: string | undefined) => (g === undefined ? "" : ` in ${g}`)
      for (const g of m.groups ?? []) w.line(`group ${g.id}${icon(g)}${titled(g.label)}${inside(g.parent)}`)
      for (const s of m.services) {
        const words = s.icon === undefined && s.text !== undefined ? `"${s.text}"` : icon(s)
        w.line(`service ${s.id}${words}${titled(s.label)}${inside(s.group)}`)
      }
      for (const j of m.junctions ?? []) w.line(`junction ${j.id}${inside(j.group)}`)
      const tag = (id: string, group?: boolean) => `${id}${group ? "{group}" : ""}`
      const edgeLine = (e: Model["edges"][number]) => {
        const arrow = { from: ["<", ""], to: ["", ">"], both: ["<", ">"], none: ["", ""] }[e.arrow ?? "none"]
        const line = e.label === undefined ? "--" : `-${titled(e.label)}-`
        return `${tag(e.from, e.fromGroup)}:${LETTER[e.fromSide]} ${arrow[0]}${line}${arrow[1]} ${LETTER[e.toSide]}:${
          tag(e.to, e.toGroup)
        }`
      }
      for (const e of m.edges) w.line(edgeLine(e))
      for (const r of m.layout?.rules ?? []) {
        const ids = alignIds(r)
        if (ids !== undefined && isAlign(r)) {
          w.line(`align ${r.axis === "y" ? "row" : "column"} ${Array.join(ids, " ")}`)
        }
      }
    })
})

export const mermaid = /*#__PURE__*/ Mermaid.make(ArchitectureDiagram, grammar)
