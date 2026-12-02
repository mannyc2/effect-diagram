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
})
