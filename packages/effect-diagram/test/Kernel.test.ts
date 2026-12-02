/** Kernel: resumable runs, stepped to the end with no runtime or in slices under `Budget`, capped by `maxUnits`. */
import { describe, expect, it } from "@effect/vitest"
import * as Kernel from "effect-diagram/Kernel"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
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

describe("Kernel.runSync", () => {
  it("runs to the end with no runtime", () => {
    expect(Result.getOrThrow(Kernel.runSync(Kernel.done("now")))).toBe("now")
    expect(Result.getOrThrow(Kernel.runSync(count(50_000)))).toBe(50_000)
    expect(Result.getOrThrow(Kernel.runSync(Kernel.map(count(10), (n) => n * 2)))).toBe(20)
    expect(Result.getOrThrow(Kernel.runSync(Kernel.flatMap(count(10), (n) => count(n + 5))))).toBe(15)
    expect(Result.getOrThrow(Kernel.runSync(Kernel.best([count(3), count(1), count(2)], (n) => n)))).toBe(1)
  })

  it("fails too-large past maxUnits", () => {
    const r = Kernel.runSync(count(1_000), { maxUnits: 100 })
    expect(Result.isFailure(r) && r.failure).toMatchObject({ code: "too-large", severity: "error", expected: 100 })
  })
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
