/**
 * Ishikawa, part 3 of 4: the diagram type, the model Schema with the Schema-free `drawable` attached. Checks,
 * salvage, agents and the board import it; a page that only draws imports `draw.ts` instead.
 *
 * ```ts
 * import { Ishikawa } from "effect-diagram/types/ishikawa"
 * const model = { effect: "Late delivery", causes: [{ id: "people", label: "People" }, { id: "drivers", label: "Too few drivers", parent: "people" }] }
 * const { scene } = yield* Diagram.draw(Ishikawa)(model) // with Text.layerBuiltin, or your own TextMetrics
 * ```
 *
 * @since 1.0.0
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import { describe, drawable } from "./draw.ts"
import { Model } from "./model.ts"

export * from "./model.ts"
export type { Ishikawa as Model_ } from "./model.ts"

export const Ishikawa = /*#__PURE__*/ (() =>
  Diagram.make(Model, {
    ...drawable,
    describe,
    guide: {
      use: "The causes behind one effect, sorted into categories: a problem's root causes, a fishbone for a review.",
      avoid: "Ideas around a topic (use mindmap); steps or decisions (use flowchart); sizes (use treemap).",
      example: {
        effect: "Late deliveries",
        causes: [
          { id: "people", label: "People" },
          { id: "drivers", label: "Too few drivers", parent: "people" },
          { id: "process", label: "Process" },
          { id: "routes", label: "Routes planned by hand", parent: "process" }
        ]
      }
    }
  }))()
