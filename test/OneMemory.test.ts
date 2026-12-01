/**
 * One memory: what Seek remembers after a moment is a drag's memory, slot for slot, so a drag that carries on from a
 * planned moment keeps its choices, as a closest keeps the winner a moment chose.
 */
import { describe, expect, it } from "@effect/vitest"
import type { Mark, Problem } from "effect-diagram"
import { Drag } from "effect-diagram/drag"
import { Seek } from "effect-diagram/score/seek"

type Slider = Readonly<{ value: number }>
const START: Slider = { value: 40 }
const draw = (s: Slider): Mark.Picture => ({ width: 300, height: 40, marks: [{ id: "thumb", role: "node", of: [], shape: { type: "box", x: 20 + s.value - 6, y: 14, width: 12, height: 12 } }] })
const put = (value: number): Problem.Edit => ({ op: "replace", path: "/value", value })
const data: Drag.Data = { _tag: "Closest", specs: [{ _tag: "Fixed", patch: [put(0)] }, { _tag: "Fixed", patch: [put(200)] }], stickiness: 20 }

describe("one memory", () => {
  it("is what a drag reads: a moment's winner kept by the drag after it", () => {
    const { memory } = Seek.solve(data, [{ _tag: "Reach", part: "thumb", at: { x: 220, y: 20 } }], { start: START, draw, room: { width: 300, height: 40 } }, START)
    expect(memory).toEqual({ "": { last: 1, locked: -1 } })
    const context: Drag.Context<Slider> = { draw, part: "thumb", anchor: { x: 0.5, y: 0.5 }, start: START }
    const { spec } = Drag.fromData(data, START)
    // 95 px from the first state and 105 from the second: fresh, the drag takes the first; carrying on from the
    // moment, the second keeps it, 20 px sticky.
    const pointer = { x: 115, y: 20 }
    expect(Drag.step(spec, context, {}, pointer).drop.value).toBe(0)
    expect(Drag.step(spec, context, memory, pointer).drop.value).toBe(200)
  })

  it("carries a planned key on into a drag through the key's path, no slot moved by hand", () => {
    const act: Seek.Act = { id: "slide", mark: 0, keys: [{ at: 0, spec: data, goals: [{ _tag: "Reach", part: "thumb", at: { x: 220, y: 20 } }] }] }
    const plan = Seek.resolve([act], { start: START, draw, room: { width: 300, height: 40 } })
    expect(Object.keys(plan.memory)).toEqual(["/0/keys/0"])
    const context: Drag.Context<Slider> = { draw, part: "thumb", anchor: { x: 0.5, y: 0.5 }, start: START }
    const { spec } = Drag.fromData(data, START)
    const pointer = { x: 115, y: 20 }
    // At the spec's own root the key's slot isn't read, so the drag starts fresh; at the key's path it carries on.
    expect(Drag.step(spec, context, plan.memory, pointer).drop.value).toBe(0)
    const carried = Drag.step(spec, context, plan.memory, pointer, { path: "/0/keys/0" })
    expect(carried.drop.value).toBe(200)
    expect(carried.memory["/0/keys/0"]).toEqual({ last: 1, locked: -1 })
    expect(Drag.trace(spec, context, plan.memory, pointer, { path: "/0/keys/0" }).step.drop.value).toBe(200)
  })
})
