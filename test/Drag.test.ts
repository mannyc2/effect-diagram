import { describe, expect, it } from "@effect/vitest"
import { type Mark, Motion } from "effect-diagram"
import { Drag } from "effect-diagram/drag"
import * as Switch from "../examples/drag/switch.ts"

const knobX = (picture: Mark.Picture): number => {
  const knob = picture.marks.find((mark) => mark.id === "knob")
  return knob?.shape.type === "ellipse" ? knob.shape.cx : NaN
}

const contextOf = <S>(draw: (state: S) => Mark.Picture, start: S, part: string, anchor = { x: 0.5, y: 0.5 }): Drag.Context<S> => ({ draw, start, part, anchor })

describe("Drag", () => {
  it("blends a switch between its two states and drops the nearer", () => {
    const context = contextOf(Switch.draw, Switch.example.initial, "knob")
    const spec = Switch.example.drag(Switch.example.initial, "knob")!
    const held = Drag.press(spec, context)
    expect(Drag.targets(held.memory).map((target) => target.point)).toEqual([{ x: 80, y: 80 }, { x: 140, y: 80 }])
    const a = Drag.step(spec, context, held.memory, { x: 95, y: 80 })
    expect(knobX(a.preview())).toBeCloseTo(95)
    expect(a.drop.status).toBe("off")
    expect(a.gap).toBe(0)
    const b = Drag.step(spec, context, a.memory, { x: 130, y: 100 })
    expect(knobX(b.preview())).toBeCloseTo(130)
    expect(b.drop.status).toBe("on")
    expect(b.gap).toBeCloseTo(20)
    const c = Drag.step(spec, context, b.memory, { x: 300, y: 80 })
    expect(knobX(c.preview())).toBe(140)
  })

  it("follows the closest of several states, held by its stickiness", () => {
    const draw = (state: { at: number }): Mark.Picture => ({
      title: "",
      width: 300,
      height: 40,
      marks: [{ id: "dot", role: "dot", of: [], shape: { type: "ellipse", cx: state.at, cy: 20, rx: 8, ry: 8 }, press: true }]
    })
    const states = [{ at: 0 }, { at: 100 }, { at: 200 }]
    const context = contextOf(draw, states[0]!, "dot")
    const spec = Drag.closest(states, { stickiness: 20 })
    const first = Drag.step(spec, context, Drag.start(spec, context), { x: 40, y: 20 })
    expect(first.drop).toBe(states[0])
    // 60 from the middle state and 60 from the first, which is still the last winner: stickiness keeps it.
    const second = Drag.step(spec, context, first.memory, { x: 60, y: 20 })
    expect(second.drop).toBe(states[0])
    const third = Drag.step(spec, context, second.memory, { x: 75, y: 20 })
    expect(third.drop).toBe(states[1])
  })

  it("varies a number inside its constraint, and hands over to another spec when far", () => {
    type Slider = { value: number }
    const draw = (state: Slider): Mark.Picture => ({
      title: "",
      width: 320,
      height: 120,
      marks: [{ id: "thumb", role: "thumb", of: ["value"], shape: { type: "ellipse", cx: 30 + state.value, cy: 60, rx: 12, ry: 12 }, press: true }]
    })
    const start = { value: 100 }
    const context = contextOf(draw, start, "thumb")
    const slide = Drag.vary(start, [["value"]], { constraint: (state) => Drag.inOrder([0, state.value, 240]) })
    const moved = Drag.step(slide, context, {}, { x: 180, y: 70 })
    expect(moved.drop.value).toBeCloseTo(150, 4)
    expect(moved.gap).toBeCloseTo(10, 4)
    const past = Drag.step(slide, context, moved.memory, { x: 400, y: 60 })
    expect(past.drop.value).toBeCloseTo(240, 4)
    const reset = { value: 0 }
    const far = Drag.whenFar(reset, { gap: 40 })(slide)
    expect(Drag.step(far, context, {}, { x: 150, y: 80 }).drop.value).toBeCloseTo(120, 3)
    expect(Drag.step(far, context, {}, { x: 150, y: 200 }).drop).toBe(reset)
  })

  it("drops onto a target only while the pointer is inside it", () => {
    type Bin = { inBin: boolean }
    const draw = (state: Bin): Mark.Picture => ({
      title: "",
      width: 300,
      height: 100,
      marks: [
        { id: "bin", role: "bin", of: [], shape: { type: "box", x: 200, y: 20, width: 60, height: 60 } },
        ...(state.inBin ? [] : [{ id: "card", role: "card", of: [], shape: { type: "box" as const, x: 20, y: 30, width: 40, height: 40 }, press: true }])
      ]
    })
    const start = { inBin: false }
    const gone = { inBin: true }
    const context = contextOf(draw, start, "card")
    const spec = Drag.dropTarget("bin", gone)
    expect(Drag.step(spec, context, {}, { x: 230, y: 50 }).drop).toBe(gone)
    // Outside the bin nothing is reached, so the state as it stands is kept.
    expect(Drag.step(spec, context, {}, { x: 100, y: 50 }).drop).toBe(start)
  })

  it("floats the held mark at the pointer over the state it would drop, with a ghost where it lands", () => {
    const draw = (state: { at: number }): Mark.Picture => ({
      title: "",
      width: 300,
      height: 40,
      marks: [{ id: "dot", role: "dot", of: [], shape: { type: "box", x: state.at, y: 10, width: 20, height: 20 }, press: true }]
    })
    const states = [{ at: 0 }, { at: 100 }]
    const context = contextOf(draw, states[0]!, "dot")
    const spec = Drag.closest(states).pipe(Drag.floating({ ghost: true }))
    const shown = Drag.step(spec, context, {}, { x: 90, y: 50 }).preview()
    const dot = shown.marks.find((mark) => mark.id === "dot")
    const ghost = shown.marks.find((mark) => mark.id === "ghost:dot")
    expect(dot?.shape).toMatchObject({ x: 80, y: 40 })
    expect(ghost?.shape).toMatchObject({ x: 100, y: 10 })
    expect(ghost?.opacity).toBe(0.5)
  })

  it("never drops a state that fails the check", () => {
    const draw = (state: { at: number }): Mark.Picture => ({
      title: "",
      width: 300,
      height: 40,
      marks: [{ id: "dot", role: "dot", of: [], shape: { type: "box", x: state.at, y: 10, width: 20, height: 20 }, press: true }]
    })
    const states = [{ at: 0 }, { at: 100 }, { at: 200 }]
    const context: Drag.Context<{ at: number }> = { ...contextOf(draw, states[0]!, "dot"), check: (state) => state.at !== 100 }
    const spec = Drag.closest(states)
    expect(Drag.step(spec, context, {}, { x: 110, y: 20 }).drop).not.toBe(states[1])
  })

  it("chains: each state reached is where the next step starts", () => {
    type Line = { at: number }
    const draw = (state: Line): Mark.Picture => ({
      title: "",
      width: 300,
      height: 40,
      marks: [{ id: "dot", role: "dot", of: [], shape: { type: "box", x: state.at, y: 10, width: 20, height: 20 }, press: true }]
    })
    // From any state, only the next one along: a chain walks to the far end.
    const next = (state: Line) => Drag.closest([state, { at: state.at + 50 }]).pipe(Drag.chaining())
    const context: Drag.Context<Line> = { ...contextOf(draw, { at: 0 }, "dot"), drag: (state) => next(state) }
    let held = Drag.press(next({ at: 0 }), context)
    const steps: Array<number> = []
    for (const x of [30, 60, 90, 120, 160]) {
      const moved = Drag.move(held, { x: x + 10, y: 20 })
      held = moved.held
      steps.push(moved.step.drop.at)
    }
    expect(steps[steps.length - 1]).toBeGreaterThanOrEqual(150)
  })

  it("walks a closest's targets from the keyboard, and nudges a vary", () => {
    const memory: Drag.Memory = { "/0": { x: 0, y: 0 }, "/1": { x: 100, y: 0 }, "/2": { x: 100, y: 100 } }
    expect(Drag.nudge(memory, { x: 0, y: 0 }, "right")).toEqual({ x: 100, y: 0 })
    expect(Drag.nudge(memory, { x: 100, y: 0 }, "down")).toEqual({ x: 100, y: 100 })
    expect(Drag.nudge({}, { x: 10, y: 10 }, "left")).toEqual({ x: 2, y: 10 })
    expect(Drag.nudge({}, { x: 10, y: 10 }, "up", true)).toEqual({ x: 10, y: -30 })
  })
})

describe("Motion", () => {
  it("moves from one picture to the next, eased, and ends on the new one", () => {
    const from = Switch.draw({ status: "off" })
    const to = Switch.draw({ status: "on" })
    const motion = Motion.plan(from, to, Drag.TRANSITION)
    expect(knobX(Motion.frame(motion, 0))).toBe(80)
    expect(knobX(Motion.frame(motion, 0.5))).toBeCloseTo(80 + 60 * Motion.ease("cubic-out", 0.5))
    expect(Motion.frame(motion, 1)).toBe(to)
    expect(Motion.ease("elastic-out", 1)).toBe(1)
  })
})
