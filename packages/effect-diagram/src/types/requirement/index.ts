/**
 * Requirement diagram, part 3 of 4: the diagram type, the model Schema with the Schema-free `drawable` attached. A
 * page that only draws imports `draw.ts` instead.
 *
 * ```ts
 * import { RequirementDiagram } from "effect-diagram/types/requirement"
 * const model = { requirements: [{ id: "pay", text: "Orders are paid online" }], elements: [{ id: "shop" }], relations: [{ from: "shop", to: "pay", type: "satisfies" }] }
 * const { scene } = yield* Diagram.draw(RequirementDiagram)(model)
 * ```
 *
 * @since 1.0.0
 */
import * as Diagram from "../../Diagram.ts"
import { drawable } from "./draw.ts"
import { Model } from "./model.ts"

export { Element, Kind, Model, Relation, RelationType, Requirement } from "./model.ts"
export type { RequirementDiagram as Model_ } from "./model.ts"

export const RequirementDiagram = /*#__PURE__*/ (() =>
  Diagram.make(Model, {
    ...drawable,
    describe: undefined,
    guide: {
      use: "Requirements, how they are verified and their risk, and the parts of a system that satisfy or test them.",
      avoid: "Records and their keys (use er); steps of a process (use flowchart).",
      example: {
        requirements: [{ id: "pay", number: "1", text: "Orders are paid online", risk: "high", verification: "test" }],
        elements: [{ id: "shop", type: "service" }],
        relations: [{ from: "shop", to: "pay", type: "satisfies" }]
      }
    }
  }))()
