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
    // dprint-ignore: a table, one row per code
    codes: [
      { code: "sequence/split-block", severity: "error", summary: "A step in a block that ended before it: a block holds the steps right after it.", fix: "puts the step in the block open there, or out of any block" },
      { code: "sequence/not-a-block", severity: "error", summary: "A step in a block that no earlier step opens.", fix: "puts the step in the block open there, or out of any block" },
      { code: "sequence/wrong-branch", severity: "error", summary: "A branch in a block that does not take it: else belongs in an alt, and in a par, option in a critical.", fix: "makes it the branch its block takes" },
      { code: "sequence/created-twice", severity: "error", summary: "A message creates a participant that took part before it.", fix: "removes the create" },
      { code: "sequence/inactive", severity: "error", summary: "A deactivation of a participant with no activation to end.", fix: "removes the message's deactivate" },
      { code: "sequence/note-participants", severity: "error", summary: "A note beside a participant names two: only a note over takes two.", fix: "keeps the first participant" },
      { code: "sequence/no-participants", severity: "warning", summary: "The diagram has no participants." },
      { code: "sequence/over-without-par", severity: "warning", summary: "Only a par runs its parts over each other: over on another block is ignored.", fix: "removes it" },
      { code: "sequence/destroyed-by-itself", severity: "warning", summary: "A participant ends its own life in a message to itself." },
      { code: "sequence/participant-in-two-boxes", severity: "error", summary: "A participant declared in two boxes." }
    ],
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
