/** GraphView: a model's parts as an effect/Graph, read off the catalog, memoized per model. */
import { expect, it } from "@effect/vitest"
import * as GraphView from "effect-diagram/GraphView"
import { Flowchart } from "effect-diagram/types/flowchart"
import * as Graph from "effect/Graph"
import * as Schema from "effect/Schema"

const model = Schema.decodeUnknownSync(Flowchart)({
  nodes: [{ id: "a" }, { id: "b" }, { id: "c" }],
  edges: [{ from: "a", to: "b" }, { from: "b", to: "c" }, { from: "c", to: "a" }]
})

it("makes the referenced parts vertices and the two-ended parts edges", () => {
  const graph = GraphView.of(Flowchart)(model)
  expect(Graph.nodeCount(graph)).toBe(3)
  expect(Graph.edgeCount(graph)).toBe(3)
  expect([...Graph.nodes(graph)].map(([, ref]) => ref)).toContainEqual({ collection: "nodes", id: "b" })
  expect([...Graph.edges(graph)].map(([, e]) => e.data)).toContainEqual({ collection: "edges", id: "b->c" })
  expect(Graph.isAcyclic(graph)).toBe(false)
})

it("leaves out an edge whose end names no vertex, and keeps one graph per model", () => {
  const view = GraphView.of(Flowchart)
  const loose = Schema.decodeUnknownSync(Flowchart)({ nodes: [{ id: "a" }], edges: [] })
  expect(Graph.edgeCount(view({ ...loose, edges: [{ ...model.edges[0], to: "zz" }] } as typeof model))).toBe(0)
  expect(view(model)).toBe(view(model))
  expect(GraphView.of(Flowchart)(model)).toBe(GraphView.of(Flowchart)(model))
})

it("ignores non-string/missing ends instead of matching node 'undefined', and keeps first on duplicate ids", () => {
  const broken = {
    nodes: [{ id: "undefined" }, { id: "a" }, { id: "a" }],
    edges: [{ from: "a", to: undefined }, { from: "a", to: "undefined" }]
  } as unknown as typeof model
  const graph = GraphView.of(Flowchart)(broken)
  expect(Graph.nodeCount(graph)).toBe(2)
  expect(Graph.edgeCount(graph)).toBe(1)
})
