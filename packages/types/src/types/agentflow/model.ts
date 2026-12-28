/**
 * Agent flow, part 1 of 4: the model Schema. The work of agents: steps (a task, a tool call, an input, a decision, a
 * reference document, an action, a connector to an outside service) in flows, one an agent, which nest; lines say
 * what follows what, what reads what, and what fails to what. A flow may be collapsed (drawn as one box) or shared
 * (Mermaid's `global`: what every flow may read).
 *
 * @since 1.0.0
 */
import * as M from "@effect-diagram/core/kit/Model"
import * as Part from "@effect-diagram/doc/Part"
import * as Schema from "effect/Schema"

/** A step's kind; absent is a task. */
export const Kind = /*#__PURE__*/ Schema.Literals(
  ["task", "tool", "input", "decision", "refdoc", "action", "connector"]
)

export const Step = /*#__PURE__*/ (() =>
  M.struct({
    id: Part.Id,
    label: M.str,
    kind: M.opt(Kind),
    flow: M.optRef("flows", true),
    /** The other keys of Mermaid's `@{ ... }`, as written: a tool's `params` and `returns`, a flow's `instruction`. */
    meta: M.opt(M.StringMap),
    class: M.str
  }, ["Step", "What an agent does, calls, takes or reads"]))()

export const Flow = /*#__PURE__*/ (() =>
  M.struct({
    ...M.groupFields("flows"),
    /** Mermaid's `global`: what every flow may read. */
    shared: M.bool,
    /** Drawn as one box that says how many steps it holds. */
    collapsed: M.bool,
    meta: M.opt(M.StringMap),
    class: M.str
  }, ["Flow", "An agent: its steps, and the flows inside it"]))()

export const Line = /*#__PURE__*/ (() =>
  M.struct({
    /** Optional: a line without an id is keyed `from->to` (`#2` for repeats). */
    id: M.idOpt,
    ...M.ends(["steps", "flows"]),
    /** What follows (absent), what reads, or what fails to. */
    kind: M.optLit(["sequence", "reference", "failure"]),
    label: M.str,
    class: M.str
  }, "Line"))()

const _Model = /*#__PURE__*/ (() =>
  M.model({
    steps: Part.collection(Step, { role: "node", label: "label" }),
    flows: M.opt(Part.collection(Flow, { role: "group", label: "label" })),
    lines: Part.collection(Line, { role: "edge", label: "label" })
  }, { identifier: "AgentFlow", title: "Agent flow" }).check(Part.acyclic("flows", "parent")))()

export interface AgentFlow extends M.Of<typeof _Model> {}
export type Kind = typeof Kind.Type
export type Step = typeof Step.Type
export type Flow = typeof Flow.Type
export type Line = typeof Line.Type
export const Model: Schema.Codec<AgentFlow, unknown> = _Model
