/**
 * Springs (`effect-diagram/Spring`): closed form at any frame rate, overshoot only below critical damping, finite at any
 * damping, settled by the unit's own rest, and retargeted without a jump. The laws (`MorphLaws`) check the same over
 * drawn cases; these pin the cases a reader looks for first.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Spring from "effect-diagram/Spring"
import * as Array from "effect/Array"
import * as Number from "effect/Number"

const at = (damping: number, value = 0, target = 100) =>
  Spring.channel({ key: "x", unit: "px", config: { frequency: 2, damping }, value: [value], target: [target] })

/** The value every 16 ms for two seconds. */
const path = (damping: number): ReadonlyArray<number> =>
  Array.map(Array.range(1, 125), (k) => Spring.step(at(damping), 16 * k).value[0] ?? 0)

describe("Spring", () => {
  it("steps in closed form: two halves are the whole", () => {
    const whole = Spring.step(at(0.4), 300)
    const halves = Spring.step(Spring.step(at(0.4), 150), 150)
    expect(halves.value[0]).toBeCloseTo(whole.value[0] ?? NaN, 9)
    expect(halves.velocity[0]).toBeCloseTo(whole.velocity[0] ?? NaN, 9)
  })

  it("overshoots below critical damping only", () => {
    expect(Number.ReducerMax.combineAll(path(0.4))).toBeGreaterThan(100)
    expect(Number.ReducerMax.combineAll(path(1))).toBeLessThanOrEqual(100)
    expect(Number.ReducerMax.combineAll(path(1.0001))).toBeLessThanOrEqual(100)
    expect(Number.ReducerMax.combineAll(path(2))).toBeLessThanOrEqual(100)
  })

  it("stays finite at any damping, and settles by its unit's rest without snapping", () => {
    for (const damping of [0, 1e-9, 0.999999, 1, 1.000001, 1.5, 40, 1e200]) {
      const s = Spring.step(at(damping), 1000)
      expect(globalThis.Number.isFinite(s.value[0] ?? NaN)).toBe(true)
      expect(globalThis.Number.isFinite(s.velocity[0] ?? NaN)).toBe(true)
    }
    const late = Spring.step(at(1), 20_000)
    expect(Spring.isSettled(late)).toBe(true)
    expect(late.value[0]).not.toBe(Infinity)
    expect(Spring.snap(late)).toMatchObject({ value: [100], velocity: [0] })
    expect(Spring.isSettled(Spring.step(at(1), 100))).toBe(false)
  })

  it("keeps its value and velocity through a new target, and turns toward it", () => {
    const moving = Spring.step(at(1), 100)
    expect(moving.velocity[0]).toBeGreaterThan(0)
    const back = Spring.retarget(moving, [0])
    expect(back.value).toBe(moving.value)
    expect(back.velocity).toBe(moving.velocity)
    expect(Spring.step(back, 5).value[0]).toBeGreaterThan(moving.value[0] ?? NaN)
    expect(Spring.step(Spring.retarget({ ...moving, velocity: [0] }, [0]), 5).value[0]).toBeLessThan(
      moving.value[0] ?? NaN
    )
  })
})
