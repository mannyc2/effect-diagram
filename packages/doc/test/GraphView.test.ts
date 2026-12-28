/** GraphView: a model's parts as an effect/Graph, read off the catalog, memoized per model. */
import * as GraphView from "@effect-diagram/doc/GraphView"
import * as Part from "@effect-diagram/doc/Part"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Graph from "effect/Graph"
import * as Schema from "effect/Schema"
import { cataloged, type Model, Toy } from "./toy.ts"

/** Topics, each under another. */
const Topics = cataloged(
  "topics",
  Schema.Struct({
    nodes: Part.collection(
      Schema.Struct({ id: Part.Id, parent: Schema.optionalKey(Part.ref("nodes", { parent: true })) }),
      { role: "node" }
    )
  })
)
/** Messages between people, none of them with an id. */
const Chat = cataloged(
  "chat",
  Schema.Struct({
    people: Part.collection(Schema.Struct({ id: Part.Id }), { role: "node" }),
    steps: Part.collection(
      Schema.Struct({ from: Part.ref("people", { end: "from" }), to: Part.ref("people", { end: "to" }) }),
      { role: "edge" }
    )
  })
)

const cycle: Model = {
  nodes: [{ id: "a" }, { id: "b" }, { id: "c" }],
  edges: [{ from: "a", to: "b" }, { from: "b", to: "c" }, { from: "c", to: "a" }]
}

describe("GraphView.of", () => {
  it("makes the referenced parts vertices and the two-ended parts edges", () => {
    const graph = GraphView.of(Toy)(cycle)
    expect(Graph.nodeCount(graph)).toBe(3)
    expect(Graph.edgeCount(graph)).toBe(3)
    expect(Array.map([...Graph.nodes(graph)], ([, ref]) => ref)).toContainEqual({ collection: "nodes", id: "b" })
    expect(Array.map([...Graph.edges(graph)], ([, e]) => e.data)).toContainEqual({ collection: "edges", id: "b->c" })
    expect(Graph.isAcyclic(graph)).toBe(false)
  })

  it("leaves out an edge whose end names no vertex, and keeps one graph per model", () => {
    const view = GraphView.of(Toy)
    expect(Graph.edgeCount(view({ nodes: [{ id: "a" }], edges: [{ from: "a", to: "zz" }] }))).toBe(0)
    expect(view(cycle)).toBe(view(cycle))
    expect(GraphView.of(Toy)(cycle)).toBe(view(cycle))
  })

  it("ignores ends that are no text instead of matching node `undefined`, and keeps the first of two equal ids", () => {
    const broken = {
      nodes: [{ id: "undefined" }, { id: "a" }, { id: "a" }],
      edges: [{ from: "a", to: undefined }, { from: "a", to: "undefined" }]
    } as unknown as Model
    const graph = GraphView.of(Toy)(broken)
    expect(Graph.nodeCount(graph)).toBe(2)
    expect(Graph.edgeCount(graph)).toBe(1)
  })
})

describe("GraphView.tied", () => {
  it("keeps a part's lines and what they lead to, a line's own id or not", () => {
    const tied = GraphView.tied(Toy)({
      nodes: [{ id: "a" }, { id: "b" }, { id: "c" }],
      edges: [{ id: "call", from: "a", to: "b" }, { from: "b", to: "c" }]
    })
    expect(tied("nodes/a")).toEqual(["nodes/a", "edges/call", "nodes/b"])
    expect(tied("edges/call")).toEqual(["edges/call", "nodes/a", "nodes/b"])
    // The lines from it first, then the lines to it.
    expect(tied("nodes/b")).toEqual(["nodes/b", "edges/b->c", "nodes/c", "edges/call", "nodes/a"])
    expect(tied("nodes/gone")).toEqual(["nodes/gone"])
    expect(tied("constructor")).toEqual(["constructor"])
  })

  it("keeps what a part names and what names it: a group and its boxes, a note, a topic's own", () => {
    const tied = GraphView.tied(Toy)({
      nodes: [{ id: "a", group: "g" }, { id: "b", group: "g" }, { id: "c" }, { id: "d" }],
      edges: [{ from: "b", to: "c" }],
      groups: [{ id: "g" }],
      notes: [{ type: "text", id: "n", text: "Waits", on: "d" }]
    })
    expect(tied("nodes/a")).toEqual(["nodes/a", "groups/g"])
    // A group keeps its own boxes, not where their lines lead.
    expect(tied("groups/g")).toEqual(["groups/g", "nodes/a", "nodes/b"])
    expect(tied("nodes/d")).toEqual(["nodes/d", "notes/n"])
    expect(tied("notes/n")).toEqual(["notes/n", "nodes/d"])
    const topic = GraphView.tied(Topics)({
      nodes: [
        { id: "root" },
        { id: "x", parent: "root" },
        { id: "y", parent: "x" },
        { id: "z", parent: "root" },
        { id: "w", parent: "y" }
      ]
    })
    // A topic keeps its whole branch, and not its neighbours'.
    expect(topic("nodes/x")).toEqual(["nodes/x", "nodes/root", "nodes/y", "nodes/w"])
  })

  it("keeps all that sits in a group, at any depth, with the lines between and none that lead out", () => {
    const model: Model = {
      nodes: [{ id: "a", group: "g" }, { id: "b", group: "g" }, { id: "c" }, { id: "d", group: "h" }],
      edges: [{ from: "a", to: "b" }, { from: "b", to: "c" }, { from: "b", to: "d" }],
      groups: [{ id: "g" }, { id: "h", parent: "g" }]
    }
    const tied = GraphView.tied(Toy)(model)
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
    expect(GraphView.tied(Toy)(looped)("groups/h")).toHaveLength(7)
  })

  it("reads lines that have no id, and a line to nothing by the end it has", () => {
    const tied = GraphView.tied(Chat)({
      people: [{ id: "ana" }, { id: "bo" }, { id: "cy" }],
      steps: [{ from: "ana", to: "bo" }, { from: "bo", to: "cy" }]
    })
    expect(tied("people/ana")).toEqual(["people/ana", "steps/ana->bo", "people/bo"])
    const loose: Model = { nodes: cycle.nodes, edges: [{ from: "a", to: "zz" }] }
    expect(GraphView.tied(Toy)(loose)("nodes/a")).toEqual(["nodes/a", "edges/a->zz"])
  })
})
