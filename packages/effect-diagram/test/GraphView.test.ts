/** GraphView: a model's parts as an effect/Graph, read off the catalog, memoized per model. */
import { expect, it } from "@effect/vitest"
import * as GraphView from "effect-diagram/GraphView"
import { Flowchart } from "effect-diagram/types/flowchart"
import { Mindmap } from "effect-diagram/types/mindmap"
import { Sequence } from "effect-diagram/types/sequence"
import { StateDiagram } from "effect-diagram/types/state"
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
const decodeSequence = Schema.decodeEffect(Sequence.schema)
const decodeMindmap = Schema.decodeEffect(Mindmap.schema)
const decodeState = Schema.decodeEffect(StateDiagram.schema)

it.effect("leaves out an edge whose end names no vertex, and keeps one graph per model", () =>
  Effect.gen(function*() {
    const model = yield* cycle
    const view = GraphView.of(Flowchart)
    const loose = yield* decodeFlowchart({ nodes: [{ id: "a" }], edges: [] })
    expect(Graph.edgeCount(view({ ...loose, edges: [{ ...model.edges[0], to: "zz" }] } as typeof model))).toBe(0)
    expect(view(model)).toBe(view(model))
    expect(GraphView.of(Flowchart)(model)).toBe(GraphView.of(Flowchart)(model))
  }))

it.effect("tied keeps a part's lines and what they lead to, a line's own id or not", () =>
  Effect.gen(function*() {
    const model = yield* decodeFlowchart({
      nodes: [{ id: "a" }, { id: "b" }, { id: "c" }],
      edges: [{ id: "call", from: "a", to: "b" }, { from: "b", to: "c" }]
    })
    const tied = GraphView.tied(Flowchart)(model)
    expect(tied("nodes/a")).toEqual(["nodes/a", "edges/call", "nodes/b"])
    expect(tied("edges/call")).toEqual(["edges/call", "nodes/a", "nodes/b"])
    // The lines from it first, then the lines to it.
    expect(tied("nodes/b")).toEqual(["nodes/b", "edges/b->c", "nodes/c", "edges/call", "nodes/a"])
    expect(tied("nodes/gone")).toEqual(["nodes/gone"])
    expect(tied("constructor")).toEqual(["constructor"])
  }))

it.effect("tied keeps what a part names and what names it: a group and its boxes, a note, a topic's own", () =>
  Effect.gen(function*() {
    const model = yield* decodeFlowchart({
      nodes: [{ id: "a", group: "g" }, { id: "b", group: "g" }, { id: "c" }],
      edges: [{ from: "b", to: "c" }],
      groups: [{ id: "g" }]
    })
    const tied = GraphView.tied(Flowchart)(model)
    expect(tied("nodes/a")).toEqual(["nodes/a", "groups/g"])
    // A group keeps its own boxes, not where their lines lead.
    expect(tied("groups/g")).toEqual(["groups/g", "nodes/a", "nodes/b"])
    const states = yield* decodeState({
      states: [{ id: "idle" }, { id: "busy" }],
      transitions: [],
      notes: [{ id: "n", text: "Waits", for: "idle" }]
    })
    expect(GraphView.tied(StateDiagram)(states)("states/idle")).toEqual(["states/idle", "notes/n"])
    expect(GraphView.tied(StateDiagram)(states)("notes/n")).toEqual(["notes/n", "states/idle"])
    const map = yield* decodeMindmap({
      nodes: [
        { id: "root", label: "Root" },
        { id: "x", label: "X", parent: "root" },
        { id: "y", label: "Y", parent: "x" },
        { id: "z", label: "Z", parent: "root" },
        { id: "w", label: "W", parent: "y" }
      ]
    })
    // A topic keeps its whole branch, and not its neighbours'.
    expect(GraphView.tied(Mindmap)(map)("nodes/x")).toEqual(["nodes/x", "nodes/root", "nodes/y", "nodes/w"])
  }))

it.effect("tied keeps all that sits in a group, at any depth, with the lines between and none that lead out", () =>
  Effect.gen(function*() {
    const model = yield* decodeFlowchart({
      nodes: [{ id: "a", group: "g" }, { id: "b", group: "g" }, { id: "c" }, { id: "d", group: "h" }],
      edges: [{ from: "a", to: "b" }, { from: "b", to: "c" }, { from: "b", to: "d" }],
      groups: [{ id: "g" }, { id: "h", parent: "g" }]
    })
    const tied = GraphView.tied(Flowchart)(model)
    // What sits in g itself first, then d, a group deeper; b->c leads out.
    expect(tied("groups/g")).toEqual([
      "groups/g",
      "nodes/a",
      "nodes/b",
      "groups/h",
      "nodes/d",
      "edges/a->b",
      "edges/b->d"
    ])
    expect(tied("groups/h")).toEqual(["groups/h", "groups/g", "nodes/d"])
    // Two groups that name each other as their parent end where they meet.
    const looped = { ...model, groups: [{ id: "g", parent: "h" }, { id: "h", parent: "g" }] }
    expect(Array.length(GraphView.tied(Flowchart)(looped)("groups/h"))).toBe(7)
  }))

it.effect("tied reads a sequence's messages, and a line to nothing by the end it has", () =>
  Effect.gen(function*() {
    const model = yield* decodeSequence({
      participants: [{ id: "ana" }, { id: "bo" }, { id: "cy" }],
      steps: [{ type: "message", from: "ana", to: "bo" }, { type: "message", from: "bo", to: "cy" }]
    })
    expect(GraphView.tied(Sequence)(model)("participants/ana")).toEqual([
      "participants/ana",
      "steps/ana->bo",
      "participants/bo"
    ])
    const { edges, nodes } = yield* cycle
    const loose = { nodes, edges: [{ ...edges[0], to: "zz" }] } as unknown as Effect.Success<typeof cycle>
    expect(GraphView.tied(Flowchart)(loose)("nodes/a")).toEqual(["nodes/a", "edges/a->zz"])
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
