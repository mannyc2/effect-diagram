/**
 * Springs (`Spring`): a step under each kind of damping against its closed form, when a channel has settled, and a new
 * target on the way.
 */
import * as Spring from "@effect-diagram/morph/Spring"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Equal from "effect/Equal"
import { pipe } from "effect/Function"
import * as Hash from "effect/Hash"
import * as Number from "effect/Number"
import { slopeAt0 } from "./fixtures.ts"

const makeChannel = (
  overrides?: Partial<Parameters<typeof Spring.channel>[0]>
): Spring.Channel =>
  Spring.channel({
    key: "pos",
    unit: "px",
    config: { frequency: 2, damping: 1 },
    value: [0],
    target: [100],
    ...overrides
  })

describe("Spring: rest thresholds, Equal, Hash, and channel construction", () => {
  it("exposes exact per-unit rest thresholds", () => {
    expect(Spring.rest).toEqual({
      px: { value: 0.05, velocity: 5 },
      rad: { value: 1e-3, velocity: 1e-2 },
      opacity: { value: 1 / 512, velocity: 1e-2 },
      scale: { value: 1e-4, velocity: 1e-3 },
      oklab: { value: 1e-3, velocity: 1e-2 }
    })
  })

  it("implements structural Equal and Hash on rest thresholds checking both fields", () => {
    expect(Equal.equals(Spring.rest.rad, Spring.rest.oklab)).toBe(true)
    expect(Hash.hash(Spring.rest.rad)).toBe(Hash.hash(Spring.rest.oklab))
    expect(Equal.equals(Spring.rest.px, Spring.rest.rad)).toBe(false)
    // These two have one velocity and differ in the value alone.
    expect(Equal.equals(Spring.rest.opacity, Spring.rest.rad)).toBe(false)
    expect(Equal.equals(Spring.rest.px, { value: 0.05, velocity: 999 })).toBe(false)
    expect(Equal.equals(Spring.rest.px, { value: 999, velocity: 5 })).toBe(false)
    expect(Equal.equals(Spring.rest.px, { value: 0.05 })).toBe(false)
    expect(Equal.equals(Spring.rest.px, null)).toBe(false)
  })

  it("defaults velocity to zero and normalizes physics configs on channel()", () => {
    const ch = Spring.channel({
      key: "size",
      unit: "scale",
      config: { stiffness: 100, damping: 10, mass: 1 },
      value: [1, 2],
      target: [3, 4]
    })
    expect(ch.velocity).toEqual([0, 0])
    expect(ch.config.frequency).toBeCloseTo(10 / (2 * Math.PI), 12)
    expect(ch.config.damping).toBeCloseTo(0.5, 12)
  })
})

describe("Spring: closed-form stepping across all five damping regimes", () => {
  it("steps in closed form so two half-steps equal one full step", () => {
    const ch = makeChannel({ config: { frequency: 2, damping: 0.4 } })
    const whole = Spring.step(ch, 300)
    const halves = Spring.step(Spring.step(ch, 150), 150)
    expect(halves.value[0]).toBeCloseTo(whole.value[0] ?? globalThis.Number.NaN, 9)
    expect(halves.velocity[0]).toBeCloseTo(whole.velocity[0] ?? globalThis.Number.NaN, 9)
  })

  it("overshoots only below critical damping", () => {
    const peak = (damping: number) =>
      Number.ReducerMax.combineAll(
        Array.map(Array.range(1, 125), (k) =>
          Spring.step(makeChannel({ config: { frequency: 2, damping } }), 16 * k).value[0] ?? 0)
      )
    expect(peak(0.4)).toBeGreaterThan(100)
    expect(peak(1)).toBeLessThanOrEqual(100)
    expect(peak(1.0001)).toBeLessThanOrEqual(100)
    expect(peak(2)).toBeLessThanOrEqual(100)
  })

  it("regime 1 (w <= 0): moves at constant velocity with zero restoring force", () => {
    const ch = makeChannel({ config: { frequency: 0, damping: 0.5 }, value: [10], velocity: [20], target: [100] })
    const after = Spring.step(ch, 500)
    expect(after.value).toEqual([20])
    expect(after.velocity).toEqual([20])

    const zeroStiff = makeChannel({
      config: { stiffness: 0, damping: 12 },
      value: [10],
      velocity: [-40],
      target: [100]
    })
    expect(Spring.step(zeroStiff, 250).value).toEqual([0])
    expect(Spring.step(zeroStiff, 250).velocity).toEqual([-40])
  })

  it("regime 2 (underdamped 0 <= z < 1): matches exact harmonic oscillator and overshoots target", () => {
    const f = 1.5
    const z = 0.25
    const w = 2 * Math.PI * f
    const wd = w * Math.sqrt(1 - z * z)
    const x0 = -100
    const v0 = 50
    const t = 0.35
    const ch = makeChannel({ config: { frequency: f, damping: z }, value: [0], velocity: [v0], target: [100] })
    const stepped = Spring.step(ch, t * 1000)

    const e = Math.exp(-z * w * t)
    const b = (v0 + z * w * x0) / wd
    const wantX = 100 + e * (x0 * Math.cos(wd * t) + b * Math.sin(wd * t))
    const wantV = e * ((b * wd - z * w * x0) * Math.cos(wd * t) - (x0 * wd + z * w * b) * Math.sin(wd * t))
    expect(stepped.value[0]).toBeCloseTo(wantX, 10)
    expect(stepped.velocity[0]).toBeCloseTo(wantV, 10)
    expect(stepped.value[0]).toBeGreaterThan(100)
  })

  it("regime 3 (critically damped z === 1): matches exact analytic solution without overshoot", () => {
    const f = 2
    const w = 2 * Math.PI * f
    const x0 = -100
    const v0 = 0
    const t = 0.2
    const ch = makeChannel({ config: { frequency: f, damping: 1 }, value: [0], velocity: [v0], target: [100] })
    const stepped = Spring.step(ch, t * 1000)

    const e = Math.exp(-w * t)
    const wantX = 100 + (x0 + (v0 + w * x0) * t) * e
    const wantV = (v0 - w * (v0 + w * x0) * t) * e
    expect(stepped.value[0]).toBeCloseTo(wantX, 10)
    expect(stepped.velocity[0]).toBeCloseTo(wantV, 10)
    expect(stepped.value[0]).toBeLessThan(100)
  })

  it("pulls however slow the spring is", () => {
    const w = 2 * Math.PI * 0.1
    const slow = makeChannel({ config: { frequency: 0.1, damping: 1 }, value: [0], target: [100] })
    expect(Spring.step(slow, 1000).value[0]).toBeCloseTo(100 - 100 * (1 + w) * Math.exp(-w), 10)
  })

  it("regime 4 (near-critical 1 < z < 1.5): matches exact hyperbolic form and is continuous at z -> 1+", () => {
    const f = 2
    const w = 2 * Math.PI * f
    const z = 1.15
    const g = w * Math.sqrt(z * z - 1)
    const x0 = -80
    const v0 = 30
    const ch = makeChannel({ config: { frequency: f, damping: z }, value: [20], velocity: [v0], target: [100] })

    for (const t of [0.05, 0.4]) {
      const stepped = Spring.step(ch, t * 1000)
      const e = Math.exp(-z * w * t)
      const b = v0 + z * w * x0
      const wantX = 100 + e * (x0 * Math.cosh(g * t) + (b * Math.sinh(g * t)) / g)
      const wantV = e * (v0 * Math.cosh(g * t) + ((g * g * x0 - z * w * b) * Math.sinh(g * t)) / g)
      expect(stepped.value[0]).toBeCloseTo(wantX, 9)
      expect(stepped.velocity[0]).toBeCloseTo(wantV, 8)
    }

    const almostCrit = makeChannel({ config: { frequency: f, damping: 1 + 1e-12 }, value: [0], target: [100] })
    const exactCrit = makeChannel({ config: { frequency: f, damping: 1 }, value: [0], target: [100] })
    expect(Spring.step(almostCrit, 100).value[0]).toBeCloseTo(Spring.step(exactCrit, 100).value[0] ?? 0, 8)
  })

  it("regime 5 (overdamped z >= 1.5): matches exact two-exponential solution", () => {
    const f = 1
    const w = 2 * Math.PI * f
    const z = 2.5
    const x0 = -100
    const v0 = 20
    const t = 0.5
    const ch = makeChannel({ config: { frequency: f, damping: z }, value: [0], velocity: [v0], target: [100] })
    const stepped = Spring.step(ch, t * 1000)

    const r2 = -w * (z + Math.sqrt(z * z - 1))
    const r1 = (w * w) / r2
    const c1 = (v0 - r2 * x0) / (r1 - r2)
    const c2 = x0 - c1
    expect(stepped.value[0]).toBeCloseTo(100 + c1 * Math.exp(r1 * t) + c2 * Math.exp(r2 * t), 10)
    expect(stepped.velocity[0]).toBeCloseTo(r1 * c1 * Math.exp(r1 * t) + r2 * c2 * Math.exp(r2 * t), 10)
  })

  it("stays finite across extreme damping values up to 1e308 without overflowing", () => {
    for (const damping of [0, 1e-9, 0.999999, 1, 1.000001, 1.5, 40, 1e160, 1e200, 1e308]) {
      const s = Spring.step(makeChannel({ config: { frequency: 2, damping }, value: [10], velocity: [50] }), 100)
      expect(globalThis.Number.isFinite(s.value[0] ?? globalThis.Number.NaN)).toBe(true)
      expect(globalThis.Number.isFinite(s.velocity[0] ?? globalThis.Number.NaN)).toBe(true)
    }
    const huge = Spring.step(
      makeChannel({ config: { frequency: 2, damping: 1e308 }, value: [10], velocity: [50] }),
      100
    )
    expect(huge.value[0]).toBeCloseTo(10, 4)
    expect(Math.abs(huge.velocity[0] ?? 1)).toBeLessThan(1e-6)
  })

  it("guards negative/NaN dtMs, non-finite coordinates, and missing velocity or target entries", () => {
    const ch = makeChannel({ value: [10, 20], velocity: [5, -5], target: [100, 200] })
    expect(Spring.step(ch, -50).value).toEqual([10, 20])
    expect(Spring.step(ch, globalThis.Number.NaN).value).toEqual([10, 20])

    const badVal = makeChannel({
      value: [globalThis.Number.NaN, globalThis.Number.POSITIVE_INFINITY],
      target: [42, globalThis.Number.NaN]
    })
    const fixed = Spring.step(badVal, 16)
    expect(fixed.value).toEqual([42, 0])
    expect(fixed.velocity).toEqual([0, 0])

    // Shorter velocity & target arrays default missing slots to 0 (not -1)
    const ragged: Spring.Channel = { ...makeChannel({ value: [0, 0], target: [100] }), velocity: [] }
    const stepped = Spring.step(ragged, 200)
    expect(stepped.value[1]).toBeCloseTo(0, 12)
    expect(stepped.velocity[1]).toBeCloseTo(0, 12)
  })
})

describe("Spring: retarget, isSettled, snap, and dual APIs", () => {
  it("preserves value and velocity references and C1 path slope on retarget()", () => {
    const moving = Spring.step(
      makeChannel({ config: { frequency: 2, damping: 0.7 }, value: [0, 50], target: [200, 0] }),
      120
    )
    expect(moving.velocity[0]).toBeGreaterThan(0)
    const turned = Spring.retarget(moving, [-50, 120])
    expect(turned.value).toBe(moving.value)
    expect(turned.velocity).toBe(moving.velocity)
    expect(turned.target).toEqual([-50, 120])
    expect(Spring.step(turned, 5).value[0]).toBeGreaterThan(moving.value[0] ?? globalThis.Number.NaN)
    expect(Spring.step(Spring.retarget({ ...moving, velocity: [0, 0] }, [-50, 120]), 5).value[0]).toBeLessThan(
      moving.value[0] ?? globalThis.Number.NaN
    )
    const slope0 = slopeAt0((dt) => Spring.step(turned, dt).value[0] ?? 0, 0.01) * 1000
    expect(slope0).toBeCloseTo(moving.velocity[0] ?? 0, 2)
  })

  it("evaluates isSettled() at exact <= boundaries on every dimension and supports custom rest", () => {
    const r = Spring.rest.px
    expect(Spring.isSettled(Spring.step(makeChannel(), 20_000))).toBe(true)
    expect(Spring.isSettled(Spring.step(makeChannel(), 100))).toBe(false)

    const exact = makeChannel({
      value: [100 - r.value, 50 + r.value],
      velocity: [r.velocity, -r.velocity],
      target: [100, 50]
    })
    expect(Spring.isSettled(exact)).toBe(true)
    expect(Spring.isSettled(makeChannel({ value: [100, 50 + r.value + 1e-6], velocity: [0, 0], target: [100, 50] })))
      .toBe(false)
    expect(Spring.isSettled(makeChannel({ value: [100, 50], velocity: [0, r.velocity + 1e-6], target: [100, 50] })))
      .toBe(false)
    expect(Spring.isSettled(makeChannel({ value: [0, 1], velocity: [0, 0], target: [0] }))).toBe(false)
    expect(Spring.isSettled(makeChannel({ value: [globalThis.Number.NaN], velocity: [0], target: [100] }))).toBe(false)

    const tight = makeChannel({ unit: "px", value: [99.99], velocity: [0.5], target: [100] })
    expect(Spring.isSettled(tight)).toBe(true)
    expect(Spring.isSettled(tight, Spring.rest.scale)).toBe(false)
  })

  it("lands on target with zero velocity in snap() and matches data-first and piped dual calls", () => {
    const ch = makeChannel({ value: [99.98, 10.01], velocity: [1.2, -0.8], target: [100, 10] })
    expect(Spring.snap(ch)).toMatchObject({ value: [100, 10], velocity: [0, 0] })
    expect(pipe(ch, Spring.step(50))).toStrictEqual(Spring.step(ch, 50))
    expect(pipe(ch, Spring.retarget([0, 0]))).toStrictEqual(Spring.retarget(ch, [0, 0]))
    expect(pipe(ch, Spring.isSettled())).toBe(Spring.isSettled(ch))
    expect(pipe(ch, Spring.isSettled(Spring.rest.rad))).toBe(Spring.isSettled(ch, Spring.rest.rad))
  })
})
