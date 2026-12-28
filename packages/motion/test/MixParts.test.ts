/**
 * Joins with numbers of their own, and joins made of parts. A flight under 200 px a second squared falls `100·t²` px in
 * `t` seconds, so one that starts 36 px under its top takes 0.6 s to get there, and 1 s from there down 100 px.
 */
import * as Mix from "@effect-diagram/motion/Mix"
import * as Page from "@effect-diagram/motion/Page"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Optic from "effect/Optic"
import * as Schema from "effect/Schema"

type Point = Page.Point

const none: Point = { x: 0, y: 0 }

/** Where a join of points is `share` of the way through `ms`. */
const at = (join: Mix.Join<Point>, from: Point, to: Point, share: number, ms: number) =>
  join.at(from, to, { share, length: Duration.millis(ms), velocity: none })

/** A length as its least, its own and its most, in ms. */
const bounds = (length: Mix.Length | undefined) =>
  length === undefined ? undefined : Array.map([length.min, length.natural, length.max], Duration.toMillis)

describe("a flight", () => {
  const high = { x: 50, y: 100 }
  const low = { x: 250, y: 164 }

  const ways: ReadonlyArray<readonly [string, from: Point, to: Point, seconds: number]> = [
    ["down", high, low, 1.6],
    ["up", low, high, 1.6],
    ["down in less than a fall from rest takes", high, low, 0.5],
    ["level", high, { x: 80, y: 100 }, 1]
  ]
  for (const [name, from, to, seconds] of ways) {
    it.effect(`goes across evenly and by one parabola: ${name}`, () =>
      Effect.gen(function*() {
        const arc = Mix.arc(200)
        // Its speed down at the start is what brings it to its end in time.
        const speed = (to.y - from.y) / seconds - 100 * seconds
        for (const share of [0.1, 0.375, 0.8]) {
          const t = share * seconds
          const now = yield* at(arc, from, to, share, 1000 * seconds)
          expect(now.x, `x at ${share}`).toBeCloseTo(from.x + share * (to.x - from.x), 9)
          expect(now.y, `y at ${share}`).toBeCloseTo(from.y + speed * t + 100 * t * t, 9)
        }
      }))
  }

  it.effect("is at each key itself at its ends and past them, and straight where nothing pulls it", () =>
    Effect.gen(function*() {
      for (const share of [0, -0.5]) expect(yield* at(Mix.arc(200), high, low, share, 1600)).toEqual(high)
      for (const share of [1, 1.5]) expect(yield* at(Mix.arc(200), high, low, share, 1600)).toEqual(low)
      expect(yield* at(Mix.arc(0), high, low, 0.25, 1600)).toEqual({ x: 100, y: 116 })
      expect(yield* at(Mix.arc(200), high, low, 0.25, 0)).toEqual({ x: 100, y: 116 })
    }))

  it("takes its time up to its top and down from it, and no less than with no clearance", () => {
    const arc = Mix.arc({ gravity: 200, clear: 36 })
    // Up 36 in 0.6 s and down 100 in 1; with no clearance only down 64, in 0.8.
    for (const [from, to] of [[high, low], [low, high]] as const) {
      const [least = NaN, natural = NaN, most = NaN] = bounds(arc.length(from, to)) ?? []
      expect(least).toBeCloseTo(800, 6)
      expect(natural).toBeCloseTo(1600, 6)
      expect(most).toBe(natural)
    }
  })

  it("clears nothing where it is told less than nothing, and takes no time where nothing pulls it", () => {
    expect(bounds(Mix.arc({ gravity: 200, clear: -30 }).length(high, low))).toEqual([800, 800, 800])
    for (const gravity of [0, -5, NaN]) {
      expect(bounds(Mix.arc({ gravity, clear: 36 }).length(high, low))).toEqual([0, 0, 0])
    }
    expect(Mix.arc(200).length).toBeUndefined()
  })

  const tops: ReadonlyArray<readonly [string, from: Point, to: Point, ms: number, share: number | undefined]> = [
    // Half the time, less the way down over the gravity's pull: 1/2 − Δy / (g·T²).
    ["0.6 of its 1.6 s down", high, low, 1600, 0.375],
    ["1 of its 1.6 s up", low, high, 1600, 0.625],
    ["sooner in less time", high, low, 1000, 0.18],
    ["none where it falls from rest", high, low, 800, undefined],
    ["none where it is falling already", high, low, 500, undefined],
    ["none where it lands on its way up", low, high, 500, undefined]
  ]
  for (const [name, from, to, ms, share] of tops) {
    it(`names its top, the share of its time it is at: ${name}`, () => {
      const found = Mix.arc({ gravity: 200, clear: 36 }).moments?.(from, to, Duration.millis(ms))
      expect(found).toEqual(share === undefined ? [] : [{ name: "apex", share: expect.closeTo(share, 9) }])
    })
  }
})

describe("a paced join", () => {
  const across = (a: Point, b: Point) => b.x - a.x
  const even = Mix.join(Mix.fromSchema(Page.Point), "linear")
  const paced = (options: Partial<Mix.PaceOptions<Point>>, x: number) =>
    bounds(Mix.paced(even, { distance: across, speed: 250, ...options }).length(none, { x, y: 900 }))

  const paces: ReadonlyArray<readonly [string, Partial<Mix.PaceOptions<Point>>, x: number, ms: number]> = [
    ["a second for each `speed` it goes", {}, 750, 3000],
    ["the other way as long", {}, -750, 3000],
    ["its base on top", { base: 120 }, 750, 3120],
    ["its base alone where it goes nowhere", { base: 120 }, 0, 120],
    ["at least its least", { base: 120, least: "2 seconds" }, 100, 2000],
    ["its own where that is over its least", { base: 120, least: 200 }, 100, 520],
    ["at most its most", { most: 2500 }, 750, 2500],
    ["its own where that is under its most", { most: 3500 }, 750, 3000],
    ["none for a way that is not a number", { base: 120 }, NaN, 0]
  ]
  for (const [name, options, x, ms] of paces) {
    it(`takes ${name}`, () => {
      expect(paced(options, x)).toEqual([ms, ms, ms])
    })
  }

  it.effect("moves as the join it is made of", () =>
    Effect.gen(function*() {
      const join = Mix.paced(even, { distance: across, speed: 250 })
      expect(yield* at(join, none, { x: 40, y: 8 }, 0.25, 160)).toEqual({ x: 10, y: 2 })
      expect(join.carries).toBe(false)
      expect(Mix.paced({ ...even, carries: true }, { distance: across, speed: 250 }).carries).toBe(true)
    }))
})

const Body = Schema.Struct({ feet: Page.Point, lean: Schema.Finite, lamp: Schema.Finite })
type Body = typeof Body.Type

/** A join of numbers that says it was here: a tenth of its share, its speed added; its length and moments if given. */
const probe = (length?: Mix.Length, moments: ReadonlyArray<string> = [], carries = false): Mix.Join<number> => ({
  carries,
  at: (from, to, p) => Effect.succeed(1000 * from + to + p.share / 10 + p.velocity),
  length: length === undefined ? undefined : () => length,
  moments: moments.length === 0
    ? undefined
    : (from, to, ms) => Array.map(moments, (name) => ({ name, share: (from + to) / Duration.toMillis(ms) }))
})
const lengthOf = (min: number, natural: number, max: number): Mix.Length => ({
  min: Duration.millis(min),
  natural: Duration.millis(natural),
  max: Duration.millis(max)
})

describe("a join of parts", () => {
  const from: Body = { feet: { x: 1, y: 2 }, lean: 3, lamp: 4 }
  const to: Body = { feet: { x: 9, y: 6 }, lean: 5, lamp: 12 }
  const velocity: Body = { feet: { x: 100, y: 200 }, lean: 0.5, lamp: 0.25 }
  const even = Mix.join(Mix.fromSchema(Body), "linear")
  const lean = Optic.id<Body>().key("lean")
  const now = (join: Mix.Join<Body>) => join.at(from, to, { share: 0.25, length: Duration.millis(80), velocity })

  it.effect("takes each part by its own join, from that part's own speed, and the rest by the whole's", () =>
    Effect.gen(function*() {
      const rest = { feet: { x: 3, y: 3 }, lamp: 6 }
      expect(yield* now(Mix.focus(even, lean, probe()))).toEqual({ ...rest, lean: 3005.525 })
      expect(yield* now(Mix.struct(even, { lean: probe(), lamp: probe() }))).toEqual({
        ...rest,
        lean: 3005.525,
        lamp: 4012.275
      })
      expect(yield* now(Mix.struct(even, {}))).toEqual({ ...rest, lean: 3.5 })
    }))

  it("carries a speed in where any part of it does", () => {
    expect(Mix.focus(even, lean, probe()).carries).toBe(false)
    expect(Mix.focus(even, lean, probe(undefined, [], true)).carries).toBe(true)
    expect(Mix.focus({ ...even, carries: true }, lean, probe()).carries).toBe(true)
  })

  it("takes as long as the longest of its parts says, each bound for itself, and says nothing where none does", () => {
    const slow = probe(lengthOf(100, 700, 900))
    const wide = probe(lengthOf(300, 600, 1200))
    const said = (join: Mix.Join<Body>) => bounds(join.length?.(from, to))
    expect(said(Mix.struct(even, { lean: slow, lamp: wide }))).toEqual([300, 700, 1200])
    expect(said(Mix.struct(even, { lean: wide, lamp: slow }))).toEqual([300, 700, 1200])
    expect(said(Mix.struct(even, { lean: slow, lamp: probe() }))).toEqual([100, 700, 900])
    expect(said(Mix.struct(even, { lean: probe() }))).toBeUndefined()
  })

  it("names every part's moments, each read on its own part, and none where none does", () => {
    const both = Mix.struct(even, { lean: probe(undefined, ["bend"]), lamp: probe(undefined, ["lit", "out"]) })
    // Lean's ends are 3 and 5, lamp's 4 and 12, over 80 ms.
    expect(both.moments?.(from, to, Duration.millis(80))).toEqual([
      { name: "bend", share: 0.1 },
      { name: "lit", share: 0.2 },
      { name: "out", share: 0.2 }
    ])
    expect(Mix.struct(even, { lean: probe() }).moments).toBeUndefined()
  })
})
