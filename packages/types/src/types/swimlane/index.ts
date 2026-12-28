/**
 * Swimlane, part 3 of 4: the diagram type, the model Schema with the Schema-free `drawable` attached.
 *
 * ```ts
 * import { Swimlane } from "effect-diagram/types/swimlane"
 * const model = {
 *   nodes: [{ id: "pay", group: "buyer" }, { id: "ship", group: "store" }],
 *   edges: [{ from: "pay", to: "ship" }],
 *   groups: [{ id: "buyer", label: "Buyer" }, { id: "store", label: "Store" }]
 * }
 * const { scene } = yield* Diagram.draw(Swimlane, model) // with Text.layerBuiltin, or your own TextMetrics
 * ```
 *
 * @since 1.0.0
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import { unmarked } from "../flowchart/draw.ts"
import { placeless } from "./drag.ts"
import { drawable } from "./draw.ts"
import { Model } from "./model.ts"

export * from "./model.ts"

/** The model `Swimlane` draws. */
export type Swimlane = typeof Model.Type

export const Swimlane = /*#__PURE__*/ Diagram.define(Model, drawable, {
  placeless,
  unmarked,
  guide: {
    use: "Steps in lanes, a lane for each actor or stage: who does what in a process, and the hand-offs.",
    avoid: "Steps no one owns (use flowchart); messages over time between actors (use sequence).",
    example: {
      nodes: [
        { id: "order", label: "Place order", group: "buyer" },
        { id: "pack", label: "Pack", group: "store" },
        { id: "ship", label: "Ship", group: "store" }
      ],
      edges: [{ from: "order", to: "pack" }, { from: "pack", to: "ship" }],
      groups: [{ id: "buyer", label: "Buyer" }, { id: "store", label: "Store" }]
    }
  }
})
