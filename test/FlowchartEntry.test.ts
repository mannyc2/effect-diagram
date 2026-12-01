/**
 * What a caller reaches of the flowchart's stages through `Flowchart` in effect-diagram/types, now that the stages
 * themselves (`Arrange`, `Layout`, `Rail`, `Scene` and the rest) are the package's own: a drawing near one before, an
 * algorithm of its own such as effect-diagram/layered's, and its rail as data.
 */
import { describe, expect, it } from "@effect/vitest"
import { Result } from "effect"
import { Drawer, Figure, Mark, type Picture, Type } from "effect-diagram"
import * as Layered from "effect-diagram/layered"
import { Flowchart } from "effect-diagram/types"

/** Where each node's box has its middle. */
const middles = (picture: Picture.Picture): ReadonlyMap<string, Mark.Point> =>
  new Map(picture.marks.filter((mark) => /^node:[^:]+$/.test(mark.id)).map((mark) => [mark.id, Mark.middle(mark)]))

const FORK = Flowchart.make({
  title: "A fork",
  nodes: { start: { label: "Start" }, left: { label: "One way" }, right: { label: "The other" } },
  edges: [{ from: "start", to: "left" }, { from: "start", to: "right" }]
})

/** The same flowchart with its nodes and its lines written in the other order. */
const reversed = (diagram: Flowchart.Model): Flowchart.Model => ({ ...diagram, nodes: [...diagram.nodes].reverse(), edges: [...diagram.edges].reverse() })

describe("Flowchart.near", () => {
  it("keeps each node where it stood when the flowchart is written in the other order, where afresh two swap", () => {
    const before = Result.getOrThrow(Type.render(Flowchart.type, FORK))
    const afresh = Result.getOrThrow(Type.render(Flowchart.type, reversed(FORK)))
    const near = Result.getOrThrow(Type.render(Flowchart.type, reversed(FORK), { near: Flowchart.near(before) }))
    expect(middles(afresh)).not.toEqual(middles(before))
    expect(middles(near)).toEqual(middles(before))
  })
})

const CHAIN = Flowchart.make({
  title: "A chain",
  layout: { type: "flow", direction: "right" },
  nodes: { first: { label: "First" }, second: { label: "Second" }, third: { label: "Third" } },
  edges: [{ from: "first", to: "second" }, { from: "second", to: "third" }]
})

/** Each node's middle, in the order the diagram writes its nodes. */
const inOrder = (picture: Picture.Picture): ReadonlyArray<Mark.Point> =>
  CHAIN.nodes.map((node) => middles(picture).get(`node:${node.id}`) ?? { x: Number.NaN, y: Number.NaN })

describe("an algorithm given", () => {
  it("places a flowchart by the algorithm a host gives for it, such as effect-diagram/layered's, over the layout it names", () => {
    const across = inOrder(Result.getOrThrow(Type.render(Flowchart.type, CHAIN)))
    expect(across.every((point) => point.y === across[0]?.y)).toBe(true)
    expect(across.map((point) => point.x)).toEqual([...across.map((point) => point.x)].sort((a, b) => a - b))
    const down = inOrder(Drawer.fromOptions({ layouts: { flowchart: Layered.algorithm({ direction: "down" }) } }).draw(Figure.make(Flowchart.type), CHAIN))
    expect(down.every((point) => point.x === down[0]?.x)).toBe(true)
    expect(down.map((point) => point.y)).toEqual([...down.map((point) => point.y)].sort((a, b) => a - b))
    expect(down[2]!.y).toBeGreaterThan(down[0]!.y)
  })

  it("checks a flowchart by the algorithm the options give, as it draws it: the algorithm's warnings, and not the problems of the layout it names", () => {
    const said = (diagram: Flowchart.Model, options?: Type.Drawing) => Flowchart.check(diagram, options).map((problem) => `${problem.severity} ${problem.code} ${problem.path}`)
    const algorithm = Layered.algorithm()
    // The flow the diagram names keeps each node to its lane. The layered algorithm leaves the lanes out, and says so.
    const laned: Flowchart.Model = { ...CHAIN, lanes: [{ id: "shop" }, { id: "post" }], nodes: CHAIN.nodes.map((node, at) => ({ ...node, lane: at === 1 ? "post" : "shop" })) }
    expect([said(laned), said(laned, { algorithm })]).toEqual([[], ["warning layered-lanes lanes"]])
    // A pinned layout refuses a node it has no pin for. The algorithm reads no pin, and draws the diagram.
    const pinned: Flowchart.Model = { ...CHAIN, layout: { type: "pinned", at: { first: { x: 100, y: 80 }, second: { x: 300, y: 80 } } } }
    expect([said(pinned), said(pinned, { algorithm })]).toEqual([["error no-pin layout.at.third"], []])
    expect(Result.isSuccess(Flowchart.drawing(pinned, { algorithm }))).toBe(true)
    // Bands, which only a columns layout draws, are said once, by the algorithm, not again by the flow the diagram names.
    const banded: Flowchart.Model = { ...CHAIN, bands: [{ id: "paper" }], nodes: CHAIN.nodes.map((node) => ({ ...node, band: "paper" })) }
    expect([said(banded), said(banded, { algorithm })]).toEqual([["warning unused-bands bands"], ["warning unused-bands bands"]])
  })
})

describe("Flowchart.rail", () => {
  it("reads a chain as one stop after another, which leaps nowhere, and a line back to its first stop as a leap", () => {
    const rail = Flowchart.rail(CHAIN)
    expect(rail.steps.map((step) => step.node)).toEqual(["first", "second", "third"])
    expect(Flowchart.leaps(rail)).toBe(false)
    const back = Flowchart.rail({ ...CHAIN, edges: [...CHAIN.edges, { from: "third", to: "first" }] })
    expect(back.steps.at(-1)?.asides).toEqual([{ to: "first", edges: [2], place: "back", tail: [] }])
    expect(Flowchart.leaps(back)).toBe(true)
  })

  it("reads a fork into two ways that run on as a stop with a way on to each, and an end as a stop beside the rail", () => {
    const ends = Flowchart.rail(FORK)
    expect(ends.steps.map((step) => [step.node, step.asides.map((aside) => [aside.to, aside.place]), step.ways])).toEqual([
      ["start", [["left", "here"], ["right", "here"]], []]
    ])
    const longer = Flowchart.rail({
      ...FORK,
      nodes: [...FORK.nodes, { id: "past", label: "Past one way" }, { id: "beyond", label: "Past the other" }],
      edges: [...FORK.edges, { from: "left", to: "past" }, { from: "right", to: "beyond" }]
    })
    expect(longer.steps[0]?.ways.map((way) => [way.to, way.edges, way.steps.map((step) => step.node)])).toEqual([
      ["left", [0], ["left", "past"]],
      ["right", [1], ["right", "beyond"]]
    ])
    expect(Flowchart.leaps(longer)).toBe(false)
  })
})

describe("Flowchart.sentences", () => {
  it("says each line between two nodes as a sentence, in the diagram's order: its own sentence, or where it runs with its words, as the description says it", () => {
    const made = Flowchart.make({
      title: "Told",
      nodes: { ask: { label: "Ask" }, look: { label: "Look it up" }, done: { label: "Done" } },
      edges: [
        { from: "ask", to: "look", label: "a code" },
        { from: "look", to: "done" },
        { from: "ask", to: "done", sentence: "A known code is answered at once." }
      ]
    })
    const told: Flowchart.Model = { ...made, edges: [...made.edges, { from: "ask", to: "nowhere" }] }
    expect(Flowchart.sentences(told)).toEqual(["Ask to Look it up: a code.", "Look it up to Done.", "A known code is answered at once."])
    for (const sentence of Flowchart.sentences(told)) expect(Flowchart.describe(told)).toContain(`- ${sentence}`)
  })
})

describe("Flowchart.drawing", () => {
  it("gives the scene a page draws its own figure from: a box for each node and each line's curves, by the order of the diagram's", () => {
    const drawn: Flowchart.Drawing = Result.getOrThrow(Flowchart.drawing(CHAIN))
    expect(drawn.scene.nodes.map((node) => node.id)).toEqual(["first", "second", "third"])
    expect(drawn.scene.edges.map((edge) => [edge.from, edge.to, edge.curves.length > 0])).toEqual([["first", "second", true], ["second", "third", true]])
  })
})
