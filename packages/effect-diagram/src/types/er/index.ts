/**
 * Entity-relationship diagram, part 3 of 4: the diagram type, the model Schema with the Schema-free `drawable`
 * attached. A page that only draws imports `draw.ts` instead.
 *
 * ```ts
 * import { ErDiagram } from "effect-diagram/types/er"
 * const model = { entities: [{ id: "Customer" }, { id: "Order" }], relationships: [{ from: "Customer", to: "Order", fromCardinality: "only-one", toCardinality: "zero-or-more" }] }
 * const { scene } = yield* Diagram.draw(ErDiagram)(model)
 * ```
 *
 * @since 1.0.0
 */
import * as Diagram from "../../Diagram.ts"
import { drawable } from "./draw.ts"
import { Model } from "./model.ts"

export { Attribute, Cardinality, Entity, Frame, Model, Relationship } from "./model.ts"
export type { ErDiagram as Model_ } from "./model.ts"

export const ErDiagram = /*#__PURE__*/ (() =>
  Diagram.make(Model, {
    ...drawable,
    describe: undefined,
    guide: {
      use: "Records and their keys, and how many of one relate to how many of another: a database's tables.",
      avoid: "Classes with methods and inheritance (use class); steps of a process (use flowchart).",
      example: {
        entities: [{ id: "Customer", attributes: [{ type: "int", name: "id", keys: ["PK"] }] }, { id: "Order" }],
        relationships: [{ from: "Customer", to: "Order", fromCardinality: "only-one", toCardinality: "zero-or-more" }]
      }
    }
  }))()
