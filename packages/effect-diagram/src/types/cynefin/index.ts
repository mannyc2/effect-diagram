/**
 * Cynefin, part 3 of 4: the diagram type, the model Schema with the Schema-free `drawable` attached. Checks,
 * salvage, agents and the board import it; a page that only draws imports `draw.ts` instead.
 *
 * ```ts
 * import { Cynefin } from "effect-diagram/types/cynefin"
 * const model = {
 *   domains: [{ id: "complex", name: "complex" }, { id: "clear", name: "clear" }],
 *   items: [{ id: "probe", domain: "complex", text: "Run a chaos experiment" }],
 *   moves: [{ id: "codified", from: "complex", to: "clear", label: "Fix codified" }]
 * }
 * const { scene } = yield* Diagram.draw(Cynefin)(model) // with Text.layerBuiltin, or your own TextMetrics
 * ```
 *
 * @since 1.0.0
 */
import * as Diagram from "../../Diagram.ts"
import { describe, drawable } from "./draw.ts"
import { Model } from "./model.ts"

export { Domain, Item, Model, Move, Name } from "./model.ts"
export type { Cynefin as Model_ } from "./model.ts"

export const Cynefin = /*#__PURE__*/ (() =>
  Diagram.make(Model, {
    ...drawable,
    describe,
    guide: {
      use: "Sorting situations by how well cause and effect can be known (complex, complicated, clear, chaotic or "
        + "confused) and showing how they move between domains.",
      avoid: "Two measures on axes (use quadrant); sets that overlap (use venn).",
      example: {
        title: "Incident response",
        domains: [{ id: "complex", name: "complex" }, { id: "clear", name: "clear" }],
        items: [{ id: "probe", domain: "complex", text: "Run a chaos experiment" }],
        moves: [{ id: "codified", from: "complex", to: "clear", label: "Fix codified" }]
      }
    }
  }))()
