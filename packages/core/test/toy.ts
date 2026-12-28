/**
 * A toy diagram type for the step-2 laws and tests: nodes, edges between nodes or groups, nested groups and notes on
 * nodes, one of each kind of reference the catalog knows (an edge's two ends, a parent, a list of ids, an optional
 * ref in one union member and a required one in another). Its Schemas are in toy-model.ts; its drawing, forms,
 * engines and lint are in toy-draw.ts, with no Schema, so a draw-only page of the toy loads none.
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import { drawing, engines, forms, unconnected } from "./toy-draw.ts"
import { Model } from "./toy-model.ts"

export { drawing, unconnected }
export { Edge, fields, Group, Model, Node, Note } from "./toy-model.ts"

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
