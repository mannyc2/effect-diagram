/**
 * XY chart, its drag: on a single-series chart, dragging a row's bar or line point varies its value (`values[0]`) so
 * the grabbed mark follows the pointer along the value axis, within the authored value axis when `y.min` and `y.max`
 * are set (else within ±10³⁰⁰); the renders draw the solved value whole so the vary reads an exact slope, and the drop
 * rounds to hundredths below 1e15 (or millionths on sub-unit scales). A page's own `Drag.onDrop` around this one maps
 * the drop first, so it sees the number as solved. Multi-series charts keep the generated drags (`Part.collection`'s
 * `value` names one field, not a series-indexed array), and every other part does too.
 *
 * @since 1.0.0
 */
import * as Drag from "../../Drag.ts"
import { escape } from "../../internal/keys.ts"
import type { XyChart } from "./model.ts"

const LARGEST = 1e300
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const roundAt = (v: number, prec: number) => (Math.abs(v) < 1e15 / prec ? Math.round(v * prec) / prec : v)

export const drag: Drag.Override<XyChart> = (generated, model, part) => {
  if (part.collection !== "rows" || model.series.length !== 1) return generated.all
  const row = model.rows.find((r) => r.label === part.id)
  const v0 = row?.values[0]
  if (row === undefined || typeof v0 !== "number" || !Number.isFinite(v0)) return generated.all
  const bound = Math.max(LARGEST, Math.abs(v0))
  const [yMin, yMax] = [model.y?.min, model.y?.max]
  const fixed = yMin !== undefined && yMax !== undefined && yMin < yMax
  const lo = fixed ? Math.min(yMin, v0) : -bound
  const hi = fixed ? Math.max(yMax, v0) : bound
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
  const maxStep = fixed ? (hi - lo) / 2 : 1e299
  const step = Math.min(maxStep, Math.max(1e-6, raw >= 0.05 ? roundAt(raw, 100) : raw > 0 ? raw : 1))
  const prec = step < 0.05 ? 1e6 : 100
  const at = `/rows/${escape(row.label)}/values/0`
  const rounded = (choice: Drag.Choice): Drag.Choice => ({
    ...choice,
    patch: choice.patch.map((
      op
    ) => ("value" in op && typeof op.value === "number" ? { ...op, value: roundAt(op.value, prec) } : op))
  })
  return Drag.vary<XyChart>({
    params: [v0],
    state: ([v = v0]) => {
      const value = Number.isFinite(v) ? clamp(v, lo, hi) : v0
      const shown = roundAt(value, prec)
      return {
        key: `value:${shown}`,
        gesture: "value",
        label: `Set ${row.label} to ${shown}`,
        patch: [{ op: "replace", path: at, value }],
        layout: []
      }
    },
    constraint: ([v = v0]) => [v - hi, lo - v],
    step: [step]
  }).pipe(Drag.onDrop(rounded))
}
