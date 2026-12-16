/**
 * Wardley map, part 3 of 4: the diagram type, the model Schema with the Schema-free `drawable` attached. Checks,
 * salvage, agents and the board import it; a page that only draws imports `draw.ts` instead.
 *
 * ```ts
 * import { Wardley } from "effect-diagram/types/wardley"
 * const model = {
 *   nodes: [{ id: "tea", label: "Cup of tea", visibility: 80, evolution: 70 }, { id: "water", visibility: 50, evolution: 85 }],
 *   links: [{ from: "tea", to: "water" }]
 * }
 * const { scene } = yield* Diagram.draw(Wardley, model) // with Text.layerBuiltin, or your own TextMetrics
 * ```
 *
 * @since 1.0.0
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import { placeless } from "./drag.ts"
import { describe, drawable } from "./draw.ts"
import { Model } from "./model.ts"

export * from "./model.ts"
export type { Wardley as Model_ } from "./model.ts"

export const Wardley = /*#__PURE__*/ (() =>
  Diagram.make(Model, {
    ...drawable,
    describe,
    placeless,
    guide: {
      use: "Strategy: what a user need depends on, placed by how visible each part is and how far it has evolved.",
      avoid: "Steps in order (use flowchart); a plain two-axis rating (use quadrantChart); sizes (use treemap).",
      example: {
        title: "Tea shop",
        nodes: [
          { id: "business", label: "Business", kind: "anchor", visibility: 95, evolution: 63 },
          { id: "tea", label: "Cup of tea", visibility: 79, evolution: 61 },
          { id: "water", label: "Hot water", visibility: 52, evolution: 80 },
          { id: "kettle", label: "Kettle", visibility: 43, evolution: 35, evolve: 62 }
        ],
        links: [{ from: "business", to: "tea" }, { from: "tea", to: "water" }, { from: "water", to: "kettle" }]
      }
    }
  }))()
