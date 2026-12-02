/**
 * Mind map, part 3 of 4: the diagram type, the model Schema with the Schema-free `drawable` attached. Checks,
 * salvage, agents and the board import it; a page that only draws imports `draw.ts` instead.
 *
 * ```ts
 * import { Mindmap } from "effect-diagram/types/mindmap"
 * const model = { nodes: [{ id: "plan" }, { id: "people", parent: "plan" }, { id: "budget", parent: "plan" }] }
 * const { scene } = yield* Diagram.draw(Mindmap)(model) // with Text.layerBuiltin, or your own TextMetrics
 * ```
 *
 * @since 1.0.0
 */
import * as Diagram from "../../Diagram.ts"
import { drawable } from "./draw.ts"
import { Model } from "./model.ts"

export { Model, Node, Shape } from "./model.ts"
export type { Mindmap as Model_ } from "./model.ts"

export const Mindmap = /*#__PURE__*/ (() =>
  Diagram.make(Model, {
    ...drawable,
    describe: undefined,
    guide: {
      use: "Ideas branching from one topic: a brainstorm, an outline, the parts of a subject.",
      avoid: "Steps in order or decisions (use flowchart); files and folders (use treeView); sizes (use treemap).",
      example: {
        nodes: [
          { id: "launch", label: "Launch plan" },
          { id: "people", label: "People", parent: "launch" },
          { id: "hire", label: "Hire two engineers", parent: "people" },
          { id: "budget", label: "Budget", parent: "launch" },
          { id: "dates", label: "Dates", parent: "launch", shape: "rounded" }
        ]
      }
    }
  }))()
