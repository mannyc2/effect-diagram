/**
 * Block diagram, part 3 of 4: the diagram type, the model Schema with the Schema-free `drawable` attached. A page
 * that only draws imports `draw.ts` instead.
 *
 * ```ts
 * import { BlockDiagram } from "effect-diagram/types/block"
 * const model = {
 *   columns: 3,
 *   blocks: [{ id: "a", label: "Web" }, { kind: "space" }, { id: "b", label: "Database", shape: "cylinder" }],
 *   edges: [{ from: "a", to: "b" }]
 * }
 * const { scene } = yield* Diagram.draw(BlockDiagram)(model)
 * ```
 *
 * @since 1.0.0
 */
import * as Diagram from "../../Diagram.ts"
import { drawable } from "./draw.ts"
import { Model } from "./model.ts"

export { Block, Edge, Model, Shape, Way } from "./model.ts"
export type { BlockDiagram as Model_ } from "./model.ts"

export const BlockDiagram = /*#__PURE__*/ (() =>
  Diagram.make(Model, {
    ...drawable,
    describe: undefined,
    guide: {
      use: "Parts set out in rows and columns as the author places them: a system's layers, a board of blocks.",
      avoid: "Steps that follow from each other (use flowchart); services wired by their sides (use architecture).",
      example: {
        columns: 3,
        blocks: [
          { id: "web", label: "Web" },
          { id: "to", label: "calls", points: ["right"] },
          { id: "api", label: "API" },
          { id: "stores", kind: "group", span: 3, columns: 2 },
          { id: "db", label: "Database", shape: "cylinder", parent: "stores" },
          { id: "cache", label: "Cache", parent: "stores" }
        ],
        edges: [{ from: "api", to: "stores" }]
      }
    }
  }))()
