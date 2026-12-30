/** The toy type's model Schemas (see toy.ts), apart so its drawing (toy-draw.ts) names the model without the type. */
import * as Part from "@effect-diagram/doc/Part"
import * as Schema from "effect/Schema"

export const Node = Schema.Struct({
  id: Part.Id,
  label: Schema.optionalKey(Schema.String),
  group: Schema.optionalKey(Part.ref("groups", { parent: true })),
  after: Schema.optionalKey(Schema.Array(Part.ref("nodes")))
})

export const Edge = Schema.Struct({
  id: Schema.optionalKey(Part.Id),
  from: Part.ref(["nodes", "groups"], { end: "from" }),
  to: Part.ref(["nodes", "groups"], { end: "to" }),
  label: Schema.optionalKey(Schema.String)
})

export const Group = Schema.Struct({
  id: Part.Id,
  label: Schema.optionalKey(Schema.String),
  parent: Schema.optionalKey(Part.ref("groups", { parent: true }))
})

export const Note = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("text"),
    id: Part.Id,
    text: Schema.String,
    on: Schema.optionalKey(Part.ref("nodes"))
  }),
  Schema.Struct({ type: Schema.Literal("link"), id: Part.Id, href: Schema.String, on: Part.ref("nodes") })
])

/** The fields, apart so the mutants can swap one. */
export const fields = {
  title: Schema.optionalKey(Schema.String),
  nodes: Part.collection(Node, { role: "node", label: "label", order: true }),
  edges: Part.collection(Edge, { role: "edge", label: "label" }),
  groups: Schema.optionalKey(Part.collection(Group, { role: "group", label: "label" })),
  notes: Schema.optionalKey(Part.collection(Note, { role: "note" }))
}

export const Model = Schema.Struct(fields).check(Part.acyclic("groups", "parent"))

export type Model = typeof Model.Type
