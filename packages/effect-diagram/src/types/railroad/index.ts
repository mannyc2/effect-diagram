/**
 * Railroad, part 3 of 4: the diagram type, the model Schema with the Schema-free `drawable` attached. Checks,
 * salvage, agents and the board import it; a page that only draws imports `draw.ts` instead.
 *
 * ```ts
 * import { Railroad } from "effect-diagram/types/railroad"
 * const digit = { type: "choice", alternatives: [{ type: "terminal", value: "0" }, { type: "terminal", value: "1" }] }
 * const model = { rules: [{ id: "digit", name: "digit", definition: digit }] }
 * const { scene } = yield* Diagram.draw(Railroad)(model) // with Text.layerBuiltin, or your own TextMetrics
 * ```
 *
 * @since 1.0.0
 */
import * as Diagram from "../../Diagram.ts"
import { describe, drawable } from "./draw.ts"
import { Model } from "./model.ts"

export { Model, Node, Notation, Rule } from "./model.ts"
export type { Railroad as Model_ } from "./model.ts"

export const Railroad = /*#__PURE__*/ (() =>
  Diagram.make(Model, {
    ...drawable,
    describe,
    guide: {
      use: "A grammar's rules as tracks: what may follow what, what is optional, what repeats.",
      avoid: "Steps with decisions (use flowchart); states and their events (use state).",
      example: {
        title: "Numbers",
        notation: "ebnf",
        rules: [{
          id: "number",
          name: "number",
          definition: {
            type: "sequence",
            elements: [
              { type: "optional", element: { type: "terminal", value: "-" } },
              { type: "repetition", element: { type: "nonterminal", name: "digit" }, min: 1 }
            ]
          }
        }, {
          id: "digit",
          name: "digit",
          definition: {
            type: "choice",
            alternatives: [{ type: "terminal", value: "0" }, { type: "terminal", value: "1" }]
          }
        }]
      }
    }
  }))()
