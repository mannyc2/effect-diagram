/**
 * Flowchart, part 3 of 4: the diagram type, the model Schema with the Schema-free `drawable` attached. Checks,
 * salvage, agents and the board import it; a page that only draws imports `draw.ts` instead.
 *
 * ```ts
 * import { Flowchart } from "effect-diagram/types/flowchart"
 * const model = { nodes: [{ id: "a" }, { id: "b" }], edges: [{ from: "a", to: "b" }] }
 * const { scene } = yield* Diagram.draw(Flowchart, model) // with Text.layerBuiltin, or your own TextMetrics
 * ```
 *
 * @since 1.0.0
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import { drawable, unmarked } from "./draw.ts"
import { Model } from "./model.ts"

export * from "./model.ts"

/** The model `Flowchart` draws. */
export type Flowchart = typeof Model.Type

export const Flowchart = /*#__PURE__*/ Diagram.define(Model, drawable, {
  unmarked,
  guide: {
    use: "Steps and decisions joined by arrows: a process, a pipeline, a decision tree.",
    avoid: "Messages over time between a few actors (use sequence); dates (use gantt or timeline).",
    example: {
      nodes: [
        { id: "write", label: "Write the model" },
        { id: "check", label: "Check", shape: "diamond" },
        { id: "draw", label: "Draw" }
      ],
      edges: [{ from: "write", to: "check" }, { from: "check", to: "draw", label: "ok" }]
    }
  }
})
