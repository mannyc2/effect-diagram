/**
 * What either `VarySolver` answers: the numbers that put the grabbed point under the pointer, or as near as the way and
 * the constraints let it, each worked by hand; the numbers it was given where there is none nearer or nothing to go by;
 * and how often it asks where the point is.
 */
import type * as Drag from "@effect-diagram/drag/Drag"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import {
  arm,
  byRail,
  byRing,
  excessOf,
  missOf,
  type Numbers,
  pull,
  rail,
  ring,
  skewed,
  SKEWED_SCALE,
  solved,
  solvers
} from "./pulls.ts"

/** Numbers alike to `digits` decimals. */
const close = (found: Numbers, wanted: Numbers, digits = 5) => {
  expect(found).toHaveLength(wanted.length)
  for (const [i, x] of wanted.entries()) {
    expect(found[i], `number ${i} of ${Array.join(Array.map(found, String), ", ")}`).toBeCloseTo(x, digits)
  }
}

interface Known {
  readonly name: string
  readonly problem: Drag.VaryProblem
  readonly answer: Numbers
  readonly digits?: number
}

const onRail = (to: readonly [number, number], constraints: Drag.VaryProblem["constraints"] = []) =>
  pull({ params: [12], scale: [2], at: rail, to, constraints })
const onRing = (turn: number, far: number, constraints: Drag.VaryProblem["constraints"] = []) =>
  pull({ params: [0.3], scale: [50], at: ring, to: byRing(turn, far), constraints })
/** From (1, 1), pulled to (25, 22), which the skewed bead reaches at (4, 7). */
const onSkewed = (constraints: Drag.VaryProblem["constraints"] = [], params: Numbers = [1, 1]) =>
  pull({ params, scale: SKEWED_SCALE, at: skewed, to: [25, 22], constraints })
const upTo = (i: number, most: number) => (q: Numbers) => (q[i] ?? 0) - most
const downTo = (i: number, least: number) => (q: Numbers) => least - (q[i] ?? 0)

const ONE: ReadonlyArray<Known> = [
  { name: "a rail, the pointer on it", problem: onRail(byRail(30, 0)), answer: [30] },
  { name: "a rail, the pointer 7 px to its left", problem: onRail(byRail(30, 7)), answer: [30] },
  { name: "a rail, the pointer 70 px to its right", problem: onRail(byRail(-18, -70)), answer: [-18] },
  {
    name: "a rail, the pointer past its upper end",
    problem: onRail(byRail(50, 9), [upTo(0, 37), downTo(0, -4)]),
    answer: [37]
  },
  {
    name: "a rail, the pointer past its lower end",
    problem: onRail(byRail(-20, 9), [upTo(0, 37), downTo(0, -4)]),
    answer: [-4]
  },
  { name: "a ring, the pointer 30 px outside it", problem: onRing(1.1, 80), answer: [1.1], digits: 2 },
  { name: "a ring, the pointer 30 px inside it", problem: onRing(-0.8, 20), answer: [-0.8], digits: 2 },
  { name: "a ring that stops short of the pointer", problem: onRing(1.6, 65, [upTo(0, 0.9)]), answer: [0.9] }
]

// Along a = 2 the bead is (14 + b, 3 + 3b), nearest at b = (11 + 3 · 19) / 10; along a + b = 6, at (22 - b, 4b - 1),
// b = (-3 + 4 · 23) / 17.
const TWO: ReadonlyArray<Known> = [
  { name: "a bead two numbers move", problem: onSkewed(), answer: [4, 7] },
  { name: "with the first held to 2", problem: onSkewed([upTo(0, 2)]), answer: [2, 6.8] },
  { name: "with the first held to 2 and the second to 5", problem: onSkewed([upTo(0, 2), upTo(1, 5)]), answer: [2, 5] },
  { name: "with their sum held to 6", problem: onSkewed([([a = 0, b = 0]) => a + b - 6]), answer: [13 / 17, 89 / 17] },
  {
    // Along b = 5 the bead is (15 + 2a, 20 - a), nearest at a = (2 · 10 - 2) / 5; the sum lets it be 1.5.
    name: "with three bounds, two of them met at the corner",
    problem: onSkewed([upTo(0, 2), upTo(1, 5), ([a = 0, b = 0]) => a + b - 6.5]),
    answer: [1.5, 5],
    digits: 4
  },
  {
    // Two discs of radius 50 px about 30 px to either side: they meet 40 px up and down.
    name: "where two discs meet, the pointer far below",
    problem: pull({
      params: [0, 0],
      scale: [4, 0.5],
      at: ([a = 0, b = 0]) => [20 + 4 * a, 30 + 0.5 * b],
      to: [20, 330],
      constraints: Array.map(
        [30, -30],
        (off) => ([a = 0, b = 0]: Numbers) => (4 * a - off) ** 2 + (0.5 * b) ** 2 - 2500
      )
    }),
    answer: [0, 80]
  },
  {
    name: "from numbers past a bound the pointer lies within",
    problem: onSkewed([upTo(1, 9)], [1, 12]),
    answer: [4, 7]
  },
  {
    name: "an arm, its hand within reach",
    problem: pull({ params: [0.2, 1.2], scale: [65, 30], at: arm, to: arm([0.4, 0.9]) }),
    answer: [0.4, 0.9]
  },
  {
    // Bent by 0.8 at least, the hand is √(3400 + 3000 cos 0.8) px from the shoulder at most: straight at the pointer.
    name: "an arm that may not straighten, the pointer past its reach",
    problem: pull({
      params: [0.2, 1.2],
      scale: [65, 30],
      at: arm,
      to: [30 + 200 * Math.cos(0.7), 20 + 200 * Math.sin(0.7)],
      constraints: [downTo(1, 0.8)]
    }),
    answer: [0.7 - Math.atan2(30 * Math.sin(0.8), 50 + 30 * Math.cos(0.8)), 0.8],
    digits: 3
  },
  {
    // The disc of radius 1 about (0, 0), pulled along (3, 4) from its middle.
    name: "two numbers in a disc, the pointer outside it",
    problem: pull({
      params: [0, 0.1],
      scale: [100, 100],
      at: ([u = 0, v = 0]) => [30 + 100 * u, 10 + 100 * v],
      to: [330, 410],
      constraints: [([u = 0, v = 0]) => u * u + v * v - 1]
    }),
    answer: [0.6, 0.8],
    digits: 3
  }
]

for (const [solver, layer] of solvers) {
  describe(`${solver}: the numbers that put the grabbed point nearest the pointer`, () => {
    it.effect.each([...ONE, ...TWO])("$name", ({ answer, digits, problem }) =>
      Effect.gen(function*() {
        const q = yield* solved(layer, problem)
        close(q, answer, digits)
        expect(excessOf(problem, q)).toBeLessThanOrEqual(1e-6)
      }))

    it.effect("three numbers for two axes: the pointer where they reach it, else the nearest their sum allows", () =>
      Effect.gen(function*() {
        // The point is (100a + 50c, 80b + 40c): 0.8x + y is 80(a + b + c), 40 at most, where 0.8 · 60 + 30 is 78. The
        // nearest is 38 / 1.64 back along (0.8, 1).
        const at = ([a = 0, b = 0, c = 0]: Numbers) => [100 * a + 50 * c, 80 * b + 40 * c] as const
        const problem = (most: number) =>
          pull({
            params: [0, 0, 0],
            scale: [100, 80, Math.hypot(50, 40)],
            at,
            to: [60, 30],
            constraints: [([a = 0, b = 0, c = 0]) => a + b + c - most]
          })
        expect(missOf(problem(2), yield* solved(layer, problem(2)))).toBeLessThan(1e-3)
        const [x, y] = at(yield* solved(layer, problem(0.5)))
        close([x, y], [60 - (0.8 * 38) / 1.64, 30 - 38 / 1.64], 2)
      }))

    it.effect("a number said to move it nothing: the other goes all the way", () =>
      Effect.gen(function*() {
        const problem = pull({ params: [0, 0], scale: [0, 1], at: ([, b = 0]) => [20, 30 + b], to: [50, 90] })
        expect((yield* solved(layer, problem))[1]).toBeCloseTo(60, 5)
      }))

    it.effect("numbers in the thousand millions, a thousandth of a px each: as near", () =>
      Effect.gen(function*() {
        // A bead on a rail of time, in ms: 60 000 of them are 60 px along (0.6, 0.8).
        const from = 1.7e9
        const at = ([t = 0]: Numbers) => [20 + 0.0006 * (t - from), 10 + 0.0008 * (t - from)] as const
        const problem = pull({ params: [from], scale: [0.001], at, to: at([from + 60_000]) })
        expect(missOf(problem, yield* solved(layer, problem))).toBeLessThan(1e-3)
      }))

    it.effect("a pointer a two-hundredth of a px off, where the way goes: there too", () =>
      Effect.gen(function*() {
        const problem = pull({ params: [12], scale: [2], at: rail, to: byRail(12.0025, 0) })
        expect((yield* solved(layer, problem))[0]).toBeCloseTo(12.0025, 6)
      }))

    it.effect("no numbers: none", () =>
      Effect.gen(function*() {
        expect(yield* solved(layer, pull({ params: [], scale: [], at: () => [0, 0], to: [3, 4] }))).toEqual([])
      }))
  })

  describe(`${solver}: the numbers it was given, themselves`, () => {
    const params = [2, 3]
    const drawn = (residual: Drag.VaryProblem["residual"], scale: Numbers = [1, 1]): Drag.VaryProblem => ({
      params,
      scale,
      residual,
      constraints: []
    })
    const cases: ReadonlyArray<{ readonly name: string; readonly problem: Drag.VaryProblem }> = [
      { name: "where they are under the pointer already", problem: drawn(() => [0, 0]) },
      { name: "where no number moves the point", problem: drawn(() => [40, 30]) },
      { name: "where their scales are nothing or no number", problem: drawn(() => [40, 30], [0, Number.NaN]) },
      { name: "where the miss across is no number", problem: drawn(() => [Number.NaN, 0]) },
      { name: "where the miss down is no number", problem: drawn(() => [0, Number.NaN]) },
      { name: "where the miss is endless", problem: drawn(() => [0, -Infinity]) }
    ]
    it.effect.each(cases)("$name", ({ problem }) => Effect.map(solved(layer, problem), (q) => expect(q).toBe(params)))

    it.effect("where they are the nearest their bounds allow", () =>
      Effect.gen(function*() {
        const corner = [2, 5]
        const q = yield* solved(layer, onSkewed([upTo(0, 2), upTo(1, 5)], corner))
        expect(q).toBe(corner)
      }))
  })

  describe(`${solver}: what is no number`, () => {
    it.effect("a point that is none past some numbers is gone toward no further than it is one", () =>
      Effect.gen(function*() {
        const problem = pull({
          params: [2, 3],
          scale: [1, 1],
          at: ([a = 0, b = 0]) => a > 5 ? [Number.NaN, Infinity] : [a, b],
          to: [10, 7]
        })
        const q = yield* solved(layer, problem)
        expect(Array.every(problem.residual(q), Number.isFinite)).toBe(true)
        expect(missOf(problem, q)).toBeLessThan(missOf(problem, [2, 3]))
      }))

    it.effect("a constraint that is none past some numbers holds them where it is one", () =>
      Effect.gen(function*() {
        const problem = pull({
          params: [2, 3],
          scale: [1, 1],
          at: ([a = 0, b = 0]) => [a, b],
          to: [10, 7],
          constraints: [([a = 0]) => a > 4 ? Number.NaN : -1]
        })
        const q = yield* solved(layer, problem)
        expect(q[0]).toBeLessThanOrEqual(4)
        expect(missOf(problem, q)).toBeLessThan(missOf(problem, [2, 3]))
      }))

    it.effect.each([
      { name: "no number", constraint: () => Number.NaN },
      { name: "endless", constraint: () => Infinity },
      { name: "flat and never met", constraint: () => 1 },
      { name: "no number past 4", constraint: ([a = 0]: Numbers) => (a > 4 ? Number.NaN : -1) }
    ])("a constraint that is $name still answers numbers", ({ constraint }) =>
      Effect.gen(function*() {
        const q = yield* solved(layer, onSkewed([constraint]))
        expect(q).toHaveLength(2)
        expect(Array.every(q, Number.isFinite)).toBe(true)
      }))
  })

  describe(`${solver}: how hard it works`, () => {
    /** How often a solve asks where the point is. */
    const asked = (problem: Drag.VaryProblem) =>
      Effect.gen(function*() {
        let times = 0
        yield* solved(layer, {
          ...problem,
          residual: (q) => {
            times++
            return problem.residual(q)
          }
        })
        return times
      })

    it.effect.each([...ONE, ...TWO])(
      "asks some 60 times a number at most, and as often again: $name",
      ({ problem }) =>
        Effect.gen(function*() {
          const times = yield* asked(problem)
          expect(times).toBeGreaterThan(1)
          expect(times).toBeLessThanOrEqual(60 * (problem.params.length + 1))
          expect(yield* asked(problem)).toBe(times)
        })
    )

    it.effect("asks once where the point is under the pointer", () =>
      Effect.map(asked(onSkewed([], [4, 7])), (times) => expect(times).toBe(1)))
  })
}
