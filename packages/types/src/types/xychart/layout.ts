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
import type * as Diagram from "@effect-diagram/core/Diagram"
import * as Chart from "@effect-diagram/core/kit/Chart"
import * as D from "@effect-diagram/core/kit/Draw"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Scale from "@effect-diagram/scale/Scale"
import type * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import type { XyChart } from "./model.ts"
import { type Label, type Piece, type Prep, prepare, span } from "./prep.ts"

export type { Label } from "./prep.ts"

type Box = { row: number; series: number; x: number; y: number; width: number; height: number }
type Value = {
  row: number
  pieces: ReadonlyArray<Piece>
  x: number
  top: number
  anchor: Label["anchor"]
  halo: boolean
}
type Note = Label & { row: number; series: number }
type Seg4 = readonly [number, number, number, number]
const emptyLists = () => ({
  ticks: new globalThis.Array<Label & { line: Seg4 }>(),
  categories: new globalThis.Array<Label & { row: number; halo?: boolean | undefined }>(),
  bars: new globalThis.Array<Box>(),
  lines: new globalThis.Array<{ series: number; points: ReadonlyArray<readonly [number, number] | null> }>(),
  dots: new globalThis.Array<Box>(),
  ticksOf: new globalThis.Array<Box>(),
  values: new globalThis.Array<Value>(),
  notes: new globalThis.Array<Note>(),
  footnotes: new globalThis.Array<Note>()
})
type Lists = ReturnType<typeof emptyLists>
type Frame = {
  width: number
  height: number
  baseline: Seg4
  valueTitle: Label | undefined
  categoryTitle: Label | undefined
  bare?: boolean | undefined
}
export type Placed = ReturnType<typeof layout>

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

/** A `Size` rule's plot width, kept where the room holds it, else unmet: the plot's right end. */
const plotEnd = (p: Prep, x0: number, x1: number): number => {
  const plotSize = p.plotSize
  if (plotSize?.width === undefined) return x1
  if (plotSize.width <= x1 - x0) return x0 + plotSize.width
  p.rules.unmet(plotSize, `the room holds a plot of ${Math.floor(x1 - x0)} px, not ${plotSize.width}`)
  return x1
}

/**
 * The label column beside horizontal bars, as wide as the widest label on one line: up to a third of the room, then
 * two lines; compact keeps every label on one line and gives the plot less room. The plot's ends beside it, and the
 * width a plot narrower than its least needs. The rail has no column.
 */
const labelColumn = (p: Prep, label: (r: number) => string, piecesW: number) => {
  const { g, measure, name, fonts, margin, inner, order, plotSize } = p
  if (name === "rows") return { labelW: 0, x0: margin, x1: margin + inner, width: p.W }
  const columnOf = (r: number, one: number) =>
    name === "compact"
      ? one
      : Number.clamp(columnFor(measure, fonts.label, label(r), 2), { minimum: inner / 3, maximum: one })
  const labelW = Math.max(
    0,
    Number.ReducerMax.combineAll(
      Array.map(order, (r) => columnOf(r, measure({ text: label(r), font: fonts.label }).width))
    )
  )
  const x0 = margin + labelW + 3 * g
  const x1 = margin + inner - (piecesW > 0 ? piecesW + 2 * g : 0)
  const least = Math.max(plotSize?.minWidth ?? 0, name === "compact" ? 30 * g : Math.max(40 * g, labelW))
  return { labelW, x0, x1, width: x1 - x0 < least ? p.W + least - (x1 - x0) : p.W }
}

/** A line's point labels have no point to sit by across: they are listed under the chart. */
const listNotes = (p: Prep, out: Lists, label: (r: number) => string) => {
  const { model, measure, fonts, margin, inner } = p
  for (const s of p.lineSeries) {
    for (const r of p.order) {
      const note = model.rows[r]?.notes?.[s] ?? ""
      const v = p.valueOf(r, s)
      if (note === "" || v === null) continue
      const box = measure({ text: `${note}: ${p.fmt(v)} (${label(r)})`, font: fonts.tick, maxWidth: inner })
      out.footnotes.push({ ...lab(box, margin, 0, "start", fonts.tick), row: r, series: s })
    }
  }
}

/** Categories down the page, the value axis across with its labels at the top: horizontal columns, compact, rows. */
const across = (p: Prep, out: Lists): Frame => {
  const { model, m, g, measure, name, fonts, margin, inner, order, barSeries, lineSeries, valueOf } = p
  let top = p.top
  const pieces = Array.map(order, (r) => p.direct(r))
  const piecesW = Math.max(0, Number.ReducerMax.combineAll(Array.map(pieces, p.widthOf)))
  const vt = p.valueTitle
  const valueTitle = vt && lab(vt, margin + inner, top + Math.max(0, p.legendH - vt.height), "end", fonts.axis)
  const headH = Math.max(p.legendH, p.valueTitle?.height ?? 0)
  if (headH > 0) top += headH + (p.gapRule("legend", "plot") ?? 4 * g)
  const label = (r: number) => model.rows[r]?.label ?? ""
  const column = labelColumn(p, label, piecesW)
  const { labelW, x0 } = column
  let width = column.width
  const x1 = plotEnd(p, x0, column.x1)
  const scale = Scale.make({ kind: "linear", domain: [p.lo, p.hi], range: [x0, x1], nice: p.nice })
  const tk = Scale.ticks(scale, { room: x1 - x0, width: p.tickW, format: p.tick })
  p.problems.push(...Array.map(tk.problems, (q) => ({ ...q, at: "/y" })))
  const x = scale.map
  const zero = x(p.base(scale.domain))
  const tickTop = top
  top += m.type.caption.line + 2 * g
  const plotTop = top
  let y = plotTop
  const nb = Math.max(1, barSeries.length)
  Array.forEach(order, (r, k) => {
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
      Array.forEach(barSeries, (s, j) => bar(s, j, y))
      Array.forEach(lineSeries, (s) => tick(s, y - g, blockH + 2 * g))
      y += blockH + 4 * g
      return
    }
    const box = p.lines(label(r), name === "compact" ? Infinity : labelW)
    const bandH = Math.max(box.height, m.type.body.line, blockH) + 2 * g
    out.categories.push({ ...lab(box, margin + labelW, y + (bandH - box.height) / 2, "end", fonts.label), row: r })
    const ends = [
      ...Array.map(barSeries, (s, j) => bar(s, j, y + (bandH - blockH) / 2)),
      ...Array.map(lineSeries, (s) => tick(s, y + g, bandH - 2 * g))
    ]
    const end = Math.max(zero, Number.ReducerMax.combineAll(ends))
    const h = Math.max(0, Number.ReducerMax.combineAll(Array.map(pc, (q) => q.box.height)))
    if (pc.length > 0) {
      out.values.push({ row: r, pieces: pc, x: end + 2 * g, top: y + (bandH - h) / 2, anchor: "start", halo: true })
    }
    y += bandH
  })
  listNotes(p, out, label)
  const plotBottom = y - (name === "rows" ? 3 * g : 0)
  for (const t of tk.ticks) {
    const tx = x(t.value)
    const box = measure({ text: t.label, font: fonts.tick })
    // Labels centre on their line; the first and last stay inside the drawing.
    const cx = Number.clamp(tx, { minimum: margin / 2 + box.width / 2, maximum: width - margin / 2 - box.width / 2 })
    out.ticks.push({ ...lab(box, cx, tickTop, "middle", fonts.tick), line: [tx, plotTop - g, tx, plotBottom] })
  }
  const ct = p.categoryTitle
  const categoryTitle = ct && lab(ct, margin, plotBottom + 3 * g, "start", fonts.axis)
  const height = plotBottom + (ct === undefined ? 0 : 3 * g + ct.height)
  return { width, height, baseline: [zero, plotTop - g, zero, plotBottom], valueTitle, categoryTitle }
}

/** The plot's height before its aspect: a `Size` rule's, held, else what the author's height leaves, else 80 grid. */
const plotHeight = (p: Prep, top: number): number => {
  const { model, g, plotSize } = p
  const natural = model.height !== undefined ? Math.max(40 * g, model.height - top - 24 * g) : 80 * g
  return plotSize?.height === undefined ? natural : p.rules.hold(plotSize, plotSize.height, [10 * g, 500 * g])
}

/** A `Size` rule's aspect, when it gives no height: the plot's height from its width. */
const aspectHeight = (p: Prep, plotH: number, plotW: number): number => {
  const plotSize = p.plotSize
  return plotSize?.aspect !== undefined && plotSize.height === undefined
    ? plotW / p.rules.hold(plotSize, plotSize.aspect, [0.1, 10])
    : plotH
}

/**
 * The plot's height for a value axis ending at `x0`, as `plotEnd` and `aspectHeight` give it, without reporting a rule
 * they cannot meet: what the axis settles with, before the one placement that reports.
 */
const heightFor = (p: Prep, plotH: number, x0: number, x1: number): number => {
  const plotSize = p.plotSize
  if (plotSize?.aspect === undefined || plotSize.height !== undefined) return plotH
  const end = plotSize.width !== undefined && plotSize.width <= x1 - x0 ? x0 + plotSize.width : x1
  return (end - x0) / Number.clamp(plotSize.aspect, { minimum: 0.1, maximum: 10 })
}

/** Where each category's band starts: one step apart after the leading padding, with the gap rules' extra room. */
const startsOf = (extra: ReadonlyArray<number>, n: number, first: number, step: number): Array<number> => {
  const startOf: Array<number> = []
  let acc = first
  for (let k = 0; k < n; k++) {
    acc += extra[k] ?? 0
    startOf.push(acc)
    acc += step
  }
  return startOf
}

/** The step a category needs when its label, wrapped to `room`, is wider than that or takes more than two lines. */
const labelsNeed = (p: Prep, rows: ReadonlyArray<number>, label: (r: number) => string, room: number): number => {
  let need = 0
  for (const r of rows) {
    const l = label(r)
    const box = p.lines(label(r), room)
    if (box.width > room || box.lines.length > 2) {
      need = Math.max(need, columnFor(p.measure, p.fonts.label, l, 2) + p.g)
    }
  }
  return need
}

/** Each line series' points, and a dot at each value. */
const lineMarks = (p: Prep, out: Lists, at: (k: number) => number, y: (v: number) => number, dotR: number) => {
  for (const s of p.lineSeries) {
    out.lines.push({
      series: s,
      points: Array.map(p.order, (r, k) => ((v) => (v === null ? null : [at(k), y(v)] as const))(p.valueOf(r, s)))
    })
  }
  for (const s of p.lineSeries) {
    Array.forEach(p.order, (r, k) => {
      const v = p.valueOf(r, s)
      if (v !== null) out.dots.push(rect(r, s, at(k) - dotR, y(v) - dotR, 2 * dotR, 2 * dotR))
    })
  }
}

/**
 * The category axis's labels under the plot from `bottom`: a numeric axis's ticks, else each category's label wrapped
 * to its step. The bottom below them.
 */
const categoryLabels = (
  p: Prep,
  out: Lists,
  xNum: Scale.Scale | undefined,
  [at, label, room]: readonly [(k: number) => number, (r: number) => string, number],
  [x0, x1, bottom]: readonly [number, number, number]
): number => {
  const { m, measure, fonts } = p
  if (xNum !== undefined) {
    const xt = Scale.ticks(xNum, { room: x1 - x0, width: p.tickW, format: p.tick })
    p.problems.push(...Array.map(xt.problems, (q) => ({ ...q, at: "/x" })))
    for (const t of xt.ticks) {
      const box = measure({ text: t.label, font: fonts.tick })
      out.categories.push({ ...lab(box, xNum.map(t.value), bottom, "middle", fonts.tick), row: -1 })
    }
    return bottom + m.type.caption.line
  }
  let tallest = 0
  Array.forEach(p.order, (r, k) => {
    const box = p.lines(label(r), room)
    out.categories.push({ ...lab(box, at(k), bottom, "middle", fonts.label), row: r })
    tallest = Math.max(tallest, box.height)
  })
  return bottom + tallest
}

/** Vertical columns: categories across under the plot, the value axis up the left. */
const upright = (p: Prep, out: Lists): Frame => {
  const { model, m, g, measure, fonts, margin, inner, order, n, barSeries, valueOf, fmt } = p
  let top = p.top
  let width = p.W
  if (p.legendH > 0) top += p.legendH + 2 * g
  const valueTitle = p.valueTitle && lab(p.valueTitle, margin, top, "start", fonts.axis)
  top += p.valueTitle?.height ?? 0
  top += p.gapRule("legend", "plot") ?? 3 * g
  const natH = plotHeight(p, top)
  const ticksFor = (room: number) => {
    const probe = Scale.make({ kind: "linear", domain: [p.lo, p.hi], range: [room, 0], nice: p.nice })
    return { probe, tk: Scale.ticks(probe, { room, width: () => m.type.caption.line + g, format: p.tick }) }
  }
  const axisEnd = (tk: Scale.Ticked) =>
    margin + Math.max(0, Number.ReducerMax.combineAll(Array.map(tk.ticks, (t) => p.tickW(t.label)))) + 2 * g
  // The value axis and the plot settle together: ticks for the plot's height, the axis as wide as their labels, the
  // plot's height from the width that leaves (an aspect rule's), then ticks again for that height, twice at most.
  const settled = Chart.settleAxis({
    room: natH,
    ticks: ticksFor,
    roomFor: ({ tk }) => heightFor(p, natH, axisEnd(tk), margin + inner)
  })
  const { probe, tk } = settled.ticks
  p.problems.push(...Array.map(tk.problems, (q) => ({ ...q, at: "/y" })))
  const x0 = axisEnd(tk)
  const x1 = plotEnd(p, x0, margin + inner)
  const plotH = aspectHeight(p, natH, x1 - x0)
  const plotTop = top
  const y = Scale.make({ kind: "linear", domain: probe.domain, range: [plotTop + plotH, plotTop] }).map
  const base = p.base(probe.domain)
  const zero = y(base)
  // Bands (points for lines only), with the extra room gap rules ask for.
  const padding = barSeries.length > 0 ? 0.3 : 0.5
  const step = (x1 - x0 - Number.sumAll(p.extra)) / Math.max(1, n + padding)
  const band = step * (1 - padding)
  const startOf = startsOf(p.extra, n, x0 + step * padding, step)
  const [xmin, xmax] = span(model.x?.min ?? 0, model.x?.max ?? 1)
  const xNum = p.numericX ? Scale.make({ kind: "linear", domain: [xmin, xmax], range: [x0, x1] }) : undefined
  const at = (k: number) =>
    xNum === undefined ? (startOf[k] ?? 0) + band / 2 : xNum.map(n <= 1 ? xmin : xmin + ((xmax - xmin) * k) / (n - 1))
  // Every category label wraps to its step on at most two lines; a word wider than that needs a wider chart.
  const room = step - g
  const label = (r: number) => model.rows[r]?.label ?? ""
  let need = labelsNeed(p, xNum === undefined ? order : [], label, room)
  const sub = band / Math.max(1, barSeries.length)
  Array.forEach(order, (r, k) =>
    Array.forEach(barSeries, (s, j) => {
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
      const pieces = [{ text, box, font: fonts.value, series: s }]
      const top = v >= base ? y(v) - g - box.height : y(v) + g
      out.values.push({ row: r, pieces, x: bx + w / 2, top, anchor: "middle", halo: true })
    }))
  if (need > step + 0.01) width = p.W + (need - step) * Math.max(1, n + padding)
  const dotR = m.stroke.emphasis * 1.5
  lineMarks(p, out, at, y, dotR)
  // A dot for each point only where points sit a press target apart, as a line draws none unless they are told apart.
  const bare = n > 1 && Math.abs(at(1) - at(0)) < PRESS
  points(p, out, { at, y, dotR, plotTop, plotH, width })
  for (const t of tk.ticks) {
    const ty = y(t.value)
    const box = measure({ text: t.label, font: fonts.tick })
    out.ticks.push({ ...lab(box, x0 - 2 * g, ty - box.height / 2, "end", fonts.tick), line: [x0, ty, x1, ty] })
  }
  const bottom = categoryLabels(p, out, xNum, [at, label, room], [x0, x1, plotTop + plotH + 2 * g])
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
  const taken: Array<D.Box> = Array.map(out.values, (v) => {
    const b = v.pieces[0]?.box
    return [v.x - (b?.width ?? 0) / 2, v.top, b?.width ?? 0, b?.height ?? 0]
  })
  const free = (b: D.Box) =>
    b[0] >= margin / 2 && b[0] + b[2] <= o.width - margin / 2 && b[1] >= o.plotTop - 2 * g &&
    b[1] + b[3] <= o.plotTop + o.plotH && !Array.some(taken, (t) => D.meets(b, t))
  for (const s of p.lineSeries) {
    Array.forEach(p.order, (r, k) => {
      const row = p.model.rows[r]
      const note = row?.notes?.[s] ?? ""
      const v = p.valueOf(r, s)
      if (row === undefined || note === "" || v === null) return
      const box = measure({ text: note, font: fonts.tick })
      const px = Number.clamp(o.at(k), {
        minimum: margin / 2 + box.width / 2,
        maximum: o.width - margin / 2 - box.width / 2
      })
      for (const ny of [o.y(v) - o.dotR - g - box.height, o.y(v) + o.dotR + g]) {
        const b: D.Box = [px - box.width / 2, ny, box.width, box.height]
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

export const layout = (model: XyChart, context: Diagram.DrawAttempt) => {
  const p = prepare(model, context)
  const out = emptyLists()
  const frame = p.vertical ? upright(p, out) : across(p, out)
  let height = frame.height
  if (out.footnotes.length > 0) {
    height += 3 * p.g
    Array.forEach(out.footnotes, (f, i) => {
      out.footnotes[i] = { ...f, top: height }
      height += f.box.height + p.g
    })
    const k = out.footnotes.length
    const related = Array.map(out.footnotes, (f) => model.rows[f.row]?.label ?? "")
    const message = `${k} point label${k === 1 ? " is" : "s are"} listed under the chart, with ${
      k === 1 ? "its" : "their"
    } value`
    p.problems.push(Problem.make("moved-label", "/rows", message, { related }))
  }
  // dprint-ignore
  return { ...out, ...frame, height: height + p.margin, layout: p.name, vertical: p.vertical, title: p.title, legend: p.legend, problems: p.problems, rules: p.rules }
}
