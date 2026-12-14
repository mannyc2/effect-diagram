/**
 * Quadrant chart, its drag: a point moves in x and y inside `[0, 1]` with `0.05` keyboard steps, rendered to 1e-9 for
 * smooth slopes and rounded to thousandths on drop.
 *
 * @since 1.0.0
 */
import * as Drag from "@effect-diagram/drag/DragV1"
import * as Array from "effect/Array"
import * as JsonPointer from "effect/JsonPointer"
import * as Option from "effect/Option"
import type { QuadrantChart } from "./model.ts"

/** The v1 drag, `Diagram.Options.dragV1`, for the old path until its callers move: deleted before M2 closes. */
export const dragV1: Drag.Override<QuadrantChart> = (generated, model, part) =>
  Option.match(
    part.collection === "points" ? Array.findFirst(model.points, (q) => q.label === part.id) : Option.none(),
    {
      onNone: () => generated.all,
      onSome: (p) => {
        const at = (field: "x" | "y") => `/points/${JsonPointer.escapeToken(p.label)}/${field}`
        return Drag.valueSpec(
          [
            { path: at("x"), value: p.x, min: 0, max: 1, step: 0.05 },
            { path: at("y"), value: p.y, min: 0, max: 1, step: 0.05 }
          ],
          ([x = p.x, y = p.y]) => `Set ${p.label} to ${x} across and ${y} up`,
          { precision: 1000, fine: 1e9 }
        )
      }
    }
  )
