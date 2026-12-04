/**
 * Venn diagram, part 3 of 4: the diagram type, the model Schema with the Schema-free `drawable` attached. A CSV
 * table reads as its sets by header (`id`, `label`, `size`), as `Data.csv` maps the first collection.
 *
 * ```ts
 * import { Venn } from "effect-diagram/types/venn"
 * const model = { sets: [{ id: "A" }, { id: "B" }], overlaps: [{ sets: ["A", "B"], label: "Both" }] }
 * const { scene } = yield* Diagram.draw(Venn)(model) // with Text.metricsBuiltin, or your own TextMetrics
 * ```
 *
 * @since 1.0.0
 */
import * as Diagram from "../../Diagram.ts"
import { describe, drawable } from "./draw.ts"
import { Model } from "./model.ts"

export { Model, Overlap, Rule, Text, VennSet } from "./model.ts"
export type { Venn as Model_ } from "./model.ts"

export const Venn = /*#__PURE__*/ (() =>
  Diagram.make(Model, {
    ...drawable,
    describe,
    // dprint-ignore: a table, one row per code
    codes: [
      { code: "venn/empty", severity: "warning", summary: "The diagram has no sets." },
      { code: "venn/size", severity: "warning", summary: "A set or overlap whose size is not above 0." },
      { code: "venn/big", severity: "warning", summary: "An overlap larger than its smallest set.", fix: "makes it the size of its smallest set" },
      { code: "venn/style", severity: "warning", summary: "A style on no set, overlap or text." },
      { code: "venn/color", severity: "warning", summary: "A style's colour that is not a CSS colour." }
    ],
    guide: {
      use: "What two or three groups share and what is each one's own: skills, features, audiences.",
      avoid: "More than three or four sets (the regions get too small to read), or exact counts (a table).",
      example: {
        title: "What makes a good feature",
        sets: [{ id: "Desirable" }, { id: "Feasible" }, { id: "Viable" }],
        overlaps: [{ sets: ["Desirable", "Feasible", "Viable"], label: "Ship it" }]
      }
    }
  }))()
