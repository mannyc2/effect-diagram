/** GraphView: a model's parts as an effect/Graph, read off the catalog, memoized per model. */
import { expect, it } from "@effect/vitest"
import * as GraphView from "effect-diagram/GraphView"
import { Flowchart } from "effect-diagram/types/flowchart"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Graph from "effect/Graph"
import * as Schema from "effect/Schema"

/** A three-node cycle, decoded. */
const cycle = Schema.decodeEffect(Flowchart.schema)({
  nodes: [{ id: "a" }, { id: "b" }, { id: "c" }],
  edges: [{ from: "a", to: "b" }, { from: "b", to: "c" }, { from: "c", to: "a" }]
})

it.effect("makes the referenced parts vertices and the two-ended parts edges", () =>
  Effect.gen(function*() {
    const model = yield* cycle
    const graph = GraphView.of(Flowchart)(model)
    expect(Graph.nodeCount(graph)).toBe(3)
    expect(Graph.edgeCount(graph)).toBe(3)
    expect(Array.map([...Graph.nodes(graph)], ([, ref]) => ref)).toContainEqual({ collection: "nodes", id: "b" })
    expect(Array.map([...Graph.edges(graph)], ([, e]) => e.data)).toContainEqual({ collection: "edges", id: "b->c" })
    expect(Graph.isAcyclic(graph)).toBe(false)
  }))

const decodeFlowchart = Schema.decodeEffect(Flowchart.schema)

it.effect("leaves out an edge whose end names no vertex, and keeps one graph per model", () =>
  Effect.gen(function*() {
    const model = yield* cycle
    const view = GraphView.of(Flowchart)
    const loose = yield* decodeFlowchart({ nodes: [{ id: "a" }], edges: [] })
    expect(Graph.edgeCount(view({ ...loose, edges: [{ ...model.edges[0], to: "zz" }] } as typeof model))).toBe(0)
    expect(view(model)).toBe(view(model))
    expect(GraphView.of(Flowchart)(model)).toBe(GraphView.of(Flowchart)(model))
  }))

it("ignores non-string/missing ends instead of matching node 'undefined', and keeps first on duplicate ids", () => {
  const broken = {
    nodes: [{ id: "undefined" }, { id: "a" }, { id: "a" }],
    edges: [{ from: "a", to: undefined }, { from: "a", to: "undefined" }]
  } as unknown as Effect.Success<typeof cycle>
  const graph = GraphView.of(Flowchart)(broken)
  expect(Graph.nodeCount(graph)).toBe(2)
  expect(Graph.edgeCount(graph)).toBe(1)
})
