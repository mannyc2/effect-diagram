/**
 * Class diagram, part 3 of 4: the diagram type, the model Schema with the Schema-free `drawable` attached. A page
 * that only draws imports `draw.ts` instead.
 *
 * ```ts
 * import { ClassDiagram } from "effect-diagram/types/class"
 * const model = { classes: [{ id: "Animal" }, { id: "Duck" }], relations: [{ from: "Animal", to: "Duck", tail: "triangle" }] }
 * const { scene } = yield* Diagram.draw(ClassDiagram)(model)
 * ```
 *
 * @since 1.0.0
 */
import * as Diagram from "../../Diagram.ts"
import { drawable } from "./draw.ts"
import { Model } from "./model.ts"

export { Class, End, Model, Namespace, Note, Relation } from "./model.ts"
export type { ClassDiagram as Model_ } from "./model.ts"

export const ClassDiagram = /*#__PURE__*/ (() =>
  Diagram.make(Model, {
    ...drawable,
    describe: undefined,
    guide: {
      use: "Classes with their attributes and methods, and how they relate: inheritance, composition, use.",
      avoid: "Records and their keys (use er); steps of a process (use flowchart).",
      example: {
        classes: [
          { id: "Animal", members: ["+int age", "+mate()"] },
          { id: "Duck", members: ["+swim()"] },
          { id: "Pond" }
        ],
        relations: [
          { from: "Animal", to: "Duck", tail: "triangle" },
          { from: "Pond", to: "Duck", tail: "diamond", toLabel: "*", label: "holds" }
        ]
      }
    }
  }))()
