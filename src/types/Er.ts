/**
 * The entity-relationship diagram: entities with their attributes, the relationships between them with how
 * many of each take part at either end, and frames that group entities. It draws through `Diagram` and
 * `Arrange.draw`, adding a table of attributes in each entity and a crow's foot, a bar or a ring at the ends.
 *
 * @since 0.1.0
 */
import { Schema } from "effect"
import * as Check from "../internal/kit/Checks.ts"
import * as Draggable from "../model/Draggable.ts"
import * as Part from "../internal/model/PartAnnotation.ts"
import * as Common from "../internal/types/CommonSchema.ts"
import * as GraphDraw from "../internal/types/GraphDraw.ts"
import type { Diagram, Edge, Group, Node } from "../model/Diagram.ts"
import type { Of } from "../model/Mark.ts"
import * as Label from "../text/Label.ts"
import * as Prose from "../internal/text/Prose.ts"
import * as Problem from "../model/Problem.ts"
import * as Type from "../draw/Type.ts"

export { None as Layout } from "../internal/types/Layout.ts"

/**
 * The model as data: what a value must hold to be one, and what each part means.
 *
 * @stability stable
 * @category schemas
 * @since 0.1.0
 */
export const Model = /* @__PURE__ */ (() => {
  const Cardinality = Schema.Literals(["only-one", "zero-or-one", "one-or-more", "zero-or-more", "parent"]).annotate({
    description: "How many take part: exactly one, zero or one, one or more, zero or more, or the parent in a many-to-one"
  })
  const Attribute = Schema.Struct({
    type: Schema.String.annotate({ description: "Its type as written, such as string or int" }),
    name: Schema.String,
    keys: Schema.Array(Schema.String).annotate({ description: "PK for a primary key, FK for a foreign key, UK for a unique one" }),
    comment: Schema.optional(Schema.String)
  }).annotate({ ...Part.named("attribute"), title: "Attribute", description: "One column of an entity" })
  const Entity = Schema.Struct({
    id: Schema.NonEmptyString.annotate({ description: "What a relationship names it by" }),
    label: Schema.String.annotate({ description: "What the entity is called, which is its id until it's given a name" }),
    attributes: Schema.Array(Attribute),
    classes: Schema.Array(Schema.String).annotate({ description: "The ids of the styles the entity takes" }),
    style: Schema.optional(Common.StyleRecord),
    parent: Schema.optional(Schema.String.annotate({ description: "The id of the frame it's in", [Draggable.names]: ["frames"] }))
  }).annotate({ ...Part.named("entity", { steps: true }), title: "Entity", description: "A thing the diagram keeps records of, with its attributes" })
  const Relationship = Schema.Struct({
    from: Schema.String.annotate({ description: "The id of an entity or a frame", [Draggable.names]: ["entities", "frames"] }),
    to: Schema.String.annotate({ description: "The id of an entity or a frame", [Draggable.names]: ["entities", "frames"] }),
    label: Schema.String.annotate({ description: "What the relationship is, such as places or is" }),
    identifying: Schema.Boolean.annotate({ description: "true draws the line solid, false dashed" }),
    fromCardinality: Cardinality.annotate({ description: "How many of `from` take part: the mark at its end of the line" }),
    toCardinality: Cardinality.annotate({ description: "How many of `to` take part" })
  }).annotate({ ...Part.named("relationship"), title: "Relationship", description: "A line between two entities, with how many of each take part" })
  const Frame = Schema.Struct({
    id: Schema.NonEmptyString,
    label: Schema.String,
    parent: Schema.optional(Schema.String.annotate({ description: "The id of the frame it's inside", [Draggable.names]: ["frames"] })),
    direction: Schema.optional(Common.Direction),
    classes: Schema.Array(Schema.String),
    style: Schema.optional(Common.StyleRecord)
  }).annotate({ ...Part.named("frame"), title: "Frame", description: "A frame drawn around the entities and frames that name it as their parent" })
  return Schema.Struct({
    title: Schema.String,
    direction: Common.Direction,
    entities: Schema.Array(Entity),
    relationships: Schema.Array(Relationship),
    frames: Schema.Array(Frame),
    styles: Schema.Array(Common.styleClass("A set of styles that entities and frames name"))
  }).annotate({ title: "Entity-relationship diagram", description: "Entities with their attributes, the relationships between them, and frames that group them" })
})()
export type Model = typeof Model.Type

/**
 * The way the diagram or a frame reads: TB from top to bottom, BT, LR or RL.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Direction = Model["direction"]

/**
 * Inline CSS by property, kept to the ones a style may set: fill, stroke, colour, widths and dashes.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Style = StyleClass["style"]

/**
 * How many take part: exactly one, zero or one, one or more, zero or more, or the parent in a many-to-one.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Cardinality = Relationship["fromCardinality"]

/**
 * One column of an entity: its type, its name, its keys and a comment.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Attribute = Entity["attributes"][number]

/**
 * A thing the diagram keeps records of, with its attributes, styles and the frame it's in.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Entity = Model["entities"][number]

/**
 * A line between two entities, with what it is and how many of each take part.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Relationship = Model["relationships"][number]

/**
 * A frame drawn around the entities and frames that name it as their parent.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Frame = Model["frames"][number]

/**
 * A set of styles that entities and frames name.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type StyleClass = Model["styles"][number]

/**
 * The model in the one order a text of it reads back in: the entities outside any frame first, then each
 * frame's, frames in turn with the ones inside them after.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const ordered = (model: Model): Model => {
  const frames = (id: string | undefined): ReadonlyArray<Frame> =>
    model.frames.filter((frame) => frame.parent === id).flatMap((frame) => [frame, ...frames(frame.id)])
  const known = new Set(model.frames.map((frame) => frame.id))
  const scopes: ReadonlyArray<string | undefined> = [undefined, ...frames(undefined).map((frame) => frame.id)]
  const inScope = (parent: string | undefined, scope: string | undefined): boolean => (parent !== undefined && !known.has(parent) ? scope === undefined : parent === scope)
  const entities = scopes.flatMap((scope) => model.entities.filter((entity) => inScope(entity.parent, scope)))
  const sorted = frames(undefined)
  return entities.length === model.entities.length && sorted.length === model.frames.length ? { ...model, entities, frames: sorted } : model
}

// ---------------------------------------------------------------------------------------------- check

/**
 * Everything wrong with the entity-relationship diagram, each problem with its fix: an entity or frame named twice,
 * an entity that is also a frame, a frame that isn't one or is inside itself, a relationship whose end isn't one, and
 * an attribute named twice.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const check = (model: Model): ReadonlyArray<Problem.Problem> => {
  const entityIds = model.entities.map((entity) => entity.id)
  const frameIds = model.frames.map((frame) => frame.id)
  const ends = [...entityIds, ...frameIds]
  const parentOf = new Map(model.frames.map((frame) => [frame.id, frame.parent]))
  return [
    ...Check.duplicateIds("duplicate-entity", "entities", "entities", entityIds),
    ...Check.duplicateIds("duplicate-frame", "frames", "frames", frameIds),
    ...entityIds.flatMap((id, index): ReadonlyArray<Problem.Problem> =>
      frameIds.includes(id) ? [
        Problem.make({
          code: "entity-is-frame",
          path: `entities[${index}].id`,
          what: `"${id}" is the id of an entity and of a frame`,
          why: "A relationship that names it could mean either",
          fix: `Rename the frame or the entity, such as \`"${id}-2"\``
        })
      ] : []
    ),
    ...model.entities.flatMap((entity, index): ReadonlyArray<Problem.Problem> =>
      entity.parent === undefined || frameIds.includes(entity.parent) ? [] : [
        Check.missing("missing-frame", `entities[${index}].parent`, "a frame", `"${entity.id}" is in the frame "${entity.parent}", and no frame has that id`, entity.parent, frameIds)
      ]
    ),
    ...model.frames.flatMap((frame, index): ReadonlyArray<Problem.Problem> => [
      ...(frame.parent === undefined || frameIds.includes(frame.parent) ? [] : [
        Check.missing("missing-frame", `frames[${index}].parent`, "a frame", `The frame "${frame.id}" is in "${frame.parent}", and no frame has that id`, frame.parent, frameIds)
      ]),
      ...(Check.loops(frame.id, parentOf) ? [
        Problem.make({
          code: "inside-itself",
          path: `frames[${index}].parent`,
          what: `The frame "${frame.id}" is inside itself, by way of its parents`,
          why: "It could never be drawn",
          fix: "Move it out of the frame it's inside"
        })
      ] : [])
    ]),
    ...model.relationships.flatMap((relationship, index): ReadonlyArray<Problem.Problem> => [
      ...(ends.includes(relationship.from) ? [] : [
        Check.missing("missing-entity", `relationships[${index}].from`, "an entity", `The relationship to "${relationship.to}" starts at "${relationship.from}", and no entity or frame has that id`, relationship.from, ends)
      ]),
      ...(ends.includes(relationship.to) ? [] : [
        Check.missing("missing-entity", `relationships[${index}].to`, "an entity", `The relationship from "${relationship.from}" goes to "${relationship.to}", and no entity or frame has that id`, relationship.to, ends)
      ])
    ]),
    ...model.entities.flatMap((entity, index) =>
      entity.attributes.flatMap((attribute, at): ReadonlyArray<Problem.Problem> => {
        const same = entity.attributes.findIndex((other) => other.name === attribute.name)
        return same === at ? [] : [
          Problem.make({
            code: "duplicate-attribute",
            severity: "warning",
            path: `entities[${index}].attributes[${at}]`,
            what: `"${entity.id}" has two attributes called "${attribute.name}"`,
            why: "A reader can't tell which a key or a comment is about",
            fix: "Rename one"
          })
        ]
      })
    )
  ]
}

// ---------------------------------------------------------------------------------------------- diagram

const NAME = /^[A-Za-z_][A-Za-z0-9_-]*$/

const END: Readonly<Record<Cardinality, "only-one" | "zero-or-one" | "one-or-more" | "zero-or-more" | "one">> = {
  "only-one": "only-one",
  "zero-or-one": "zero-or-one",
  "one-or-more": "one-or-more",
  "zero-or-more": "zero-or-more",
  parent: "one"
}

/** An attribute's fields, in the order its row's cells draw them. */
const CELLS = ["type", "name", "keys", "comment"] as const

/** Where a place the graph names in an entity is in the model: a row is an attribute, each of its cells a field, and the rule the attributes. */
const fields = (of: Of): Of => {
  const [list, , field, , row, cell] = of
  if (list !== "entities" || field !== "rows") return of
  return [...of.slice(0, 2), "attributes", ...(row === undefined ? [] : [row]), ...(typeof cell === "number" ? [CELLS[cell] ?? "name"] : [])]
}

/**
 * An entity-relationship model as the graph that draws it, with where each part came from and what a graph can't hold.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const toDiagram = (model: Model) => {
  const frameIds = new Set(model.frames.map((frame) => frame.id))
  const nodes: Array<Node> = model.entities.map((entity): Node => {
    const style = GraphDraw.styled(model.styles, ["default", ...entity.classes], entity.style)
    const kind = entity.classes.find((name) => NAME.test(name))
    return {
      id: entity.id,
      label: entity.label,
      ...(kind === undefined ? {} : { kind }),
      ...(entity.attributes.length === 0 ? {} : {
        rows: [entity.attributes.map((attribute) => ({
          cells: [attribute.type, attribute.name, attribute.keys.join(", "), attribute.comment ?? ""]
        }))]
      }),
      ...(entity.parent !== undefined && frameIds.has(entity.parent) ? { group: entity.parent } : {}),
      ...(style === undefined ? {} : { style })
    }
  })
  const edges: Array<Edge> = []
  const edgePaths: Array<ReadonlyArray<string | number>> = []
  model.relationships.forEach((relationship, index) => {
    edges.push({
      from: relationship.from,
      to: relationship.to,
      ...(relationship.label === "" ? {} : { label: relationship.label }),
      line: relationship.identifying ? "solid" : "dashed",
      arrow: "none",
      ends: { start: END[relationship.fromCardinality], end: END[relationship.toCardinality] }
    })
    edgePaths.push(["relationships", index])
  })
  const groups: Array<Group> = model.frames.map((frame) => {
    const kind = frame.classes.find((name) => NAME.test(name))
    return {
      id: frame.id,
      label: frame.label,
      ...(kind === undefined ? {} : { kind }),
      ...(frame.parent === undefined ? {} : { group: frame.parent }),
      ...(frame.direction === undefined ? {} : { direction: GraphDraw.flowOf(frame.direction) })
    }
  })
  const diagram: Diagram = {
    title: model.title,
    nodes,
    edges,
    ...(groups.length === 0 ? {} : { groups }),
    layout: { type: "flow", direction: GraphDraw.flowOf(model.direction) }
  }
  return {
    diagram,
    paths: model.entities.map((_, index): ReadonlyArray<string | number> => ["entities", index]),
    edgePaths,
    groupPaths: model.frames.map((_, index): ReadonlyArray<string | number> => ["frames", index])
  }
}

// ---------------------------------------------------------------------------------------------- words

const MANY: Readonly<Record<Cardinality, string>> = {
  "only-one": "exactly one",
  "zero-or-one": "zero or one",
  "one-or-more": "one or more",
  "zero-or-more": "zero or more",
  parent: "one parent"
}

const titleOf = (model: Model): string => Prose.titleOf("Entity-relationship diagram", model.title)

/**
 * The entity-relationship diagram in words, as Markdown: its title, the way it reads, each entity with its
 * attributes, and each relationship.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const describe = (model: Model): string => {
  const names = new Map([...model.entities.map((entity) => [entity.id, Label.decode(entity.label)] as const), ...model.frames.map((frame) => [frame.id, Label.decode(frame.label)] as const)])
  const nameOf = (id: string): string => names.get(id) ?? id
  const counts = [
    `${model.entities.length} ${model.entities.length === 1 ? "entity" : "entities"}`,
    `${model.relationships.length} ${model.relationships.length === 1 ? "relationship" : "relationships"}`
  ]
  return [
    Prose.heading(titleOf(model)),
    "",
    `Entity-relationship diagram, read ${GraphDraw.directionWords(model.direction)}: ${counts.join(" and ")}.`,
    ...(model.entities.length === 0 ? [] : ["", "Entities:", ...model.entities.map((entity) => {
      const frame = entity.parent === undefined ? "" : ` (in ${nameOf(entity.parent)})`
      const attributes = entity.attributes.map((attribute) => Label.decode(`${attribute.name} (${attribute.type}${attribute.keys.length === 0 ? "" : `, ${attribute.keys.join(" and ")}`})${attribute.comment === undefined || Label.blank(attribute.comment) ? "" : `, ${attribute.comment}`}`))
      return `- ${Label.decode(entity.label)}${frame}${attributes.length === 0 ? "" : `: ${attributes.join("; ")}`}`
    })]),
    ...(model.relationships.length === 0 ? [] : ["", "Relationships:", ...model.relationships.map((relationship) =>
      `- ${MANY[relationship.fromCardinality].replace(/^./, (letter) => letter.toUpperCase())} ${nameOf(relationship.from)} ${relationship.identifying ? "" : "optionally "}${Label.blank(relationship.label) ? "relates to" : Label.decode(relationship.label)} ${MANY[relationship.toCardinality]} ${nameOf(relationship.to)}.`
    )])
  ].join("\n")
}

// ---------------------------------------------------------------------------------------------- the type

/**
 * The entity-relationship diagram as a type of the graph family: its name, title, check and words, and the graph its
 * drawing is laid out as.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const type: Type.Type<Model> = GraphDraw.type({
  name: "er",
  title: titleOf,
  check,
  graph: (model, options) => {
    const built = toDiagram(model)
    return {
      diagram: built.diagram,
      options: {
        measure: options?.measure,
        effort: options?.effort,
        icons: options?.icons,
        math: options?.math,
        paths: { nodes: built.paths, edges: built.edgePaths, groups: built.groupPaths, fields }
      }
    }
  },
  describe
})

// ---------------------------------------------------------------------------------------------- make

type EntitySpec<Fid extends string> = Readonly<{
  label?: string
  attributes?: ReadonlyArray<Readonly<{ type: string; name: string; keys?: ReadonlyArray<string>; comment?: string }>>
  classes?: ReadonlyArray<string>
  style?: Style
  parent?: Fid
}>

/**
 * What `make` takes: the entities and frames by id, and the relationships, which name them.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Spec<Id extends string, Fid extends string = never> = Readonly<{
  title?: string
  direction?: Direction
  entities: { readonly [K in Id]: EntitySpec<NoInfer<Fid>> }
  frames?: { readonly [K in Fid]: Readonly<{ label?: string; parent?: NoInfer<Fid>; direction?: Direction; classes?: ReadonlyArray<string>; style?: Style }> }
  relationships?: ReadonlyArray<Readonly<{
    from: NoInfer<Id> | NoInfer<Fid>
    to: NoInfer<Id> | NoInfer<Fid>
    label: string
    identifying?: boolean
    fromCardinality?: Cardinality
    toCardinality?: Cardinality
  }>>
  styles?: Readonly<Record<string, Style>>
}>

const entries = <K extends string, V>(record: Readonly<Record<K, V>> | undefined): ReadonlyArray<readonly [K, V]> => {
  if (record === undefined) return []
  const out: Array<readonly [K, V]> = []
  for (const key in record) if (Object.prototype.hasOwnProperty.call(record, key)) out.push([key, record[key]])
  return out
}

/**
 * An entity-relationship diagram from its parts, in which a wrong id doesn't compile.
 *
 * @stability stable
 * @category constructors
 * @since 0.1.0
 */
export const make = <const Id extends string, const Fid extends string = never>(spec: Spec<Id, Fid>): Model => ({
  title: spec.title ?? "",
  direction: spec.direction ?? "TB",
  entities: entries(spec.entities).map(([id, entity]): Entity => ({
    id,
    label: entity.label ?? id,
    attributes: (entity.attributes ?? []).map((attribute) => ({
      type: attribute.type,
      name: attribute.name,
      keys: attribute.keys ?? [],
      ...(attribute.comment === undefined ? {} : { comment: attribute.comment })
    })),
    classes: entity.classes ?? [],
    ...(entity.style === undefined ? {} : { style: entity.style }),
    ...(entity.parent === undefined ? {} : { parent: entity.parent })
  })),
  relationships: (spec.relationships ?? []).map((relationship): Relationship => ({
    from: relationship.from,
    to: relationship.to,
    label: relationship.label,
    identifying: relationship.identifying ?? true,
    fromCardinality: relationship.fromCardinality ?? "only-one",
    toCardinality: relationship.toCardinality ?? "zero-or-more"
  })),
  frames: entries(spec.frames).map(([id, frame]): Frame => ({
    id,
    label: frame.label ?? id,
    ...(frame.parent === undefined ? {} : { parent: frame.parent }),
    ...(frame.direction === undefined ? {} : { direction: frame.direction }),
    classes: frame.classes ?? [],
    ...(frame.style === undefined ? {} : { style: frame.style })
  })),
  styles: Object.entries(spec.styles ?? {}).map(([id, style]) => ({ id, style }))
})
