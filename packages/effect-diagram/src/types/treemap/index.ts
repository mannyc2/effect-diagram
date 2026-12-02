/**
 * Treemap, part 3 of 4: the diagram type, the model Schema with the Schema-free `drawable` attached. Checks,
 * salvage, agents and the board import it; a page that only draws imports `draw.ts` instead.
 *
 * ```ts
 * import { Treemap } from "effect-diagram/types/treemap"
 * const model = { nodes: [{ id: "web" }, { id: "api", parent: "web", value: 30 }, { id: "ui", parent: "web", value: 70 }] }
 * const { scene } = yield* Diagram.draw(Treemap)(model) // with Text.layerBuiltin, or your own TextMetrics
 * ```
 *
 * @since 1.0.0
 */
import * as Diagram from "../../Diagram.ts"
import { drawable } from "./draw.ts"
import { Model } from "./model.ts"

export { Model, Node } from "./model.ts"
export type { Treemap as Model_ } from "./model.ts"

export const Treemap = /*#__PURE__*/ (() =>
  Diagram.make(Model, {
    ...drawable,
    describe: undefined,
    guide: {
      use: "Sizes of the parts of a whole, nested: a budget by department, disk use by folder, sales by region.",
      avoid:
        "Nesting without sizes (use treeView or mindmap); shares of one level (use pie); change over time (use xyChart).",
      example: {
        title: "Budget",
        valueFormat: "$,",
        nodes: [
          { id: "ops", name: "Operations" },
          { id: "salaries", name: "Salaries", parent: "ops", value: 700000 },
          { id: "equipment", name: "Equipment", parent: "ops", value: 200000 },
          { id: "marketing", name: "Marketing", value: 400000 }
        ]
      }
    }
  }))()
