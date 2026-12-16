/** Kernel: resumable runs and their combinators, run in slices under `Budget`, capped by `maxUnits`. */
import { describe, expect, it } from "@effect/vitest"
import * as Kernel from "effect-diagram/Kernel"
import * as Array from "effect/Array"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Stream from "effect/Stream"
import * as TestClock from "effect/testing/TestClock"
import { hand, spend } from "./hand.ts"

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

describe("Kernel.drain and Kernel.tap", () => {
  it("drain runs a run to its end within maxUnits, or gives none when they run out first", () => {
    expect(Kernel.drain(count(10), 10)).toEqual(Option.some(10))
    expect(Kernel.drain(Kernel.done("now"), 1)).toEqual(Option.some("now"))
    // 10 counts in 9 units do not finish: none, not a half-done count.
    expect(Kernel.drain(count(10), 9)).toEqual(Option.none())
    expect(Kernel.drain(0)(count(10))).toEqual(Option.none())
    // A run that reports no units is charged one a step, so it stops at the cap rather than spinning.
    let steps = 0
    const idle: Kernel.Run<never> = {
      units: 0,
      step: () => {
        steps++
        return undefined
      }
    }
    expect(Kernel.drain(idle, 5)).toEqual(Option.none())
    expect(steps).toBe(5)
  })

  it("tap sees each best-so-far a step leaves unfinished, and passes the run through unchanged", () => {
    const seen: Array<number> = []
    const tapped = Kernel.tap(count(10), (n: number) => seen.push(n))
    expect(tapped.step(3)).toBeUndefined()
    expect(tapped.step(4)).toBeUndefined()
    expect(tapped.units).toBe(7)
    expect(tapped.peek?.()).toBe(7)
    // The step that finishes gives the output, not a peek.
    expect(tapped.step(10)).toBe(10)
    expect(seen).toEqual([3, 7])
    // A run with nothing to peek calls nothing.
    const quiet: Array<string> = []
    const blind = Kernel.make({
      init: () => ({ i: 0 }),
      step: (s) => (s.i++, { units: 1, done: s.i > 2 ? "x" : undefined })
    })
    expect(Kernel.drain(Kernel.tap(blind, (x: string) => quiet.push(x)), 10)).toEqual(Option.some("x"))
    expect(quiet).toEqual([])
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
      expect(Array.every(steps.slice(0, -1), (s) => s._tag === "Partial" && s.value < 50_000)).toBe(true)
      // On the TestClock each slice takes no time, so the slices are the same every run: 2,000 units, then 4 times more.
      expect(Array.map(steps, (s) => s.units)).toEqual([2_000, 10_000, 42_000, 50_000])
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

/**
 * A run that takes every unit it is given, recording each step's units, and finishes after as many steps as `took`
 * has entries: each step first does `took[i]` (moves a clock, spends real time).
 */
const recorded = (budgets: Array<number>, took: ReadonlyArray<() => void>): Kernel.Run<number> =>
  Kernel.make({
    init: () => null,
    step: (_, budget) => {
      took[budgets.length]?.()
      budgets.push(budget)
      return { units: budget, done: budgets.length >= took.length ? budgets.length : undefined }
    }
  })

describe("Kernel's slices, timed by the fiber's Clock", () => {
  it.effect("on a TestClock no one moves, slices take no time: the units per slice grow fourfold, to the cap", () =>
    Effect.gen(function*() {
      // Each step spends 1.5 ms of real time in a slice of 1 ms: the wall clock would shrink the slices.
      const budgets: Array<number> = []
      yield* Kernel.run(recorded(budgets, globalThis.Array.from({ length: 8 }, () => () => spend(1.5))), "still").pipe(
        Effect.provideService(Kernel.Budget, { sliceMs: 1, maxParts: 2_000, maxSource: 200_000 })
      )
      expect(budgets).toEqual([2_000, 8_000, 32_000, 128_000, 512_000, 1_000_000, 1_000_000, 1_000_000])
    }))

  it.effect("slices that take longer than sliceMs shrink their units, to the floor; quicker ones grow them", () =>
    Effect.gen(function*() {
      const clock = hand(yield* TestClock.testClockWith(Effect.succeed))
      const taking = (ms: number) => () => clock.move(ms)
      // 8 ms of a 4 ms slice: half the units next time, down to 100.
      const slow: Array<number> = []
      yield* Kernel.run(recorded(slow, globalThis.Array.from({ length: 7 }, () => taking(8))), "slow").pipe(
        Effect.provideService(Clock.Clock, clock.clock)
      )
      expect(slow).toEqual([2_000, 1_000, 500, 250, 125, 100, 100])
      // Each slice's time sets the next one's units: 8 ms halves them, none or 1 ms quadruples, 4 ms keeps, 2 ms doubles.
      const mixed: Array<number> = []
      yield* Kernel.sliced(recorded(mixed, Array.map([8, 8, 0, 1, 4, 2, 0], taking)), Kernel.limits()).pipe(
        Effect.provideService(Clock.Clock, clock.clock)
      )
      expect(mixed).toEqual([2_000, 1_000, 500, 2_000, 8_000, 8_000, 16_000])
    }))
})
