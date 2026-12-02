/**
 * State diagram, part 1 of 4: the model Schema. States, which nest by `parent` (a state that others name is a
 * composite, and a region one of its concurrent parts), the transitions between them, and notes. Start and end
 * points, choices, forks and joins are states of their kind. Flowchart's shape: parts annotated, layout and look in
 * the model; Mermaid's `classDef` and `style` lines are look rules, `direction` is `layout.direction` (a composite's,
 * a `Group` rule).
 *
 * @since 1.0.0
 */
import * as Schema from "effect/Schema"
import * as Diagram from "../../Diagram.ts"
import * as Part from "../../Part.ts"

/** What a state is besides a plain one: a start or end point, a choice, a fork or join bar, a concurrent region. */
export const Kind = /*#__PURE__*/ Schema.Literals(["start", "end", "choice", "fork", "join", "region"])

export const State = /*#__PURE__*/ (() =>
  Schema.Struct({
    id: Part.Id,
    /** The name drawn, when not the id: `state "Waiting" as w`, or the first `w : Waiting`. */
    label: Schema.optionalKey(Schema.String),
    /** Lines under the name: each later `w : ...`. */
    details: Schema.optionalKey(Schema.Array(Schema.String)),
    kind: Schema.optionalKey(Kind),
    /** The composite or region it is inside. */
    parent: Schema.optionalKey(Part.ref("states", { parent: true })),
    class: Schema.optionalKey(Schema.String),
    link: Schema.optionalKey(Schema.String)
  }).annotate({ identifier: "State", description: "A state; inside another when it names a parent" }))()

export const Transition = /*#__PURE__*/ (() =>
  Schema.Struct({
    from: Part.ref("states", { end: "from" }),
    to: Part.ref("states", { end: "to" }),
    label: Schema.optionalKey(Schema.String)
  }).annotate({ identifier: "Transition", description: "A move from one state to another, and what makes it" }))()

export const Note = /*#__PURE__*/ (() =>
  Schema.Struct({
    id: Part.Id,
    text: Schema.String,
    /** The state the note is beside; absent, it stands alone. */
    for: Schema.optionalKey(Part.ref("states")),
    side: Schema.optionalKey(Schema.Literals(["left", "right"]))
  }).annotate({ identifier: "Note" }))()

export const Model = /*#__PURE__*/ (() =>
  Schema.Struct({
    ...Diagram.fields,
    states: Part.collection(State, { role: "node", label: "label" }),
    transitions: Part.collection(Transition, { role: "edge", label: "label" }),
    notes: Schema.optionalKey(Part.collection(Note, { role: "note", label: "text" }))
  }).check(Part.acyclic("states", "parent")).annotate({ identifier: "StateDiagram", title: "State diagram" }))()

export type StateDiagram = typeof Model.Type
