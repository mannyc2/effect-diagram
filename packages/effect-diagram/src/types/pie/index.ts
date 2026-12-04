/**
 * Pie, part 3 of 4: the diagram type, the model Schema with the Schema-free `drawable` attached. Checks, salvage,
 * agents and the board import it; a page that only draws imports `draw.ts` instead.
 *
 * ```ts
 * import { Pie } from "effect-diagram/types/pie"
 * const model = { slices: [{ label: "Dogs", value: 386 }, { label: "Cats", value: 85 }] }
 * const { scene } = yield* Diagram.draw(Pie)(model) // with Text.metricsBuiltin, or your own TextMetrics
 * ```
 *
 * @since 1.0.0
 */
import * as Diagram from "../../Diagram.ts"
import { describe, drawable } from "./draw.ts"
import { Model } from "./model.ts"

export { Model, Slice } from "./model.ts"
export type { Pie as Model_ } from "./model.ts"

export const Pie = /*#__PURE__*/ (() =>
  Diagram.make(Model, {
    ...drawable,
    describe,
    codes: [
      { code: "pie/no-slices", severity: "warning", summary: "The pie has no slices." },
      { code: "pie/empty", severity: "warning", summary: "Every slice is 0: the pie is drawn empty." }
    ],
    guide: {
      use: "Shares of one whole, a few parts: votes, a budget split, file types by size.",
      avoid: "Values that are not parts of a whole, or comparing sizes closely (an xychart's bars read more exactly).",
      example: {
        title: "Pets adopted",
        slices: [{ label: "Dogs", value: 386 }, { label: "Cats", value: 85 }, { label: "Rats", value: 15 }]
      }
    }
  }))()
