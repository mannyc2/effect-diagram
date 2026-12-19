/**
 * Powell's COBYLA (`internal/drag/cobyla.ts`) and the vary solver over it (`Drag.layerCobyla`). `minimize` alone,
 * with nothing of a drag about it, is held to the answers of the problems Powell tried it on (1994, §4), each known in
 * closed form, its constraints curved and coupled, some starts outside them; to the subproblem's two stages by hand;
 * and to values that are flat or no numbers. The solver is held to a miss known by hand with one, two and three
 * numbers, within constraints that couple them. The feel laws run under it in `../laws/drag-feel-real.test.ts`, and
 * whole drags in `./pinned.test.ts`.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import { minimize, type Program } from "../../../drag/src/internal/drag/cobyla.ts"
import type { VaryProblem } from "../../../drag/src/internal/drag/dragTypes.ts"
import { cobyla } from "../../../drag/src/internal/drag/services.ts"
import { trustStep } from "../../../drag/src/internal/drag/trustStep.ts"

type Numbers = ReadonlyArray<number>

const close = (found: Numbers, wanted: Numbers, digits: number) => {
  expect(found).toHaveLength(wanted.length)
  for (const [i, x] of wanted.entries()) expect(found[i]).toBeCloseTo(x, digits)
}

const searched = (start: Numbers, valuesAt: Program["valuesAt"], more: Partial<Program> = {}) =>
  minimize({ start, valuesAt, rhoBeg: 0.5, rhoEnd: 1e-6, budget: 2000, ...more })

const excess = (values: Numbers) => Math.max(0, ...Array.drop(values, 1))

describe("COBYLA on the problems Powell tried it on", () => {
  it("one number against its bound: (x - 3)² within x <= 2 is least at 2", () => {
    const { values, x } = searched([0], ([a = 0]) => [(a - 3) ** 2, a - 2])
    close(x, [2], 5)
    expect(excess(values)).toBeLessThan(1e-6)
  })

  it("a bowl with no constraint: 10(x + 1)² + y² is least at (-1, 0)", () => {
    close(searched([1, 1], ([a = 0, b = 0]) => [10 * (a + 1) ** 2 + b * b]).x, [-1, 0], 4)
  })

  it("within a disc: xy, where x² + y² <= 1, is -1/2 at (√½, -√½), from a start outside it", () => {
    const { values, x } = searched([1, 1], ([a = 0, b = 0]) => [a * b, a * a + b * b - 1])
    expect(values[0]).toBeCloseTo(-0.5, 6)
    expect(Math.abs(x[0] ?? 0)).toBeCloseTo(Math.SQRT1_2, 4)
    expect(excess(values)).toBeLessThan(1e-6)
  })

  it("within an ellipsoid: xyz, where x² + 2y² + 3z² <= 1, is -1 / (9√2)", () => {
    const { values } = searched([1, 1, 1], ([a = 0, b = 0, c = 0]) => [a * b * c, a * a + 2 * b * b + 3 * c * c - 1])
    expect(values[0]).toBeCloseTo(-1 / (9 * Math.SQRT2), 6)
    expect(excess(values)).toBeLessThan(1e-6)
  })

  it("a curve and a disc met at once: -x - y, where x² <= y and x² + y² <= 1, at (√½, √½)", () => {
    const { x } = searched([1, 1], ([a = 0, b = 0]) => [-a - b, a * a - b, a * a + b * b - 1])
    close(x, [Math.SQRT1_2, Math.SQRT1_2], 5)
  })

  it("two planes and a bowl: z is least at (0, -3, -3)", () => {
    const { x } = searched([1, 1, 1], ([a = 0, b = 0, c = 0]) => [
      c,
      -(5 * a - b + c),
      a * a + b * b + 4 * b - c,
      5 * a + b - c
    ])
    close(x, [0, -3, -3], 4)
  })

  it("Rosen and Suzuki's: four numbers, three curved constraints, -44 at (0, 1, 2, -1)", () => {
    const { values, x } = searched([1, 1, 1, 1], ([a = 0, b = 0, c = 0, d = 0]) => [
      a * a + b * b + 2 * c * c + d * d - 5 * a - 5 * b - 21 * c + 7 * d,
      a * a + b * b + c * c + d * d + a - b + c - d - 8,
      a * a + 2 * b * b + c * c + 2 * d * d - a - d - 10,
      2 * a * a + b * b + c * c + 2 * a - b - d - 5
    ])
    close(x, [0, 1, 2, -1], 4)
    expect(values[0]).toBeCloseTo(-44, 6)
  })

  it("stops on its budget, at the best point it valued", () => {
    let valued = 0
    const { values } = searched([1, 1], ([a = 0, b = 0]) => {
      valued++
      return [(a * a - b) ** 2 + (1 + a) ** 2]
    }, { budget: 20 })
    // A simplex mended and a step valued in one round may end one past it.
    expect(valued).toBeLessThanOrEqual(21)
    expect(values[0]).toBeLessThan(4)
  })
})

describe("COBYLA's subproblem, by hand", () => {
  it("with nothing in the way goes straight down, the whole radius", () => {
    close(trustStep([3, 4], [], [], 10), [-6, -8], 9)
  })

  it("slides along a constraint to the ball's edge", () => {
    // Down is (0, -1), held to y >= -3: along y = -3 nothing more is gained but by x's slope, to the ball of 5 at -4.
    close(trustStep([0.1, 1], [[0, -1]], [3], 5), [-4, -3], 9)
  })

  it("stops in a corner of two constraints", () => {
    close(trustStep([-1, -1], [[1, 0], [0, 1]], [1, 2], 100), [1, 2], 9)
  })

  it("restores a constraint the start is past before it goes down", () => {
    // x <= -2 from the start at 0: the step reaches x = -2 and goes down y along it, to the ball of √5 at -1.
    close(trustStep([1e-3, 1], [[1, 0]], [-2], Math.sqrt(5)), [-2, -1], 9)
  })

  it("out of reach of them all, leaves the largest excess least", () => {
    // x <= -2 and -x <= -2 cannot both be met: at x = 0 each is past by 2, less nowhere.
    expect(trustStep([0, 1], [[1, 0], [-1, 0]], [-2, -2], 1)[0]).toBeCloseTo(0, 2)
    // x <= -10 within a ball of 1: as far towards it as the ball goes.
    expect(trustStep([0, 1], [[1, 0]], [-10], 1)[0]).toBeCloseTo(-1, 2)
  })

  it("leaves out a constraint with no slope, and stays where the objective has none", () => {
    close(trustStep([0, 0], [[0, 0]], [-1], 1), [0, 0], 12)
  })
})

/** A vary's problem: the grabbed point drawn where `at` puts it, each number `scale` px a unit, pulled to `pointer`. */
const pulled = (
  params: Numbers,
  scale: Numbers,
  at: (q: Numbers) => readonly [number, number],
  pointer: readonly [number, number],
  constraints: VaryProblem["constraints"] = []
): VaryProblem => ({
  params,
  scale,
  residual: (q) => {
    const [x, y] = at(q)
    return [pointer[0] - x, pointer[1] - y]
  },
  constraints
})

const missOf = (p: VaryProblem, q: Numbers) => Math.hypot(...p.residual(q))

const excessAt = (p: VaryProblem, q: Numbers) => Math.max(0, ...Array.map(p.constraints, (c) => c(q)))

/** Solves, and holds the answer to what every solver owes: finite numbers within the constraints, no render at rest. */
const solved = (p: VaryProblem): Numbers => {
  const q = cobyla.solve(p)
  expect(Array.every(q, Number.isFinite)).toBe(true)
  expect(excessAt(p, q)).toBeLessThanOrEqual(1e-6)
  const again = cobyla.solve({ ...p, params: q })
  expect(Math.hypot(...Array.map(again, (x, i) => (x - (q[i] ?? 0)) * (p.scale[i] ?? 1)))).toBeLessThan(1e-4)
  return q
}

describe("Drag.layerCobyla's solve", () => {
  it("one number: the point on the track under the pointer, and the track's end past it", () => {
    const track = (x: number) =>
      pulled([150], [1], ([v = 0]) => [v, 50], [x, 80], [([v = 0]) => -v, ([v = 0]) => v - 300])
    close(solved(track(190)), [190], 6)
    close(solved(track(450)), [300], 6)
    close(solved(track(-40)), [0], 6)
  })

  it("two numbers on round joints: an arm's hand is put under the pointer", () => {
    const hand = ([s = 0, e = 0]: Numbers) =>
      [260 * Math.cos(s) + 260 * Math.cos(s + e), 260 * Math.sin(s) + 260 * Math.sin(s + e)] as const
    const p = pulled([-Math.PI / 4, Math.PI / 2], [367.7, 260], hand, [330, 60], [
      ([, e = 0]) => 0.8 - e,
      ([, e = 0]) => e - 2.2
    ])
    expect(missOf(p, solved(p))).toBeLessThan(1e-5)
  })

  it("a constraint round both numbers: the rim's point nearest the pointer, from on the rim", () => {
    const p = pulled([0.6, 0.8], [100, 100], ([u = 0, v = 0]) => [100 * u, 100 * v], [200, 200], [
      ([u = 0, v = 0]) => u * u + v * v - 1
    ])
    // The rim is held within its tolerance, so the point slides along it to within a hundredth of a px.
    close(solved(p), [Math.SQRT1_2, Math.SQRT1_2], 3)
  })

  it("a curve and a line at once: the corner where they cross", () => {
    // Up and right, held to v <= 1 - u² and v >= u: they cross where u² + u = 1, at (√5 - 1) / 2.
    const p = pulled([0, 0.5], [100, 100], ([u = 0, v = 0]) => [100 * u, 100 * v], [500, 100], [
      ([u = 0, v = 0]) => v - 1 + u * u,
      ([u = 0, v = 0]) => u - v
    ])
    const golden = (Math.sqrt(5) - 1) / 2
    close(solved(p), [golden, golden], 4)
  })

  it("three numbers for two axes, their sum held: the line's point nearest the pointer", () => {
    // The point is (100a + 50c, 100b + 50c), so its x + y is 100(a + b + c) <= 50: the nearest to (40, 30) is (30, 20).
    const at = ([a = 0, b = 0, c = 0]: Numbers) => [100 * a + 50 * c, 100 * b + 50 * c] as const
    const p = pulled([0, 0, 0], [100, 100, 70.71], at, [40, 30], [([a = 0, b = 0, c = 0]) => a + b + c - 0.5])
    const [x, y] = at(solved(p))
    expect(x).toBeCloseTo(30, 1)
    expect(y).toBeCloseTo(20, 1)
  })

  it("numbers past a constraint go back within it, then as near the pointer as it lets them", () => {
    // From (-0.5, 0), past both a >= 0 and a + b >= 1: the nearest to (0.1, 0) within them is (0.55, 0.45).
    const p = pulled([-0.5, 0], [100, 100], ([a = 0, b = 0]) => [100 * a, 100 * b], [10, 0], [
      ([a = 0]) => -a,
      ([a = 0, b = 0]) => 1 - a - b
    ])
    close(solved(p), [0.55, 0.45], 3)
  })
})

describe("Drag.layerCobyla where there is nothing to go by", () => {
  const params = [2, 3]
  const flat = (residual: VaryProblem["residual"], constraints: VaryProblem["constraints"] = []): VaryProblem => ({
    params,
    scale: [1, 1],
    residual,
    constraints
  })

  it("a point no number moves keeps the numbers it was given, themselves", () => {
    expect(cobyla.solve(flat(() => [40, 30]))).toBe(params)
    expect(cobyla.solve(flat(() => [0, 0]))).toBe(params)
    expect(cobyla.solve({ ...flat(() => [40, 30]), scale: [0, Number.NaN] })).toBe(params)
  })

  it("a miss that is no number at the start keeps them too", () => {
    for (const bad of [Number.NaN, Infinity, -Infinity]) {
      expect(cobyla.solve(flat(() => [bad, 0]))).toBe(params)
      expect(cobyla.solve(flat(() => [0, bad]))).toBe(params)
    }
  })

  it("no numbers at all: none", () => {
    expect(cobyla.solve({ params: [], scale: [], residual: () => [3, 4], constraints: [] })).toEqual([])
  })

  it("a miss that is no number past a point is kept from, the numbers going as far as it is one", () => {
    const p = flat(([a = 0, b = 0]) => (a > 5 ? [Number.NaN, Infinity] : [10 - a, 3 - b]))
    const q = cobyla.solve(p)
    expect(Array.every(q, Number.isFinite)).toBe(true)
    expect(Array.every(p.residual(q), Number.isFinite)).toBe(true)
    expect(missOf(p, q)).toBeLessThan(missOf(p, params))
  })

  it("a constraint that is no number, flat, or never met still answers finite numbers", () => {
    const pull = ([a = 0, b = 0]: Numbers) => [10 - a, 3 - b] as const
    for (const c of [() => Number.NaN, () => Infinity, () => 1, ([a = 0]: Numbers) => (a > 4 ? Number.NaN : -1)]) {
      expect(Array.every(cobyla.solve(flat(pull, [c])), Number.isFinite)).toBe(true)
    }
  })
})
