/**
 * Three numbers held both ways at once, one more than a point has axes: what they draw is a six-sided figure, and either
 * `VarySolver` stays within it. Figures and pointers are drawn from a seed.
 */
import * as Drag from "@effect-diagram/drag/Drag"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import { missOf, type Numbers, pull, solved } from "./pulls.ts"

type Place = readonly [x: number, y: number]

/** Further than any other. */
const NOWHERE: Place = [Infinity, 0]
const apart = (a: Place, b: Place): number => Math.hypot(a[0] - b[0], a[1] - b[1])

describe("three numbers held both ways at once", () => {
  // The points three numbers draw, each within its own bounds, are a six-sided figure: each number's way is two of its
  // sides, as far out as the others reach. The nearest is the pointer, its foot on a side or a corner.
  interface Six {
    readonly name: string
    readonly problem: (from: Numbers) => Drag.VaryProblem
    readonly at: (q: Numbers) => Place
    readonly nearest: Place
  }
  const SIXES: ReadonlyArray<Six> = (() => {
    let seed = 11
    const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647
    const between = (a: number, b: number) => a + (b - a) * random()
    return Array.makeBy(40, (k): Six => {
      // Ways of unlike lengths at least a fifth of a turn or so from each other, and how far each number goes.
      const turn = between(0, Math.PI)
      const ways = Array.makeBy(3, (i): Place => {
        const angle = turn + (Math.PI * (i + between(0, 0.5))) / 3
        const long = [between(0.5, 4), between(10, 30), between(60, 120)][i] ?? 1
        return [long * Math.cos(angle), long * Math.sin(angle)]
      })
      const reach = Array.map(ways, (w) => between(20, 60) / Math.hypot(...w))
      const at = (q: Numbers): Place => [
        Number.sumAll(Array.map(ways, (w, i) => w[0] * (q[i] ?? 0))),
        Number.sumAll(Array.map(ways, (w, i) => w[1] * (q[i] ?? 0)))
      ]
      const sides = Array.flatMap(ways, (w) => {
        const long = Math.hypot(...w)
        const out: Place = [-w[1] / long, w[0] / long]
        const far = Number.sumAll(Array.map(ways, (v, i) => Math.abs(v[0] * out[0] + v[1] * out[1]) * (reach[i] ?? 0)))
        const back: Place = [-out[0], -out[1]]
        return [{ out, far }, { out: back, far }]
      })
      const past = (p: Place) =>
        Number.ReducerMax.combineAll(Array.map(sides, (s) => p[0] * s.out[0] + p[1] * s.out[1] - s.far))
      const away = between(30, 260)
      const way = between(0, 2 * Math.PI)
      const to: Place = [away * Math.cos(way), away * Math.sin(way)]
      const feet = Array.map(sides, (s): Place => {
        const h = to[0] * s.out[0] + to[1] * s.out[1] - s.far
        return [to[0] - h * s.out[0], to[1] - h * s.out[1]]
      })
      const corners = Array.flatMap(
        [-1, 1],
        (a) =>
          Array.flatMap(
            [-1, 1],
            (b) => Array.map([-1, 1], (c) => at([a * (reach[0] ?? 0), b * (reach[1] ?? 0), c * (reach[2] ?? 0)]))
          )
      )
      const within = Array.filter([to, ...feet, ...corners], (p) => past(p) < 1e-9)
      return {
        name: `${k}: the pointer ${Math.round(away)} px out`,
        at,
        nearest: Array.reduce(within, NOWHERE, (p, q) => (apart(q, to) < apart(p, to) ? q : p)),
        problem: (from) =>
          pull({
            params: Array.map(from, (x, i) => x * (reach[i] ?? 0)),
            scale: Array.map(ways, (w) => Math.hypot(...w)),
            at,
            to,
            constraints: Array.flatMap([0, 1, 2], (i) => [
              (q: Numbers) => (q[i] ?? 0) - (reach[i] ?? 0),
              (q: Numbers) => -(reach[i] ?? 0) - (q[i] ?? 0)
            ])
          })
      }
    })
  })()

  // As shares of each number's reach: off the middle, and in a corner of all three.
  for (const [from, start] of [["within", [0.3, -0.2, 0.1]], ["from a corner", [1, -1, 1]]] as const) {
    it.effect.each(SIXES)(
      `COBYLA, ${from}, answers the nearest: $name`,
      ({ at, nearest, problem }) =>
        Effect.gen(function*() {
          const p = problem(start)
          const q = yield* solved(Drag.layerCobyla, p)
          expect(apart(at(q), nearest)).toBeLessThan(0.01)
          for (const c of p.constraints) expect(c(q)).toBeLessThanOrEqual(1e-6)
        })
    )

    it.effect.each(SIXES)(
      `Levenberg-Marquardt, ${from}, comes no further and goes past none: $name`,
      ({ problem }) =>
        Effect.gen(function*() {
          const p = problem(start)
          const q = yield* solved(Drag.layerLevenbergMarquardt, p)
          expect(missOf(p, q)).toBeLessThanOrEqual(missOf(p, p.params))
          for (const c of p.constraints) expect(c(q)).toBeLessThanOrEqual(1e-6)
        })
    )
  }
})
