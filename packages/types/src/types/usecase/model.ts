/**
 * Use case diagram, part 1 of 4: the model Schema. Actors and the use cases they take part in, system boundaries
 * round them, JSON data, notes, and the relationships between them: associations, includes, extends and
 * generalizations. Flowchart's shape: parts annotated, layout and look in the model; Mermaid's `classDef` and `style`
 * lines are look rules, `direction` is `layout.direction`.
 *
 * @since 1.0.0
 */
import * as M from "@effect-diagram/core/kit/Model"
import * as Part from "@effect-diagram/doc/Part"
import * as Schema from "effect/Schema"

const NODES = ["actors", "useCases", "boundaries", "data"]
/** A line's end: an arrow, nothing, a circle or a cross. */
export const End = /*#__PURE__*/ Schema.Literals(["arrow", "none", "circle", "cross"])

export const Actor = /*#__PURE__*/ (() =>
  M.struct({
    id: Part.Id,
    label: M.str,
    /** The figure: absent, a stick figure; `hollow`, a person outlined; `awesome`, a person filled. */
    kind: M.optLit(["hollow", "awesome"]),
    /** An icon's name, `fa:user` (Mermaid's `icon:`); drawn as the stick figure. */
    icon: M.str,
    /** A business actor: its figure struck through. */
    business: M.bool,
    /** Drawn in guillemets over the label: `Employee`. */
    stereotype: M.str,
    boundary: M.optRef("boundaries", true),
    class: M.str
  }, ["Actor", "Someone or something outside the system that uses it"]))()

export const UseCase = /*#__PURE__*/ (() =>
  M.struct({
    id: Part.Id,
    label: M.str,
    /** Absent is an ellipse. */
    shape: M.optLit(["rect"]),
    /** A business use case: its ellipse struck through. */
    business: M.bool,
    stereotype: M.str,
    boundary: M.optRef("boundaries", true),
    class: M.str
  }, ["UseCase", "Something an actor does with the system"]))()

export const Boundary = /*#__PURE__*/ (() =>
  M.struct({
    id: Part.Id,
    label: M.str,
    /** Absent is a system's box. */
    kind: M.optLit(["package"]),
    class: M.str
  }, ["Boundary", "A system round the use cases it holds"]))()

export const Data = /*#__PURE__*/ (() =>
  M.struct({
    id: Part.Id,
    /** A JSON object, drawn as its keys and values. */
    json: Schema.Record(Schema.String, Schema.Json),
    class: M.str
  }, ["Data", "A JSON object a use case reads or writes"]))()

export const Note = /*#__PURE__*/ (() => M.note(NODES))()

export const Relationship = /*#__PURE__*/ (() =>
  M.struct({
    /** Optional: a relationship without an id is keyed `from->to` (`#2` for repeats). */
    id: M.idOpt,
    ...M.ends(NODES),
    /** Absent is an association. */
    type: M.optLit(["include", "extend", "generalization"]),
    label: M.str,
    /** The end at `to`; absent is an arrow, a hollow triangle for a generalization. */
    head: M.opt(End),
    /** The end at `from`; absent is none. */
    tail: M.opt(End),
    /** The fewest ranks it spans (Mermaid's extra dashes); absent is one. */
    length: M.optInt(1, 16),
    class: M.str
  }, ["Relationship", "A line between two parts"]))()

const _Model = /*#__PURE__*/ (() =>
  M.model({
    actors: M.opt(Part.collection(Actor, { role: "node", label: "label" })),
    useCases: Part.collection(UseCase, { role: "node", label: "label" }),
    boundaries: M.opt(Part.collection(Boundary, { role: "group", label: "label" })),
    data: M.opt(Part.collection(Data, { role: "node" })),
    notes: M.opt(Part.collection(Note, { role: "note", label: "text" })),
    relationships: Part.collection(Relationship, { role: "edge", label: "label" })
  }, { identifier: "UseCaseDiagram", title: "Use case diagram" }))()

export interface UseCaseDiagram extends M.Of<typeof _Model> {}
export type End = typeof End.Type
export type Actor = typeof Actor.Type
export type UseCase = typeof UseCase.Type
export type Boundary = typeof Boundary.Type
export type Data = typeof Data.Type
export type Note = typeof Note.Type
export type Relationship = typeof Relationship.Type
export const Model: Schema.Codec<UseCaseDiagram, unknown> = _Model
