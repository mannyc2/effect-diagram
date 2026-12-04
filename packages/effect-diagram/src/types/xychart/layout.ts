/**
 * XY chart, the layout. Three, named by the forms in `settings.engine`, widest first:
 *
 * - `columns`: the chart as written. Vertical: bars up, categories across, each category label wrapped to its band
 *   on at most two lines, never inside a word. Horizontal: categories down a label column (a third of the room at
 *   most, two lines), bars across, line series as ticks, values at the bar's end ("47.1 / 47.8").
 * - `compact`: one line per category, label and value on it with the bar between (L-tall-rails): the horizontal
 *   layout with each label on one line.
 * - `rows`, the rail: a label row (name left, values right) above each bar, on a shared value axis (r11).
 *
 * A layout that cannot hold every label returns the width it needs, so fitting moves to the next form; nothing is
 * thinned or dropped. Sizes come from the look and from `Size` and `Gap` rules; `Order` reorders rows. Plain.
 */
import type * as Diagram from "../../Diagram.ts"
import * as Chart from "../../internal/chart.ts"
import type * as Layout from "../../Layout.ts"
import type * as Problem from "../../Problem.ts"
import * as Scale from "../../Scale.ts"
import type * as Text from "../../Text.ts"
import type { XyChart } from "./model.ts"

export const honors: ReadonlyArray<Layout.Tag> = ["Order", "Size", "Gap", "Nudge"]
export const layouts: ReadonlyArray<string> = ["columns", "compact", "rows"]

export interface Label {
  readonly box: Text.Box
  readonly x: number
  readonly top: number
  readonly anchor: "start" | "middle" | "end"
  readonly font: Text.Font
}
export interface Tick extends Label {
  /** The grid line through the tick: x0, y0, x1, y1. */
  readonly line: readonly [number, number, number, number]
}
export interface Box {
  readonly row: number
  readonly series: number
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}
interface Piece {
  readonly text: string
  readonly box: Text.Box
  readonly font: Text.Font
  readonly series: number
}
export interface Value {
  readonly row: number
  /** The first series' value (set at 600), then the others' after a slash. */
  readonly pieces: ReadonlyArray<Piece>
  readonly x: number
  readonly top: number
  readonly anchor: "start" | "middle" | "end"
  readonly halo: boolean
}
export interface Note extends Label {
  readonly row: number
  readonly series: number
}
/** A category label (`row` -1 for a numeric axis's tick), on a canvas halo where grid lines cross it. */
export interface Category extends Label {
  readonly row: number
  readonly halo?: boolean | undefined
}

interface Lists {
  readonly ticks: Array<Tick>
  readonly categories: Array<Category>
  readonly bars: Array<Box>
  /** Line series through their points (vertical columns); `null` breaks the line at a gap. */
  readonly lines: Array<{ readonly series: number; readonly points: ReadonlyArray<readonly [number, number] | null> }>
  readonly dots: Array<Box>
  /** Line series as ticks (across). */
  readonly ticksOf: Array<Box>
  readonly values: Array<Value>
  readonly notes: Array<Note>
  /** Point labels with no room by their point, listed under the chart. */
  readonly footnotes: Array<Note>
}
interface Frame {
  readonly width: number
  readonly height: number
  readonly baseline: readonly [number, number, number, number]
  readonly valueTitle: Label | undefined
  readonly categoryTitle: Label | undefined
  /** A line's points sit closer than a press target: their dots are bare, each still its row's part and target. */
  readonly bare?: boolean | undefined
}
export type Placed = Lists & Frame & {
  readonly layout: "columns" | "compact" | "rows"
  readonly vertical: boolean
  readonly title: Label | undefined
  readonly legend: { readonly x: number; readonly top: number; readonly maxWidth: number } | undefined
  readonly problems: Array<Problem.Problem>
  readonly rules: ReturnType<typeof Chart.rules>
}

/** The narrowest column that holds a label on at most `lines` lines without breaking a word. */
const columnFor = (measure: Text.Measure, font: Text.Font, text: string, lines: number): number => {
  const full = measure({ text, font }).width
  let lo = Chart.widest(measure, font, text)
  if (lines <= 1 || full <= lo) return full
  let hi = full
  for (let i = 0; i < 12 && hi - lo > 0.5; i++) {
    const mid = (lo + hi) / 2
    if (measure({ text, font, maxWidth: mid }).lines.length <= lines) hi = mid
    else lo = mid
  }
  return hi
}

/**
 * A range Scale can step through: wider than the numbers' precision (ticks step from one end to the other, and
 * 10¹⁷ + 1 is 10¹⁷), low below high.
 */
const span = (lo: number, hi: number): readonly [number, number] => {
  const big = Math.max(Math.abs(lo), Math.abs(hi), 1)
  const [a, b] = [Math.max(-LARGEST, lo), Math.min(LARGEST, hi)]
  return b - a >= big * 1e-9 ? [a, b] : [a, a + big * 1e-9]
}

const LARGEST = 1e300
/** A press target's least size, as the board's (WCAG 2.5.8). */
const PRESS = 24
const lab = (box: Text.Box, x: number, top: number, anchor: Label["anchor"], font: Text.Font): Label => ({
  box,
  x,
  top,
  anchor,
  font
})
const rect = (row: number, series: number, x: number, y: number, width: number, height: number): Box => ({
  row,
  series,
  x,
  y,
  width,
  height
})

type Prep = ReturnType<typeof prepare>

/** Rules, order, the value range, fonts, the title and the legend: what every layout shares. */
const prepare = (model: XyChart, context: Diagram.Context) => {
  const [{ settings, measure }, m, widest] = [context, context.look.metrics, new Map<string, number>()]
  const g = m.space.grid
  const parts: Array<Chart.Named> = [
    ...model.rows.map((row) => ({ collection: "rows", key: row.label, element: row })),
    ...model.series.map((s, i) => ({ collection: "series", key: s.id ?? `#${i}`, element: s }))
  ]
  const rules = Chart.rules(settings, parts, "xychart", honors, layouts)
  const name: Placed["layout"] = settings.engine === "rows"
    ? "rows"
    : settings.engine === "compact"
    ? "compact"
    : "columns"
  const vertical = name === "columns" && model.orientation !== "horizontal"
  const heading = { weight: 600 } as const
  const fonts = {
    title: Chart.fontOf(m, "title"),
    // Vertical categories are dense: the secondary step. Rows and labels down the side: the text step (r11).
    label: Chart.fontOf(m, vertical ? "caption" : "body"),
    tick: Chart.fontOf(m, "caption"),
    axis: Chart.fontOf(m, "caption", heading),
    value: Chart.fontOf(m, vertical ? "caption" : "body", heading),
    other: Chart.fontOf(m, vertical ? "caption" : "body", { weight: 400 })
  }
  const room = Chart.room(context, "xychart", model.width ?? m.readingWidth)
  // The author's width, held to the room and to 320 px at least; a width not kept is said.
  const [W, margin] = [Math.min(room.width, Math.max(model.width ?? Infinity, 80 * g)), room.margin]
  const problems: Array<Problem.Problem> = []
  if (model.width !== undefined && Math.abs(model.width - W) > 0.5) {
    const why = model.width > W ? "to fit its room" : "the narrowest an XY chart is drawn"
    const message = `the chart asks for ${model.width} px; drawn ${Math.round(W)} px wide, ${why}`
    problems.push(Chart.problem("xychart/resized", "/width", message, { severity: "info" }))
  }
  const label = (i: number) => model.rows[i]?.label ?? ""
  let order = model.rows.map((_, i) => i)
  for (const r of rules.of("Order")) {
    const picked = rules.targets(r.targets)
    const rank = (i: number) => picked.indexOf(`rows/${label(i)}`) >>> 0
    const first = (i: number) => model.rows[i]?.values.find((v) => v !== null) ?? -Infinity
    order = [...order].sort((a, b) =>
      r.by === "value" ? first(b) - first(a) : r.by === "label" ? label(a).localeCompare(label(b)) : rank(a) - rank(b)
    )
  }
  const n = order.length
  const barSeries = model.series.flatMap((s, i) => (s.kind === "bar" ? [i] : []))
  const lineSeries = model.series.flatMap((s, i) => (s.kind === "line" ? [i] : []))
  // Values past ±10³⁰⁰ are drawn at ±10³⁰⁰ (said below), so every scale stays finite.
  const valueOf = (row: number, s: number) => {
    const v = model.rows[row]?.values[s] ?? null
    return v === null ? null : Math.min(LARGEST, Math.max(-LARGEST, v))
  }
  const gapRule = (from: string, to: string) => {
    const r = rules.of("Gap").find((r) => r.from === from && r.to === to)
    return r === undefined ? undefined : rules.hold(r, r.min, [0, 100 * g])
  }
  // Size rules: the plot (width, height, aspect, minWidth), or rows' bar thickness; a bar's length is its value.
  const plotSize = rules.of("Size").find((r) => rules.targets(r.targets).includes("plot"))
  const thickness = new Map<number, number>()
  for (const r of rules.of("Size")) {
    if (r === plotSize) continue
    const keys = rules.targets(r.targets).filter((k) => k.startsWith("rows/"))
    if (keys.length === 0) rules.unmet(r, "it names no row and is not the plot")
    if ((vertical ? r.height : r.width) !== undefined) {
      rules.unmet(r, `a bar's ${vertical ? "height" : "width"} is its value`)
    }
    const along = vertical ? r.width : r.height
    if (along === undefined) continue
    for (const k of keys) {
      thickness.set(model.rows.findIndex((row) => `rows/${row.label}` === k), rules.hold(r, along, [1, 50 * g]))
    }
  }
  // Gap rules: between two rows (extra room before the later), or between title, legend and plot.
  const extra = new Array<number>(n).fill(0)
  const indexIn = (key: string) => order.findIndex((i) => label(i) === key || `rows/${label(i)}` === key)
  const blocks = ["title", "legend", "plot"]
  for (const r of rules.of("Gap")) {
    const [a, b] = [indexIn(r.from), indexIn(r.to)]
    if (a >= 0 && b >= 0 && r.axis === (vertical ? "x" : "y")) {
      extra[Math.max(a, b)] = Math.max(extra[Math.max(a, b)] ?? 0, rules.hold(r, r.min, [0, 100 * g]))
    } else if (!(blocks.includes(r.from) && blocks.includes(r.to))) {
      const along = vertical ? "x" : "y"
      rules.unmet(r, `gaps run between two rows along the category axis (${along}), or between title, legend and plot`)
    }
  }
  // The value axis holds every value; an author's range that does not is widened and said.
  const all = model.rows.flatMap((row) => row.values.filter((v): v is number => v !== null))
  if (all.some((v) => Math.abs(v) > LARGEST)) {
    problems.push(Chart.problem("xychart/range", "/rows", "values past ±10³⁰⁰ are drawn at ±10³⁰⁰"))
    for (const [i, v] of all.entries()) all[i] = Math.min(LARGEST, Math.max(-LARGEST, v))
  }
  let lo = model.y?.min ?? (all.length === 0 ? 0 : Math.min(...all))
  let hi = model.y?.max ?? (all.length === 0 ? 1 : Math.max(...all))
  if (barSeries.length > 0 && model.y?.min === undefined) lo = Math.min(lo, 0)
  if (barSeries.length > 0 && model.y?.max === undefined) hi = Math.max(hi, 0)
  const outside = model.rows.flatMap((row) =>
    row.values.filter((v): v is number => v !== null && (v < lo || v > hi)).map((v) => `${row.label} ${v}`)
  )
  if (outside.length > 0) {
    const message = `the value axis (${lo} to ${hi}) is widened to hold ${outside.join(", ")}`
    problems.push(Chart.problem("xychart/range", "/y", message, { related: outside }))
    ;[lo, hi] = [Math.min(lo, ...all), Math.max(hi, ...all)]
  }
  ;[lo, hi] = span(lo, hi)
  // Title, then the legend.
  const inner = W - 2 * margin
  let top = margin
  const titleBox = model.title === undefined || model.title === ""
    ? undefined
    : measure({ text: model.title, font: fonts.title, maxWidth: inner })
  const title: Label | undefined = titleBox === undefined
    ? undefined
    : { box: titleBox, x: margin, top, anchor: "start", font: fonts.title }
  if (titleBox !== undefined) top += titleBox.height + (gapRule("title", "legend") ?? gapRule("title", "plot") ?? 4 * g)
  const titled = model.series.flatMap((s) => (s.title === undefined || s.title === "" ? [] : [s.title]))
  const legend = model.legend !== false && titled.length > 0 ? { x: margin, top, maxWidth: inner } : undefined
  const fmt = (v: number) => Chart.formatNumber(v)
  // A tick that is a whole number under 10,000 has no separator: a year reads 1960, not 1,960.
  const tick = (v: number) => (Number.isInteger(v) && Math.abs(v) < 10_000 ? String(v + 0) : fmt(v))
  /** A row's values as written beside it: the first series' set heavier, the others after a slash. */
  const direct = (row: number): ReadonlyArray<Piece> =>
    [...barSeries, ...lineSeries].filter((s) => valueOf(row, s) !== null).map((s, k) => {
      const text = (k === 0 ? "" : "/ ") + fmt(valueOf(row, s) ?? 0)
      const font = k === 0 ? fonts.value : fonts.other
      return { text, box: measure({ text, font }), font, series: s }
    })
  // dprint-ignore
  return {
    model, m, g, measure, rules, name, vertical, fonts, W, margin, inner, problems, order, n, barSeries, lineSeries,
    valueOf, gapRule, plotSize, thickness, extra, lo, hi, fmt, tick, direct, top, title,
    // Bars start at 0, which a bar chart's axis holds; a line chart's axis line lies at 0 or the plot's low edge.
    base: ([lo, hi]: ReadonlyArray<number | string>) => (Number(lo) <= 0 && 0 <= Number(hi) ? 0 : Number(lo)),
    // Round ends, unless the author's range holds every value, or rounding would pass the largest number.
    nice: !(model.y?.min !== undefined && model.y.max !== undefined && outside.length === 0) &&
      Math.max(Math.abs(lo), Math.abs(hi)) < LARGEST / 10,
    numericX: model.x?.min !== undefined && model.x.max !== undefined, legend,
    legendH: legend === undefined ? 0 : Chart.legendFlow(titled, legend, m, measure).height,
    valueTitle: model.y?.title === undefined ? undefined : measure({ text: model.y.title, font: fonts.axis, maxWidth: inner / 2 }),
    categoryTitle: model.x?.title === undefined ? undefined : measure({ text: model.x.title, font: fonts.axis, maxWidth: inner }),
    widthOf: (p: ReadonlyArray<Piece>) => p.reduce((w, x, k) => w + x.box.width + (k === 0 ? 0 : g), 0),
    tickW: (l: string) => measure({ text: l, font: fonts.tick }).width,
    lines: (text: string, maxWidth: number) => {
      if (!widest.has(text)) widest.set(text, Chart.widest(measure, fonts.label, text))
      return measure({ text, font: fonts.label, maxWidth: Math.max(maxWidth, widest.get(text) ?? 0) })
    }
  }
}

/** Categories down the page, the value axis across with its labels at the top: horizontal columns, compact, rows. */
const across = (p: Prep, out: Lists): Frame => {
  const { model, m, g, measure, name, fonts, margin, inner, order, barSeries, lineSeries, valueOf, plotSize } = p
  let [top, width] = [p.top, p.W]
  const pieces = order.map((r) => p.direct(r))
  const piecesW = Math.max(0, ...pieces.map(p.widthOf))
  const vt = p.valueTitle
  const valueTitle = vt && lab(vt, margin + inner, top + Math.max(0, p.legendH - vt.height), "end", fonts.axis)
  const headH = Math.max(p.legendH, p.valueTitle?.height ?? 0)
  if (headH > 0) top += headH + (p.gapRule("legend", "plot") ?? 4 * g)
  const label = (r: number) => model.rows[r]?.label ?? ""
  let labelW = 0
  let [x0, x1] = [margin, margin + inner]
  if (name !== "rows") {
    // A label column as wide as the widest label on one line: up to a third of the room, then two lines; compact
    // keeps every label on one line and gives the plot less room.
    const columnOf = (r: number, one: number) =>
      name === "compact" ? one : Math.min(one, Math.max(inner / 3, columnFor(measure, fonts.label, label(r), 2)))
    labelW = Math.max(0, ...order.map((r) => columnOf(r, measure({ text: label(r), font: fonts.label }).width)))
    ;[x0, x1] = [margin + labelW + 3 * g, margin + inner - (piecesW > 0 ? piecesW + 2 * g : 0)]
    const least = Math.max(plotSize?.minWidth ?? 0, name === "compact" ? 30 * g : Math.max(40 * g, labelW))
    if (x1 - x0 < least) width = p.W + least - (x1 - x0)
  }
  if (plotSize?.width !== undefined) {
    if (plotSize.width <= x1 - x0) x1 = x0 + plotSize.width
    else p.rules.unmet(plotSize, `the room holds a plot of ${Math.floor(x1 - x0)} px, not ${plotSize.width}`)
  }
  const scale = Scale.make({ kind: "linear", domain: [p.lo, p.hi], range: [x0, x1], nice: p.nice })
  const tk = Scale.ticks(scale, { room: x1 - x0, width: p.tickW, format: p.tick })
  p.problems.push(...tk.problems.map((q) => ({ ...q, at: "/y" })))
  const x = scale.map
  const zero = x(p.base(scale.domain))
  const tickTop = top
  top += m.type.caption.line + 2 * g
  const plotTop = top
  let y = plotTop
  const nb = Math.max(1, barSeries.length)
  order.forEach((r, k) => {
    const pc = pieces[k] ?? []
    const pw = p.widthOf(pc)
    const thick = p.thickness.get(r) ?? 3 * g
    const blockH = nb * thick + (nb - 1) * (g / 2)
    y += p.extra[k] ?? 0
    const bar = (s: number, j: number, at: number) => {
      const v = valueOf(r, s)
      if (v !== null) {
        out.bars.push(rect(r, s, Math.min(zero, x(v)), at + j * (thick + g / 2), Math.abs(x(v) - zero), thick))
      }
      return v === null ? zero : x(v)
    }
    const tick = (s: number, at: number, h: number) => {
      const v = valueOf(r, s)
      if (v !== null) out.ticksOf.push(rect(r, s, x(v) - m.stroke.emphasis / 2, at, m.stroke.emphasis, h))
      return v === null ? zero : x(v) + m.stroke.emphasis / 2
    }
    if (name === "rows") {
      const room = inner - (pw > 0 ? pw + 4 * g : 0)
      const box = p.lines(label(r), room)
      if (box.width > room + 0.5) width = Math.max(width, 2 * margin + box.width + pw + 4 * g)
      // Grid lines run through the label rows, so the labels and values sit on canvas halos.
      out.categories.push({ ...lab(box, margin, y, "start", fonts.label), row: r, halo: true })
      if (pc.length > 0) out.values.push({ row: r, pieces: pc, x: margin + inner, top: y, anchor: "end", halo: true })
      y += box.height + g
      barSeries.forEach((s, j) => bar(s, j, y))
      lineSeries.forEach((s) => tick(s, y - g, blockH + 2 * g))
      y += blockH + 4 * g
      return
    }
    const box = p.lines(label(r), name === "compact" ? Infinity : labelW)
    const bandH = Math.max(box.height, m.type.body.line, blockH) + 2 * g
    out.categories.push({ ...lab(box, margin + labelW, y + (bandH - box.height) / 2, "end", fonts.label), row: r })
    const ends = [
      ...barSeries.map((s, j) => bar(s, j, y + (bandH - blockH) / 2)),
      ...lineSeries.map((s) => tick(s, y + g, bandH - 2 * g))
    ]
    const end = Math.max(zero, ...ends)
    const h = Math.max(0, ...pc.map((q) => q.box.height))
    if (pc.length > 0) {
      out.values.push({ row: r, pieces: pc, x: end + 2 * g, top: y + (bandH - h) / 2, anchor: "start", halo: true })
    }
    y += bandH
  })
  // A line's point labels have no point to sit by here: they are listed under the chart.
  for (const s of lineSeries) {
    for (const r of order) {
      const [note, v] = [model.rows[r]?.notes?.[s] ?? "", valueOf(r, s)]
      if (note === "" || v === null) continue
      const box = measure({ text: `${note}: ${p.fmt(v)} (${label(r)})`, font: fonts.tick, maxWidth: inner })
      out.footnotes.push({ ...lab(box, margin, 0, "start", fonts.tick), row: r, series: s })
    }
  }
  const plotBottom = y - (name === "rows" ? 3 * g : 0)
  for (const t of tk.ticks) {
    const tx = x(t.value)
    const box = measure({ text: t.label, font: fonts.tick })
    // Labels centre on their line; the first and last stay inside the drawing.
    const cx = Math.min(Math.max(tx, margin / 2 + box.width / 2), width - margin / 2 - box.width / 2)
    out.ticks.push({ ...lab(box, cx, tickTop, "middle", fonts.tick), line: [tx, plotTop - g, tx, plotBottom] })
  }
  const ct = p.categoryTitle
  const categoryTitle = ct && lab(ct, margin, plotBottom + 3 * g, "start", fonts.axis)
  const height = plotBottom + (ct === undefined ? 0 : 3 * g + ct.height)
  return { width, height, baseline: [zero, plotTop - g, zero, plotBottom], valueTitle, categoryTitle }
}

/** Vertical columns: categories across under the plot, the value axis up the left. */
const upright = (p: Prep, out: Lists): Frame => {
  const { model, m, g, measure, fonts, margin, inner, order, n, barSeries, lineSeries, valueOf, plotSize, fmt } = p
  let [top, width] = [p.top, p.W]
  if (p.legendH > 0) top += p.legendH + 2 * g
  const valueTitle = p.valueTitle && lab(p.valueTitle, margin, top, "start", fonts.axis)
  top += p.valueTitle?.height ?? 0
  top += p.gapRule("legend", "plot") ?? 3 * g
  const natural = model.height !== undefined ? Math.max(40 * g, model.height - top - 24 * g) : 80 * g
  let plotH = plotSize?.height === undefined ? natural : p.rules.hold(plotSize, plotSize.height, [10 * g, 500 * g])
  const probe = Scale.make({ kind: "linear", domain: [p.lo, p.hi], range: [plotH, 0], nice: p.nice })
  const tk = Scale.ticks(probe, { room: plotH, width: () => m.type.caption.line + g, format: p.tick })
  p.problems.push(...tk.problems.map((q) => ({ ...q, at: "/y" })))
  const x0 = margin + Math.max(0, ...tk.ticks.map((t) => p.tickW(t.label))) + 2 * g
  let x1 = margin + inner
  if (plotSize?.width !== undefined) {
    if (plotSize.width <= x1 - x0) x1 = x0 + plotSize.width
    else p.rules.unmet(plotSize, `the room holds a plot of ${Math.floor(x1 - x0)} px, not ${plotSize.width}`)
  }
  if (plotSize?.aspect !== undefined && plotSize.height === undefined) {
    plotH = (x1 - x0) / p.rules.hold(plotSize, plotSize.aspect, [0.1, 10])
  }
  const plotTop = top
  const y = Scale.make({ kind: "linear", domain: probe.domain, range: [plotTop + plotH, plotTop] }).map
  const base = p.base(probe.domain)
  const zero = y(base)
  // Bands (points for lines only), with the extra room gap rules ask for.
  const padding = barSeries.length > 0 ? 0.3 : 0.5
  const step = (x1 - x0 - p.extra.reduce((s, v) => s + v, 0)) / Math.max(1, n + padding)
  const band = step * (1 - padding)
  const startOf: Array<number> = []
  let acc = x0 + step * padding
  for (let k = 0; k < n; k++) {
    acc += p.extra[k] ?? 0
    startOf.push(acc)
    acc += step
  }
  const [xmin, xmax] = span(model.x?.min ?? 0, model.x?.max ?? 1)
  const xNum = p.numericX ? Scale.make({ kind: "linear", domain: [xmin, xmax], range: [x0, x1] }) : undefined
  const at = (k: number) =>
    xNum === undefined ? (startOf[k] ?? 0) + band / 2 : xNum.map(n <= 1 ? xmin : xmin + ((xmax - xmin) * k) / (n - 1))
  // Every category label wraps to its step on at most two lines; a word wider than that needs a wider chart.
  const room = step - g
  const label = (r: number) => model.rows[r]?.label ?? ""
  let need = 0
  for (const r of xNum === undefined ? order : []) {
    const [l, box] = [label(r), p.lines(label(r), room)]
    if (box.width > room || box.lines.length > 2) {
      need = Math.max(need, columnFor(measure, fonts.label, l, 2) + g)
    }
  }
  const sub = band / Math.max(1, barSeries.length)
  order.forEach((r, k) =>
    barSeries.forEach((s, j) => {
      const v = valueOf(r, s)
      if (v === null) return
      const w = Math.min(p.thickness.get(r) ?? sub, sub)
      const bx = at(k) - band / 2 + j * sub + (sub - w) / 2
      out.bars.push(rect(r, s, bx, Math.min(zero, y(v)), w, Math.abs(y(v) - zero)))
      if (model.showValues !== true) return
      const text = fmt(v)
      const box = measure({ text, font: fonts.value })
      // A value stays over its own bar, and half the gap beside its group: one wider needs a wider chart. Bars side
      // by side have no gap between them, so there a value is no wider than its bar's slot.
      const nb = Math.max(1, barSeries.length)
      if (box.width > (nb > 1 ? sub : sub + step * padding) - g) {
        need = Math.max(need, (box.width + g) / (nb > 1 ? (1 - padding) / nb : 1))
      }
      const [pieces, top] = [
        [{ text, box, font: fonts.value, series: s }],
        v >= base ? y(v) - g - box.height : y(v) + g
      ]
      out.values.push({ row: r, pieces, x: bx + w / 2, top, anchor: "middle", halo: true })
    })
  )
  if (need > step + 0.01) width = p.W + (need - step) * Math.max(1, n + padding)
  for (const s of lineSeries) {
    out.lines.push({
      series: s,
      points: order.map((r, k) => ((v) => (v === null ? null : [at(k), y(v)] as const))(valueOf(r, s)))
    })
  }
  const dotR = m.stroke.emphasis * 1.5
  // A dot for each point only where points sit a press target apart, as a line draws none unless they are told apart.
  const bare = n > 1 && Math.abs(at(1) - at(0)) < PRESS
  for (const s of lineSeries) {
    order.forEach((r, k) => {
      const v = valueOf(r, s)
      if (v !== null) out.dots.push(rect(r, s, at(k) - dotR, y(v) - dotR, 2 * dotR, 2 * dotR))
    })
  }
  points(p, out, { at, y, dotR, plotTop, plotH, width })
  for (const t of tk.ticks) {
    const ty = y(t.value)
    const box = measure({ text: t.label, font: fonts.tick })
    out.ticks.push({ ...lab(box, x0 - 2 * g, ty - box.height / 2, "end", fonts.tick), line: [x0, ty, x1, ty] })
  }
  let bottom = plotTop + plotH + 2 * g
  if (xNum !== undefined) {
    const xt = Scale.ticks(xNum, { room: x1 - x0, width: p.tickW, format: p.tick })
    p.problems.push(...xt.problems.map((q) => ({ ...q, at: "/x" })))
    for (const t of xt.ticks) {
      const box = measure({ text: t.label, font: fonts.tick })
      out.categories.push({ ...lab(box, xNum.map(t.value), bottom, "middle", fonts.tick), row: -1 })
    }
    bottom += m.type.caption.line
  } else {
    let tallest = 0
    order.forEach((r, k) => {
      const box = p.lines(label(r), room)
      out.categories.push({ ...lab(box, at(k), bottom, "middle", fonts.label), row: r })
      tallest = Math.max(tallest, box.height)
    })
    bottom += tallest
  }
  const ct = p.categoryTitle
  const categoryTitle = ct && lab(ct, x0 + (x1 - x0) / 2, bottom + 2 * g, "middle", fonts.axis)
  const height = bottom + (ct === undefined ? 0 : 2 * g + ct.height)
  return { width, height, baseline: [x0, zero, x1, zero], valueTitle, categoryTitle, bare }
}

/** A line's point labels: above the point, else below, else listed under the chart. */
const points = (
  p: Prep,
  out: Lists,
  o: {
    at: (k: number) => number
    y: (v: number) => number
    dotR: number
    plotTop: number
    plotH: number
    width: number
  }
) => {
  const { g, margin, measure, fonts } = p
  type Area = { x: number; y: number; w: number; h: number }
  const taken: Array<Area> = out.values.map((v) => {
    const b = v.pieces[0]?.box
    return { x: v.x - (b?.width ?? 0) / 2, y: v.top, w: b?.width ?? 0, h: b?.height ?? 0 }
  })
  const free = (b: Area) =>
    b.x >= margin / 2 && b.x + b.w <= o.width - margin / 2 && b.y >= o.plotTop - 2 * g &&
    b.y + b.h <= o.plotTop + o.plotH &&
    !taken.some((t) => b.x < t.x + t.w && t.x < b.x + b.w && b.y < t.y + t.h && t.y < b.y + b.h)
  for (const s of p.lineSeries) {
    p.order.forEach((r, k) => {
      const row = p.model.rows[r]
      const [note, v] = [row?.notes?.[s] ?? "", p.valueOf(r, s)]
      if (row === undefined || note === "" || v === null) return
      const box = measure({ text: note, font: fonts.tick })
      const px = Math.min(Math.max(o.at(k), margin / 2 + box.width / 2), o.width - margin / 2 - box.width / 2)
      for (const ny of [o.y(v) - o.dotR - g - box.height, o.y(v) + o.dotR + g]) {
        const b = { x: px - box.width / 2, y: ny, w: box.width, h: box.height }
        if (!free(b)) continue
        taken.push(b)
        out.notes.push({ ...lab(box, px, ny, "middle", fonts.tick), row: r, series: s })
        return
      }
      const said = measure({ text: `${note}: ${p.fmt(v)} (${row.label})`, font: fonts.tick, maxWidth: p.inner })
      out.footnotes.push({ ...lab(said, margin, 0, "start", fonts.tick), row: r, series: s })
    })
  }
}

export const layout = (model: XyChart, context: Diagram.Context): Placed => {
  const p = prepare(model, context)
  const [ticks, categories, bars, lines, dots, ticksOf, values, notes, footnotes] = [[], [], [], [], [], [], [], [], []]
  const out: Lists = { ticks, categories, bars, lines, dots, ticksOf, values, notes, footnotes }
  const frame = p.vertical ? upright(p, out) : across(p, out)
  let height = frame.height
  if (out.footnotes.length > 0) {
    height += 3 * p.g
    out.footnotes.forEach((f, i) => {
      out.footnotes[i] = { ...f, top: height }
      height += f.box.height + p.g
    })
    const k = out.footnotes.length
    const related = out.footnotes.map((f) => model.rows[f.row]?.label ?? "")
    const message = `${k} point label${k === 1 ? " is" : "s are"} listed under the chart, with ${
      k === 1 ? "its" : "their"
    } value`
    p.problems.push(Chart.problem("moved-label", "/rows", message, { related }))
  }
  // dprint-ignore
  return { ...out, ...frame, height: height + p.margin, layout: p.name, vertical: p.vertical, title: p.title, legend: p.legend, problems: p.problems, rules: p.rules }
}
