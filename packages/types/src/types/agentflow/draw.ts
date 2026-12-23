/**
 * Agent flow. A step is drawn in its kind's shape: a task rounded, a tool a subroutine, an input a parallelogram, a
 * decision a diamond, a reference document a lined document, an action a hexagon, a connector a cylinder. A flow is a
 * group round its steps; a collapsed one is a box that says how many steps it holds, the lines to them drawn to it.
 * A line that follows is solid with an arrow, one that reads dotted with no ends, one that fails solid with a cross.
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import { graph, lines, parts } from "@effect-diagram/core/kit/Table"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import type { AgentFlow } from "./model.ts"

// dprint-ignore: a table
const SHAPES = {
  task: "round", tool: "subroutine", input: "parallelogram", decision: "diamond", refdoc: "lin-doc", action: "hexagon",
  connector: "cylinder"
} as const
const LINES = {
  sequence: {},
  reference: { line: "dotted", head: "none" },
  failure: { head: "cross" }
} as const

/** The outermost collapsed flow among a flow and those round it. */
const closed = ({ flows = [] }: AgentFlow, id: string | undefined, depth = 0): string | undefined => {
  const flow = Option.getOrUndefined(Array.findFirst(flows, (f) => f.id === id))
  if (flow === undefined || depth > flows.length) return undefined
  return closed({ steps: [], lines: [], flows }, flow.parent, depth + 1) ??
    (flow.collapsed === true ? flow.id : undefined)
}

export const drawable: Diagram.Drawable<AgentFlow> = /*#__PURE__*/ graph<AgentFlow>({
  name: "agentflow",
  kind: "agent flow",
  counts: (m) => [[m.steps.length, "step", "steps"], [m.lines.length, "line", "lines"]],
  within: (m) => [m.flows?.length ?? 0, "flow", "flows"],
  names: ({ flows = [], steps }) => (flows.length === 0 ? steps : flows),
  parts: (model) => [
    ...parts(
      "steps",
      model.steps,
      ({ flow, kind = "task" }) => closed(model, flow) ?? { in: flow, shape: SHAPES[kind] }
    ),
    ...parts("flows", model.flows, (f) => {
      const round = closed(model, f.parent)
      if (round !== undefined || f.collapsed !== true) return round ?? { holds: true }
      const n = Array.countBy(model.steps, (s) => closed(model, s.flow) === f.id)
      return { sections: [[[`${n} step${n === 1 ? "" : "s"}`]]] }
    })
  ],
  lines: (m) => lines("lines", "line", m.lines, ({ kind = "sequence" }) => LINES[kind])
})
