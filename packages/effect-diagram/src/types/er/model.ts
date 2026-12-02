/**
 * Entity-relationship diagram, part 1 of 4: the model Schema. Entities with their attributes, relationships that say
 * how many of each end take part (the crow's-foot marks), and frames that hold entities. Flowchart's shape: parts
 * annotated, layout and look in the model; Mermaid's `classDef` and `style` lines are look rules, `direction` is
 * `layout.direction` (a frame's, a `Group` rule).
 *
 * @since 1.0.0
 */
import * as Schema from "effect/Schema"
import * as Diagram from "../../Diagram.ts"
import * as Part from "../../Part.ts"

/** How many of an end take part: exactly one, zero or one, zero or more, one or more, or the parent (`u`). */
export const Cardinality = /*#__PURE__*/ Schema.Literals(
  ["only-one", "zero-or-one", "zero-or-more", "one-or-more", "parent"]
)

export const Attribute = /*#__PURE__*/ (() =>
  Schema.Struct({
    /** Its type as written: `string`, `int`, `string(99)`. */
    type: Schema.String,
    name: Schema.String,
    /** PK for a primary key, FK a foreign one, UK a unique one. */
    keys: Schema.optionalKey(Schema.Array(Schema.Literals(["PK", "FK", "UK"]))),
    comment: Schema.optionalKey(Schema.String)
  }).annotate({ identifier: "Attribute", description: "One column of an entity" }))()

export const Entity = /*#__PURE__*/ (() =>
  Schema.Struct({
    id: Part.Id,
    /** The name drawn, when not the id: `p[Person]`, or a quoted name an id cannot hold. */
    label: Schema.optionalKey(Schema.String),
    attributes: Schema.optionalKey(Schema.Array(Attribute)),
    /** The frame it is in. */
    frame: Schema.optionalKey(Part.ref("frames", { parent: true })),
    class: Schema.optionalKey(Schema.String)
  }).annotate({ identifier: "Entity", description: "A thing the diagram keeps records of, with its attributes" }))()

export const Relationship = /*#__PURE__*/ (() =>
  Schema.Struct({
    /** An entity or a frame. */
    from: Part.ref(["entities", "frames"], { end: "from" }),
    to: Part.ref(["entities", "frames"], { end: "to" }),
    /** How many of `from` take part: the mark at its end. */
    fromCardinality: Cardinality,
    toCardinality: Cardinality,
    label: Schema.optionalKey(Schema.String),
    /** false draws the line dashed: the child is known without the parent (Mermaid's `..`); absent is true. */
    identifying: Schema.optionalKey(Schema.Boolean)
  }).annotate({ identifier: "Relationship", description: "A line between two entities, how many of each take part" }))()

export const Frame = /*#__PURE__*/ (() =>
  Schema.Struct({
    id: Part.Id,
    label: Schema.optionalKey(Schema.String),
    parent: Schema.optionalKey(Part.ref("frames", { parent: true }))
  }).annotate({ identifier: "Frame", description: "A box around the entities and frames in it" }))()

export const Model = /*#__PURE__*/ (() =>
  Schema.Struct({
    ...Diagram.fields,
    entities: Part.collection(Entity, { role: "node", label: "label" }),
    relationships: Part.collection(Relationship, { role: "edge", label: "label" }),
    frames: Schema.optionalKey(Part.collection(Frame, { role: "group", label: "label" }))
  }).check(Part.acyclic("frames", "parent")).annotate({
    identifier: "ErDiagram",
    title: "Entity-relationship diagram"
  }))()

export type ErDiagram = typeof Model.Type
