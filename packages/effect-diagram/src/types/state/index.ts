/**
 * State diagram, part 3 of 4: the diagram type, the model Schema with the Schema-free `drawable` attached. A page
 * that only draws imports `draw.ts` instead.
 *
 * ```ts
 * import { StateDiagram } from "effect-diagram/types/state"
 * const model = { states: [{ id: "start", kind: "start" }, { id: "Idle" }], transitions: [{ from: "start", to: "Idle" }] }
 * const { scene } = yield* Diagram.draw(StateDiagram)(model)
 * ```
 *
 * @since 1.0.0
 */
import * as Diagram from "../../Diagram.ts"
import { drawable } from "./draw.ts"
import { Model } from "./model.ts"

export { Kind, Model, Note, State, Transition } from "./model.ts"
export type { StateDiagram as Model_ } from "./model.ts"

export const StateDiagram = /*#__PURE__*/ (() =>
  Diagram.make(Model, {
    ...drawable,
    describe: undefined,
    guide: {
      use: "The states a thing can be in and the events that move it between them; nested and concurrent states.",
      avoid: "Steps of a process that runs once (use flowchart); messages between actors (use sequence).",
      example: {
        states: [
          { id: "start", kind: "start" },
          { id: "Idle" },
          { id: "Busy", label: "Working" },
          { id: "end", kind: "end" }
        ],
        transitions: [
          { from: "start", to: "Idle" },
          { from: "Idle", to: "Busy", label: "job" },
          { from: "Busy", to: "Idle", label: "done" },
          { from: "Idle", to: "end" }
        ]
      }
    }
  }))()
