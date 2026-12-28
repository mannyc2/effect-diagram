/**
 * A small document with parts: nodes, edges between nodes or groups, nested groups, and notes on nodes. It has one of
 * each kind of reference a catalog knows: an edge's two ends, a parent, a list of ids, and a field that may be left out
 * in one member of a union and not in the other.
 */
import * as Part from "@effect-diagram/doc/Part"
import * as Schema from "effect/Schema"

const Node = Schema.Struct({
  id: Part.Id,
  label: Schema.optionalKey(Schema.String),
  group: Schema.optionalKey(Part.ref("groups", { parent: true })),
  after: Schema.optionalKey(Schema.Array(Part.ref("nodes")))
})

const Edge = Schema.Struct({
  id: Schema.optionalKey(Part.Id),
  from: Part.ref(["nodes", "groups"], { end: "from" }),
  to: Part.ref(["nodes", "groups"], { end: "to" }),
  label: Schema.optionalKey(Schema.String)
})

const Group = Schema.Struct({
  id: Part.Id,
  label: Schema.optionalKey(Schema.String),
  parent: Schema.optionalKey(Part.ref("groups", { parent: true }))
})

const Note = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("text"),
    id: Part.Id,
    text: Schema.String,
    on: Schema.optionalKey(Part.ref("nodes"))
  }),
  Schema.Struct({ type: Schema.Literal("link"), id: Part.Id, href: Schema.String, on: Part.ref("nodes") })
])

export const fields = {
  title: Schema.optionalKey(Schema.String),
  nodes: Part.collection(Node, { role: "node", label: "label", order: true }),
  edges: Part.collection(Edge, { role: "edge", label: "label" }),
  groups: Schema.optionalKey(Part.collection(Group, { role: "group", label: "label" })),
  notes: Schema.optionalKey(Part.collection(Note, { role: "note" }))
}

const Model = Schema.Struct(fields).check(Part.acyclic("groups", "parent"))
export type Model = typeof Model.Type

export const example: Model = {
  title: "Review",
  nodes: [
    { id: "draft", label: "Draft", group: "work" },
    { id: "review", label: "Review", group: "work", after: ["draft"] },
    { id: "done" }
  ],
  edges: [
    { from: "draft", to: "review", label: "submit" },
    { id: "ship", from: "work", to: "done" }
  ],
  groups: [{ id: "work", label: "Work" }],
  notes: [{ type: "text", id: "n1", text: "two steps", on: "draft" }]
}

/** What these modules need of a diagram type, from its Schema alone: its name, its catalog and how it keys its parts. */
export const cataloged = <M, E>(name: string, schema: Schema.Codec<M, E>): Part.Cataloged<M, E> => {
  const catalog = Part.catalog(schema)
  return { name, schema, catalog, collections: Part.keyings(catalog) }
}

export const Toy = cataloged("toy", Model)
