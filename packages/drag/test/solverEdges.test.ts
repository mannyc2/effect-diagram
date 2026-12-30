/**
 * What either `VarySolver` answers at the edges: from the end of a way that draws its point no further, beside numbers
 * that are none, and at a bound met already, the pointer gone a little way along it. And what a straight way costs.
 */
import * as Drag from "@effect-diagram/drag/Drag"
import { describe, expect, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import { byRail, pull, rail, skewed, SKEWED_SCALE, solved, solvers } from "./pulls.ts"

describe("from the end of a way that draws its point no further", () => {
  for (const [solver, layer] of solvers) {
    it.effect.each([
      { name: "the upper end", from: 37, back: 10, stop: (v: number) => Math.min(v, 37), past: (v: number) => v - 37 },
      { name: "the lower end", from: -4, back: 9, stop: (v: number) => Math.max(v, -4), past: (v: number) => -4 - v }
    ])(`${solver} comes back from $name`, ({ back, from, past, stop }) =>
      Effect.gen(function*() {
        // A step past the end draws what the end draws: only a step back says where the point goes.
        const problem = pull({
          params: [from],
          scale: [2],
          at: ([v = 0]) => rail([stop(v)]),
          to: byRail(back, 0),
          constraints: [([v = 0]) => past(v)]
        })
        expect((yield* solved(layer, problem))[0]).toBeCloseTo(back, 5)
      }))

    it.effect(`${solver}: two numbers, both at their ends`, () =>
      Effect.gen(function*() {
        const problem = pull({
          params: [6, 9],
          scale: SKEWED_SCALE,
          at: ([a = 0, b = 0]) => skewed([Math.min(a, 6), Math.min(b, 9)]),
          to: skewed([4, 7]),
          constraints: [([a = 0]) => a - 6, ([, b = 0]) => b - 9]
        })
        const q = yield* solved(layer, problem)
        expect(q[0]).toBeCloseTo(4, 4)
        expect(q[1]).toBeCloseTo(7, 4)
      }))
  }
})

describe("beside numbers that are none", () => {
  it.effect("COBYLA goes as near as the last that draws a point", () =>
    Effect.gen(function*() {
      // From 12 toward 30 on a rail that ends at 13: its first look, half way, is past it.
      const problem = pull({
        params: [12],
        scale: [2],
        at: ([v = 0]) => v > 13 ? [globalThis.Number.NaN, 0] : rail([v]),
        to: byRail(30, 0)
      })
      const [v = 0] = yield* solved(Drag.layerCobyla, problem)
      expect(v).toBeLessThanOrEqual(13)
      expect(v).toBeGreaterThan(12.9)
    }))

  for (const [solver, layer] of solvers) {
    it.effect(`${solver} stays where it is with a constraint that is never a number`, () =>
      Effect.gen(function*() {
        const problem = pull({
          params: [1, 1],
          scale: SKEWED_SCALE,
          at: skewed,
          to: [25, 22],
          constraints: [() => globalThis.Number.NaN]
        })
        expect(yield* solved(layer, problem)).toEqual([1, 1])
      }))
  }
})

describe("held by a bound already, the pointer gone a little along it", () => {
  // Along a = 2 the bead is (14 + b, 3 + 3b), nearest (25, 22) at b = 6.8; a pointer `by` (1, 3) on is nearest `by` on.
  const held = (by: number) =>
    pull({
      params: [2, 6.8],
      scale: SKEWED_SCALE,
      at: skewed,
      to: [25 + by, 22 + 3 * by],
      constraints: [([a = 0]) => a - 2]
    })
  for (const [solver, layer] of solvers) {
    it.effect(`${solver} goes on with it, a third of a px`, () =>
      Effect.gen(function*() {
        const [a = 0, b = 0] = yield* solved(layer, held(0.1))
        expect(a).toBeCloseTo(2, 5)
        expect(b).toBeCloseTo(6.9, 3)
      }))
  }

  it.effect("COBYLA answers the very numbers it was given for a three-hundredth of one", () =>
    Effect.gen(function*() {
      const problem = held(0.001)
      expect(yield* solved(Drag.layerCobyla, problem)).toBe(problem.params)
    }))
})

describe("what a straight way costs", () => {
  /** How often a solve asks where the point is, on the rail from 12 to `to`. */
  const asked = (layer: (typeof solvers)[number][1], to: number) =>
    Effect.gen(function*() {
      let times = 0
      const { residual, ...rest } = pull({ params: [12], scale: [2], at: rail, to: byRail(to, 0) })
      yield* solved(layer, { ...rest, residual: (q) => (times++, residual(q)) })
      return times
    })

  it.effect("Levenberg-Marquardt: three rounds, each a slope and where it lands", () =>
    Effect.gen(function*() {
      // Damped by a thousandth, and by a third as much each round after, 36 px are 0.036, then 0.000012, then nothing.
      expect(yield* asked(Drag.layerLevenbergMarquardt, 30)).toBeLessThanOrEqual(7)
      expect(yield* asked(Drag.layerLevenbergMarquardt, -6)).toBeLessThanOrEqual(7)
    }))

  it.effect("COBYLA: half the way, then the other half, and one look the wrong way where it is back", () =>
    Effect.gen(function*() {
      // The start for the solve and for its search, half way, all of it, and the end twice.
      expect(yield* asked(Drag.layerCobyla, 30)).toBeLessThanOrEqual(6)
      expect(yield* asked(Drag.layerCobyla, -6)).toBeLessThanOrEqual(7)
    }))
})
