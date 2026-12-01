import { describe, expect, it } from "@effect/vitest"
import { Result, Schema } from "effect"
import { Mermaid } from "effect-diagram/mermaid"
import { Flowchart } from "effect-diagram/types"
import { counterfeit, lanes, ship } from "./guide.ts"

const decodeFlowchart = (text: string) => Result.getOrThrow(Mermaid.Flowchart.decode(text))

const read = (text: string): Flowchart.Rail => Flowchart.rail(decodeFlowchart(text))

/** The stops in the order a reader takes them, as a flow's drawing gives them in its scene, by its rail. */
const orderOf = (diagram: Flowchart.Model): ReadonlyArray<string> => Result.getOrThrow(Flowchart.drawing(diagram)).scene.order.flatMap((section) => section.nodes)

const stops = (steps: ReadonlyArray<Flowchart.RailStep>): ReadonlyArray<string> => steps.map((step) => step.node)

const beside = (step: Pick<Flowchart.RailStep, "asides"> | undefined): ReadonlyArray<string> => (step?.asides ?? []).map((aside) => `${aside.place} ${aside.to}`)

const between = (minimum: number, maximum: number) => Schema.Int.check(Schema.isBetween({ minimum, maximum }))

const Graph = Schema.Struct({
  count: between(1, 9),
  edges: Schema.Array(Schema.Struct({ from: between(0, 8), to: between(0, 8) })).check(Schema.isBetweenLength(0, 16))
})

type Said = Readonly<{ nodes: ReadonlyArray<string>; edges: ReadonlyArray<number>; forks: ReadonlyArray<ReadonlyArray<Flowchart.RailWay>> }>

/** Every stop the rail draws and every edge it says, each as often as it does. A way's own edges lead into its first stop. */
const drawn = (rail: Flowchart.Rail): Said => {
  const leaving = (at: Pick<Flowchart.RailStep, "asides" | "ways">): Said => {
    const ways = at.ways.map((way) => walked(way.steps))
    return {
      nodes: [...at.asides.flatMap((aside) => (aside.place === "here" ? [aside.to] : [])), ...ways.flatMap((way) => way.nodes)],
      edges: [
        ...at.asides.flatMap((aside) => [...aside.edges, ...aside.tail]),
        ...at.ways.flatMap((way) => way.tail),
        ...ways.flatMap((way) => way.edges)
      ],
      forks: [...(at.ways.length === 0 ? [] : [at.ways]), ...ways.flatMap((way) => way.forks)]
    }
  }
  const walked = (steps: ReadonlyArray<Flowchart.RailStep>): Said => {
    const each = steps.map((step) => ({ step, left: leaving(step) }))
    return {
      nodes: each.flatMap(({ step, left }) => [step.node, ...left.nodes]),
      edges: each.flatMap(({ step, left }) => [...step.into, ...left.edges]),
      forks: each.flatMap(({ left }) => left.forks)
    }
  }
  const start = leaving(rail)
  const rest = walked(rail.steps)
  return { nodes: [...start.nodes, ...rest.nodes], edges: [...start.edges, ...rest.edges], forks: [...start.forks, ...rest.forks] }
}

describe("Rail", () => {
  it("follows a chain, and gives a fork whose ways run on a choice of them", () => {
    const rail = Flowchart.rail(ship)
    expect(stops(rail.steps)).toEqual(["manifest", "charged", "scanned"])
    expect(rail.steps[1]?.into).toEqual([0])
    const [inManifest, inNone] = rail.steps[2]?.ways ?? []
    expect(inManifest?.edges).toEqual([2])
    expect(stops(inManifest?.steps ?? [])).toEqual(["compared", "adjusted"])
    expect(stops(inNone?.steps ?? [])).toEqual(["warning", "error", "collected"])
    expect(rail.steps.every((step) => step.asides.length === 0 && !step.meets)).toBe(true)
  })

  it("draws a stop the flow ends at beside the rail, and names a stop another way reaches", () => {
    const rail = Flowchart.rail(counterfeit)
    expect(stops(rail.steps)).toEqual(["entry", "sorting"])
    expect(beside(rail.steps[0])).toEqual(["ahead found"])
    expect(rail.steps[0]?.asides[0]?.edges).toEqual([3])
    expect(beside(rail.steps[1])).toEqual(["here missed", "here found"])
    expect(rail.steps.every((step) => step.ways.length === 0)).toBe(true)
  })

  it("keeps a line of stages with an exit at each on one rail", () => {
    const stages = decodeFlowchart("flowchart TD\n  drop --> sort --> deliver\n  drop --> counter\n  sort --> match\n  deliver --> due")
    const rail = Flowchart.rail(stages)
    expect(stops(rail.steps)).toEqual(["drop", "sort", "deliver", "due"])
    expect(beside(rail.steps[0])).toEqual(["here counter"])
    expect(beside(rail.steps[1])).toEqual(["here match"])
    expect(orderOf(stages)).toEqual(["drop", "counter", "sort", "match", "deliver", "due"])
  })

  it("draws ways of one stop each beside the rail, and says the stop after is where they meet", () => {
    const rail = Flowchart.rail(lanes)
    expect(stops(rail.steps)).toEqual(["start", "paid"])
    expect(beside(rail.steps[0])).toEqual(["here counter", "here dock"])
    expect(rail.steps[0]?.asides.map((aside) => aside.tail)).toEqual([[2], [3]])
    expect(rail.steps[1]?.meets).toBe(true)
  })

  it("gives a choice of ways that meet again, each up to the stop they meet at, with the edge that reaches it", () => {
    const rail = read("flowchart LR\n  a --> b --> b2 --> d\n  a --> c --> c2 -->|no| d\n  d --> e")
    expect(stops(rail.steps)).toEqual(["a", "d", "e"])
    const [first, second] = rail.steps[0]?.ways ?? []
    expect(stops(first?.steps ?? [])).toEqual(["b", "b2"])
    expect(stops(second?.steps ?? [])).toEqual(["c", "c2"])
    expect(second?.tail).toEqual([5])
    expect(rail.steps[1]).toMatchObject({ meets: true, into: [] })
  })

  it("follows the one way that runs on where the others are a stop each, and a choice inside a way ends where the way does", () => {
    const joined = read("flowchart LR\n  a --> b --> c\n  d -.->|late| c")
    expect(beside(joined)).toEqual(["here d"])
    expect(joined.ways).toEqual([])
    expect(stops(joined.steps)).toEqual(["a", "b", "c"])
    expect(joined.steps[2]).toMatchObject({ meets: true, into: [1] })
    const inside = decodeFlowchart("flowchart LR\n  a --> b --> b1 --> z\n  a --> c\n  c --> c1 --> c3 --> z\n  c --> c2 --> c4 --> z\n  z --> last")
    const nested = Flowchart.rail(inside)
    expect(stops(nested.steps)).toEqual(["a", "z", "last"])
    const inner = nested.steps[0]?.ways[1]?.steps ?? []
    expect(stops(inner)).toEqual(["c"])
    expect(inner[0]?.ways.map((way) => stops(way.steps))).toEqual([["c1", "c3"], ["c2", "c4"]])
    expect(orderOf(inside)).toEqual(["a", "b", "b1", "c", "c1", "c3", "c2", "c4", "z", "last"])
  })

  it("names the stop an edge leads back to, and follows the rest", () => {
    const rail = read("flowchart LR\n  shipper -->|pays| site\n  site -->|label| shipper\n  shipper --> usps --> recipient\n  site -.-> usps")
    expect(stops(rail.steps)).toEqual(["shipper", "site", "usps", "recipient"])
    expect(beside(rail.steps[0])).toEqual(["ahead usps"])
    expect(beside(rail.steps[1])).toEqual(["back shipper"])
  })

  it("lets ways meet past a stop the flow ends at, and names a stop a way reaches after another drew it", () => {
    const exit = read("flowchart LR\n  a --> b --> d\n  a --> c --> d\n  d --> e\n  a --> x")
    expect(stops(exit.steps)).toEqual(["a", "d", "e"])
    expect(beside(exit.steps[0])).toEqual(["here x", "here b", "here c"])
    expect(exit.steps[1]?.meets).toBe(true)
    const partly = read("flowchart LR\n  a --> b\n  a --> c\n  b --> d\n  c --> d\n  b --> e")
    expect(stops(partly.steps)).toEqual(["a", "b", "d"])
    expect(beside(partly.steps[0])).toEqual(["here c"])
    expect(beside(partly.steps[1])).toEqual(["here e"])
    expect(partly.steps[2]).toMatchObject({ meets: true, into: [2] })
    const crossed = read("flowchart LR\n  a --> b --> b2\n  a --> c --> c2\n  b2 --> d\n  c2 --> d\n  b2 --> e\n  c2 --> e\n  d --> f")
    const [first, second] = crossed.steps[0]?.ways ?? []
    expect(stops(first?.steps ?? [])).toEqual(["b", "b2"])
    expect(beside(first?.steps[1])).toEqual(["here e"])
    expect(beside(second?.steps[1])).toEqual(["ahead e"])
    expect(stops(crossed.steps)).toEqual(["a", "d", "f"])
  })

  it.prop("draws every node once and says every edge once, whatever the graph", { graph: Graph }, ({ graph }) => {
    const nodes = Array.from({ length: graph.count }, (_, index) => ({ id: `n${index}`, label: `Node ${index}` }))
    const edges = graph.edges.map((edge) => ({ from: `n${edge.from % graph.count}`, to: `n${edge.to % graph.count}` }))
    const diagram: Flowchart.Model = { title: "Any", nodes, edges }
    const rail = Flowchart.rail(diagram)
    const said = drawn(rail)
    expect([...said.nodes].sort()).toEqual(nodes.map((node) => node.id).sort())
    expect([...said.edges].sort((a, b) => a - b)).toEqual(edges.map((_, index) => index))
    expect(orderOf(diagram)).toHaveLength(nodes.length)
    expect(said.forks.every((ways) => ways.length !== 1 && ways.every((way) => way.steps[0]?.node === way.to && way.steps[0]?.into === way.edges))).toBe(true)
  })

  it("lets the ways that meet meet, where another way runs to an end of its own", () => {
    const stray = read("flowchart LR\n  a --> b --> d\n  a --> c --> d\n  d --> e --> f\n  a --> x --> y")
    expect(beside(stray.steps[0])).toEqual(["here b", "here c"])
    expect(stops(stray.steps)).toEqual(["a", "x", "y", "d", "e", "f"])
    expect(stray.steps[3]).toMatchObject({ meets: true, into: [] })
    const apart = read("flowchart LR\n  a --> c\n  b --> c\n  x --> y")
    expect(beside(apart)).toEqual(["here a", "here b"])
    expect(stops(apart.steps)).toEqual(["x", "y", "c"])
  })

  it("says whether it names a stop it draws somewhere else, as no chain, exit or ways that meet at the next stop do", () => {
    expect(Flowchart.leaps(Flowchart.rail(counterfeit))).toBe(true)
    expect(Flowchart.leaps(read("flowchart LR\n  shipper -->|pays| site\n  site -->|label| shipper\n  shipper --> usps"))).toBe(true)
    expect(Flowchart.leaps(read("flowchart LR\n  a --> c\n  b --> c\n  x --> y"))).toBe(true)
    expect(Flowchart.leaps(read("flowchart TD\n  usps --> provider --> reseller --> shipper\n  usps --> own -->|retail| shipper"))).toBe(true)
    expect(Flowchart.leaps(read("flowchart LR\n  a --> b\n  a --> c --> c1 --> z\n  a --> d --> d1 --> z\n  c -->|skips| z"))).toBe(true)
    expect(Flowchart.leaps(Flowchart.rail(ship))).toBe(false)
    expect(Flowchart.leaps(Flowchart.rail(lanes))).toBe(false)
    expect(Flowchart.leaps(read("flowchart TD\n  drop --> sort --> deliver\n  drop --> counter\n  sort --> match\n  deliver --> due"))).toBe(false)
    expect(Flowchart.leaps(read("flowchart LR\n  a --> b --> b2 --> d\n  a --> c --> c2 -->|no| d\n  d --> e"))).toBe(false)
    expect(Flowchart.leaps(Flowchart.rail({ title: "None", nodes: [], edges: [] }))).toBe(false)
  })

  it("is plain data, which JSON gives back as it was, and empty for a diagram with no nodes", () => {
    const rail = Flowchart.rail(ship)
    expect(JSON.parse(JSON.stringify(rail))).toEqual(rail)
    expect(Flowchart.rail({ title: "None", nodes: [], edges: [] })).toEqual({ asides: [], ways: [], steps: [] })
  })
})
