/**
 * Kanban: the diagram type, the model Schema with the Schema-free `drawable` attached. Checks, salvage and agents
 * import it; a page that only draws imports `draw.ts`, and Mermaid text comes through `mermaid.ts`.
 *
 * ```ts
 * import { Kanban } from "effect-diagram/types/kanban"
 * const columns = [{ id: "todo", name: "Todo" }]
 * const drawn = Diagram.draw(Kanban)({ columns, cards: [{ name: "Write it", column: "todo" }] })
 * ```
 *
 * @since 1.0.0
 */
import * as Diagram from "../../Diagram.ts"
import { describe, drawable } from "./draw.ts"
import { Model } from "./model.ts"

export { Card, Column, Model } from "./model.ts"
export type { Kanban as Model_ } from "./model.ts"

export const Kanban = /*#__PURE__*/ (() =>
  Diagram.make(Model, {
    ...drawable,
    describe,
    guide: {
      use: "Work by stage: columns such as Todo and Done, each with its cards, their tickets, owners and priorities.",
      avoid: "Work over dates (gantt), steps that branch (flowchart), what happened when (timeline).",
      example: {
        columns: [{ id: "todo", name: "Todo" }, { id: "done", name: "Done" }],
        cards: [
          { id: "docs", name: "Write the docs", column: "todo", assigned: "knsv", priority: "High" },
          { name: "Parse the grammar", column: "done", ticket: "MC-2038" }
        ]
      }
    }
  }))()
