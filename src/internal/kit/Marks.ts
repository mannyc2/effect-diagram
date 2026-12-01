/**
 * The marks a cartesian chart draws its values as: a series' bars, side by side with the other series' at each place
 * and standing from the base, each with its value's words past its end where they fit; and a series' line, cut where
 * it leaves the plot, with a dot at each point inside it where the places are far enough apart, and each point's words
 * over it, or after it on a flipped chart. Each names the place it's at as its row, its words too.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/xychart/render.ts), Copyright (c) 2026 kepano, MIT License; the
 * licence's text is in test/corpus/LICENSE-pele.
 */
import { Number as Num } from "effect"
import type { Mark, Segment } from "../../model/Mark.ts"
import * as Paint from "../../picture/Paint.ts"
import * as Label from "../../text/Label.ts"
import * as Prose from "../text/Prose.ts"
import * as Axis from "./Axis.ts"
import * as Coord from "./Coord.ts"
import * as Scale from "./Scale.ts"
import * as Text from "./Text.ts"

/**
 * A series as a chart gives it: bars or a line, its values and the words beside its points, as the frame reads it; its
 * name in its marks' ids, its place in the model, the names of the places across where they're named, its title, and,
 * a series of bars, its place among the bar series.
 */
export type Series = Axis.Series &
  Readonly<{ name: string; index: number; places: ReadonlyArray<string> | undefined; title?: string | undefined; bar?: number | undefined }>

const clamp = /* @__PURE__ */ Num.clamp({ minimum: 0, maximum: 1 })

/** How many of a series' values have a place: all, or as many as the places named, none where none are. */
const counted = (series: Series): number => Math.min(series.values.length, series.places?.length ?? Infinity)

/** The series' bars, each moved along by its place among the plot's bar series and followed by its value's words where they're written and fit. */
export const bars = (plot: Axis.Plot, series: Series): ReadonlyArray<Mark> => {
  const [at, of] = [series.bar ?? 0, plot.bars]
  const span = Scale.slot(plot.places, Coord.across(plot.coord))
  const thickness = Scale.thickness(plot.places, Coord.across(plot.coord)) / Math.max(of, 1)
  const gap = of > 1 ? Math.min(2, thickness * 0.2) : 0
  const base = Axis.base(plot)
  const offset = (at - (of - 1) / 2) * thickness - (thickness - gap) / 2
  const tinyHeight = Text.words("0", { size: plot.tiny, measure: plot.measure }).height
  const n = counted(series)
  return Array.from({ length: Math.max(0, n) }, (_, i) => {
    const value = Axis.finite(series.values[i])
    if (value === undefined) return []
    const v = clamp(Axis.up(plot, value))
    const { x, y, width, height } = Coord.bar(plot.coord, Axis.along(plot, i, n), offset, thickness - gap, Math.min(base, v), Math.max(base, v))
    const row = series.places?.[i] ?? String(i + 1)
    const path: Mark["of"] = ["series", series.index, "values", i]
    const bar: Mark = { id: `bar:${series.name}:${i}`, role: "bar", of: path, row, shape: { type: "box", x, y, width: Math.max(width, 0), height: Math.max(height, 0) }, fill: Paint.series(series.index), title: `${Label.decode(`${series.title ?? "Bar"}, ${row}`)}: ${Prose.num(value, 6)}` }
    const words = String(value)
    const out = v >= base ? 1 : -1
    if (!plot.written || (plot.flip ? height < plot.tiny : Text.words(words, { size: plot.tiny, measure: plot.measure }).width + 2 > span / of)) return [bar]
    const place = plot.flip ? { x: (out > 0 ? x + width : x) + out * 6, middle: y + height / 2 } : { x: x + width / 2, middle: (out > 0 ? y : y + height) - out * (tinyHeight / 2 + 2) }
    const align = plot.flip ? (out > 0 ? "start" : "end") : "middle"
    return [bar, Text.mark(`value:${series.name}:${i}`, "data-label", path, Text.words(words, { size: plot.tiny, align, measure: plot.measure }), { ...place, round: false, row })]
  }).flat()
}

/**
 * The series' line, cut where it leaves the value range so it stays inside the plot, then a dot at each point inside
 * it where the places are 12 pixels apart or more, then each point's words.
 */
export const line = (plot: Axis.Plot, series: Series): ReadonlyArray<Mark> => {
  const { x: left, width } = plot.coord.box
  const span = Scale.slot(plot.places, Coord.across(plot.coord))
  const tinyHeight = Text.words("0", { size: plot.tiny, measure: plot.measure }).height
  const segment = (kind: "M" | "L", c: number, v: number): Segment => {
    const { x, y } = Coord.point(plot.coord, c, v)
    return [kind, x, y]
  }
  const segments: Array<Segment> = []
  const dots: Array<Mark> = []
  const labels: Array<Mark> = []
  const n = counted(series)
  let pen = false
  let pc = 0
  let pv = NaN
  for (let i = 0; i < n; i++) {
    const value = Axis.finite(series.values[i])
    if (value === undefined) {
      pv = NaN
      continue
    }
    const c = Axis.along(plot, i, n)
    const v = Axis.up(plot, value)
    const visible = v >= 0 && v <= 1
    if (Number.isNaN(pv)) {
      if (visible) segments.push(segment("M", c, v))
    } else {
      const dv = v - pv
      const [t0, t1] = dv !== 0 ? [Math.max(0, Math.min(-pv / dv, (1 - pv) / dv)), Math.min(1, Math.max(-pv / dv, (1 - pv) / dv))] : [visible ? 0 : 2, 1]
      if (t0 <= t1) {
        if (!pen || t0 > 0) segments.push(segment("M", pc + (c - pc) * t0, pv + dv * t0))
        segments.push(segment("L", pc + (c - pc) * t1, pv + dv * t1))
      }
    }
    pen = visible
    pc = c
    pv = v
    if (!visible) continue
    const { x, y } = Coord.point(plot.coord, c, v)
    const row = series.places?.[i] ?? String(i + 1)
    if (span >= 12) dots.push({ id: `point:${series.name}:${i}`, role: "point", of: ["series", series.index, "values", i], row, shape: { type: "ellipse", cx: x, cy: y, rx: 3, ry: 3 }, fill: Paint.series(series.index), title: `${Label.decode(`${series.title ?? "Line"}, ${row}`)}: ${Prose.num(value, 6)}` })
    const said = series.labels?.[i]
    if (said === undefined || said === "") continue
    const half = Text.words(said, { size: plot.tiny, measure: plot.measure }).width / 2
    const place = plot.flip ? { x: x + 10, middle: y } : { x: Math.max(Math.min(x, left + width - half), left + half), middle: y - 6 - tinyHeight / 2 }
    labels.push(Text.mark(`point:${series.name}:${i}:label`, "point-label", ["series", series.index, "labels", i], Text.words(said, { size: plot.tiny, align: plot.flip ? "start" : undefined, measure: plot.measure }), { ...place, round: false, row }))
  }
  return [...(segments.length === 0 ? [] : [{ id: `line:${series.name}`, role: "line", of: ["series", series.index], shape: { type: "path", segments }, fill: "none", stroke: Paint.series(series.index), strokeWidth: 2 } as const]), ...dots, ...labels]
}
