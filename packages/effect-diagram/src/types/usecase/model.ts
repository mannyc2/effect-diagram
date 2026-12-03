/**
 * Use case diagram, part 1 of 4: the model Schema. Actors and the use cases they take part in, system boundaries
 * round them, JSON data, notes, and the relationships between them: associations, includes, extends and
 * generalizations. Flowchart's shape: parts annotated, layout and look in the model; Mermaid's `classDef` and `style`
 * lines are look rules, `direction` is `layout.direction`.
 *
 * @since 1.0.0
 */
import * as Schema from "effect/Schema"
import * as Diagram from "../../Diagram.ts"
import * as Part from "../../Part.ts"

const NODES = ["actors", "useCases", "boundaries", "data"]
/** A line's end: an arrow, nothing, a circle or a cross. */
export const End = /*#__PURE__*/ Schema.Literals(["arrow", "none", "circle", "cross"])

export const Actor = /*#__PURE__*/ (() =>
  Schema.Struct({
    id: Part.Id,
    label: Schema.optionalKey(Schema.String),
    /** The figure: absent, a stick figure; `hollow`, a person outlined; `awesome`, a person filled. */
    kind: Schema.optionalKey(Schema.Literals(["hollow", "awesome"])),
    /** An icon's name, `fa:user` (Mermaid's `icon:`); drawn as the stick figure. */
    icon: Schema.optionalKey(Schema.String),
    /** A business actor: its figure struck through. */
    business: Schema.optionalKey(Schema.Boolean),
    /** Drawn in guillemets over the label: `Employee`. */
    stereotype: Schema.optionalKey(Schema.String),
    boundary: Schema.optionalKey(Part.ref("boundaries", { parent: true })),
    class: Schema.optionalKey(Schema.String)
  }).annotate({ identifier: "Actor", description: "Someone or something outside the system that uses it" }))()

export const UseCase = /*#__PURE__*/ (() =>
  Schema.Struct({
    id: Part.Id,
    label: Schema.optionalKey(Schema.String),
    /** Absent is an ellipse. */
    shape: Schema.optionalKey(Schema.Literals(["rect"])),
    /** A business use case: its ellipse struck through. */
    business: Schema.optionalKey(Schema.Boolean),
    stereotype: Schema.optionalKey(Schema.String),
    boundary: Schema.optionalKey(Part.ref("boundaries", { parent: true })),
    class: Schema.optionalKey(Schema.String)
  }).annotate({ identifier: "UseCase", description: "Something an actor does with the system" }))()

export const Boundary = /*#__PURE__*/ (() =>
  Schema.Struct({
    id: Part.Id,
    label: Schema.optionalKey(Schema.String),
    /** Absent is a system's box. */
    kind: Schema.optionalKey(Schema.Literals(["package"])),
    class: Schema.optionalKey(Schema.String)
  }).annotate({ identifier: "Boundary", description: "A system round the use cases it holds" }))()

export const Data = /*#__PURE__*/ (() =>
  Schema.Struct({
    id: Part.Id,
    /** A JSON object, drawn as its keys and values. */
    json: Schema.Record(Schema.String, Schema.Json),
    class: Schema.optionalKey(Schema.String)
  }).annotate({ identifier: "Data", description: "A JSON object a use case reads or writes" }))()

export const Note = /*#__PURE__*/ (() =>
  Schema.Struct({
    id: Part.Id,
    text: Schema.String,
    /** The part the note is for; absent, it stands alone. */
    for: Schema.optionalKey(Part.ref(NODES))
  }).annotate({ identifier: "Note" }))()

export const Relationship = /*#__PURE__*/ (() =>
  Schema.Struct({
    /** Optional: a relationship without an id is keyed `from->to` (`#2` for repeats). */
    id: Schema.optionalKey(Part.Id),
    from: Part.ref(NODES, { end: "from" }),
    to: Part.ref(NODES, { end: "to" }),
    /** Absent is an association. */
    type: Schema.optionalKey(Schema.Literals(["include", "extend", "generalization"])),
    label: Schema.optionalKey(Schema.String),
    /** The end at `to`; absent is an arrow, a hollow triangle for a generalization. */
    head: Schema.optionalKey(End),
    /** The end at `from`; absent is none. */
    tail: Schema.optionalKey(End),
    /** The fewest ranks it spans (Mermaid's extra dashes); absent is one. */
    length: Schema.optionalKey(Schema.Int),
    class: Schema.optionalKey(Schema.String)
  }).annotate({ identifier: "Relationship", description: "A line between two parts" }))()

export const Model = /*#__PURE__*/ (() =>
  Schema.Struct({
    ...Diagram.fields,
    actors: Schema.optionalKey(Part.collection(Actor, { role: "node", label: "label" })),
    useCases: Part.collection(UseCase, { role: "node", label: "label" }),
    boundaries: Schema.optionalKey(Part.collection(Boundary, { role: "group", label: "label" })),
    data: Schema.optionalKey(Part.collection(Data, { role: "node" })),
    notes: Schema.optionalKey(Part.collection(Note, { role: "note", label: "text" })),
    relationships: Part.collection(Relationship, { role: "edge", label: "label" })
  }).annotate({ identifier: "UseCaseDiagram", title: "Use case diagram" }))()

export type UseCaseDiagram = typeof Model.Type
