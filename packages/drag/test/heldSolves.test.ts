/**
 * Many constraints at once: numbers held in a polygon with more sides than numbers, its sides and the two numbers' ways
 * slanted and of unlike scales, the pointer in it or far past a side or a corner. The nearest point a convex polygon has
 * is the pointer, its foot on a side, or a corner, so each answer is worked without a solver. Shapes and pointers are
 * drawn from a seed.
 */
import * as Drag from "@effect-diagram/drag/Drag"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import { missOf, type Numbers, pull, solved, solvers } from "./pulls.ts"

type Place = readonly [x: number, y: number]

/** A side's way out, as an angle, how far it is from the middle in px, and its constraint's units a px. */
interface Side {
  readonly out: number
  readonly far: number
  readonly steep: number
}

interface Held {
  readonly name: string
  readonly at: (q: Numbers) => Place
  /** How far past the sides a point is: at most 0 within them. */
  readonly past: (p: Place) => number
  readonly nearest: Place
  readonly problem: (from: Place) => Drag.VaryProblem
}

const apart = (a: Place, b: Place): number => Math.hypot(a[0] - b[0], a[1] - b[1])

const HELD: ReadonlyArray<Held> = (() => {
  let seed = 7
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647
  const between = (a: number, b: number) => a + (b - a) * random()
  return Array.makeBy(60, (k): Held => {
    const n = 3 + Math.floor(5 * random())
    const sides = Array.makeBy(n, (i): Side => ({
      out: (2 * Math.PI * (i + between(0, 0.6))) / n,
      far: between(15, 60),
      steep: between(0.1, 9)
    }))
    const scale = [between(0.3, 6), between(20, 90)] as const
    const turn = 0.3 + between(0.5, 2.6)
    const a = scale[0] * Math.cos(0.3)
    const d = scale[0] * Math.sin(0.3)
    const b = scale[1] * Math.cos(turn)
    const e = scale[1] * Math.sin(turn)
    const at = ([u = 0, v = 0]: Numbers): Place => [a * u + b * v, d * u + e * v]
    const beyond = (s: Side, [x, y]: Place) => x * Math.cos(s.out) + y * Math.sin(s.out) - s.far
    const past = (p: Place) => Number.ReducerMax.combineAll(Array.map(sides, (s) => beyond(s, p)))
    const far = between(20, 300)
    const way = between(0, 2 * Math.PI)
    const to: Place = [far * Math.cos(way), far * Math.sin(way)]
    const feet = Array.map(sides, (s): Place => {
      const h = beyond(s, to)
      return [to[0] - h * Math.cos(s.out), to[1] - h * Math.sin(s.out)]
    })
    const corners = Array.flatMap(
      sides,
      (s) =>
        Array.map(Array.filter(sides, (t) => Math.abs(Math.sin(t.out - s.out)) > 1e-3), (t): Place => {
          const det = Math.sin(t.out - s.out)
          return [
            (s.far * Math.sin(t.out) - t.far * Math.sin(s.out)) / det,
            (t.far * Math.cos(s.out) - s.far * Math.cos(t.out)) / det
          ]
        })
    )
    const within = Array.filter([to, ...feet, ...corners], (p) => past(p) < 1e-9)
    return {
      name: `${k}: ${n} sides, the pointer ${Math.round(far)} px out`,
      at,
      past,
      nearest: Array.reduce(within, [Infinity, 0] as Place, (p, q) => (apart(q, to) < apart(p, to) ? q : p)),
      problem: (from) =>
        pull({
          params: [(e * from[0] - b * from[1]) / (a * e - b * d), (a * from[1] - d * from[0]) / (a * e - b * d)],
          scale,
          at,
          to,
          constraints: Array.map(sides, (s) => (q) => s.steep * beyond(s, at(q)))
        })
    }
  })
})()

/** Within every polygon, off its middle; and past one of its sides at least. */
const FROM: ReadonlyArray<readonly [name: string, from: Place]> = [["within them", [-6, 8]], ["past them", [66, -61]]]

for (const [from, start] of FROM) {
  describe(`COBYLA, from ${from}`, () => {
    it.effect.each(HELD)(
      "answers the nearest point: $name",
      ({ at, nearest, past, problem }) =>
        Effect.gen(function*() {
          const p = at(yield* solved(Drag.layerCobyla, problem(start)))
          expect(apart(p, nearest), `${p[0]}, ${p[1]} for ${nearest[0]}, ${nearest[1]}`).toBeLessThan(0.01)
          expect(past(p)).toBeLessThan(0.01)
        })
    )

    it.effect("asks where the point is some 30 times a solve", () =>
      Effect.gen(function*() {
        let asked = 0
        for (const { problem } of HELD) {
          const { residual, ...rest } = problem(start)
          yield* solved(Drag.layerCobyla, { ...rest, residual: (q) => (asked++, residual(q)) })
        }
        expect(asked / HELD.length).toBeLessThan(36)
      }))
  })
}

describe("Levenberg-Marquardt, from within them", () => {
  it.effect.each(HELD)("comes nearer, and goes past none: $name", ({ at, past, problem }) =>
    Effect.gen(function*() {
      const p = problem([-6, 8])
      const q = yield* solved(Drag.layerLevenbergMarquardt, p)
      expect(missOf(p, q)).toBeLessThan(missOf(p, p.params))
      expect(past(at(q))).toBeLessThan(1e-4)
    }))
})

describe("held by three at once", () => {
  for (const [solver, layer] of solvers) {
    it.effect(`${solver}: three numbers in a box, their sum held too`, () =>
      Effect.gen(function*() {
        // (100a + 50c, 80b + 40c) toward (160, 130): c is 0.6 and a 0.5, the most they may be, and b what the sum leaves.
        const problem = pull({
          params: [0, 0, 0],
          scale: [100, 80, Math.hypot(50, 40)],
          at: ([a = 0, b = 0, c = 0]) => [100 * a + 50 * c, 80 * b + 40 * c],
          to: [160, 130],
          constraints: [
            ([a = 0]) => a - 0.5,
            ([, b = 0]) => b - 0.7,
            ([, , c = 0]) => c - 0.6,
            ([a = 0, b = 0, c = 0]) => a + b + c - 1.5
          ]
        })
        const q = yield* solved(layer, problem)
        for (const [i, x] of [0.5, 0.4, 0.6].entries()) expect(q[i]).toBeCloseTo(x, 5)
      }))
  }
})
