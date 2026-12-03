/**
 * Radar, part 4 of 4: the Mermaid grammar and codec. `radar-beta` (a colon after it or not), `title`, `accTitle`,
 * `accDescr`, `axis` lines (`id["Label"]`, several to a line), `curve` lines (`id["Label"]{1, 2, 3}`, or values by
 * axis id, `{math: 1, art 2}`, several to a line) and the options `showLegend`, `ticks`, `min`, `max` and
 * `graticule`, several to a line. Front matter's `config.radar` gives the circle's width and height; the rest of
 * Mermaid's radar config and theme (curve tension, axis scale, colours) is reported `lossy`: looks set those.
 * Mermaid's radar reads no negative number and ids of word characters only: a model that has them is written with
 * an `unsupported` error.
 *
 * @since 1.0.0
 */
import * as Grammar from "../../Grammar.ts"
import * as Text from "../../internal/chartText.ts"
import * as Mermaid from "../../Mermaid.ts"
import type * as Problem from "../../Problem.ts"
import { Radar as RadarType } from "./index.ts"
import type { Radar } from "./model.ts"

type P = Grammar.Pattern<Radar>
type Entry = readonly [axis: string | undefined, value: number]
const ID = /^\w(?:[-\w]*\w)?$/
/** An item of an `axis` or `curve` line: an id, a quoted label in brackets, values in braces; a comma or the end. */
const ITEM = /^(\w(?:[-\w]*\w)?)\s*(?:\[\s*"((?:[^"\\]|\\.)*)"\s*\])?\s*(?:\{([^}]*)\})?\s*(?:,\s*|$)/
const NUM = "[+-]?(?:\\d+(?:\\.\\d+)?|\\.\\d+)"
const NUMBER = /*#__PURE__*/ new RegExp(`^${NUM}$`)
/** A value in braces: a number, or an axis id, then a colon or a space, then a number. */
const ENTRY = /*#__PURE__*/ new RegExp(`^(?:(\\w(?:[-\\w]*\\w)?)(?:\\s*:\\s*|\\s+))?(${NUM})$`)
const OPTIONS = ["showLegend", "ticks", "min", "max", "graticule"]

/** Curves whose values are given by axis id, by their place, with their line: `finish` puts them in axis order. */
const BY_AXIS = /*#__PURE__*/ new WeakMap<object, Map<number, { entries: ReadonlyArray<Entry>; span: Problem.Span }>>()

const items = (rest: string, what: string) => {
  const out: Array<{ readonly id: string; readonly label?: string; readonly inside: string | undefined }> = []
  for (let s = rest.trim(); s !== "";) {
    const m = ITEM.exec(s)
    if (m === null) throw new Error(`not ${what}: ${s.slice(0, 40)}`)
    const [id = "", label = id] = [m[1], m[2]?.replace(/\\(.)/g, "$1")]
    out.push({ id, ...(label === id ? {} : { label }), inside: m[3] })
    s = s.slice(m[0].length)
  }
  return out
}

/** A number as Mermaid's radar reads it, or the `unsupported` error that it cannot. */
const number = (v: number, report: Grammar.Report) => {
  if (v < 0) report({ code: "unsupported", severity: "error", at: "", message: `Mermaid's radar reads no ${v}` })
  return Text.written(v)
}
const named = (item: { readonly id: string; readonly label?: string | undefined }, report: Grammar.Report) => {
  if (!ID.test(item.id)) {
    report({ code: "unsupported", severity: "error", at: "", message: `Mermaid's radar reads no id ${item.id}` })
  }
  return `${item.id}${item.label === undefined ? "" : `[${Text.quote(item.label)}]`}`
}

const header: P = {
  pattern: "radar-beta{rest:Rest}",
  slots: {},
  read: (m, v) => {
    if (!/^:?\s*$/.test(String(v["rest"] ?? ""))) throw new Error(`the header does not read: radar-beta${v["rest"]}`)
    return m
  },
  print: () => [{ rest: "" }]
}

const axis: P = {
  pattern: "axis {rest:Rest}",
  slots: {},
  read: (m, v) => ({
    ...m,
    axes: [
      ...m.axes,
      ...items(String(v["rest"]), "an axis").map(({ inside, ...a }) => {
        if (inside !== undefined) throw new Error(`the axis ${a.id} takes no values`)
        return a
      })
    ]
  }),
  print: (m, report) => (m.axes.length === 0 ? [] : [{ rest: m.axes.map((a) => named(a, report)).join(", ") }])
}

const curve: P = {
  pattern: "curve {rest:Rest}",
  slots: {},
  read: (m, v, cx) => ({
    ...m,
    curves: [
      ...m.curves,
      ...items(String(v["rest"]), "a curve").map(({ inside, ...c }, k) => {
        if (inside === undefined) throw new Error(`the curve ${c.id} has no values in braces`)
        const entries = inside.split(",").map((e) => e.trim()).filter((e) => e !== "").map((e): Entry => {
          const x = ENTRY.exec(e)
          if (x === null) throw new Error(`not a value: ${e.slice(0, 40)}`)
          return [x[1], Number(x[2])]
        })
        if (entries.some(([a]) => a === undefined) && entries.some(([a]) => a !== undefined)) {
          throw new Error(`the curve ${c.id} gives some values by axis and some in order`)
        }
        if (entries[0]?.[0] === undefined) return { ...c, values: entries.map(([, n]) => n) }
        const by = BY_AXIS.get(cx.state) ?? new Map()
        BY_AXIS.set(cx.state, by.set(m.curves.length + k, { entries, span: cx.span }))
        return { ...c, values: [] }
      })
    ]
  }),
  print: (m, report) =>
    m.curves.map((c) => ({ rest: `${named(c, report)}{${c.values.map((v) => number(v, report)).join(", ")}}` }))
}

const option: P = {
  pattern: "{kind:Word}{rest:Rest}",
  slots: { kind: { _tag: "Word", of: OPTIONS } },
  read: (model, v, cx) =>
    `${v["kind"]} ${v["rest"]}`.split(",").reduce((m: Radar, o) => {
      const [, k = "", x = ""] = /^\s*(\w+)\s+(\S+)\s*$/.exec(o) ?? []
      if (k === "showLegend" && (x === "true" || x === "false")) return { ...m, legend: x === "true" }
      if (k === "graticule" && (x === "circle" || x === "polygon")) return { ...m, graticule: x }
      if (!OPTIONS.includes(k) || !NUMBER.test(x)) {
        throw new Error(`not an option: ${o.trim()}`)
      }
      if (k === "min" || k === "max") return k === "min" ? { ...m, min: Number(x) } : { ...m, max: Number(x) }
      // Mermaid draws a ring for each whole step it starts, so 2.5 is three rings.
      const ticks = Math.min(32, Math.max(0, Math.ceil(Number(x))))
      if (ticks !== Number(x)) {
        cx.report({ code: "lossy", severity: "info", at: "/ticks", message: `ticks ${x} is ${ticks}` })
      }
      return { ...m, ticks }
    }, model),
  print: (m, report) => [
    ...(m.legend === undefined ? [] : [{ kind: "showLegend", rest: ` ${m.legend}` }]),
    ...(m.ticks === undefined ? [] : [{ kind: "ticks", rest: ` ${m.ticks}` }]),
    ...(m.min === undefined ? [] : [{ kind: "min", rest: ` ${number(m.min, report)}` }]),
    ...(m.max === undefined ? [] : [{ kind: "max", rest: ` ${number(m.max, report)}` }]),
    ...(m.graticule === undefined ? [] : [{ kind: "graticule", rest: ` ${m.graticule}` }])
  ]
}

/** Values given by axis id, in the axes' order: an axis without one is an error, as in Mermaid. */
const finish = (model: Radar, cx: Grammar.Context<Radar>): Radar => {
  const pending = BY_AXIS.get(cx.state)
  if (pending === undefined) return model
  const curves = model.curves.map((c, i) => {
    const p = pending.get(i)
    if (p === undefined) return c
    const by = new Map<string, number>()
    for (const [a = "", n] of p.entries) if (!by.has(a)) by.set(a, n)
    const [missing, unknown] = [
      model.axes.filter((a) => !by.has(a.id)).map((a) => a.id),
      [...by.keys()].filter((a) => !model.axes.some((x) => x.id === a))
    ]
    if (missing.length > 0 || model.axes.length === 0) {
      const what = model.axes.length === 0 ? "the chart has no axes" : `none for ${missing.join(", ")}`
      cx.report({
        code: "syntax",
        severity: "error",
        at: "",
        message: `the curve ${c.id} gives values by axis, ${what}`,
        span: p.span
      })
    }
    if (unknown.length > 0) {
      const message = `the curve ${c.id} gives values for axes the chart has not: ${unknown.join(", ")}`
      cx.report({ code: "lossy", severity: "warning", at: "", message, span: p.span })
    }
    return { ...c, values: model.axes.map((a) => by.get(a.id) ?? 0) }
  })
  return { ...model, curves }
}

/** The radar grammar. */
export const grammar: Grammar.Grammar<Radar> = /*#__PURE__*/ Grammar.make<Radar>({
  keyword: "radar-beta",
  empty: () => ({ axes: [], curves: [] }),
  // dprint-ignore
  patterns: [header, /*#__PURE__*/ Text.title(), /*#__PURE__*/ Text.accTitle(), /*#__PURE__*/ Text.accDescr(), axis, curve, option],
  finish,
  readFront: (m, path, value) =>
    (path === "config.radar.width" || path === "config.radar.height") && typeof value === "number" && value >= 1
      ? path.endsWith("width") ? { ...m, width: value } : { ...m, height: value }
      : undefined,
  writeFront: (m) => Text.front(m, "radar", { width: m.width, height: m.height })
})

/** `radar-beta` text in and out. */
export const mermaid: Mermaid.Codec<Radar> = /*#__PURE__*/ Mermaid.make(RadarType, grammar)
