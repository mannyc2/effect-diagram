/**
 * A flow drawn near a drawing before. Of the orders with the fewest crossings it finds, a flow keeps the one nearest
 * the drawing it's given, and where a loop needs a line turned back it turns one that ran back there, so an edit
 * moves what it must and a diagram written in another order draws as it stood. `bench/near.ts` counts how much less
 * moves over the corpus, and what it costs. Without a drawing before, `test/Drawn.test.ts` holds every drawing still.
 */
import { describe, expect, it } from "@effect/vitest"
import { Result } from "effect"
import { Diff, Mark, Motion, type Type } from "effect-diagram"
import { LabelsBank } from "effect-diagram/examples"
import * as Layered from "effect-diagram/layered"
import { Flowchart } from "effect-diagram/types"
import { random } from "../bench/graphs.ts"
import { crossingsIn } from "./crossings.ts"
import { drawn, pictureOf, type Scene } from "./flowchart-drawn.ts"
import { corpus } from "./harness.ts"
import { renderMermaid } from "./reading.ts"

/** The corpus's flowcharts of two nodes or more, and kace's flow. */
const flows: ReadonlyArray<readonly [string, Flowchart.Model]> = [
  ...corpus("flowchart").flatMap((text, index) => {
    const read = renderMermaid(text)
    if (Result.isFailure(read) || read.success.type.name !== "flowchart") return []
    const diagram = read.success.model as Flowchart.Model
    return diagram.nodes.length < 2 ? [] : [[`flowchart ${index}`, diagram] as const]
  }),
  ["LabelsBank flowing", LabelsBank.flowing]
]

/** The type's picture of the diagram, drawn near a picture before or afresh, its words measured as a page measures them when it's given no measure. */
const draw = (diagram: Flowchart.Model, near?: Mark.Picture): Mark.Picture =>
  Flowchart.type.draw(diagram, near === undefined ? {} : { near: Flowchart.near(near) })

const moved = (before: Mark.Picture, after: Mark.Picture): number =>
  Diff.changes(Motion.plan(before, after, { duration: 0, easing: "linear" })).moved.length

const reversed = (diagram: Flowchart.Model): Flowchart.Model => ({ ...diagram, nodes: [...diagram.nodes].reverse() })

const added = (diagram: Flowchart.Model, from: string): Flowchart.Model => ({
  ...diagram,
  nodes: [...diagram.nodes, { id: "added", label: "Added" }],
  edges: [...diagram.edges, { from, to: "added" }]
})

const scene = (diagram: Flowchart.Model, options: Type.Drawing = {}): Scene => drawn(diagram, options).scene

/** How many pairs of a flowchart's lines cross, drawn near a picture or afresh. */
const crossings = (diagram: Flowchart.Model, near?: Mark.Picture): number =>
  crossingsIn(drawn(diagram, near === undefined ? {} : { near: Flowchart.near(near) }).scene)

describe("a flow near a drawing before", () => {
  it("draws as it does afresh when the drawing before is its own", () => {
    expect(flows.length).toBeGreaterThan(40)
    for (const [name, diagram] of flows) {
      const fresh = draw(diagram)
      expect(draw(diagram, fresh), name).toEqual(fresh)
    }
  })

  it("moves nothing when its nodes are written in the other order, where afresh some flows turn round", () => {
    let turned = 0
    for (const [name, diagram] of flows) {
      const before = draw(diagram)
      expect(moved(before, draw(reversed(diagram), before)), name).toBe(0)
      if (moved(before, draw(reversed(diagram))) > 0) turned++
    }
    expect(turned).toBeGreaterThan(5)
  })

  it("turns back the line of a loop that ran back before", () => {
    const loop = Flowchart.make({
      title: "A loop",
      layout: { type: "flow" },
      nodes: { a: { label: "A" }, b: { label: "B" }, c: { label: "C" } },
      edges: [{ from: "a", to: "b" }, { from: "b", to: "c" }, { from: "c", to: "a" }]
    })
    const before = draw(loop)
    const other = { ...loop, nodes: [...loop.nodes].reverse() }
    expect(moved(before, draw(other))).toBeGreaterThan(0)
    expect(moved(before, draw(other, before))).toBe(0)
  })

  it("keeps lines both ways between two boxes as they stood, where as many run back as forward", () => {
    const both = (direction: "right" | "down", isGrouped: boolean) =>
      Flowchart.make({
        title: "Both ways",
        layout: { type: "flow", direction },
        groups: { g: { label: "G" } },
        nodes: { x: { label: "X" }, a: { label: "A", ...(isGrouped ? { group: "g" } : {}) }, b: { label: "B", ...(isGrouped ? { group: "g" } : {}) } },
        edges: [{ from: "x", to: "a" }, { from: "a", to: "b" }, { from: "b", to: "a" }]
      })
    for (const [name, diagram] of [["down", both("down", false)], ["right", both("right", false)], ["down, in a group", both("down", true)], ["right, in a group", both("right", true)]] as const) {
      const before = draw(diagram)
      expect(moved(before, draw(reversed(diagram))), `${name}, afresh`).toBeGreaterThan(0)
      expect(moved(before, draw(reversed(diagram), before)), `${name}, near`).toBe(0)
    }
  })

  it("moves fewer marks than afresh when a node is added, and crosses no more lines", () => {
    let [fresh, near, additions] = [0, 0, 0]
    // The corpus's flows are small, and most draw one way however they're written: the bench's random graphs of 20
    // and 30 nodes are where an order is chosen among many.
    for (const [name, diagram] of [...flows, ["random 20", random(20, 2)] as const, ["random 30", random(30, 0)] as const]) {
      const before = draw(diagram)
      for (const node of diagram.nodes.slice(0, 4)) {
        const next = added(diagram, node.id)
        fresh += moved(before, draw(next))
        near += moved(before, draw(next, before))
        expect(crossings(next, before), `${name} from ${node.id}`).toBeLessThanOrEqual(crossings(next))
        additions++
      }
    }
    expect(additions).toBeGreaterThan(100)
    expect(near).toBeLessThan(fresh)
  })

  it("turns no line that closes no loop, whatever way the drawing before ran", () => {
    type Id = "a" | "b" | "c" | "d" | "e" | "f"
    const flow = (direction: "right" | "down" | "up", edges: ReadonlyArray<readonly [Id, Id]>, wrap?: number) =>
      Flowchart.make({
        title: "A chain",
        layout: { type: "flow", direction, ...(wrap === undefined ? {} : { wrap }) },
        nodes: { a: { label: "A" }, b: { label: "B" }, c: { label: "C" }, d: { label: "D" }, e: { label: "E" }, f: { label: "F" } },
        edges: edges.map(([from, to]) => ({ from, to }))
      })
    const chain = [["a", "b"], ["b", "c"], ["c", "d"], ["d", "e"], ["e", "f"]] as const
    /** How many of a picture's lines run against its flow: to a box no further along than the one they leave. */
    const against = (picture: Mark.Picture, diagram: Flowchart.Model, isAcross: boolean): number =>
      diagram.edges.filter((edge) => {
        const [from, to] = [`node:${edge.from}`, `node:${edge.to}`].map((id) => {
          const mark = picture.marks.find((each) => each.id === id)
          return mark === undefined ? Number.NaN : isAcross ? Mark.middle(mark).x : Mark.middle(mark).y
        })
        return !((to ?? Number.NaN) > (from ?? Number.NaN))
      }).length
    const cases: ReadonlyArray<readonly [string, Flowchart.Model, Flowchart.Model, boolean]> = [
      ["a loop's line, with the loop gone", flow("right", [["a", "b"], ["b", "c"], ["c", "a"]]), flow("right", [["b", "c"], ["c", "a"]]), true],
      ["a line written the other way", flow("right", chain), flow("right", [["a", "b"], ["c", "b"], ["c", "d"], ["d", "e"], ["e", "f"]]), true],
      ["a flow that read up", flow("up", chain), flow("down", chain), false],
      ["a flow that wrapped", flow("right", chain, 400), flow("right", chain), true]
    ]
    const running = cases.flatMap(([name, was, now, isAcross]) => [
      ...(against(draw(now), now, isAcross) > 0 ? [`${name}, afresh`] : []),
      ...(against(draw(now, draw(was)), now, isAcross) > 0 ? [`${name}, near`] : [])
    ])
    expect(running).toEqual([])
  })

  it("turns no line for a drawing before that read the other way, so it runs no more lines back than afresh", () => {
    type Way = "right" | "down" | "left" | "up"
    const reading = (diagram: Flowchart.Model, way: Way): Flowchart.Model => ({
      ...diagram,
      layout: { ...(diagram.layout?.type === "flow" ? diagram.layout : {}), type: "flow", direction: way }
    })
    /** How many of a picture's lines run to a box that stands back from the one they leave, the way it reads. */
    const back = (picture: Mark.Picture, diagram: Flowchart.Model, way: Way): number => {
      const along = (id: string): number => {
        const mark = picture.marks.find((each) => each.id === `node:${id}`)
        const at = mark === undefined ? undefined : Mark.middle(mark)
        return at === undefined ? Number.NaN : way === "right" ? at.x : way === "left" ? -at.x : way === "down" ? at.y : -at.y
      }
      return diagram.edges.filter((edge) => along(edge.to) < along(edge.from) - 1).length
    }
    const turns: ReadonlyArray<readonly [Way, Way]> = [["right", "down"], ["down", "right"], ["up", "down"], ["left", "right"]]
    const more = flows.flatMap(([name, diagram]) =>
      turns.flatMap(([was, way]) => {
        const now = reading(diagram, way)
        return back(draw(now, draw(reading(diagram, was))), now, way) > back(draw(now), now, way) ? [`${name}, ${was} to ${way}`] : []
      })
    )
    expect(more).toEqual([])
  })

  it("is drawn from the diagram alone by an algorithm other than a flow", () => {
    const lanes = Flowchart.make({
      title: "Two lanes",
      lanes: { a: { label: "A" }, b: { label: "B" } },
      layout: { type: "columns" },
      nodes: { x: { label: "X", lane: "a" }, y: { label: "Y", lane: "a" }, z: { label: "Z", lane: "b" } },
      edges: [{ from: "x", to: "z" }, { from: "y", to: "z" }]
    })
    const before = pictureOf(drawn(reversed(lanes)))
    expect(scene(lanes, { near: Flowchart.near(before) })).toEqual(scene(lanes))
    const algorithm = Layered.algorithm()
    expect(scene(lanes, { algorithm, near: Flowchart.near(before) })).toEqual(scene(lanes, { algorithm }))
  })
})

describe("a picture's kept near", () => {
  // A loop written the other way turns round afresh, so it draws one way near the loop's picture and the other near its own.
  const loop = Flowchart.make({
    title: "A loop",
    layout: { type: "flow" },
    nodes: { a: { label: "A" }, b: { label: "B" }, c: { label: "C" } },
    edges: [{ from: "a", to: "b" }, { from: "b", to: "c" }, { from: "c", to: "a" }]
  })
  const other = reversed(loop)

  it("is the same near for the same picture, and reads as a copy of the picture does, whose near is made for the call", () => {
    const before = draw(loop)
    expect(Flowchart.near(before)).toBe(Flowchart.near(before))
    expect(draw(other, before)).toEqual(draw(other, { ...before }))
    expect(moved(before, draw(other, before))).toBe(0)
  })

  it("reads as it does alone after another picture's", () => {
    const [before, own] = [draw(loop), draw(other)]
    expect(moved(before, own)).toBeGreaterThan(0)
    expect(moved(before, draw(other, before))).toBe(0)
    expect(draw(other, own)).toEqual(own)
    expect(moved(before, draw(other, before))).toBe(0)
  })
})
