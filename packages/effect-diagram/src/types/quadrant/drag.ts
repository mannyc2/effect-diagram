/**
 * Quadrant chart, its drag: a point moves in x and y at once. `Part.collection`'s `value` names one number, so a
 * point's two are a `Drag.vary` of its own, solved so the dot sits under the pointer and kept inside the chart (0 to
 * 1 on each axis); the keyboard nudges each by 0.05. The vary reads its slope off the renders, so each render draws
 * the numbers it was asked for, to a billionth; the drop rounds them to thousandths, under a pixel at the widths the
 * chart takes. A page's own `Drag.onDrop` around this one maps the drop first, so it sees the numbers as solved.
 * Every other part keeps the generated drags.
 *
 * @since 1.0.0
 */
import * as Drag from "../../Drag.ts"
import { escape } from "../../internal/keys.ts"
import type { QuadrantChart } from "./model.ts"

const fine = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 1e9) / 1e9
const round = (v: number) => Math.round(v * 1000) / 1000

/** The drop: each number the drag set, to thousandths. */
const rounded = (choice: Drag.Choice): Drag.Choice => ({
  ...choice,
  patch: choice.patch.map((
    op
  ) => ("value" in op && typeof op.value === "number" ? { ...op, value: round(op.value) } : op))
})

export const drag: Drag.Override<QuadrantChart> = (generated, model, part) => {
  const p = part.collection === "points" ? model.points.find((q) => q.label === part.id) : undefined
  if (p === undefined) return generated.all
  const at = (field: "x" | "y") => `/points/${escape(p.label)}/${field}`
  return Drag.vary<QuadrantChart>({
    params: [p.x, p.y],
    state: ([x = p.x, y = p.y]) => {
      const [across, up] = [fine(x), fine(y)]
      return {
        key: `value:${round(across)},${round(up)}`,
        gesture: "value",
        label: `Set ${p.label} to ${round(across)} across and ${round(up)} up`,
        patch: [{ op: "replace", path: at("x"), value: across }, { op: "replace", path: at("y"), value: up }],
        layout: []
      }
    },
    constraint: ([x = 0, y = 0]) => [-x, x - 1, -y, y - 1],
    step: [0.05, 0.05]
  }).pipe(Drag.onDrop(rounded))
}
