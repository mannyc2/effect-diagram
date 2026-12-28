/**
 * `Layout.solveAll`'s own promises, against a solver that only counts: each distinct request (`Equal.equals`) solved
 * once, where it is first met, and every request answered in its place; no more than 8 in flight unless it is told
 * otherwise, a batch that is larger still filled; and its callers, though they share a resolver, each answered by their
 * own solver.
 */
import * as Layout from "@effect-diagram/layout/Layout"
import * as Solver from "@effect-diagram/layout/Solver"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Equal from "effect/Equal"
import * as Fiber from "effect/Fiber"
import * as Number from "effect/Number"
import * as TestClock from "effect/testing/TestClock"
import { edge, node, SPACING } from "./fixtures.ts"

/** A request told apart from the others by its edges; made anew each time, so equal ones are not one object. */
const request = (k: number): Solver.Request => ({
  kind: "layered",
  spacing: SPACING,
  direction: "TB",
  nodes: Array.map(Array.range(0, 41), (i) => node(`n${i}`)),
  edges: Array.map(Array.range(0, k), (i) => edge(`n${i}`, `n${i + 1}`)),
  groups: [],
  rules: []
})

/** A solver that takes 10 ms to place a request as wide as it has edges (and `more`), and what it was asked. */
const counting = (more = 0) => {
  const seen = { asked: Array.empty<number>(), now: 0, most: 0 }
  const solver = Solver.Solver.of({
    capabilities: { honours: new Set(), interactive: false, incremental: false, deterministic: true },
    solve: (r) =>
      Effect.gen(function*() {
        seen.asked.push(r.edges.length)
        seen.most = Math.max(seen.most, ++seen.now)
        yield* Effect.sleep(10)
        seen.now--
        const none = new Float64Array(0)
        return { width: r.edges.length + more, height: 0, x: none, y: none, routes: [], groups: none, unmet: [] }
      })
  })
  return { seen, solver }
}

/** `solveAll` over a solver, run to its end. */
const solved = (
  solver: ReturnType<typeof counting>["solver"],
  requests: ReadonlyArray<Solver.Request>,
  options?: Layout.SolveAllOptions
) =>
  Effect.gen(function*() {
    const fiber = yield* Effect.forkChild(
      Effect.provideService(Layout.solveAll(requests, options), Solver.Solver, solver)
    )
    yield* TestClock.adjust(10_000)
    return Array.map(yield* Fiber.join(fiber), (p) => p.width)
  })

describe("solveAll", () => {
  it.effect("solves each distinct request once, where it is first met, and answers every one in its place", () =>
    Effect.gen(function*() {
      const { seen, solver } = counting()
      const picks = [3, 1, 3, 0, 1, 1, 5, 0, 3]
      const requests = Array.map(picks, request)
      const widths = yield* solved(solver, requests, { concurrency: 1 })
      expect(widths).toEqual(Array.map(picks, Number.increment))
      const kept = Array.dedupeWith(requests, Equal.equals)
      expect(seen.asked).toEqual(Array.map(kept, (r) => r.edges.length))
      expect(yield* solved(solver, [])).toEqual([])
    }))

  it.effect("has 8 in flight at most unless told, a larger batch filled, and what it is told kept to", () =>
    Effect.gen(function*() {
      const requests = Array.map(Array.range(0, 39), request)
      const most = (options?: Layout.SolveAllOptions) =>
        Effect.gen(function*() {
          const { seen, solver } = counting()
          expect(yield* solved(solver, requests, options)).toEqual(Array.map(requests, (r) => r.edges.length))
          return seen.most
        })
      expect(yield* most()).toBe(8)
      expect(yield* most({ batch: 4 })).toBe(8)
      expect(yield* most({ batch: 16 })).toBe(16)
      expect(yield* most({ concurrency: 3 })).toBe(3)
      expect(yield* most({ concurrency: 40 })).toBe(40)
    }))

  it.effect("answers calls at once each by its own solver", () =>
    Effect.gen(function*() {
      const requests = Array.map([0, 1, 2], request)
      const one = counting()
      const two = counting(100)
      const all = yield* Effect.all(
        [solved(one.solver, requests), solved(two.solver, requests), solved(one.solver, requests)],
        { concurrency: 3 }
      )
      expect(all).toEqual([[1, 2, 3], [101, 102, 103], [1, 2, 3]])
      expect([one.seen.asked.length, two.seen.asked.length]).toEqual([6, 3])
    }))
})
