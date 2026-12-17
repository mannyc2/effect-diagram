/**
 * Radar, part 4 of 4: the Mermaid grammar and codec. `radar-beta`, `title`, `accTitle`, `accDescr`, `axis`, `curve`
 * (positional or keyed by axis id), options (`showLegend`, `ticks`, `min`, `max`, `graticule`), and `config.radar`.
 *
 * @since 1.0.0
 */
import * as R from "@effect-diagram/core/kit/Mermaid"
import * as M from "@effect-diagram/core/kit/Model"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Grammar from "@effect-diagram/grammar/Grammar"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as String from "effect/String"
import { Radar as RadarType } from "./index.ts"
import type { Radar } from "./model.ts"

type Entry = readonly [axis: string | undefined, value: number]
const init = () => ({
  ...R.titled(),
  legend: R.opt<boolean>(),
  ticks: R.opt<number>(),
  min: R.opt<number>(),
  max: R.opt<number>(),
  graticule: R.opt<Radar["graticule"]>(),
  axes: R.arr<Radar["axes"][number]>(),
  curves: R.arr<Radar["curves"][number]>(),
  byAxis: new Map<number, { readonly entries: ReadonlyArray<Entry>; readonly span: Problem.Span }>()
})
type State = ReturnType<typeof init>
type Cx = Grammar.Context<State>

const ID = /^\w(?:[-\w]*\w)?$/
const ITEM = /^(\w(?:[-\w]*\w)?)\s*(?:\[\s*"((?:[^"\\]|\\.)*)"\s*\])?\s*(?:\{([^}]*)\})?\s*(?:,\s*|$)/
const NUM = "[+-]?(?:\\d+(?:\\.\\d+)?|\\.\\d+)"
const NUMBER = /*#__PURE__*/ new RegExp(`^${NUM}$`)
const ENTRY = /*#__PURE__*/ new RegExp(`^(?:(\\w(?:[-\\w]*\\w)?)(?:\\s*:\\s*|\\s+))?(${NUM})$`)
const OPTIONS = ["showLegend", "ticks", "min", "max", "graticule"]

const items = (rest: string, what: string, cx: Cx) => {
  const out: Array<{ readonly id: string; readonly label?: string; readonly inside: string | undefined }> = []
  for (let s = String.trim(rest); s !== "";) {
    const m = ITEM.exec(s)
    if (m === null) {
      cx.fail(`not ${what}: ${String.slice(s, 0, 40)}`)
      return undefined
    }
    const id = m[1] ?? ""
    const label = m[2] === undefined ? id : R.unescape(m[2])
    out.push({ id, ...(label === id ? {} : { label }), inside: m[3] })
    s = String.slice(s, m[0].length)
  }
  return out
}

const number = (v: number, report: Grammar.Report) => {
  if (v < 0) R.unsupported(report, `Mermaid's radar reads no ${v}`)
  return R.written(v)
}
const named = (item: { readonly id: string; readonly label?: string | undefined }, report: Grammar.Report) => {
  if (!ID.test(item.id)) R.unsupported(report, `Mermaid's radar reads no id ${item.id}`)
  return `${item.id}${item.label === undefined ? "" : `[${R.chartQuote(item.label)}]`}`
}

const header: Grammar.Pattern<State> = {
  pattern: "radar-beta{rest:Rest}",
  read: (_, v, cx) => {
    if (!/^:?\s*$/.test(globalThis.String(v["rest"] ?? ""))) {
      cx.fail(`the header does not read: radar-beta${Grammar.text(v, "rest")}`)
    }
  }
}

const axis = /*#__PURE__*/ R.rest<State>("axis", (s, raw, cx) => {
  const list = items(raw, "an axis", cx)
  if (list === undefined) return
  for (const { inside, ...a } of list) {
    if (inside !== undefined) return cx.fail(`the axis ${a.id} takes no values`)
    cx.track("axes", s.axes.push(a) - 1)
  }
})

const curve = /*#__PURE__*/ R.rest<State>("curve", (s, raw, cx) => {
  const list = items(raw, "a curve", cx)
  if (list === undefined) return
  for (const { inside, ...c } of list) {
    if (inside === undefined) return cx.fail(`the curve ${c.id} has no values in braces`)
    const entries: Array<Entry> = []
    for (const e of Array.filter(Array.map(String.split(inside, ","), (x) => String.trim(x)), (x) => x !== "")) {
      const x = ENTRY.exec(e)
      if (x === null) return cx.fail(`not a value: ${String.slice(e, 0, 40)}`)
      entries.push([x[1], globalThis.Number(x[2])])
    }
    if (Array.some(entries, ([a]) => a === undefined) && Array.some(entries, ([a]) => a !== undefined)) {
      return cx.fail(`the curve ${c.id} gives some values by axis and some in order`)
    }
    const idx = s.curves.length
    if (entries[0]?.[0] === undefined) s.curves.push({ ...c, values: Array.map(entries, ([, n]) => n) })
    else {
      s.byAxis.set(idx, { entries, span: cx.span })
      s.curves.push({ ...c, values: [] })
    }
    cx.track("curves", idx)
  }
})

const option: Grammar.Pattern<State> = {
  pattern: "{kind:Word}{rest:Rest}",
  slots: { kind: { _tag: "Word", of: OPTIONS } },
  read: (s, v, cx) => {
    for (const o of String.split(`${Grammar.text(v, "kind")} ${Grammar.text(v, "rest")}`, ",")) {
      const [, k = "", x = ""] = /^\s*(\w+)\s+(\S+)\s*$/.exec(o) ?? []
      if (k === "showLegend" && (x === "true" || x === "false")) s.legend = x === "true"
      else if (k === "graticule" && (x === "circle" || x === "polygon")) s.graticule = x
      else if (!OPTIONS.includes(k) || !NUMBER.test(x)) return cx.fail(`not an option: ${String.trim(o)}`)
      else if (k === "min") s.min = globalThis.Number(x)
      else if (k === "max") s.max = globalThis.Number(x)
      else {
        const ticks = Number.clamp(Math.ceil(globalThis.Number(x)), { minimum: 0, maximum: 32 })
        if (ticks !== globalThis.Number(x)) R.lossy(cx, `ticks ${x} is ${ticks}`, "/ticks")
        s.ticks = ticks
      }
    }
  }
}

const finish = (s: State, cx: Cx): Radar => {
  const curves = Array.map(s.curves, (c, i) => {
    const p = s.byAxis.get(i)
    if (p === undefined) return c
    const by = new Map<string, number>()
    for (const [a = "", n] of p.entries) if (!by.has(a)) by.set(a, n)
    const missing = Array.map(Array.filter(s.axes, (a) => !by.has(a.id)), (a) => a.id)
    const unknown = Array.filter([...by.keys()], (a) => !Array.some(s.axes, (x) => x.id === a))
    if (missing.length > 0 || s.axes.length === 0) {
      const what = s.axes.length === 0 ? "the chart has no axes" : `none for ${Array.join(missing, ", ")}`
      cx.report(Problem.make("syntax", "", `the curve ${c.id} gives values by axis, ${what}`, { span: p.span }))
    }
    if (unknown.length > 0) {
      R.lossy(cx, `the curve ${c.id} gives values for axes the chart has not: ${Array.join(unknown, ", ")}`, "", p.span)
    }
    return { ...c, values: Array.map(s.axes, (a) => by.get(a.id) ?? 0) }
  })
  return {
    ...R.plainFront(s),
    axes: s.axes,
    curves,
    ...(s.legend === undefined ? {} : { legend: s.legend }),
    ...(s.ticks === undefined ? {} : { ticks: s.ticks }),
    ...(s.min === undefined ? {} : { min: s.min }),
    ...(s.max === undefined ? {} : { max: s.max }),
    ...(s.graticule === undefined ? {} : { graticule: s.graticule })
  }
}

/** The radar grammar. */
export const grammar: Grammar.Grammar<Radar> = /*#__PURE__*/ Grammar.make<Radar, State>({
  keyword: "radar-beta",
  init,
  header,
  // dprint-ignore
  patterns: [/*#__PURE__*/ R.title(), /*#__PURE__*/ R.accTitle(true), /*#__PURE__*/ R.accDescr(true), axis, curve, option],
  finish,
  front: {
    section: "radar",
    fields: {
      width: /*#__PURE__*/ R.num("width", /*#__PURE__*/ M.bounds(RadarType, "width")),
      height: /*#__PURE__*/ R.num("height", /*#__PURE__*/ M.bounds(RadarType, "height"))
    },
    write: (m) => R.chartFront(m)
  },
  write: (m, w, report) => {
    w.line("radar-beta")
    R.writeChartMeta(m, w)
    if (m.axes.length > 0) w.line(`axis ${Array.join(Array.map(m.axes, (a) => named(a, report)), ", ")}`)
    for (const c of m.curves) {
      w.line(`curve ${named(c, report)}{${Array.join(Array.map(c.values, (v) => number(v, report)), ", ")}}`)
    }
    if (m.legend !== undefined) w.line(`showLegend ${m.legend}`)
    if (m.ticks !== undefined) w.line(`ticks ${m.ticks}`)
    if (m.min !== undefined) w.line(`min ${number(m.min, report)}`)
    if (m.max !== undefined) w.line(`max ${number(m.max, report)}`)
    if (m.graticule !== undefined) w.line(`graticule ${m.graticule}`)
  }
})

/** `radar-beta` text in and out. */
export const mermaid: Mermaid.Codec<Radar> = /*#__PURE__*/ Mermaid.make(RadarType, grammar)
