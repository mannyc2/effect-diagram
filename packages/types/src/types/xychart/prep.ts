/**
 * XY chart, what its three layouts share: the author's rules, the rows' order, the value range, the fonts, the title
 * and the legend. Plain.
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import * as Chart from "@effect-diagram/core/kit/Chart"
import * as D from "@effect-diagram/core/kit/Draw"
import * as Problem from "@effect-diagram/doc/Problem"
import type * as Layout from "@effect-diagram/layout/Layout"
import type * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as String from "effect/String"
import type { Row, XyChart } from "./model.ts"

export const honors: ReadonlyArray<Layout.Tag> = ["Order", "Size", "Gap", "Nudge"]
export const layouts: ReadonlyArray<string> = ["columns", "compact", "rows"]

export type Label = { box: Text.Box; x: number; top: number; anchor: "start" | "middle" | "end"; font: Text.Font }
export type Piece = { text: string; box: Text.Box; font: Text.Font; series: number }

export const LARGEST = 1e300

/**
 * A range Scale can step through: wider than the numbers' precision (ticks step from one end to the other, and
 * 10¹⁷ + 1 is 10¹⁷), low below high. Ends given high first are turned round; a range of one value is widened to 0.
 */
export const span = (lo: number, hi: number): readonly [number, number] => {
  const bound = { minimum: -LARGEST, maximum: LARGEST }
  const [a, b] = lo <= hi
    ? [Number.clamp(lo, bound), Number.clamp(hi, bound)]
    : [Number.clamp(hi, bound), Number.clamp(lo, bound)]
  const big = Math.max(Math.abs(a), Math.abs(b), 1)
  if (b - a >= big * 1e-9) return [a, b]
  // One value: the axis runs from 0 to it, as a bar does; at 0, from 0 to 1, as an empty chart's does.
  const c = Math.min(a, 0)
  const d = Math.max(b, 0)
  return d - c >= big * 1e-9 ? [c, d] : [c, c + 1]
}

type Metrics = Diagram.DrawAttempt["look"]["metrics"]

const fontsOf = (m: Metrics, vertical: boolean) => {
  const heading = { weight: 600 } as const
  return {
    title: D.fontOf(m, "title"),
    // Vertical categories are dense: the secondary step. Rows and labels down the side: the text step (r11).
    label: D.fontOf(m, vertical ? "caption" : "body"),
    tick: D.fontOf(m, "caption"),
    axis: D.fontOf(m, "caption", heading),
    value: D.fontOf(m, vertical ? "caption" : "body", heading),
    other: D.fontOf(m, vertical ? "caption" : "body", { weight: 400 })
  }
}

/** The author's width, held to the room and to 320 px at least; a width not kept is said. With the room's margin. */
const chartWidth = (
  model: XyChart,
  context: Diagram.DrawAttempt,
  problems: Array<Problem.Problem>
): readonly [W: number, margin: number] => {
  const m = context.look.metrics
  const room = Chart.room(context, "xychart", model.width ?? m.readingWidth)
  const W = Number.clamp(model.width ?? Infinity, { minimum: 80 * m.space.grid, maximum: room.width })
  const margin = room.margin
  if (model.width !== undefined && Math.abs(model.width - W) > 0.5) {
    const why = model.width > W ? "to fit its room" : "the narrowest an XY chart is drawn"
    const message = `the chart asks for ${model.width} px; drawn ${Math.round(W)} px wide, ${why}`
    problems.push(Problem.make("xychart/resized", "/width", message, { severity: "info" }))
  }
  return [W, margin]
}

/** A row's values the chart draws, gaps left out: one for each series; the rest are drawn nowhere (`xychart/values`). */
export const drawnOf = (model: XyChart, row: Row | undefined): ReadonlyArray<number> =>
  Array.filter(Array.take(row?.values ?? [], model.series.length), (v): v is number => v !== null)

/** The rows as written, then reordered by each `Order` rule: by first value, by label, or the rule's rows first. */
const orderOf = (model: XyChart, rules: Chart.Rules, label: (i: number) => string): Array<number> => {
  let order = Array.map(model.rows, (_, i) => i)
  for (const r of rules.of("Order")) {
    const picked = rules.targets(r.targets)
    const rank = (i: number) => picked.indexOf(`rows/${label(i)}`) >>> 0
    const first = (i: number) => drawnOf(model, model.rows[i])[0] ?? -Infinity
    order = r.by === "value"
      ? Array.sortWith(order, first, Order.flip(Number.Order))
      : r.by === "label"
      ? Array.sortWith(order, label, String.localeCompare)
      : Array.sortWith(order, rank, Number.Order)
  }
  return order
}

/**
 * Size rules: the plot's (the first that names it: width, height, aspect, minWidth), or rows' bar thickness by row; a
 * bar's length is its value, so a rule sizing that is unmet.
 */
const sizesOf = (model: XyChart, rules: Chart.Rules, vertical: boolean, g: number) => {
  const plot = Array.findFirst(rules.of("Size"), (r) => rules.targets(r.targets).includes("plot"))
  const thickness = new Map<number, number>()
  for (const r of rules.of("Size")) {
    if (Option.exists(plot, (p) => p === r)) continue
    const keys = Array.filter(rules.targets(r.targets), (k) => String.startsWith(k, "rows/"))
    if (keys.length === 0) rules.unmet(r, "it names no row and is not the plot")
    if ((vertical ? r.height : r.width) !== undefined) {
      rules.unmet(r, `a bar's ${vertical ? "height" : "width"} is its value`)
    }
    const along = vertical ? r.width : r.height
    if (along === undefined) continue
    for (const k of keys) {
      const at = Array.findFirstIndex(model.rows, (row) => `rows/${row.label}` === k)
      const held = rules.hold(r, along, [1, 50 * g])
      if (Option.isSome(at)) thickness.set(at.value, held)
    }
  }
  return [Option.getOrUndefined(plot), thickness] as const
}

/**
 * Gap rules between two rows: extra room before the later, along the category axis. A gap between the title, the
 * legend and the plot is read where those are placed; any other is unmet.
 */
const extraOf = (
  rules: Chart.Rules,
  order: ReadonlyArray<number>,
  label: (i: number) => string,
  vertical: boolean,
  g: number
): Array<number> => {
  const extra = new globalThis.Array<number>(order.length).fill(0)
  const indexIn = (key: string) => Array.findFirstIndex(order, (i) => label(i) === key || `rows/${label(i)}` === key)
  const blocks = ["title", "legend", "plot"]
  for (const r of rules.of("Gap")) {
    const between = Option.all([indexIn(r.from), indexIn(r.to)])
    if (Option.isSome(between) && r.axis === (vertical ? "x" : "y")) {
      const later = Number.ReducerMax.combineAll(between.value)
      extra[later] = Math.max(extra[later] ?? 0, rules.hold(r, r.min, [0, 100 * g]))
    } else if (!(blocks.includes(r.from) && blocks.includes(r.to))) {
      const along = vertical ? "x" : "y"
      rules.unmet(r, `gaps run between two rows along the category axis (${along}), or between title, legend and plot`)
    }
  }
  return extra
}

/**
 * The value axis's range a chart draws, before it is rounded: every value drawn held, an author's range widened to hold
 * them, a bar chart's reaching 0. What sibling charts share (`resolve`).
 */
export const valueRange = (model: XyChart): readonly [number, number] => {
  const { hi, lo } = rangeOf(model, Array.some(model.series, (s) => s.kind === "bar"), [])
  return [lo, hi]
}

/** An axis's `min` and `max`, low first. */
const turned = (axis: XyChart["y"]): readonly [number | undefined, number | undefined] =>
  axis?.min !== undefined && axis.max !== undefined && axis.min > axis.max
    ? [axis.max, axis.min]
    : [axis?.min, axis?.max]

/**
 * The value axis's range: it holds every value drawn, an author's range that does not is widened, and values past
 * ±10³⁰⁰ are drawn at ±10³⁰⁰ so every scale stays finite; each said. With the values it was widened for.
 */
const rangeOf = (model: XyChart, bars: boolean, problems: Array<Problem.Problem>) => {
  const all = Array.flatMap(model.rows, (row) => drawnOf(model, row))
  if (Array.some(all, (v) => Math.abs(v) > LARGEST)) {
    problems.push(Problem.make("xychart/range", "/rows", "values past ±10³⁰⁰ are drawn at ±10³⁰⁰"))
    for (const [i, v] of all.entries()) all[i] = Number.clamp(v, { minimum: -LARGEST, maximum: LARGEST })
  }
  // An author's range written high first is read turned round, as `xychart/axis`'s fix writes it.
  const [min, max] = turned(model.y)
  let lo = min ?? (all.length === 0 ? 0 : Number.ReducerMin.combineAll(all))
  let hi = max ?? (all.length === 0 ? 1 : Number.ReducerMax.combineAll(all))
  if (bars && min === undefined) lo = Math.min(lo, 0)
  if (bars && max === undefined) hi = Math.max(hi, 0)
  const outside = Array.flatMap(
    model.rows,
    (row) =>
      Array.map(
        Array.filter(drawnOf(model, row), (v) => !Number.between(v, { minimum: lo, maximum: hi })),
        (v) => `${row.label} ${v}`
      )
  )
  if (outside.length > 0) {
    const message = `the value axis (${lo} to ${hi}) is widened to hold ${Array.join(outside, ", ")}`
    problems.push(Problem.make("xychart/range", "/y", message, { related: outside }))
    lo = Math.min(lo, Number.ReducerMin.combineAll(all))
    hi = Math.max(hi, Number.ReducerMax.combineAll(all))
  }
  ;[lo, hi] = span(lo, hi)
  return { lo, hi, outside }
}

/** The title, then the legend under it when a series has a title and the legend is on; the top below them. */
const headOf = (
  model: XyChart,
  measure: Text.Measure,
  font: Text.Font,
  [margin, inner, g]: readonly [number, number, number],
  gapRule: (from: string, to: string) => number | undefined
) => {
  let top = margin
  const titleBox = model.title === undefined || model.title === ""
    ? undefined
    : measure({ text: model.title, font, maxWidth: inner })
  const title: Label | undefined = titleBox === undefined
    ? undefined
    : { box: titleBox, x: margin, top, anchor: "start", font }
  if (titleBox !== undefined) top += titleBox.height + (gapRule("title", "legend") ?? gapRule("title", "plot") ?? 4 * g)
  const titled = Array.flatMap(model.series, (s) => (s.title === undefined || s.title === "" ? [] : [s.title]))
  const legend = model.legend !== false && titled.length > 0 ? { x: margin, top, maxWidth: inner } : undefined
  return { top, title, titled, legend }
}

export type Prep = ReturnType<typeof prepare>

/** Rules, order, the value range, fonts, the title and the legend: what every layout shares. */
export const prepare = (model: XyChart, context: Diagram.DrawAttempt) => {
  const { settings, measure } = context
  const m = context.look.metrics
  const widest = new Map<string, number>()
  const g = m.space.grid
  const parts: Array<Chart.Named> = [
    ...Array.map(model.rows, (row) => ({ collection: "rows", key: row.label, element: row })),
    ...Array.map(model.series, (s, i) => ({ collection: "series", key: s.id ?? `#${i}`, element: s }))
  ]
  const rules = Chart.rules(settings, parts, "xychart", honors, layouts)
  const name: "columns" | "compact" | "rows" = settings.engine === "rows"
    ? "rows"
    : settings.engine === "compact"
    ? "compact"
    : "columns"
  const vertical = name === "columns" && model.orientation !== "horizontal"
  const fonts = fontsOf(m, vertical)
  const problems: Array<Problem.Problem> = []
  const [W, margin] = chartWidth(model, context, problems)
  const label = (i: number) => model.rows[i]?.label ?? ""
  const order = orderOf(model, rules, label)
  const n = order.length
  const barSeries = Array.flatMap(model.series, (s, i) => (s.kind === "bar" ? [i] : []))
  const lineSeries = Array.flatMap(model.series, (s, i) => (s.kind === "line" ? [i] : []))
  // Values past ±10³⁰⁰ are drawn at ±10³⁰⁰ (said in the range), so every scale stays finite.
  const valueOf = (row: number, s: number) => {
    const v = model.rows[row]?.values[s] ?? null
    return v === null ? null : Number.clamp(v, { minimum: -LARGEST, maximum: LARGEST })
  }
  const gapRule = (from: string, to: string) =>
    Option.match(Array.findFirst(rules.of("Gap"), (r) => r.from === from && r.to === to), {
      onNone: () => undefined,
      onSome: (r) => rules.hold(r, r.min, [0, 100 * g])
    })
  const [plotSize, thickness] = sizesOf(model, rules, vertical, g)
  const extra = extraOf(rules, order, label, vertical, g)
  const { lo, hi, outside } = rangeOf(model, barSeries.length > 0, problems)
  const inner = W - 2 * margin
  const { top, title, titled, legend } = headOf(model, measure, fonts.title, [margin, inner, g], gapRule)
  const fmt = (v: number) => Chart.formatNumber(v)
  // A tick that is a whole number under 10,000 has no separator: a year reads 1960, not 1,960.
  const tick = (
    v: number
  ) => (globalThis.Number.isInteger(v) && Math.abs(v) < 10_000 ? globalThis.String(v + 0) : fmt(v))
  /** A row's values as written beside it: the first series' set heavier, the others after a slash. */
  const direct = (row: number): ReadonlyArray<Piece> =>
    Array.map(Array.filter([...barSeries, ...lineSeries], (s) => valueOf(row, s) !== null), (s, k) => {
      const text = (k === 0 ? "" : "/ ") + fmt(valueOf(row, s) ?? 0)
      const font = k === 0 ? fonts.value : fonts.other
      return { text, box: measure({ text, font }), font, series: s }
    })
  // dprint-ignore
  return {
    model, m, g, measure, rules, name, vertical, fonts, W, margin, inner, problems, order, n, barSeries, lineSeries,
    valueOf, gapRule, plotSize, thickness, extra, lo, hi, fmt, tick, direct, top, title,
    // Bars start at 0, which a bar chart's axis holds; a line chart's axis line lies at 0 or the plot's low edge.
    base: ([lo, hi]: ReadonlyArray<number | string>) => (Number.between(0, { minimum: globalThis.Number(lo), maximum: globalThis.Number(hi) }) ? 0 : globalThis.Number(lo)),
    // Round ends, unless the author's range holds every value, or rounding would pass the largest number.
    nice: !(model.y?.min !== undefined && model.y.max !== undefined && outside.length === 0) &&
      Math.max(Math.abs(lo), Math.abs(hi)) < LARGEST / 10,
    numericX: model.x?.min !== undefined && model.x.max !== undefined, legend,
    legendH: legend === undefined ? 0 : Chart.legendFlow(titled, legend, m, measure).height,
    valueTitle: model.y?.title === undefined ? undefined : measure({ text: model.y.title, font: fonts.axis, maxWidth: inner / 2 }),
    categoryTitle: model.x?.title === undefined ? undefined : measure({ text: model.x.title, font: fonts.axis, maxWidth: inner }),
    widthOf: (p: ReadonlyArray<Piece>) => Array.reduce(p, 0, (w, x, k) => w + x.box.width + (k === 0 ? 0 : g)),
    tickW: (l: string) => measure({ text: l, font: fonts.tick }).width,
    lines: (text: string, maxWidth: number) => {
      if (!widest.has(text)) widest.set(text, Chart.widest(measure, fonts.label, text))
      return measure({ text, font: fonts.label, maxWidth: Math.max(maxWidth, widest.get(text) ?? 0) })
    }
  }
}
