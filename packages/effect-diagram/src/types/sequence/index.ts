/**
 * Sequence, part 3 of 4: the diagram type, the model Schema with the Schema-free `drawable` attached. Checks,
 * salvage, agents and the board import it; a page that only draws imports `draw.ts`, one that reads or writes
 * Mermaid imports `mermaid.ts`.
 *
 * ```ts
 * import { Sequence } from "effect-diagram/types/sequence"
 * const model = { participants: [{ id: "a" }, { id: "b" }], steps: [{ type: "message", from: "a", to: "b", text: "Hi" }] }
 * const { scene } = yield* Diagram.draw(Sequence)(model) // with Text.layerBuiltin, or your own TextMetrics
 * ```
 *
 * @since 1.0.0
 */
import * as Diagram from "../../Diagram.ts"
import { lint } from "./check.ts"
import { describe, drawable } from "./draw.ts"
import { Model } from "./model.ts"

export {
  Activation,
  Block,
  Box,
  Branch,
  kinds,
  Message,
  Model,
  Note,
  Numbering,
  Options,
  Participant,
  Step
} from "./model.ts"
export type { Sequence as Model_ } from "./model.ts"

export const Sequence = /*#__PURE__*/ (() =>
  Diagram.make(Model, {
    ...drawable,
    lint: [lint],
    describe,
    guide: {
      use:
        "Messages over time between participants: a request's path through services, a protocol, a conversation. Wrap steps in loop, alt (else), opt, par (and), critical (option) or break blocks.",
      avoid:
        "Steps and decisions without actors (flowchart), states (state), a schedule (gantt), data with fields (class or er).",
      example: {
        title: "Checkout",
        participants: [{ id: "web", label: "Web app" }, { id: "api", label: "API" }, {
          id: "bank",
          label: "Bank",
          kind: "database"
        }],
        steps: [
          { type: "message", from: "web", to: "api", text: "POST /orders", activate: true },
          { type: "alt", id: "alt1", label: "card" },
          { type: "message", from: "api", to: "bank", text: "Authorise", in: "alt1" },
          { type: "else", label: "invoice", in: "alt1" },
          { type: "note", side: "right", at: "api", text: "Invoice later", in: "alt1" },
          { type: "message", from: "api", to: "web", text: "201 Created", line: "dotted", deactivate: true }
        ]
      }
    }
  }))()
