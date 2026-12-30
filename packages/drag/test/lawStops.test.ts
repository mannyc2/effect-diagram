/**
 * How many places a feel law tries, how long its steps are on a long way, and where it goes when the places lie oddly: one
 * alone, three on a line. In px of the screen, at the feel's defaults: 2 px of tremor, 8 of stickiness, 48 far.
 */
import * as Drag from "@effect-diagram/drag/Drag"
import type * as DragTesting from "@effect-diagram/drag/DragTesting"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import { PLACES, PLAIN } from "./lawful.ts"
import { at, HOME, nearest, type Place, placeDown } from "./places.ts"
import { anchorsOf, far, middle, NOWHERE, type Point, stays, steps, toward, turns, watch } from "./watched.ts"

const most = (ns: ReadonlyArray<number>): number => Number.ReducerMax.combineAll(ns)
const least = (ns: ReadonlyArray<number>): number => Number.ReducerMin.combineAll(ns)

/** Six places about home, none of them it, no three in a line. */
const SIX: ReadonlyArray<Place> = [
  { at: "desk", x: 156, y: 82 },
  { at: "sill", x: 60, y: 130 },
  { at: "loft", x: 210, y: 20 },
  { at: "mat", x: 190, y: 180 },
  { at: "nook", x: 20, y: 60 },
  { at: "stove", x: 110, y: 200 }
]

describe("how many places a law tries", () => {
  it.effect("handoff goes straight to four of them", () =>
    Effect.gen(function*() {
      const seen = yield* watch("handoff", 1, () => nearest(SIX))
      const ends = Array.map(anchorsOf(seen, SIX, 1), (a) => toward(a, seen.press, -30))
      const own = Array.map(seen.runs, (run) => Array.filter(ends, (e) => far(e, run.at(-1)?.at ?? NOWHERE) < 1e-6)[0])
      expect(own).toHaveLength(4)
      expect(new Set(own).size).toBe(4)
      expect(own).not.toContain(undefined)
    }))

  it.effect("order settles at three", () =>
    Effect.gen(function*() {
      const seen = yield* watch("order", 1, () => nearest(SIX))
      const ends = Array.dedupeWith(
        Array.map(seen.runs, (run) => run.at(-1)?.at ?? NOWHERE),
        (a: Point, b: Point) => far(a, b) < 1e-6
      )
      expect(ends).toHaveLength(3)
      for (const end of ends) expect(least(Array.map(anchorsOf(seen, SIX, 1), (a) => far(a, end)))).toBeLessThan(1e-6)
    }))

  it.effect("rateInvariance stops two samples at each of four, and goes on past the last the way it came", () =>
    Effect.gen(function*() {
      const seen = yield* watch("rateInvariance", 1, () => nearest(SIX))
      const fast = seen.runs[0] ?? []
      const stopped = Array.filter(
        anchorsOf(seen, SIX, 1),
        (a) => Array.filter(Array.window(fast, 2), ([p, q]) => far(p.at, a) + far(q.at, a) < 1e-6).length > 0
      )
      expect(stopped).toHaveLength(4)
      // It turns at the first three, and the fourth lies on the way from the third to the end.
      const way = turns(seen.press, fast)
      expect(way).toHaveLength(4)
      const [last = NOWHERE] = Array.filter(stopped, (a) => least(Array.map(way, (p) => far(p, a))) > 1e-6)
      const [third = NOWHERE, end = NOWHERE] = Array.drop(way, 2)
      expect(far(third, last) + far(last, end) - far(third, end)).toBeLessThan(1e-6)
      // Nine samples, each half as long again as the one before: 1.5 + 1.5² + … + 1.5⁹.
      expect(far(last, end)).toBeCloseTo((1.5 ** 10 - 1.5) / 0.5, 5)
    }))

  it.effect("reach drops at every one, after a flick of twelve frames, and half way to the farthest with a move on its way", () =>
    Effect.gen(function*() {
      const seen = yield* watch("reach", 1, () => nearest(SIX))
      const anchors = anchorsOf(seen, SIX, 1)
      expect(seen.runs).toHaveLength(8)
      for (const [i, a] of anchors.entries()) expect(far(seen.runs[i]?.at(-1)?.at ?? NOWHERE, a)).toBeLessThan(1e-6)
      expect(seen.runs[6]).toHaveLength(12)
      const gone = steps(seen.runs[6] ?? [])
      expect(least(gone)).toBeGreaterThanOrEqual(20)
      expect(most(gone)).toBeLessThanOrEqual(120)
      // The mat is the farthest, 166.4 px: 28 samples of it, 14 answered and the 15th sent as it drops.
      const mat = anchors[3] ?? NOWHERE
      const n = Math.ceil(far(mat, seen.press) / 6)
      expect(n).toBe(28)
      expect(far(seen.runs[7]?.at(-1)?.at ?? NOWHERE, toward(seen.press, mat, (15 * far(mat, seen.press)) / n)))
        .toBeLessThan(1e-6)
    }))
})

describe("how long a step is on a long way", () => {
  // At zoom 4 the ways are 280 px and more: cut in steps of 6, each is over 5.87.
  it.effect.each<{ readonly law: DragTesting.Law; readonly spec: () => Drag.Spec<Place>; readonly step: number }>([
    { law: "still", spec: () => nearest(PLAIN), step: 6 },
    { law: "order", spec: () => nearest(PLAIN), step: 6 },
    { law: "fresh", spec: () => nearest(PLAIN), step: 6 },
    { law: "chainRoundTrip", spec: () => nearest(PLAIN), step: 6 },
    { law: "nestedReflow", spec: () => nearest(PLAIN), step: 6 },
    { law: "rebase", spec: () => nearest(PLAIN), step: 6 },
    { law: "betweenExactAtVertices", spec: () => Drag.between(PLACES), step: 6 },
    { law: "betweenFarField", spec: () => Drag.between(PLACES), step: 12 },
    { law: "handoff", spec: () => nearest(PLAIN), step: 3 }
  ])("$law: $step px", ({ law, spec, step }) =>
    Effect.gen(function*() {
      const seen = yield* watch(law, 4, spec)
      const all = Array.flatMap(seen.runs, steps)
      expect(most(all)).toBeLessThan(step + 1e-9)
      expect(most(all)).toBeGreaterThan(0.97 * step)
    }))
})

describe("zoomInvariance: where the match changes", () => {
  it.effect("found in steps of 2.5 px, then to a quarter, there and back, at its zoom and at 1", () =>
    Effect.gen(function*() {
      const seen = yield* watch("zoomInvariance", 2, () => nearest(PLAIN))
      const [home = NOWHERE, desk = NOWHERE] = anchorsOf(seen, PLAIN, 2)
      // Home and the desk are 140 px apart on the screen, so the other is 8 px nearer 74 px from the one: the first of
      // steps of 2.5 past it is 75. At zoom 1 they are 70 apart: 39, and 40, which this zoom's px show as 78 and 80.
      const wanted = [
        { from: home, to: desk, coarse: 75, change: 74, scale: 1 },
        { from: desk, to: home, coarse: 75, change: 74, scale: 1 },
        { from: home, to: desk, coarse: 80, change: 78, scale: 2 },
        { from: desk, to: home, coarse: 80, change: 78, scale: 2 }
      ]
      for (const [i, { change, coarse, from, scale, to }] of wanted.entries()) {
        const [first = [], second = []] = seen.runs.slice(2 * i, 2 * i + 2)
        const along = (p: Point) => {
          expect(far(p, toward(from, to, far(p, from)))).toBeLessThan(1e-6)
          return far(p, from)
        }
        expect(far(first.at(-1)?.at ?? NOWHERE, toward(from, to, coarse))).toBeLessThan(1e-6)
        expect(most(steps(Array.takeRight(first, 10)))).toBeCloseTo(2.5 * scale, 6)
        const [before = 0, back = 0, end = 0] = Array.map(Array.takeRight(second, 3), (s) => along(s.at))
        expect(end).toBeGreaterThan(change - 1e-6)
        expect(end).toBeLessThan(change + 0.25 * scale + 1e-6)
        expect(end - before).toBeCloseTo(0.25 * scale, 6)
        expect(end - back).toBeCloseTo(2.5 * scale, 6)
      }
    }))
})

describe("where a law goes when the places lie oddly", () => {
  it.effect("follow: with one place, out to its right, over it and out again", () =>
    Effect.gen(function*() {
      const seen = yield* watch("follow", 1, () => nearest([HOME]))
      const right = { x: seen.press.x + 40, y: seen.press.y }
      const way = turns(seen.press, seen.runs[0] ?? [])
      expect(way).toHaveLength(3)
      for (const [i, p] of [right, seen.press, right].entries()) expect(far(way[i] ?? NOWHERE, p)).toBeLessThan(1e-6)
    }))

  it.effect("betweenFarField: of three on a line, the middle one is left along it", () =>
    Effect.gen(function*() {
      const three = [HOME, placeDown("half", 35), placeDown("desk", 70)]
      const seen = yield* watch("betweenFarField", 1, () => Drag.between(Array.map(three, (place) => at(place))))
      const [home = NOWHERE, half = NOWHERE, desk = NOWHERE] = anchorsOf(seen, three, 1)
      expect(far(middle([home, half, desk]), half)).toBeLessThan(1e-6)
      const wanted = Array.flatMap([[home, -1], [half, 1], [desk, 1]] as const, ([a, on]) =>
        Array.flatMap([72, 144, 288], (r) => [
          { x: a.x + 0.8 * r * on, y: a.y + 0.6 * r * on },
          { x: a.x - 0.6 * r, y: a.y + 0.8 * r },
          { x: a.x + 0.6 * r, y: a.y - 0.8 * r }
        ]))
      const rests = Array.map(stays(seen.runs[0] ?? [], 29), (r) =>
        r.at)
      expect(rests).toHaveLength(27)
      for (const p of wanted) {
        expect(least(Array.map(rests, (r) =>
          far(r, p)))).toBeLessThan(1e-6)
      }
      // 72 px on from the middle one is 37 past the desk, not far: it checks the others.
      expect(seen.checked).toBe(26)
    }))
})
