/**
 * Architecture diagram, part 3 of 4: the diagram type, the model Schema with the Schema-free `drawable` attached. A
 * page that only draws imports `draw.ts` instead.
 *
 * ```ts
 * import { ArchitectureDiagram } from "effect-diagram/types/architecture"
 * const model = {
 *   services: [{ id: "db", icon: "database", label: "Database" }, { id: "api", icon: "server", label: "API" }],
 *   edges: [{ from: "db", fromSide: "left", to: "api", toSide: "right" }]
 * }
 * const { scene } = yield* Diagram.draw(ArchitectureDiagram)(model)
 * ```
 *
 * @since 1.0.0
 */
import * as Diagram from "../../Diagram.ts"
import { drawable } from "./draw.ts"
import { Model } from "./model.ts"

export { Edge, Group, Junction, Model, Service, Side } from "./model.ts"
export type { ArchitectureDiagram as Model_ } from "./model.ts"

export const ArchitectureDiagram = /*#__PURE__*/ (() =>
  Diagram.make(Model, {
    ...drawable,
    describe: undefined,
    guide: {
      use: "Services and the groups that hold them, wired side to side: cloud and data systems at a glance.",
      avoid: "Steps of a process (use flowchart); software parts and the people who use them (use c4).",
      example: {
        services: [
          { id: "db", icon: "database", label: "Database", group: "api" },
          { id: "server", icon: "server", label: "Server", group: "api" },
          { id: "web", icon: "internet", label: "Web" }
        ],
        groups: [{ id: "api", icon: "cloud", label: "API" }],
        edges: [
          { from: "db", fromSide: "left", to: "server", toSide: "right" },
          { from: "web", fromSide: "bottom", to: "server", toSide: "top", arrow: "to" }
        ]
      }
    }
  }))()
