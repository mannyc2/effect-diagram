/**
 * Quadrant chart, part 3 of 4: the diagram type, the model Schema with the Schema-free `drawable` attached. A CSV
 * table reads as its points by header (`label`, `x`, `y` and the style columns), as `Data.csv` maps the first
 * collection.
 *
 * ```ts
 * import { QuadrantChart } from "effect-diagram/types/quadrant"
 * const model = { quadrants: { topLeft: "Quick wins" }, points: [{ label: "Docs", x: 0.2, y: 0.8 }] }
 * const { scene } = yield* Diagram.draw(QuadrantChart, model) // with Text.layerBuiltin, or your own TextMetrics
 * ```
 *
 * @since 1.0.0
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import { drag, dragV1 } from "./drag.ts"
import { describe, drawable } from "./draw.ts"
import { Model } from "./model.ts"

export * from "./model.ts"
export type { QuadrantChart as Model_ } from "./model.ts"

export const QuadrantChart = /*#__PURE__*/ (() =>
  Diagram.make(Model, {
    ...drawable,
    describe,
    drag,
    dragV1,
    // dprint-ignore: a table, one row per code
    codes: [
      { code: "quadrantChart/empty", severity: "warning", summary: "The chart has no points and no quadrant names." },
      { code: "quadrantChart/class", severity: "warning", summary: "A point takes a class that is not defined: it is drawn plain.", fix: "names the nearest defined class" },
      { code: "quadrantChart/color", severity: "warning", summary: "A point's or class's colour that is not a CSS colour: the look's is drawn." }
    ],
    guide: {
      use: "Things placed by two judgements into four named groups: effort against impact, urgency against importance.",
      avoid: "Exact values (an xychart or a table), or more than a few dozen points (their labels crowd).",
      example: {
        title: "Priorities",
        xAxis: { low: "Low effort", high: "High effort" },
        yAxis: { low: "Low impact", high: "High impact" },
        quadrants: { topLeft: "Quick wins", topRight: "Big bets", bottomLeft: "Fill-ins", bottomRight: "Money pits" },
        points: [{ label: "Docs", x: 0.2, y: 0.8 }, { label: "Rewrite", x: 0.85, y: 0.7 }]
      }
    }
  }))()
