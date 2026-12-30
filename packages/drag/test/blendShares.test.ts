/**
 * How much of each of its states a `Drag.between` shows for where the pointer is: in a triangle of them, on its sides
 * and outside it; along a line; with two at one place; round a circle; and by natural neighbours.
 */
import type * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import { apart, type Interpolation, mixOf, type Shares, sharesAt, sibson } from "./shares.ts"

type Point = Scene.Point

/** The most rounding each of four shares to four places leaves of one of them, or of their sum. */
const TOLD = 2.1e-4

const BOTH: ReadonlyArray<Interpolation> = ["delaunay", "natural-neighbor"]

/** Shares to the four places a join is told them to. */
const rounded = (all: ReadonlyArray<Shares>) => Array.map(all, Array.map((x) => Number.round(x, 4) || 0))

/** Three places, no two sides of their triangle alike. */
const THREE: ReadonlyArray<Point> = [{ x: 20, y: 30 }, { x: 220, y: 60 }, { x: 80, y: 190 }]

/** Seven places with no four on a circle. */
const SCATTER: ReadonlyArray<Point> = [
  { x: 10, y: 20 },
  { x: 190, y: 5 },
  { x: 180, y: 170 },
  { x: 30, y: 195 },
  { x: 90, y: 80 },
  { x: 130, y: 120 },
  { x: 60, y: 140 }
]

/** Where a line from `a` to `b`, `n` steps, goes. */
const way = (a: Point, b: Point, n: number): ReadonlyArray<Point> =>
  Array.map(Array.range(0, n), (i) => ({ x: a.x + ((b.x - a.x) * i) / n, y: a.y + ((b.y - a.y) * i) / n }))

for (const interpolation of BOTH) {
  describe(`three states, ${interpolation}`, () => {
    it.effect.each<{ readonly name: string; readonly shares: Shares }>([
      { name: "inside", shares: [0.5, 0.3, 0.2] },
      { name: "inside, near the third", shares: [0.1, 0.15, 0.75] },
      { name: "on the side of the first two", shares: [0.25, 0.75, 0] },
      { name: "on the side of the last two", shares: [0, 0.4, 0.6] },
      { name: "on the side of the first and the last", shares: [0.9, 0, 0.1] },
      { name: "on the first", shares: [1, 0, 0] },
      { name: "on the last", shares: [0, 0, 1] }
    ])("a point that is a mix of them shows that mix: $name", ({ shares }) =>
      Effect.gen(function*() {
        const found = yield* sharesAt(THREE, [mixOf(THREE, shares)], { interpolation })
        expect(rounded(found)).toEqual([shares])
        // Listed the other way round, each keeps its own.
        const turned = Array.reverse(THREE)
        expect(rounded(yield* sharesAt(turned, [mixOf(THREE, shares)], { interpolation }))).toEqual([
          Array.reverse(shares)
        ])
      }))

    it.effect("outside, the nearest point of the triangle's rim says", () =>
      Effect.gen(function*() {
        // Square off the first side (200, 30), a quarter along; off the last side (-140, 130), 0.7 along; and off the
        // second's corner.
        const points = [
          { x: 20 + 50 + 0.3 * 30, y: 30 + 7.5 - 0.3 * 200 },
          { x: 220 - 98 + 0.5 * 130, y: 60 + 91 + 0.5 * 140 },
          { x: 320, y: 20 }
        ]
        expect(rounded(yield* sharesAt(THREE, points, { interpolation }))).toEqual([
          [0.75, 0.25, 0],
          [0, 0.3, 0.7],
          [0, 1, 0]
        ])
      }))
  })

  describe(`states on a line, ${interpolation}`, () => {
    it.effect("two: by how far along it the pointer is, off it or not, and no further than its ends", () =>
      Effect.gen(function*() {
        // From (30, 40) along (120, 160).
        const two = [{ x: 30, y: 40 }, { x: 150, y: 200 }]
        const points = [
          { x: 60, y: 80 },
          { x: 60 - 16, y: 80 + 12 },
          { x: 126 + 40, y: 168 - 30 },
          { x: 0, y: 5 },
          { x: 300, y: 260 }
        ]
        expect(rounded(yield* sharesAt(two, points, { interpolation }))).toEqual([
          [0.75, 0.25],
          [0.75, 0.25],
          [0.2, 0.8],
          [1, 0],
          [0, 1]
        ])
      }))

    it.effect.each<{ readonly name: string; readonly at: (far: number) => Point }>([
      { name: "slanted", at: (far) => ({ x: 20 + 0.8 * far, y: 230 - 0.6 * far }) },
      { name: "upright", at: (far) => ({ x: 70, y: 20 + far }) }
    ])("four, listed out of turn: the two either side of the pointer ($name)", ({ at }) =>
      Effect.gen(function*() {
        const four = Array.map([150, 0, 250, 50], at)
        const points = Array.map([30, 75, 230, 260, 150], at)
        expect(rounded(yield* sharesAt(four, points, { interpolation }))).toEqual([
          [0, 0.4, 0, 0.6],
          [0.25, 0, 0, 0.75],
          [0.2, 0, 0.8, 0],
          [0, 0, 1, 0],
          [1, 0, 0, 0]
        ])
      }))
  })

  describe(`shares everywhere, ${interpolation}`, () => {
    // Slanted ways over the scatter and out of it, a px or so a step.
    const ways = [
      ...way({ x: -10, y: 60 }, { x: 210, y: 95 }, 200),
      ...way({ x: 170, y: 215 }, { x: 45, y: -10 }, 240)
    ]
    it.effect("add up to one, none below nothing, and put the point back where it is inside", () =>
      Effect.gen(function*() {
        const all = yield* sharesAt(SCATTER, ways, { interpolation })
        let inside = 0
        for (const [i, shares] of all.entries()) {
          expect(Math.abs(Number.sumAll(shares) - 1)).toBeLessThan(TOLD)
          expect(Number.ReducerMin.combineAll(shares)).toBeGreaterThanOrEqual(0)
          const p = ways[i]
          const q = mixOf(SCATTER, shares)
          if (p === undefined || p.x < 30 || p.x > 175 || p.y < 25 || p.y > 165) continue
          inside++
          expect(Math.hypot(q.x - p.x, q.y - p.y)).toBeLessThan(200 * TOLD)
        }
        expect(inside).toBeGreaterThan(200)
      }))

    it.effect("never jump from one step to the next, whatever regions it crosses", () =>
      Effect.gen(function*() {
        const all = yield* sharesAt(SCATTER, ways, { interpolation })
        const steps = Array.zipWith(Array.take(all, 200), Array.drop(all, 1), apart)
        const more = Array.zipWith(Array.drop(all, 201), Array.drop(all, 202), apart)
        // A share goes from nothing to all over no less than its triangle's height, some 25 px here at the least.
        expect(Number.ReducerMax.combineAll([...steps, ...more])).toBeLessThan(1.2 / 25)
      }))
  })
}

describe("which states a blend shows", () => {
  /** Four on the circle of 100 px about (150, 130), at no equal turns. */
  const CIRCLE: ReadonlyArray<Point> = [{ x: 250, y: 130 }, { x: 210, y: 210 }, { x: 70, y: 190 }, { x: 122, y: 34 }]
  const inside = [{ x: 150, y: 130 }, { x: 180, y: 110 }, { x: 120, y: 150 }, { x: 190, y: 170 }]

  it.effect("three at most by default, the pointer inside their triangle; every one of four on a circle by neighbours", () =>
    Effect.gen(function*() {
      for (const shares of yield* sharesAt(CIRCLE, inside)) {
        expect(Array.countBy(shares, (x) => x > 1e-9)).toBeLessThanOrEqual(3)
      }
      const smooth = yield* sharesAt(CIRCLE, inside, { interpolation: "natural-neighbor" })
      for (const [i, shares] of smooth.entries()) {
        expect(Number.ReducerMin.combineAll(shares)).toBeGreaterThan(0.01)
        expect(apart(shares, sibson(CIRCLE, inside[i] ?? { x: 0, y: 0 }))).toBeLessThan(TOLD)
      }
    }))

  it.effect("the two whose circle leaves the other out, where four make two triangles", () =>
    Effect.gen(function*() {
      // The circle round the first three, about (100, 50), is 112 px wide each way; the fourth is 148 off, so the first
      // and the third share a side. The point is 0.2, 0.3 and 0.5 of the first, the third and the fourth.
      const four = [{ x: 0, y: 0 }, { x: 200, y: 0 }, { x: 200, y: 100 }, { x: 30, y: 180 }]
      const p = mixOf(four, [0.2, 0, 0.3, 0.5])
      expect(rounded(yield* sharesAt(four, [p]))).toEqual([[0.2, 0, 0.3, 0.5]])
    }))

  it.effect("by neighbours, each by the ground the point would take of it", () =>
    Effect.gen(function*() {
      const points = Array.flatMap(
        Array.range(0, 6),
        (i) => Array.map(Array.range(0, 6), (j) => ({ x: 45 + 19 * i, y: 31 + 20 * j + 3 * i }))
      )
      const all = yield* sharesAt(SCATTER, points, { interpolation: "natural-neighbor" })
      expect(Number.ReducerMax.combineAll(Array.zipWith(all, points, (shares, p) => apart(shares, sibson(SCATTER, p)))))
        .toBeLessThan(
          TOLD
        )
    }))

  it.effect("by neighbours, turning smoothly where two triangles meet; by default, breaking there", () =>
    Effect.gen(function*() {
      // The first and the third share a side, y = x / 2. Either side of its middle, 3 px off it: the second and the
      // fourth weigh by their distance from it over their own, 89.4 and 147.6 px, where they weigh at all.
      const four = [{ x: 0, y: 0 }, { x: 200, y: 0 }, { x: 200, y: 100 }, { x: 30, y: 180 }]
      const off = (d: number) => ({ x: 100 - d / Math.sqrt(5), y: 50 + (2 * d) / Math.sqrt(5) })
      const bend = ([before = [], here = [], after = []]: ReadonlyArray<Shares>) =>
        Number.ReducerMax.combineAll(Array.map(here, (x, i) => Math.abs((before[i] ?? 0) - 2 * x + (after[i] ?? 0))))
      const points = Array.map([-3, 0, 3], off)
      const broken = yield* sharesAt(four, points)
      expect(broken[0]?.[1]).toBeCloseTo(3 / 89.443, 3)
      expect(broken[2]?.[3]).toBeCloseTo(3 / 147.58, 3)
      expect(bend(broken)).toBeGreaterThan(0.03)
      expect(bend(yield* sharesAt(four, points, { interpolation: "natural-neighbor" }))).toBeLessThan(0.003)
    }))

  it.effect("two at one place share what one there would show, and the rest is as without the second", () =>
    Effect.gen(function*() {
      const p = mixOf(THREE, [0.5, 0.3, 0.2])
      const twice = [...THREE, ...Array.take(THREE, 1)]
      for (const interpolation of BOTH) {
        const [shares = []] = yield* sharesAt(twice, [p], { interpolation })
        const [first = 0, second = 0, third = 0, again = 0] = shares
        expect(rounded([[first + again, second, third]])).toEqual([[0.5, 0.3, 0.2]])
      }
    }))

  it.effect("two under a px apart hand over smoothly, though a thin triangle lies between them", () =>
    Effect.gen(function*() {
      const five = [{ x: 0, y: 0 }, { x: 300, y: 10 }, { x: 290, y: 280 }, { x: 10, y: 270 }, { x: 140, y: 150 }]
      const six = [...five, { x: 140.3, y: 150.2 }]
      const across = way({ x: 60, y: 60 }, { x: 230, y: 75 }, 170)
      const all = yield* sharesAt(six, across)
      const alone = yield* sharesAt(five, across)
      expect(Number.ReducerMax.combineAll(Array.zipWith(all, Array.drop(all, 1), apart))).toBeLessThan(0.05)
      // Together they show about what one of them alone would.
      const both = Array.map(all, (w) => [...Array.take(w, 4), (w[4] ?? 0) + (w[5] ?? 0)])
      expect(Number.ReducerMax.combineAll(Array.zipWith(both, alone, apart))).toBeLessThan(0.01)
    }))

  it.effect("outside them all, leave the nearest side's shares as they are", () =>
    Effect.gen(function*() {
      // Parcel's six mouths, the fourth a corner of their hull and the fifth 0.085 px from it, inside: 6 px to the right
      // of them the side from the fourth to the last is nearest, 0.4475 along it, and the fifth weighs nothing.
      const mouths = [
        { x: 174.1007, y: 282.2777 },
        { x: 174.0809, y: 281.5268 },
        { x: 174.0736, y: 282.4706 },
        { x: 174.1012, y: 283.5743 },
        { x: 174.0736, y: 283.6551 },
        { x: 174.0715, y: 287.2729 }
      ]
      for (const interpolation of BOTH) {
        const found = yield* sharesAt(mouths, [{ x: 180.1007, y: 285.2777 }], { interpolation })
        expect(rounded(found)).toEqual([[0, 0, 0, 0.5525, 0, 0.4475]])
      }
    }))

  it.effect("a state is weighed where it is drawn, not where it was expected", () =>
    Effect.gen(function*() {
      const guesses = [{ x: 20, y: 30 }, { x: 170, y: 100 }, { x: 80, y: 190 }]
      const p = mixOf(THREE, [0.5, 0.3, 0.2])
      // Thirty samples there, till what was expected has given way.
      const all = yield* sharesAt(THREE, Array.replicate(p, 30), { guesses })
      expect(rounded(Array.takeRight(all, 1))).toEqual([[0.5, 0.3, 0.2]])
    }))
})
