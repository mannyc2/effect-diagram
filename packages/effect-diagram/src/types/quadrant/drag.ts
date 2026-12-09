/**
 * Quadrant chart, its drag: a point moves in x and y inside `[0, 1]` with `0.05` keyboard steps, rendered to 1e-9 for
 * smooth slopes and rounded to thousandths on drop.
 *
 * @since 1.0.0
 */
import * as JsonPointer from "effect/JsonPointer"
import type * as Drag from "../../Drag.ts"
import { valueSpec } from "../../internal/board/dragGen.ts"
import type { QuadrantChart } from "./model.ts"

export const drag: Drag.Override<QuadrantChart> = (generated, model, part) => {
  const p = part.collection === "points" ? model.points.find((q) => q.label === part.id) : undefined
  if (p === undefined) return generated.all
  const at = (field: "x" | "y") => `/points/${JsonPointer.escapeToken(p.label)}/${field}`
  return valueSpec(
    [
      { path: at("x"), value: p.x, min: 0, max: 1, step: 0.05 },
      { path: at("y"), value: p.y, min: 0, max: 1, step: 0.05 }
    ],
    ([x = p.x, y = p.y]) => `Set ${p.label} to ${x} across and ${y} up`,
    { precision: 1000, fine: 1e9 }
  )
}
