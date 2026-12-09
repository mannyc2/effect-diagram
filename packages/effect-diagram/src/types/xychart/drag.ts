/**
 * XY chart, its drag: on a single-series chart, varies a row's `values[0]` within `[y.min, y.max]` (or ±10³⁰⁰),
 * rendering exact values while dragging and rounding on drop. Multi-series charts keep generated drags.
 *
 * @since 1.0.0
 */
import * as JsonPointer from "effect/JsonPointer"
import * as Drag from "../../Drag.ts"
import type { XyChart } from "./model.ts"

const LARGEST = 1e300
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))
/** `v` rounded to `1 / prec`, where that is exact enough to matter. */
const roundAt = (v: number, prec: number): number => Math.abs(v) < 1e15 / prec ? Math.round(v * prec) / prec : v

export const drag: Drag.Override<XyChart> = (generated, model, part) => {
  if (part.collection !== "rows" || model.series.length !== 1) return generated.all
  const row = model.rows.find((r) => r.label === part.id)
  const v0 = row?.values[0]
  if (row === undefined || typeof v0 !== "number" || !Number.isFinite(v0)) return generated.all
  const bound = Math.max(LARGEST, Math.abs(v0))
  const [yMin, yMax] = [model.y?.min, model.y?.max]
  const fixed = yMin !== undefined && yMax !== undefined && yMin < yMax
  const [min, max] = fixed ? [Math.min(yMin, v0), Math.max(yMax, v0)] : [-bound, bound]
  const vals = model.rows.flatMap((r) => {
    const v = r.values[0]
    return typeof v === "number" && Number.isFinite(v) ? [clamp(v, -LARGEST, LARGEST)] : []
  })
  const bar = model.series[0]?.kind === "bar"
  const spanLo = Math.min(...vals, bar && yMin === undefined ? 0 : Infinity, yMin ?? Infinity)
  const spanHi = Math.max(...vals, bar && yMax === undefined ? 0 : -Infinity, yMax ?? -Infinity)
  const raw = Number.isFinite(spanHi - spanLo) && spanHi > spanLo
    ? (spanHi - spanLo) / 20
    : Math.abs(clamp(v0, -LARGEST, LARGEST)) / 10
  const step = Math.min(fixed ? (max - min) / 2 : 1e299, Math.max(1e-6, raw >= 0.05 ? roundAt(raw, 100) : raw || 1))
  return Drag.valueSpec(
    [{ path: `/rows/${JsonPointer.escapeToken(row.label)}/values/0`, value: v0, min, max, step }],
    ([shown = v0]) => `Set ${row.label} to ${shown}`,
    { precision: step < 0.05 ? 1e6 : 100 }
  )
}
