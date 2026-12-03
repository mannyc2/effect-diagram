/**
 * Use case diagram, part 3 of 4: the diagram type, the model Schema with the Schema-free `drawable` attached. A page
 * that only draws imports `draw.ts` instead.
 *
 * ```ts
 * import { UseCaseDiagram } from "effect-diagram/types/usecase"
 * const model = { actors: [{ id: "Customer" }], useCases: [{ id: "pay", label: "Pay" }], relationships: [{ from: "Customer", to: "pay" }] }
 * const { scene } = yield* Diagram.draw(UseCaseDiagram)(model)
 * ```
 *
 * @since 1.0.0
 */
import * as Diagram from "../../Diagram.ts"
import { drawable } from "./draw.ts"
import { Model } from "./model.ts"

export { Actor, Boundary, Data, End, Model, Note, Relationship, UseCase } from "./model.ts"
export type { UseCaseDiagram as Model_ } from "./model.ts"

export const UseCaseDiagram = /*#__PURE__*/ (() =>
  Diagram.make(Model, {
    ...drawable,
    describe: undefined,
    guide: {
      use: "Who uses a system and for what: actors, the use cases they take part in, and the systems that hold them.",
      avoid: "The order things happen in (use sequence or flowchart); the parts of a system (use class or c4).",
      example: {
        actors: [{ id: "Customer" }],
        useCases: [{ id: "browse", label: "Browse", boundary: "shop" }, { id: "pay", label: "Pay", boundary: "shop" }],
        boundaries: [{ id: "shop", label: "Shop" }],
        relationships: [{ from: "Customer", to: "browse" }, { from: "pay", to: "browse", type: "include" }]
      }
    }
  }))()
