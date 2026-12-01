/**
 * Goals in a drag: the grab on the pointer is a `Reach`, and its gap that reading's error; a context's other goals are
 * met beside it by the same least squares, each pixel weighed, and a step reads them off the state it drops. With no
 * pointer, `solve` weighs each state by the goals alone, as a moment of a score is solved.
 */
import { describe, expect, it } from "@effect/vitest"
import type { Mark } from "effect-diagram"
import { Drag, Goal } from "effect-diagram/drag"

type Box = Readonly<{ x: number; y: number }>
const START: Box = { x: 20, y: 20 }
const draw = (s: Box): Mark.Picture => ({ width: 200, height: 100, marks: [{ id: "box", role: "node", of: [], shape: { type: "box", x: s.x, y: s.y, width: 20, height: 20 } }] })
const MIDDLE = { x: 0.5, y: 0.5 }
const spec = Drag.vary(START, [["x"], ["y"]])

describe("goals in a drag", () => {
  it("reads its gap as Reach reads the grab on the pointer", () => {
    const context: Drag.Context<Box> = { draw, part: "box", anchor: MIDDLE, start: START }
    const pointer = { x: 90, y: 60 }
    const step = Drag.step(Drag.fixed({ x: 50, y: 40 }), context, {}, pointer)
    const reach = Goal.readOne({ _tag: "Reach", part: "box", at: pointer }, draw(step.drop))
    expect(step.gap).toBe(reach.error)
    expect(step.readings).toBeUndefined()
  })

  it("meets a context's goals beside the pointer, each pixel weighed", () => {
    // The pointer past the room's right edge: alone, the box follows it out; in view weighing ten times, it stops
    // within a few pixels of the edge, and the step reads the goal off the state it drops.
    const pointer = { x: 300, y: 50 }
    const alone = Drag.step(spec, { draw, part: "box", anchor: MIDDLE, start: START }, {}, pointer)
    expect(alone.drop.x).toBeCloseTo(290, 6)
    const goals: ReadonlyArray<Goal.Goal> = [{ _tag: "InView", parts: ["box"], weight: 10 }]
    const held = Drag.step(spec, { draw, part: "box", anchor: MIDDLE, start: START, goals }, {}, pointer)
    expect(held.drop.x + 20).toBeGreaterThan(195)
    expect(held.drop.x + 20).toBeLessThan(203)
    expect(held.drop.y).toBeCloseTo(40, 2)
    expect(held.gap).toBeCloseTo(Math.hypot(held.drop.x + 10 - 300, held.drop.y + 10 - 50), 9)
    expect(held.readings?.[0]?.goal).toBe(0)
    expect(held.readings?.[0]?.error).toBeLessThan(3)
  })

  // VERB-ISSUES #3: the studio's knob design:body.w holds "body" as a word, so a touch of his body on it read the knob
  // as his body too, through itself: 19 goals unmet on each of the film's shoves.
  it("never reads a touch's target as the part touching it, though the target's id holds the part's name as a word", () => {
    const at = (id: string, x: number, width: number): Mark.Mark => ({ id, role: "node", of: [], shape: { type: "box", x, y: 40, width, height: 20 } })
    const picture = (knob: string): Mark.Picture => ({ width: 200, height: 100, marks: [at("parcel.body.front", 20, 40), at(knob, 60, 16)] })
    const touch = (knob: string): Goal.Goal => ({ _tag: "Touch", part: "body", on: knob, toward: { x: 1, y: 0 } })
    const read = Goal.readOne(touch("design:body.w"), picture("design:body.w"))
    expect(read.error).toBeCloseTo(0, 9)
    // As it reads a knob that holds no part's name, but for its words, which name it.
    expect({ ...read, what: "" }).toEqual({ ...Goal.readOne(touch("knob"), picture("knob")), what: "" })
    expect(Goal.marksOf(picture("design:body.w"), "body").map((mark) => mark.id)).toEqual(["parcel.body.front", "design:body.w"])
  })

  it("solves a spec for its goals alone, with no pointer, and keeps what a closest chose", () => {
    const context: Drag.Context<Box> = { draw, part: "box", anchor: MIDDLE, start: START, goals: [{ _tag: "Reach", part: "box", at: { x: 150, y: 70 } }] }
    const varied = Drag.solve(spec, context)
    expect(varied.state.x).toBeCloseTo(140, 1)
    expect(varied.state.y).toBeCloseTo(60, 1)
    expect(varied.readings[0]?.met).toBe(true)
    expect(varied.branch).toBe("/vary")
    const chosen = Drag.solve(Drag.closest([{ x: 0, y: 0 }, { x: 130, y: 50 }]), context, {}, { path: "/keys/0" })
    expect(chosen.state).toEqual({ x: 130, y: 50 })
    expect(chosen.memory).toEqual({ "/keys/0": { last: 1, locked: -1 } })
    expect(chosen.miss).toBeCloseTo(Math.hypot(10, 10) - 1, 9)
  })
})
