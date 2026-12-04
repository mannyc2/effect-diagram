/**
 * Flowchart, part 3 of 4: the diagram type, the model Schema with the Schema-free `drawable` attached. Checks,
 * salvage, agents and the board import it; a page that only draws imports `draw.ts` instead.
 *
 * ```ts
 * import { Flowchart } from "effect-diagram/types/flowchart"
 * const model = { nodes: [{ id: "a" }, { id: "b" }], edges: [{ from: "a", to: "b" }] }
 * const { scene } = yield* Diagram.draw(Flowchart)(model) // with Text.layerBuiltin, or your own TextMetrics
 * ```
 *
 * @since 1.0.0
 */
import * as Diagram from "../../Diagram.ts"
import { drawable } from "./draw.ts"
import { describe } from "./drawing.ts"
import { Model } from "./model.ts"

export { Edge, Group, Model, Node, Shape } from "./model.ts"
export type { Flowchart as Model_ } from "./model.ts"

export const Flowchart = /*#__PURE__*/ (() =>
  Diagram.make(Model, {
    ...drawable,
    describe,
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
  }))()
