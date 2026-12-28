/**
 * State diagram, part 1 of 4: the model Schema. States, which nest by `parent` (a state that others name is a
 * composite, and a region one of its concurrent parts), the transitions between them, and notes. Start and end
 * points, choices, forks and joins are states of their kind. Flowchart's shape: parts annotated, layout and look in
 * the model; Mermaid's `classDef` and `style` lines are look rules, `direction` is `layout.direction` (a composite's,
 * a `Group` rule).
 *
 * @since 1.0.0
 */
import * as M from "@effect-diagram/core/kit/Model"
import * as Part from "@effect-diagram/doc/Part"
import * as Schema from "effect/Schema"

/** What a state is besides a plain one: a start or end point, a choice, a fork or join bar, a concurrent region. */
export const Kind = /*#__PURE__*/ Schema.Literals(["start", "end", "choice", "fork", "join", "region"])

export const State = /*#__PURE__*/ (() =>
  M.struct({
    ...M.groupFields("states"),
    /** Lines under the name: each later `w : ...`. */
    details: M.strs,
    kind: M.opt(Kind),
    class: M.str,
    link: M.str
  }, ["State", "A state; inside another when it names a parent"]))()

export const Transition = /*#__PURE__*/ (() =>
  M.struct({ ...M.ends("states"), label: M.str }, [
    "Transition",
    "A move from one state to another, and what makes it"
  ]))()

export const Note =
  /*#__PURE__*/ (() => M.struct({ ...M.noteFields("states"), side: M.optLit(["left", "right"]) }, "Note"))()

const _Model = /*#__PURE__*/ (() =>
  M.model({
    states: Part.collection(State, { role: "node", label: "label" }),
    transitions: Part.collection(Transition, { role: "edge", label: "label" }),
    notes: M.opt(Part.collection(Note, { role: "note", label: "text" }))
  }, { identifier: "StateDiagram", title: "State diagram" }).check(Part.acyclic("states", "parent")))()

export interface StateDiagram extends M.Of<typeof _Model> {}
export type Kind = typeof Kind.Type
export type State = typeof State.Type
export type Transition = typeof Transition.Type
export type Note = typeof Note.Type
export const Model: Schema.Codec<StateDiagram, unknown> = _Model
