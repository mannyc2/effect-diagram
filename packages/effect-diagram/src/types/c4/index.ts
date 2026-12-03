/**
 * C4 diagram, part 3 of 4: the diagram type, the model Schema with the Schema-free `drawable` attached. A page that
 * only draws imports `draw.ts` instead.
 *
 * ```ts
 * import { C4Diagram } from "effect-diagram/types/c4"
 * const model = {
 *   elements: [
 *     { id: "customer", label: "Customer", kind: "person" },
 *     { id: "bank", label: "Internet Banking", kind: "system", boundary: "b" }
 *   ],
 *   boundaries: [{ id: "b", label: "Big Bank", kind: "enterprise" }],
 *   relations: [{ from: "customer", to: "bank", label: "Uses", technology: "HTTPS" }]
 * }
 * const { scene } = yield* Diagram.draw(C4Diagram)(model)
 * ```
 *
 * @since 1.0.0
 */
import * as Diagram from "../../Diagram.ts"
import { drawable } from "./draw.ts"
import { Model } from "./model.ts"

export { Boundary, Element, Kind, Level, Model, Relation } from "./model.ts"
export type { C4Diagram as Model_ } from "./model.ts"

export const C4Diagram = /*#__PURE__*/ (() =>
  Diagram.make(Model, {
    ...drawable,
    describe: undefined,
    guide: {
      use:
        "A piece of software at one zoom: the people who use it, its systems, containers or components, and how they talk.",
      avoid: "Steps in order (use flowchart or sequence); a grid the author lays out by hand (use block).",
      example: {
        level: "container",
        elements: [
          { id: "customer", label: "Customer", kind: "person", description: "Holds an account" },
          { id: "web", label: "Web app", kind: "container", technology: "React", boundary: "bank" },
          { id: "db", label: "Database", kind: "container", variant: "database", boundary: "bank" },
          { id: "mail", label: "E-mail", kind: "system", external: true }
        ],
        boundaries: [{ id: "bank", label: "Internet Banking", kind: "system" }],
        relations: [
          { from: "customer", to: "web", label: "Uses", technology: "HTTPS" },
          { from: "web", to: "db", label: "Reads and writes", technology: "SQL" },
          { from: "web", to: "mail", label: "Sends e-mails with" }
        ]
      }
    }
  }))()
