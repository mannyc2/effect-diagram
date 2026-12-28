/**
 * Entity-relationship diagram, part 1 of 4: the model Schema. Entities with their attributes, relationships that say
 * how many of each end take part (the crow's-foot marks), and frames that hold entities. Flowchart's shape: parts
 * annotated, layout and look in the model; Mermaid's `classDef` and `style` lines are look rules, `direction` is
 * `layout.direction` (a frame's, a `Group` rule).
 *
 * @since 1.0.0
 */
import * as M from "@effect-diagram/core/kit/Model"
import * as Part from "@effect-diagram/doc/Part"
import * as Schema from "effect/Schema"

/** How many of an end take part: exactly one, zero or one, zero or more, one or more, or the parent (`u`). */
export const Cardinality = /*#__PURE__*/ Schema.Literals(
  ["only-one", "zero-or-one", "zero-or-more", "one-or-more", "parent"]
)

export const Attribute = /*#__PURE__*/ (() =>
  M.struct({
    /** Its type as written: `string`, `int`, `string(99)`. */
    type: Schema.String,
    name: Schema.String,
    /** PK for a primary key, FK a foreign one, UK a unique one. */
    keys: M.opt(Schema.Array(Schema.Literals(["PK", "FK", "UK"]))),
    comment: M.str
  }, ["Attribute", "One column of an entity"]))()

export const Entity = /*#__PURE__*/ (() =>
  M.struct({
    id: Part.Id,
    /** The name drawn, when not the id: `p[Person]`, or a quoted name an id cannot hold. */
    label: M.str,
    attributes: M.opt(Schema.Array(Attribute)),
    /** The frame it is in. */
    frame: M.optRef("frames", true),
    class: M.str
  }, ["Entity", "A thing the diagram keeps records of, with its attributes"]))()

export const Relationship = /*#__PURE__*/ (() =>
  M.struct({
    /** An entity or a frame. */
    ...M.ends(["entities", "frames"]),
    /** How many of `from` take part: the mark at its end. */
    fromCardinality: Cardinality,
    toCardinality: Cardinality,
    label: M.str,
    /** false draws the line dashed: the child is known without the parent (Mermaid's `..`); absent is true. */
    identifying: M.bool
  }, ["Relationship", "A line between two entities, how many of each take part"]))()

export const Frame = /*#__PURE__*/ (() => M.group("frames", "Frame", "A box around the entities and frames in it"))()

const _Model = /*#__PURE__*/ (() =>
  M.model({
    entities: Part.collection(Entity, { role: "node", label: "label" }),
    relationships: Part.collection(Relationship, { role: "edge", label: "label" }),
    frames: M.opt(Part.collection(Frame, { role: "group", label: "label" }))
  }, { identifier: "ErDiagram", title: "Entity-relationship diagram" }).check(Part.acyclic("frames", "parent")))()

export interface ErDiagram extends M.Of<typeof _Model> {}
export type Cardinality = typeof Cardinality.Type
export type Attribute = typeof Attribute.Type
export type Entity = typeof Entity.Type
export type Relationship = typeof Relationship.Type
export type Frame = typeof Frame.Type
export const Model: Schema.Codec<ErDiagram, unknown> = _Model
