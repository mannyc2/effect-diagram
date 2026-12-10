/**
 * Agent flow, part 2 of 4: the drawing and its forms. Type-only imports of the model: no Schema here.
 *
 * A step is drawn in its kind's shape: a task rounded, a tool a subroutine, an input a parallelogram, a decision a
 * diamond, a reference document a lined document, an action a hexagon, a connector a cylinder. A flow is a group
 * round its steps; a collapsed one is a box that says how many steps it holds, the lines to them drawn to it and
 * what it hides reported `omitted`. A line that follows is solid with an arrow, one that reads dotted with no ends,
 * one that fails solid with a cross.
 *
 * Forms and engines: the graph kit's (tall, wide, narrow, stacked; layered and manual, and grid when the host offers it
 * by name with `Layout.register([Layout.grid])`).
 *
 * @since 1.0.0
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import { counted } from "@effect-diagram/core/kit/Draw"
import * as Kit from "@effect-diagram/core/kit/Graph"
import * as Part from "@effect-diagram/doc/Part"
import type * as Problem from "@effect-diagram/doc/Problem"
import * as Array from "effect/Array"
import * as String from "effect/String"
import type { AgentFlow } from "./model.ts"

// dprint-ignore: a table
const SHAPES = {
  task: "round", tool: "subroutine", input: "parallelogram", decision: "diamond", refdoc: "lin-doc", action: "hexagon",
  connector: "cylinder"
} as const
const LINES = { sequence: ["solid", "arrow"], reference: ["dotted", "none"], failure: ["solid", "cross"] } as const

/** Alt text: the title, the counts, and the flows. */
export const describe = (model: AgentFlow): string => {
  const flows = Array.map(model.flows ?? [], (f) => f.label ?? f.id)
  const head = model.title === undefined ? "An agent flow" : `${model.title}: an agent flow`
  const counts = `${counted(model.steps.length, "step", "steps")} and ${counted(model.lines.length, "line", "lines")}`
  return `${head} of ${counts}${
    flows.length === 0 ? "" : ` in ${counted(flows.length, "flow", "flows")}: ${Array.join(flows, ", ")}`
  }.`
}

export const drawing: Diagram.Drawing<AgentFlow> = (model, context) => {
  const flows = new Map(Array.map(model.flows ?? [], (f) => [f.id, f]))
  const steps = new Map(Array.map(model.steps, (s) => [s.id, s]))
  const key = (id: string | undefined) => (id !== undefined && flows.has(id) ? `flows/${id}` : undefined)
  // The outermost collapsed flow among a flow and those round it.
  const hidden = (id: string | undefined): string | undefined => {
    let out: string | undefined
    for (let f = flows.get(id ?? ""), n = 0; f !== undefined && n < flows.size; f = flows.get(f.parent ?? ""), n++) {
      if (f.collapsed === true) out = f.id
    }
    return out
  }
  const problems: Array<Problem.Problem> = []
  const omit = (at: string, why: string) => Kit.omit(problems, at, why)
  const held = new Map<string, number>()
  const nodes = Array.flatMap(model.steps, (s): Array<Kit.NodeSpec> => {
    const box = hidden(s.flow)
    if (box === undefined) {
      const shape = SHAPES[s.kind ?? "task"]
      return [{ key: `steps/${s.id}`, id: s.id, element: s, label: s.label ?? s.id, shape, group: key(s.flow) }]
    }
    held.set(box, (held.get(box) ?? 0) + 1)
    omit(`/steps/${s.id}`, `${s.id} is inside the collapsed flow ${box}; it is not drawn`)
    return []
  })
  const groups: Array<Kit.GroupSpec> = []
  for (const f of flows.values()) {
    const [box, n] = [hidden(f.parent), held.get(f.id) ?? 0]
    const part = { key: `flows/${f.id}`, id: f.id, element: f, label: f.label ?? f.id }
    if (box !== undefined) omit(`/flows/${f.id}`, `${f.id} is inside the collapsed flow ${box}; it is not drawn`)
    else if (f.collapsed !== true) groups.push({ ...part, parent: key(f.parent) })
    else nodes.push({ ...part, shape: "box", group: key(f.parent), sections: [[[`${n} step${n === 1 ? "" : "s"}`]]] })
  }
  // A line's end: its step or flow, or the collapsed flow that hides it.
  const end = (id: string): string | undefined => {
    const box = hidden(steps.has(id) ? steps.get(id)?.flow : id)
    return box !== undefined ? `flows/${box}` : steps.has(id) ? `steps/${id}` : key(id)
  }
  const keys = Part.keysOf(model.lines, { key: "lines", ends: ["from", "to"] })
  const edges = Array.flatMap(model.lines, (l, i): Array<Kit.EdgeSpec> => {
    const [from, to, k = ""] = [end(l.from), end(l.to), keys[i]]
    if (from === undefined || to === undefined) omit(`/lines/${k}`, `the line ${k} names no part; it is not drawn`)
    else if (from === to && String.startsWith(from, "flows/")) {
      omit(`/lines/${k}`, `the line ${k} is inside ${String.slice(from, 6)}`)
    } else {
      const [line, head] = LINES[l.kind ?? "sequence"]
      return [{ key: `lines/${k}`, id: k, element: l, from, to, label: l.label, line, head, tail: "none" }]
    }
    return []
  })
  const description = model.description ?? describe(model)
  return Kit.draw({ type: "agentflow", title: model.title, description, nodes, edges, groups, problems }, context)
}

export const forms = Kit.forms

export const engines = Kit.engines

/** The Schema-free members: `Diagram.draw(drawable)` draws with them; `index.ts` builds the type from them. */
export const drawable: Diagram.Drawable<AgentFlow> = { name: "agentflow", drawing, forms, engines, draws: Kit.DRAWS }
