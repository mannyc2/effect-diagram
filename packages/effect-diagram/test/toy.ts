/**
 * A toy diagram type for the step-2 laws and tests: nodes, edges between nodes or groups, nested groups and notes on
 * nodes, one of each kind of reference the catalog knows (an edge's two ends, a parent, a list of ids, an optional
 * ref in one union member and a required one in another). Its drawing measures every label and skips an edge whose
 * end names nothing; its lint warns about a node no edge touches.
 */
import * as Diagram from "effect-diagram/Diagram"
import * as Kernel from "effect-diagram/Kernel"
import * as Part from "effect-diagram/Part"
import type * as Problem from "effect-diagram/Problem"
import * as Scene from "effect-diagram/Scene"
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

const font = { family: "Geist", size: 14 }

/** Measures each label, stacks the nodes, and counts only the edges whose two ends name a part. */
export const drawing: Diagram.Drawing<Model> = (model, context) => {
  const ids = new Set([...model.nodes.map((n) => n.id), ...(model.groups ?? []).map((g) => g.id)])
  let width = 0
  let height = 0
  for (const node of model.nodes) {
    const box = context.measure({ text: node.label ?? node.id, font, maxWidth: context.width })
    width = Math.max(width, box.width + 24)
    height += box.height + 16
  }
  const edges = model.edges.filter((e) => ids.has(e.from) && ids.has(e.to))
  for (const edge of edges) {
    if (edge.label !== undefined) width = Math.max(width, context.measure({ text: edge.label, font }).width)
  }
  return Kernel.done({
    ...Scene.empty(context.width ?? width, height + 8 * edges.length),
    type: "toy",
    title: model.title ?? "",
    description: `${model.nodes.length} nodes and ${edges.length} edges`
  })
}

/** A node no edge touches. */
export const unconnected: Diagram.Lint<Model> = (model) => {
  const touched = new Set(model.edges.flatMap((e) => [e.from, e.to]))
  return model.nodes.flatMap((n): Array<Problem.Problem> =>
    touched.has(n.id)
      ? []
      : [{ code: "toy/unconnected", severity: "warning", at: `/nodes/${n.id}`, message: `${n.id} has no edge` }]
  )
}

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
  lint: [unconnected],
  guide: { use: "Steps and the edges between them.", avoid: "Anything else.", example }
}

export const Toy = Diagram.make(Model, options)
