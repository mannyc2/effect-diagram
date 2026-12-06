/** Kernel: resumable runs and their combinators, run in slices under `Budget`, capped by `maxUnits`. */
import { describe, expect, it } from "@effect/vitest"
import * as Kernel from "effect-diagram/Kernel"
import * as Effect from "effect/Effect"
import * as Stream from "effect/Stream"

/** A run that counts to `n`, one unit per count; its best output so far is the count. */
const count = (n: number): Kernel.Run<number> =>
  Kernel.make({
    init: () => ({ i: 0 }),
    step: (state, budget) => {
      const k = Math.min(budget, n - state.i)
      state.i += k
      return { units: k, done: state.i >= n ? state.i : undefined }
    },
    peek: (state) => state.i
  })

describe("Kernel's combinators", () => {
  it.effect("done, map, flatMap and best run to their output", () =>
    Effect.gen(function*() {
      expect(yield* Kernel.run(Kernel.done("now"), "done")).toBe("now")
      expect(yield* Kernel.run(Kernel.map(count(10), (n) => n * 2), "map")).toBe(20)
      expect(yield* Kernel.run(Kernel.flatMap(count(10), (n) => count(n + 5)), "flatMap")).toBe(15)
      expect(yield* Kernel.run(Kernel.best([count(3), count(1), count(2)], (n) => n), "best")).toBe(1)
    }))
})

describe("Kernel.run and Kernel.progress", () => {
  it.effect("run in slices under Budget", () =>
    Effect.gen(function*() {
      expect(yield* Kernel.run(count(50_000), "count")).toBe(50_000)
      const budget = { sliceMs: 4, maxParts: 2_000, maxSource: 200_000, maxUnits: 1_000 }
      const error = yield* Effect.flip(
        Kernel.run(count(50_000), "count").pipe(Effect.provideService(Kernel.Budget, budget))
      )
      expect(error.reason).toMatchObject({ _tag: "TooLarge", limit: "units", max: 1_000 })
      const steps = yield* Stream.runCollect(Kernel.progress(count(50_000), "count"))
      expect(steps.at(-1)).toEqual({ _tag: "Done", value: 50_000, units: 50_000 })
      expect(steps.slice(0, -1).every((s) => s._tag === "Partial" && s.value < 50_000)).toBe(true)
    }))

  it.effect("handles NaN scores, best.peek, empty best, flatMap budget, map.peek memo, and single-step cap", () =>
    Effect.gen(function*() {
      // NaN score normalizes to Infinity so finite 0 wins; peek returns best finished candidate, not first.
      const rNaN = Kernel.done({ v: "bad", score: NaN })
      const rHigh = Kernel.done({ v: "high", score: 10 })
      const rLow = Kernel.done({ v: "low", score: 0 })
      const rSlow = Kernel.map(count(50), (n) => ({ v: `slow-${n}`, score: 99 }))
      const b = Kernel.best([rHigh, rNaN, rLow, rSlow], (x) => x.score)
      expect(b.step(10)).toBeUndefined()
      expect(b.peek?.()).toEqual({ v: "low", score: 0 })
      expect(yield* Kernel.run(b, "best")).toEqual({ v: "low", score: 0 })
      // Empty best([]) fails promptly with TooLarge instead of looping forever.
      const emptyErr = yield* Effect.flip(
        Kernel.run(Kernel.best<number>([], (n) => n), "empty").pipe(
          Effect.provideService(Kernel.Budget, { sliceMs: 4, maxParts: 10, maxSource: 10, maxUnits: 10 })
        )
      )
      expect(emptyErr.reason._tag).toBe("TooLarge")
      // flatMap does not eagerly step the continuation when budget is already exhausted.
      let innerStepped = 0
      const fm = Kernel.flatMap(count(5), () =>
        Kernel.make({
          init: () => null,
          step: () => {
            innerStepped++
            return { units: 1, done: "ok" }
          }
        }))
      expect(fm.step(5)).toBeUndefined()
      expect(innerStepped).toBe(0)
      expect(fm.step(1)).toBe("ok")
      expect(innerStepped).toBe(1)
      // map.peek memoizes when inner peek is unchanged by Object.is.
      const mapped = Kernel.map(count(10), (n) => ({ n }))
      mapped.step(2)
      expect(mapped.peek?.()).toBe(mapped.peek?.())
      // slices enforces maxUnits even when a single step returns `done` immediately.
      const heavy = Kernel.make({ init: () => null, step: () => ({ units: 10, done: "x" }) })
      const capErr = yield* Effect.flip(
        Kernel.run(heavy, "heavy").pipe(
          Effect.provideService(Kernel.Budget, { sliceMs: NaN, maxParts: -1, maxSource: 10, maxUnits: 5.4 })
        )
      )
      expect(capErr.reason).toMatchObject({ _tag: "TooLarge", limit: "units", max: 5 })
    }))
})
