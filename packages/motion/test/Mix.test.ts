/**
 * `Mix`: a state's numbers and its blend, and the joins that take one state to the next. Every answer is worked out by
 * hand, or from the closed form of what moves: a flight is `y + v·t + g·t²/2`, a spring its own exponential.
 */
import * as Curve from "@effect-diagram/morph/Curve"
import * as Mix from "@effect-diagram/motion/Mix"
import * as Page from "@effect-diagram/motion/Page"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"

const State = Schema.Struct({
  x: Schema.Finite,
  turn: Schema.Finite.annotate(Mix.angle),
  word: Schema.String,
  count: Schema.Int,
  size: Schema.Struct({ w: Schema.Finite, h: Schema.Finite }),
  gate: Schema.Finite.annotate(Mix.stepped),
  row: Schema.Array(Schema.Finite)
})
type State = typeof State.Type

const mixer = Mix.fromSchema(State)
const a: State = { x: 10, turn: 350, word: "a", count: 1, size: { w: 4, h: 100 }, gate: 7, row: [1] }
const b: State = { x: 30, turn: 20, word: "b", count: 9, size: { w: 12, h: 20 }, gate: 8, row: [5] }

const points = Mix.fromSchema(Page.Point)
const none = { x: 0, y: 0 }

/** Where a join is `share` of the way through its `length` (a second unless given). */
const at = <S>(join: Mix.Join<S>, from: S, to: S, share: number, velocity: S, length: Duration.Input = 1000) =>
  join.at(from, to, { share, length: Duration.fromInputUnsafe(length), velocity })

/** A length as its least, its own and its most, in ms. */
const bounds = ({ max, min, natural }: Mix.Length) => Array.map([min, natural, max], Duration.toMillis)

describe("a state's numbers", () => {
  it("are those its Schema blends, each by its path and how: a whole number, a list and one told to step are none", () => {
    expect(mixer.paths).toEqual([["x"], ["turn"], ["size", "w"], ["size", "h"]])
    expect(mixer.blends).toEqual(["lerp", "angle", "lerp", "lerp"])
  })

  it("are read and written in the order of their paths, the rest of the state as it was", () => {
    expect(mixer.read(a)).toEqual([10, 350, 4, 100])
    expect(mixer.write(a, [1, 2, 3, 4])).toEqual({ ...a, x: 1, turn: 2, size: { w: 3, h: 4 } })
    expect(mixer.write(a, [1, 2])).toEqual({ ...a, x: 1, turn: 2 })
  })

  it("are all 0 in a state that is still", () => {
    expect(Mix.still(mixer, a)).toEqual({ ...a, x: 0, turn: 0, size: { w: 0, h: 0 } })
  })
})

describe("a state's blend", () => {
  it("takes each number its own way along, and steps the rest at the middle", () => {
    // 20 to the right, 30 degrees on past 360, 8 wider and 80 less high.
    const early = { x: 15, turn: 357.5, size: { w: 6, h: 80 } }
    const late = { x: 25, turn: 372.5, size: { w: 10, h: 40 } }
    expect(mixer.mix(a, b, 0.25)).toEqual({ ...a, ...early })
    expect(mixer.mix(a, b, 0.75)).toEqual({ ...b, ...late })
    expect(mixer.mix(a, b, 0.5).word).toBe("b")
    expect(mixer.mix(a, b, 0.49).word).toBe("a")
  })

  it("is each state itself at its end and past it", () => {
    for (const share of [0, -0.5]) expect(mixer.mix(a, b, share)).toBe(a)
    for (const share of [1, 1.5]) expect(mixer.mix(a, b, share)).toBe(b)
  })

  it("is a state even for a share that is not a number", () => {
    expect(mixer.is(mixer.mix(a, b, NaN))).toBe(true)
  })

  it("leaves out a number neither state has, and steps one that is whole by a check of several", () => {
    const some = Mix.fromSchema(Schema.Struct({
      x: Schema.Finite,
      y: Schema.optional(Schema.Finite),
      n: Schema.Finite.check(Schema.isInt32())
    }))
    const early = some.mix({ x: 0, y: undefined, n: 2 }, { x: 8, y: undefined, n: 6 }, 0.25)
    expect(early).toEqual({ x: 2, y: undefined, n: 2 })
  })

  const turns: ReadonlyArray<readonly [string, from: number, to: number, quarter: number]> = [
    ["on past a whole turn", 350, 20, 357.5],
    ["back past nothing", 20, 350, 12.5],
    ["on by what is over whole turns", 30, 770, 35],
    ["back by what is over whole turns", 30, -710, 25],
    ["nowhere for whole turns", 30, 390, 30]
  ]
  for (const [name, from, to, quarter] of turns) {
    it(`turns the short way round: ${name}`, () => {
      expect(mixer.mix({ ...a, turn: from }, { ...a, turn: to }, 0.25).turn).toBeCloseTo(quarter, 9)
    })
  }
})

describe("a Schema's own join", () => {
  it.effect("goes by the curve it is given, and eases in and out unless given one", () =>
    Effect.gen(function*() {
      const even = Mix.join(mixer, "linear")
      const eased = Mix.join(mixer)
      const still = Mix.still(mixer, a)
      expect((yield* at(even, a, b, 0.25, still)).x).toBe(15)
      const share = Curve.easeInOut.sample(0.25, 1000)
      expect(share).toBeLessThan(0.2)
      expect((yield* at(eased, a, b, 0.25, still)).x).toBeCloseTo(10 + 20 * share, 9)
      expect([even.carries, even.length, eased.carries]).toEqual([false, undefined, false])
    }))
})

/** How far a spring is from its key `t` s after it was `d` off it, moving at `v` a second: its closed form. */
const off = (d: number, v: number, hz: number, z: number, t: number): number => {
  const w = 2 * Math.PI * hz
  if (z === 1) return (d + (v + w * d) * t) * Math.exp(-w * t)
  const q = w * Math.sqrt(Math.abs(1 - z * z))
  if (z < 1) return Math.exp(-z * w * t) * (d * Math.cos(q * t) + ((v + z * w * d) / q) * Math.sin(q * t))
  const slow = (v + (z * w + q) * d) / (2 * q)
  return slow * Math.exp((q - z * w) * t) + (d - slow) * Math.exp((-q - z * w) * t)
}

/** When something that only falls from `f(0)` is down to `level`, in s: by halving the ten seconds it may be in. */
const downTo = (level: number, f: (t: number) => number): number =>
  Array.reduce(Array.range(1, 60), [0, 10] as readonly [number, number], ([low, high]) => {
    const middle = (low + high) / 2
    return f(middle) > level ? [middle, high] as const : [low, middle] as const
  })[1]

describe("a spring", () => {
  const from = { x: 100, y: 20 }
  const to = { x: 40, y: 50 }
  const speed = { x: 300, y: -500 }

  const springs: ReadonlyArray<readonly [string, Mix.SpringOptions | undefined, hz: number, z: number]> = [
    ["rings where it is damped little", { frequency: 2, damping: 0.4 }, 2, 0.4],
    ["comes home with no ring at a damping of 1", { frequency: 2, damping: 1 }, 2, 1],
    ["comes home slower past it", { frequency: 2, damping: 1.5 }, 2, 1.5],
    ["rings three times a second, half damped, unless given", undefined, 3, 0.5]
  ]
  for (const [name, options, hz, z] of springs) {
    it.effect(`${name}, from the speed carried in`, () =>
      Effect.gen(function*() {
        // Ten seconds long: nothing is left of it at the end.
        const spring = Mix.spring(points, options)
        for (const t of [0.05, 0.2, 0.6]) {
          const now = yield* at(spring, from, to, t / 10, speed, "10 seconds")
          expect(now.x, `x at ${t} s`).toBeCloseTo(40 + off(60, 300, hz, z, t), 4)
          expect(now.y, `y at ${t} s`).toBeCloseTo(50 + off(-30, -500, hz, z, t), 4)
        }
      }))
  }

  it.effect("lands on its key however short it is, what is left of it taken out on the way", () =>
    Effect.gen(function*() {
      const spring = Mix.spring(points, { frequency: 1, damping: 0.3 })
      const x = (share: number) => Effect.map(at(spring, from, to, share, speed, 200), (p) => p.x)
      const left = off(60, 300, 1, 0.3, 0.2)
      expect(Math.abs(left)).toBeGreaterThan(30)
      // Half of what would be left, half-way; nearly none and nearly all of it near the ends.
      expect(yield* x(0.5)).toBeCloseTo(40 + off(60, 300, 1, 0.3, 0.1) - left / 2, 6)
      expect(((yield* x(0.001)) - 100) / 0.0002).toBeCloseTo(300, -1)
      expect(yield* x(0.999)).toBeCloseTo(40, 1)
      expect([yield* x(0), yield* x(1), yield* x(-0.5), yield* x(1.5)]).toEqual([100, 40, 100, 40])
    }))

  it.effect("only gives states: a number its ring takes past its Schema's checks stays within them", () =>
    Effect.gen(function*() {
      const Level = Schema.Struct({ level: Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 10 })) })
      const spring = Mix.spring(Mix.fromSchema(Level), { frequency: 5, damping: 0.1 })
      const seen = yield* Effect.forEach(
        Array.range(1, 19),
        (i) => at(spring, { level: 0 }, { level: 10 }, i / 20, { level: 0 }),
        { concurrency: 1 }
      )
      expect(Array.filter(seen, (s) => !Schema.is(Level)(s))).toEqual([])
    }))

  it("carries a speed in unless told not to", () => {
    expect([Mix.spring(points).carries, Mix.spring(points, { carries: false }).carries]).toEqual([true, false])
  })

  const settling: ReadonlyArray<readonly [string, Mix.SpringOptions, seconds: number]> = [
    // 50 px away, across and down: under its envelope, 50 · e^(−z·w·t) / √(1 − z²).
    [
      "with a ring, once it can ring no wider",
      { frequency: 2, damping: 0.6 },
      Math.log(50 / (0.5 * 0.8)) / (0.6 * 4 * Math.PI)
    ],
    ["with none, once it is that near", { frequency: 2, damping: 1 }, downTo(0.5, (t) => off(50, 0, 2, 1, t))],
    ["past that, later", { frequency: 2, damping: 1.5 }, downTo(0.5, (t) => off(50, 0, 2, 1.5, t))],
    ["never settling, ten seconds", { frequency: 2, damping: 0 }, 10],
    ["settling later than that, ten seconds", { frequency: 0.1, damping: 0.1 }, 10],
    ["so slow that it is not there in ten seconds, ten seconds", { frequency: 0.05, damping: 1 }, 10]
  ]
  for (const [name, options, seconds] of settling) {
    it(`takes as long as it takes to come within so many px of its key: ${name}`, () => {
      const length = bounds(Mix.spring(points, { ...options, within: 0.5 }).length(none, { x: 30, y: 40 }))
      for (const ms of length) expect(ms).toBeCloseTo(1000 * seconds, 3)
    })
  }

  it("takes no time from as near as that, and says nothing of its length where it is not told how near", () => {
    expect(bounds(Mix.spring(points, { within: 5 }).length(none, { x: 3, y: 4 }))).toEqual([0, 0, 0])
    expect(bounds(Mix.spring(points, { within: 4.9 }).length(none, { x: 3, y: 4 }))[1]).toBeGreaterThan(0)
    expect(Mix.spring(points).length).toBeUndefined()
  })
})
