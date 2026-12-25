/**
 * Curves (`Curve`): the named ones, Beziers, steps and springs against closed forms written here, and what a curve gives
 * past its ends.
 */
import * as Curve from "@effect-diagram/morph/Curve"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Inspectable from "effect/Inspectable"
import * as Schema from "effect/Schema"
import { slopeAt0 } from "./fixtures.ts"

const decodeSpec = Schema.decodeUnknownEffect(Curve.SpecSchema)
const encodeSpec = Schema.encodeEffect(Curve.SpecSchema)

/** Independent parametric evaluation of a 1D cubic Bezier with endpoints 0 and 1. */
const cubic1D = (p1: number, p2: number, s: number): number =>
  3 * p1 * s * (1 - s) ** 2 + 3 * p2 * s * s * (1 - s) + s ** 3

/** Independent closed-form damped spring offset from 0 starting at x0 = -1, v0 = 0. */
const springOffset = (z: number, w: number, t: number): number => {
  if (z < 1) {
    const wd = w * Math.sqrt(1 - z * z)
    return Math.exp(-z * w * t) * (-Math.cos(wd * t) - ((z * w) / wd) * Math.sin(wd * t))
  }
  return (-1 - w * t) * Math.exp(-w * t)
}

/** Independent smoothstep-corrected spring curve matching Curve.spring over span = 1. */
const sprungOracle = (z: number, w: number, x: number): number => {
  const rest = springOffset(z, w, 1)
  return 1 + springOffset(z, w, x) - rest * x * x * (3 - 2 * x)
}

describe("Curve: brand, traits, and SpecSchema", () => {
  it("identifies curves via isCurve and rejects non-curves", () => {
    expect(Curve.isCurve(Curve.linear)).toBe(true)
    expect(Curve.isCurve(Curve.custom((x) => x))).toBe(true)
    expect(Curve.isCurve(null)).toBe(false)
    expect(Curve.isCurve(undefined)).toBe(false)
    expect(Curve.isCurve("linear")).toBe(false)
    expect(Curve.isCurve({ [Curve.TypeId]: "wrong" })).toBe(false)
  })

  it("supports Pipeable and Inspectable protocols", () => {
    expect(Curve.easeIn.pipe((c) => c.sample(0.3))).toBeCloseTo(Curve.easeIn.sample(0.3), 12)
    expect(Curve.linear.toJSON()).toEqual({ _id: "Curve", spec: "linear" })
    expect(Curve.linear.toString()).toContain("linear")
    expect(Curve.linear[Inspectable.NodeInspectSymbol]()).toEqual({ _id: "Curve", spec: "linear" })
  })

  it.effect("round-trips every CurveSpec variant through SpecSchema", () =>
    Effect.gen(function*() {
      const specs: ReadonlyArray<Curve.CurveSpec> = [
        "linear",
        "ease",
        "ease-in",
        "ease-out",
        "ease-in-out",
        "overshoot",
        "anticipate",
        "spring",
        "snappy",
        "bouncy",
        "gentle",
        { _tag: "Bezier", points: [0.25, 0.1, 0.25, 1] },
        { _tag: "Steps", count: 4, jump: "both" },
        { _tag: "Spring", frequency: 3, damping: 0.7, velocity: 1.5 },
        { _tag: "SpringPhysics", stiffness: 200, damping: 20, mass: 2, velocity: -0.5 }
      ]
      for (const spec of specs) {
        const roundTripped = yield* decodeSpec(yield* encodeSpec(spec))
        expect(roundTripped).toEqual(spec)
      }
    }))
})

describe("Curve: named curves and cubic Beziers", () => {
  it("matches exact parametric Bezier coordinates across all named presets", () => {
    const named: ReadonlyArray<readonly [Curve.Curve, readonly [number, number, number, number]]> = [
      [Curve.ease, [0.25, 0.1, 0.25, 1]],
      [Curve.easeIn, [0.42, 0, 1, 1]],
      [Curve.easeOut, [0, 0, 0.58, 1]],
      [Curve.easeInOut, [0.42, 0, 0.58, 1]],
      [Curve.fromSpec("overshoot"), [0.34, 1.56, 0.64, 1]],
      [Curve.fromSpec("anticipate"), [0.6, -0.5, 0.25, 1]]
    ]
    for (const [curve, [x1, y1, x2, y2]] of named) {
      expect(curve.sample(0)).toBe(0)
      expect(curve.sample(1)).toBe(1)
      for (const s of [0.1, 0.25, 0.5, 0.75, 0.9]) {
        expect(curve.sample(cubic1D(x1, x2, s))).toBeCloseTo(cubic1D(y1, y2, s), 11)
      }
    }
    expect(Curve.fromSpec("overshoot").sample(0.6)).toBeGreaterThan(1)
    expect(Curve.fromSpec("anticipate").sample(0.25)).toBeLessThan(0)
  })

  it("solves Bezier x(s) = t to under 1e-14 across steep, flat, and triple-root handles", () => {
    // With y1 = 1/3, y2 = 2/3, y(s) = s identically, so curve.sample(x) returns the solved parameter s directly
    const ends = [0, 1e-9, 0.001, 0.25, 0.42, 0.5, 0.58, 0.999, 1]
    for (const [x1, x2] of Array.cartesian(ends, ends)) {
      const solved = Curve.bezier(x1, 1 / 3, x2, 2 / 3)
      const off = Array.map(Array.range(0, 200), (i) => Math.abs(cubic1D(x1, x2, solved.sample(i / 200)) - i / 200))
      expect(Array.filter(off, (d) => !(d < 1e-14)), `cubic-bezier(${x1}, _, ${x2}, _)`).toEqual([])
    }
    // Control points (1, 0, 0, 1) have a triple root 4(s - 1/2)^3 = 0 at s = 1/2
    expect(Curve.bezier(1, 0, 0, 1).sample(0.5)).toBe(0.5)
  })

  it("clamps Bezier x control handles to [0, 1] and maps NaN to 0", () => {
    const clamped = Curve.bezier(-0.5, 0.2, 1.8, 0.9)
    const exact = Curve.bezier(0, 0.2, 1, 0.9)
    for (const x of [0.1, 0.3, 0.5, 0.8]) {
      expect(clamped.sample(x)).toBeCloseTo(exact.sample(x), 12)
    }
    expect(Curve.bezier(0.2, 0.3, 0.8, 0.7).sample(globalThis.Number.NaN)).toBe(0)
  })

  it("keeps monotone Bezier presets non-decreasing between exact endpoints 0 and 1", () => {
    for (const c of [Curve.ease, Curve.easeIn, Curve.easeOut, Curve.easeInOut, Curve.bezier(1, 0, 0, 1)]) {
      const ys = Array.map(Array.range(0, 1000), (i) => c.sample(i / 1000))
      expect([ys[0], ys[1000]]).toEqual([0, 1])
      expect(Array.every(ys, (y, i) => y >= (ys[i - 1] ?? 0))).toBe(true)
    }
  })

  it("computes analytic end slopes for every Bezier tangent branch under extend extrapolation", () => {
    const cases: ReadonlyArray<
      readonly [
        label: string,
        pts: readonly [number, number, number, number],
        startSlope: number,
        endSlope: number
      ]
    > = [
      ["general interior handles", [0.4, 0.8, 0.6, 0.1], 2, 2.25],
      ["vertical start handle -> 0", [0, 0.5, 0.5, 0.5], 0, 1],
      ["start handle at origin uses second handle", [0, 0, 0.5, 0.25], 0.5, 1.5],
      ["both handles at origin -> slope 1 at start", [0, 0, 0, 0], 1, 1],
      ["both x=0 with y2!=0 -> vertical at start -> 0", [0, 0, 0, 0.4], 0, 0.6],
      ["vertical end handle -> 0", [0.5, 0.5, 1, 0.2], 1, 0],
      ["end handle at (1,1) uses first handle", [0.5, 0.75, 1, 1], 1.5, 0.5],
      ["both handles at (1,1) -> slope 1 at end", [1, 1, 1, 1], 1, 1],
      ["both x=1 with y1!=1 -> vertical at end -> 0", [1, 0.6, 1, 1], 0.6, 0]
    ]
    for (const [label, [x1, y1, x2, y2], wantStart, wantEnd] of cases) {
      const c = Curve.bezier(x1, y1, x2, y2)
      expect(c.sample(-1, 1000, { left: "extend" }), `${label} left`).toBeCloseTo(-wantStart, 10)
      expect(c.sample(2, 1000, { right: "extend" }), `${label} right`).toBeCloseTo(1 + wantEnd, 10)
    }
  })

  it("matches exact closed-form formulas for all four named spring presets", () => {
    const settle = Curve.fromSpec("spring")
    expect(settle.sample(0)).toBe(0)
    expect(settle.sample(1)).toBe(1)
    for (const x of [0.2, 0.5, 0.8]) {
      const want = (1 - (1 + 9 * x) * Math.exp(-9 * x)) / (1 - 10 * Math.exp(-9))
      expect(settle.sample(x)).toBeCloseTo(want, 12)
    }

    const presets: ReadonlyArray<readonly ["snappy" | "bouncy" | "gentle", number, number]> = [
      ["snappy", 0.82, 16],
      ["bouncy", 0.35, 18],
      ["gentle", 1, 6.5]
    ]
    for (const [name, z, w] of presets) {
      const c = Curve.fromSpec(name)
      expect(c.sample(0)).toBe(0)
      expect(c.sample(1)).toBe(1)
      for (const x of [0.15, 0.35, 0.7]) {
        expect(c.sample(x), `${name} at ${x}`).toBeCloseTo(sprungOracle(z, w, x), 11)
      }
    }
  })
})

describe("Curve: steps()", () => {
  it("implements all four CSS jump modes accurately", () => {
    const cases: ReadonlyArray<
      readonly [label: string, curve: Curve.Curve, samples: ReadonlyArray<readonly [number, number]>]
    > = [
      ["end", Curve.steps(4, "end"), [[0, 0], [0.24, 0], [0.25, 0.25], [0.75, 0.75], [1, 1]]],
      ["default (end)", Curve.steps(4), [[0, 0], [0.25, 0.25], [1, 1]]],
      ["start", Curve.steps(4, "start"), [[0, 0.25], [0.24, 0.25], [0.25, 0.5], [0.75, 1], [1, 1]]],
      ["none", Curve.steps(4, "none"), [[0, 0], [0.25, 1 / 3], [0.5, 2 / 3], [0.75, 1]]],
      ["both", Curve.steps(4, "both"), [[0, 1 / 5], [0.25, 2 / 5], [0.75, 4 / 5], [1, 1]]]
    ]
    for (const [label, curve, samples] of cases) {
      for (const [x, want] of samples) {
        expect(curve.sample(x), `${label} at ${x}`).toBeCloseTo(want, 12)
      }
    }
  })

  it("clamps degenerate step counts to at least 1 and extends with flat zero slopes", () => {
    expect(Curve.steps(0).sample(0.5)).toBe(0)
    expect(Curve.steps(-3).sample(0.5)).toBe(0)
    expect(Curve.steps(globalThis.Number.NaN, "start").sample(0.5)).toBe(1)
    expect(Curve.steps(1, "none").sample(0.5)).toBe(0)
    expect(Curve.steps(1, "none").sample(1)).toBe(1)

    const stepped = Curve.steps(4, "start")
    expect(stepped.sample(-2, 1000, { left: "extend" })).toBe(0.25)
    expect(stepped.sample(3, 1000, { right: "extend" })).toBe(1)
  })
})

describe("Curve: spring() and normalizeSpring()", () => {
  it("converts physics stiffness, damping, and mass to exact frequency (Hz) and damping ratio", () => {
    const physics = { stiffness: 400, damping: 20, mass: 4 }
    const norm = Curve.normalizeSpring({ ...physics, velocity: 2.5 })
    expect(norm.frequency).toBeCloseTo(10 / (2 * Math.PI), 12)
    expect(norm.damping).toBeCloseTo(0.25, 12)
    expect(norm.velocity).toBe(2.5)
    // Default mass = 1: k = 100, c = 5 gives identical frequency and damping ratio
    expect(Curve.normalizeSpring({ stiffness: 100, damping: 5 })).toEqual(Curve.normalizeSpring(physics))
  })

  it("sanitizes zero, negative, and non-finite spring config inputs to zero", () => {
    const defMass = Curve.normalizeSpring({ stiffness: 100, damping: 10 })
    expect(Curve.normalizeSpring({ stiffness: 100, damping: 10, mass: 0 }).frequency).toBeCloseTo(defMass.frequency, 12)
    expect(Curve.normalizeSpring({ stiffness: 100, damping: -5 }).damping).toBe(0)
    expect(Curve.normalizeSpring({ stiffness: 100, damping: globalThis.Number.NaN }).damping).toBe(0)
    expect(Curve.normalizeSpring({ stiffness: 0, damping: 10, velocity: globalThis.Number.NaN })).toEqual({
      frequency: 0,
      damping: 0,
      velocity: 0
    })
    expect(Curve.normalizeSpring({ frequency: -2, damping: -1, velocity: globalThis.Number.POSITIVE_INFINITY }))
      .toEqual({ frequency: 0, damping: 0, velocity: 0 })
    expect(Curve.normalizeSpring({ frequency: globalThis.Number.NaN, damping: 1 }).frequency).toBe(0)
  })

  it("evaluates physics and Hz spring configs identically and overshoots when underdamped", () => {
    const asPhysics = Curve.spring({ stiffness: 400, damping: 20, mass: 4 })
    const asHz = Curve.spring({ frequency: 10 / (2 * Math.PI), damping: 0.25 })
    for (const i of Array.range(0, 10)) {
      expect(asPhysics.sample(i / 10, 800)).toBeCloseTo(asHz.sample(i / 10, 800), 12)
    }
    expect([asPhysics.sample(0, 800), asPhysics.sample(1, 800)]).toEqual([0, 1])
    expect(Array.some(Array.makeBy(101, (i) => i / 100), (x) => asPhysics.sample(x, 800) > 1)).toBe(true)
  })

  it("runs a spring in Hz over 1000 ms when it is told no time", () => {
    // Two turns a second are 4π a run of one second.
    const spring = Curve.spring({ frequency: 2, damping: 0.5 })
    expect(spring.sample(0.3)).toBeCloseTo(sprungOracle(0.5, 4 * Math.PI, 0.3), 11)
  })

  it("scales timed springs with durationMs, extends by measured slope, and keeps no cross-sample state", () => {
    const hz = Curve.spring({ frequency: 2, damping: 0.7, velocity: 3 })
    const alone = Array.map(
      [200, 900],
      (ms) => Curve.spring({ frequency: 2, damping: 0.7, velocity: 3 }).sample(0.3, ms)
    )
    expect(alone[0]).not.toBeCloseTo(alone[1] ?? 0, 3)
    for (const _ of Array.range(1, 3)) {
      expect([hz.sample(0.3, 200), hz.sample(0.3, 900)]).toEqual(alone)
    }
    expect(slopeAt0((x) => hz.sample(x, 500), 2e-5)).toBeCloseTo(1.5, 6)
    expect(hz.sample(-1, 500, { left: "extend" })).toBeCloseTo(-1.5, 3)
    // It comes to its end falling by 0.092 a run, after its overshoot, and goes on so.
    const falling = -slopeAt0((h) => hz.sample(1 - h, 500), 2e-5)
    expect(falling).toBeCloseTo(-0.092, 3)
    expect(hz.sample(2, 500, { right: "extend" })).toBeCloseTo(1 + falling, 5)

    const { sample } = Curve.reverse(Curve.mirror(hz))
    expect([sample(0.3, 200), sample(0.3, 900), sample(0.3, 200)]).toEqual([
      sample(0.3, 200),
      sample(0.3, 900),
      sample(0.3, 200)
    ])
  })
})

describe("Curve: combinators and extrapolation modes", () => {
  it("applies clamp, identity, extend, and wrap extrapolation independently on left and right", () => {
    const quad = Curve.custom((x) => x * x)
    expect(quad.sample(-0.5)).toBe(0)
    expect(quad.sample(1.5)).toBe(1)
    expect(quad.sample(-0.5, 1000, { left: "clamp" })).toBe(0)
    expect(quad.sample(1.5, 1000, { right: "clamp" })).toBe(1)
    expect(quad.sample(-0.5, 1000, { left: "identity" })).toBe(-0.5)
    expect(quad.sample(1.5, 1000, { right: "identity" })).toBe(1.5)
    expect(quad.sample(-0.5, 1000, { left: "extend" })).toBeCloseTo(0, 5)
    expect(quad.sample(1.5, 1000, { right: "extend" })).toBeCloseTo(2, 5)
    expect(quad.sample(-0.25, 1000, { left: "wrap" })).toBeCloseTo(0.75 * 0.75, 12)
    expect(quad.sample(1.25, 1000, { right: "wrap" })).toBeCloseTo(0.25 * 0.25, 12)
    expect(Curve.linear.sample(-2, 1000, { left: "extend" })).toBe(-2)
    expect(Curve.linear.sample(3, 1000, { right: "extend" })).toBe(3)
  })

  it("reverses values and swaps end slopes in reverse()", () => {
    const rev = Curve.reverse(Curve.easeIn)
    for (const x of [0, 0.2, 0.5, 0.8, 1]) {
      expect(rev.sample(x)).toBeCloseTo(1 - Curve.easeIn.sample(1 - x), 12)
    }
    const easeInEndSlope = Curve.easeIn.sample(2, 1000, { right: "extend" }) - 1
    expect(rev.sample(-1, 1000, { left: "extend" })).toBeCloseTo(-easeInEndSlope, 10)
    expect(rev.sample(2, 1000, { right: "extend" })).toBeCloseTo(1, 10)
  })

  it("mirrors out and back over [0, 1] and doubles/negates start slope in mirror()", () => {
    const m = Curve.mirror(Curve.easeOut)
    expect(m.sample(0)).toBe(0)
    expect(m.sample(0.5)).toBe(1)
    expect(m.sample(1)).toBe(0)
    expect(m.sample(0.25)).toBeCloseTo(Curve.easeOut.sample(0.5), 12)
    expect(m.sample(0.75)).toBeCloseTo(Curve.easeOut.sample(0.5), 12)

    // This one leaves its start at 2, so its mirror leaves at 4 and comes back at -4.
    const steep = Curve.mirror(Curve.bezier(0.5, 1, 0.5, 1))
    expect(steep.sample(-0.5, 1000, { left: "extend" })).toBeCloseTo(-2, 12)
    expect(steep.sample(1.5, 1000, { right: "extend" })).toBeCloseTo(-2, 12)
  })
})
