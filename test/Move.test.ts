import { describe, expect, it } from "@effect/vitest"
import { Mark } from "effect-diagram"
import { Score } from "effect-diagram/score"
import { Flowchart } from "effect-diagram/types"

// Motion while the state holds still (REWRITE.md at f57f40e5a, "From the character engine", idea 4): a `move`
// channel beside `enter` and `leave`, which a rule sets on a part, as a pulse, a sway or a boil, and a score's frame
// draws as a function of time, while nothing in the model changes.

const FLOW: Flowchart.Model = {
  title: "Paying for postage",
  layout: { type: "flow", direction: "right" },
  nodes: [{ id: "maya", label: "Maya" }, { id: "usps", label: "Postal Service" }],
  edges: [{ from: "maya", to: "usps" }]
}

const LOOKS: Readonly<Record<string, Score.Look>> = {
  alive: {
    rules: [
      { select: { node: "usps" }, set: { move: "pulse" } },
      { select: { node: "maya" }, set: { move: "sway" } },
      { select: { edge: "edges.0" }, set: { move: "boil" } }
    ]
  }
}

const still = Score.resolve(Flowchart, Score.make("flowchart", FLOW, [], { looks: LOOKS, look: "alive", duration: 4000 }))

const markAt = (timeline: Score.Timeline, ms: number, id: string): Mark.Mark | undefined => Score.frame(timeline, ms).picture.marks.find((mark) => mark.id === id)

const rest = (id: string): Mark.Mark | undefined => still.first.picture.marks.find((mark) => mark.id === id)

const boxOf = (mark: Mark.Mark | undefined): Mark.Box => (mark === undefined ? { x: NaN, y: NaN, width: NaN, height: NaN } : Mark.bounds(mark))

/** The points a path is drawn through, in order. */
const points = (mark: Mark.Mark | undefined): ReadonlyArray<number> =>
  mark?.shape.type === "path" ? mark.shape.segments.flatMap((segment) => segment.slice(1).filter((value): value is number => typeof value === "number")) : []

describe("a part that moves while the model holds still", () => {
  it("is each mark of a part a look's rules move, by how, and no warning", () => {
    expect(still.problems).toEqual([])
    // A part's label and an edge's arrow are its marks too.
    expect(still.first.moves).toEqual({
      "node:usps": "pulse",
      "node:usps:label": "pulse",
      "node:maya": "sway",
      "node:maya:label": "sway",
      "edge:maya>usps": "boil",
      "edge:maya>usps:arrow:0": "boil"
    })
    expect(Score.resolve(Flowchart, Score.make("flowchart", FLOW, [], { looks: LOOKS })).first.moves).toEqual({})
  })

  it("pulses about its middle, a twentieth bigger or smaller at the most, at rest every 600 ms", () => {
    const was = boxOf(rest("node:usps"))
    for (let ms = 0; ms <= 2400; ms += 50) {
      const box = boxOf(markAt(still, ms, "node:usps"))
      expect(box.width / was.width).toBeGreaterThanOrEqual(0.95 - 1e-9)
      expect(box.width / was.width).toBeLessThanOrEqual(1.05 + 1e-9)
      expect(box.x + box.width / 2).toBeCloseTo(was.x + was.width / 2, 6)
    }
    expect(boxOf(markAt(still, 300, "node:usps")).width / was.width).toBeCloseTo(1.05, 6)
    for (const ms of [0, 600, 1200]) expect(markAt(still, ms, "node:usps")).toEqual(rest("node:usps"))
  })

  it("sways side to side, 3 px each way at the most, over 1.6 s", () => {
    const was = boxOf(rest("node:maya"))
    for (let ms = 0; ms <= 3200; ms += 50) {
      const box = boxOf(markAt(still, ms, "node:maya"))
      expect(Math.abs(box.x - was.x)).toBeLessThanOrEqual(3 + 1e-9)
      expect([box.y, box.width, box.height]).toEqual([was.y, was.width, was.height])
    }
    expect(boxOf(markAt(still, 400, "node:maya")).x - was.x).toBeCloseTo(3, 6)
    expect(boxOf(markAt(still, 1200, "node:maya")).x - was.x).toBeCloseTo(-3, 6)
  })

  it("boils a line, each point set off by 0.8 px at the most, drawn anew eight times a second", () => {
    const was = points(rest("edge:maya>usps"))
    expect(was.length).toBeGreaterThan(0)
    const at = (ms: number) => points(markAt(still, ms, "edge:maya>usps"))
    for (const ms of [0, 130, 260, 1000]) {
      expect(at(ms)).toHaveLength(was.length)
      at(ms).forEach((value, index) => expect(Math.abs(value - (was[index] ?? NaN))).toBeLessThanOrEqual(0.8 + 1e-9))
    }
    // Held for an eighth of a second, then drawn anew.
    expect(at(10)).toEqual(at(120))
    expect(at(130)).not.toEqual(at(120))
  })

  it("fades its move in over the Restyle that brings it", () => {
    const timeline = Score.resolve(Flowchart, Score.make("flowchart", FLOW, [{ _tag: "Restyle", id: "alive", at: { ms: 0 }, duration: 1000, look: "alive" }], { looks: LOOKS, duration: 4000 }))
    expect(timeline.problems).toEqual([])
    const was = boxOf(timeline.first.picture.marks.find((mark) => mark.id === "node:maya"))
    const swayed = (ms: number) => boxOf(markAt(timeline, ms, "node:maya")).x - was.x
    // A quarter of the way through the sway, its peak: part of it a quarter into the Restyle, all of it once done.
    expect(swayed(400)).toBeGreaterThan(0)
    expect(swayed(400)).toBeLessThan(3)
    expect(swayed(2000)).toBeCloseTo(3, 6)
  })

  it("shows a frame a step at rest where a part moves, and the camera's view holds still", () => {
    expect(Score.times(still, 10)).toHaveLength(41)
    expect(Score.times(Score.resolve(Flowchart, Score.make("flowchart", FLOW, [], { duration: 4000 })), 10)).toEqual([0, 4000])
    // Aimed at the Postal Service as it pulses, at its biggest at 1.5 s and at rest at 1.8 s, the view is the same.
    const aimed = Score.resolve(Flowchart, Score.make("flowchart", FLOW, [{ _tag: "Camera", id: "close", at: { ms: 0 }, duration: 500, on: { node: "usps" } }], { looks: LOOKS, look: "alive", duration: 4000 }))
    expect(aimed.problems).toEqual([])
    expect(boxOf(markAt(aimed, 1500, "node:usps")).width).toBeGreaterThan(boxOf(markAt(aimed, 1800, "node:usps")).width)
    expect(Score.frame(aimed, 1500).view).toEqual(Score.frame(aimed, 1800).view)
  })
})
