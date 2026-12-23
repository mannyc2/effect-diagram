/** XY chart, its value axis's range: what its drawing, its drag and the charts beside it (`resolve`) read. Plain. */
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import type { Row, XyChart } from "./model.ts"

/** Values past this are drawn at it, so every scale stays finite. */
export const LARGEST = 1e300

/** A value as it is drawn. */
export const held = (v: number): number => Number.clamp(v, { minimum: -LARGEST, maximum: LARGEST })

/**
 * A range Scale can step through: wider than the numbers' precision (ticks step from one end to the other, and
 * 10¹⁷ + 1 is 10¹⁷), low below high. Ends given high first are turned round; a range of one value is widened to 0.
 */
export const span = (lo: number, hi: number): readonly [number, number] => {
  const a = held(Math.min(lo, hi))
  const b = held(Math.max(lo, hi))
  const big = Math.max(Math.abs(a), Math.abs(b), 1)
  if (b - a >= big * 1e-9) return [a, b]
  // One value: the axis runs from 0 to it, as a bar does; at 0, from 0 to 1, as an empty chart's does.
  const c = Math.min(a, 0)
  const d = Math.max(b, 0)
  return d - c >= big * 1e-9 ? [c, d] : [c, c + 1]
}

/** A row's values the chart draws, gaps left out: one for each series; the rest are drawn nowhere (`xychart/values`). */
export const drawnOf = (model: XyChart, row: Row): ReadonlyArray<number> =>
  Array.filter(Array.take(row.values, model.series.length), (v): v is number => v !== null)

/**
 * The range that holds every value drawn, a bar chart's reaching 0, and the author's, which is widened for the values
 * outside it: those, and the range before.
 */
export const valueRange = (model: XyChart) => {
  const rows = Array.map(model.rows, (row) => [row.label, drawnOf(model, row)] as const)
  const all = Array.map(Array.flatMap(rows, ([, values]) => values), held)
  const bars = Array.some(model.series, (s) => s.kind === "bar")
  // An author's range written high first is read turned round, as `xychart/axis`'s fix writes it.
  const { max, min } = model.y ?? {}
  const [low, high] = min !== undefined && max !== undefined && min > max ? [max, min] : [min, max]
  const least = Math.min(...(all.length === 0 ? [0] : all), bars ? 0 : Infinity)
  const most = Math.max(...(all.length === 0 ? [1] : all), bars ? 0 : -Infinity)
  const asked = { minimum: low ?? least, maximum: high ?? most }
  const outside = Array.flatMap(
    rows,
    ([label, values]) => Array.flatMap(values, (v) => (Number.between(held(v), asked) ? [] : [`${label} ${v}`]))
  )
  const [lo, hi] = outside.length === 0
    ? span(asked.minimum, asked.maximum)
    : span(Math.min(asked.minimum, ...all), Math.max(asked.maximum, ...all))
  return { lo, hi, asked, outside }
}
