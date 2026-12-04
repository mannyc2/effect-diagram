/**
 * A toy diagram type for the step-2 laws and tests: nodes, edges between nodes or groups, nested groups and notes on
 * nodes, one of each kind of reference the catalog knows (an edge's two ends, a parent, a list of ids, an optional
 * ref in one union member and a required one in another). Its drawing, forms, engines and lint are in toy-draw.ts,
 * with no Schema, so a draw-only page of the toy loads none.
 */
import * as Diagram from "effect-diagram/Diagram"
import * as Part from "effect-diagram/Part"
import * as Schema from "effect/Schema"
import { drawing, engines, forms, unconnected } from "./toy-draw.ts"

export { drawing, unconnected }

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

export const options: Diagram.Options<Model> = {
  name: "toy",
  drawing,
  forms,
  engines,
  lint: [unconnected],
  codes: [{ code: "toy/unconnected", severity: "warning", summary: "A node no edge touches." }],
  guide: { use: "Steps and the edges between them.", avoid: "Anything else.", example }
}

export const Toy = Diagram.make(Model, options)
