/**
 * Agent flow, part 3 of 4: the diagram type, the model Schema with the Schema-free `drawable` attached.
 *
 * ```ts
 * import { AgentFlow } from "effect-diagram/types/agentflow"
 * const model = {
 *   steps: [{ id: "brief", kind: "input" }, { id: "draft", flow: "writer" }, { id: "search", kind: "tool", flow: "writer" }],
 *   flows: [{ id: "writer", label: "Writer" }],
 *   lines: [{ from: "brief", to: "draft" }, { from: "draft", to: "search" }]
 * }
 * const { scene } = yield* Diagram.draw(AgentFlow)(model) // with Text.layerBuiltin, or your own TextMetrics
 * ```
 *
 * @since 1.0.0
 */
import * as Diagram from "../../Diagram.ts"
import { drawable } from "./draw.ts"
import { Model } from "./model.ts"

export { Flow, Kind, Line, Model, Step } from "./model.ts"
export type { AgentFlow as Model_ } from "./model.ts"

export const AgentFlow = /*#__PURE__*/ (() =>
  Diagram.make(Model, {
    ...drawable,
    describe: undefined,
    guide: {
      use: "The work of agents: their tasks and tool calls, what they read, decide and do, and the hand-offs.",
      avoid: "Steps no agent or tool takes (use flowchart); messages over time between actors (use sequence).",
      example: {
        steps: [
          { id: "brief", label: "Release brief", kind: "input" },
          { id: "draft", label: "Draft the notes", flow: "writer" },
          { id: "search", label: "changelog_search", kind: "tool", flow: "writer" }
        ],
        flows: [{ id: "writer", label: "Drafting agent" }],
        lines: [{ from: "brief", to: "draft" }, { from: "draft", to: "search" }]
      }
    }
  }))()
