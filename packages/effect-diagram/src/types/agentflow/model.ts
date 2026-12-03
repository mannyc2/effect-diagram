/**
 * Agent flow, part 1 of 4: the model Schema. The work of agents: steps (a task, a tool call, an input, a decision, a
 * reference document, an action, a connector to an outside service) in flows, one an agent, which nest; lines say
 * what follows what, what reads what, and what fails to what. A flow may be collapsed (drawn as one box) or shared
 * (Mermaid's `global`: what every flow may read).
 *
 * @since 1.0.0
 */
import * as Schema from "effect/Schema"
import * as Diagram from "../../Diagram.ts"
import * as Part from "../../Part.ts"

/** A step's kind; absent is a task. */
export const Kind = /*#__PURE__*/ Schema.Literals(
  ["task", "tool", "input", "decision", "refdoc", "action", "connector"] as const
)

/** The other keys of Mermaid's `@{ ... }`, as written: a tool's `params` and `returns`, a flow's `instruction`. */
const Meta = /*#__PURE__*/ Schema.Record(Schema.String, Schema.String)

export const Step = /*#__PURE__*/ (() =>
  Schema.Struct({
    id: Part.Id,
    label: Schema.optionalKey(Schema.String),
    kind: Schema.optionalKey(Kind),
    flow: Schema.optionalKey(Part.ref("flows", { parent: true })),
    meta: Schema.optionalKey(Meta),
    class: Schema.optionalKey(Schema.String)
  }).annotate({ identifier: "Step", description: "What an agent does, calls, takes or reads" }))()

export const Flow = /*#__PURE__*/ (() =>
  Schema.Struct({
    id: Part.Id,
    label: Schema.optionalKey(Schema.String),
    parent: Schema.optionalKey(Part.ref("flows", { parent: true })),
    /** Mermaid's `global`: what every flow may read. */
    shared: Schema.optionalKey(Schema.Boolean),
    /** Drawn as one box that says how many steps it holds. */
    collapsed: Schema.optionalKey(Schema.Boolean),
    meta: Schema.optionalKey(Meta),
    class: Schema.optionalKey(Schema.String)
  }).annotate({ identifier: "Flow", description: "An agent: its steps, and the flows inside it" }))()

export const Line = /*#__PURE__*/ (() =>
  Schema.Struct({
    /** Optional: a line without an id is keyed `from->to` (`#2` for repeats). */
    id: Schema.optionalKey(Part.Id),
    from: Part.ref(["steps", "flows"], { end: "from" }),
    to: Part.ref(["steps", "flows"], { end: "to" }),
    /** What follows (absent), what reads, or what fails to. */
    kind: Schema.optionalKey(Schema.Literals(["sequence", "reference", "failure"])),
    label: Schema.optionalKey(Schema.String),
    class: Schema.optionalKey(Schema.String)
  }).annotate({ identifier: "Line" }))()

export const Model = /*#__PURE__*/ (() =>
  Schema.Struct({
    ...Diagram.fields,
    steps: Part.collection(Step, { role: "node", label: "label" }),
    flows: Schema.optionalKey(Part.collection(Flow, { role: "group", label: "label" })),
    lines: Part.collection(Line, { role: "edge", label: "label" })
  }).check(Part.acyclic("flows", "parent")).annotate({ identifier: "AgentFlow", title: "Agent flow" }))()

export type AgentFlow = typeof Model.Type
