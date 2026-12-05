/**
 * Event modeling: the diagram type, the model Schema with the Schema-free `drawable` attached. Checks, salvage and
 * agents import it; a page that only draws imports `draw.ts`, and Mermaid text comes through `mermaid.ts`.
 *
 * ```ts
 * import { EventModeling } from "effect-diagram/types/eventmodeling"
 * const frames = [{ id: "01", kind: "ui", entity: "CartUI" }, { id: "02", kind: "command", entity: "AddItem" }]
 * const drawn = Diagram.draw(EventModeling)({ frames })
 * ```
 *
 * @since 1.0.0
 */
import * as Diagram from "../../Diagram.ts"
import { describe, drawable } from "./draw.ts"
import { Model } from "./model.ts"

export { Data, Frame, Kind, Model, Note, Specification } from "./model.ts"
export type { EventModeling as Model_ } from "./model.ts"

export const EventModeling = /*#__PURE__*/ (() =>
  Diagram.make(Model, {
    ...drawable,
    describe,
    // dprint-ignore: a table, one row per code
    codes: [
      { code: "eventmodeling/dropped-ref", severity: "warning", summary: "A source, data block, note or specification that names no part, dropped on read." }
    ],
    guide: {
      use:
        "A system over time: screens and automations, the commands they send, the events those record and the read models built from them, in lanes.",
      avoid: "Messages between actors (sequence), work over dates (gantt), steps that branch (flowchart).",
      example: {
        frames: [
          { id: "01", kind: "ui", entity: "CartUI" },
          { id: "02", kind: "command", entity: "AddItem", ref: "AddItem01" },
          { id: "03", kind: "event", entity: "Cart.ItemAdded" },
          { id: "04", kind: "readmodel", entity: "CartItems", sources: ["03"] }
        ],
        data: [{ id: "AddItem01", value: "description: 'john'\nprice: 20.4" }]
      }
    }
  }))()
