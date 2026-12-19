/** Kernel: resumable runs and their combinators, run in slices under `Budget`, capped by `maxUnits`. */
import { describe, expect, it } from "@effect/vitest"
import * as Kernel from "effect-diagram/Kernel"
import * as Array from "effect/Array"
import * as Clock from "effect/Clock"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Option from "effect/Option"
import * as Scheduler from "effect/Scheduler"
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

/** Work that counts to `n` by the units it is given, showing its count; `took` first (a clock moved), each step. */
const counting = (
  n: number,
  took: () => void = () => {},
  priority?: number
): Effect.Effect<number, Kernel.BudgetExceeded> =>
  Kernel.cooperative({
    init: () => ({ i: 0 }),
    step: (state, budget) => {
      took()
      const k = Math.min(budget, n - state.i)
      state.i += k
      return { units: k, done: state.i >= n ? state.i : undefined }
    },
    peek: (state) => state.i,
    priority
  })

/** A budget of `maxUnits` units, with the other limits as they are. */
const capped = (maxUnits: number): Kernel.Limits => ({ ...Kernel.limits(), maxUnits })

describe("Kernel.cooperative", () => {
  it("runs to its end under Effect.runSync, yields and all, and starts afresh every time it is run", () => {
    const steps: Array<number> = []
    const work = counting(20_000, () => {
      steps.push(1)
      spend(0.2)
    }).pipe(Effect.provideService(Kernel.Budget, { ...Kernel.limits(), sliceMs: 0.05 }))
    // oxlint-disable-next-line no-restricted-properties -- that it ends under runSync is what is tested
    const run = () => Effect.runSync(work)
    expect(run()).toBe(20_000)
    const once = steps.length
    expect(once).toBeGreaterThan(1)
    expect(run()).toBe(20_000)
    expect(steps.length).toBeGreaterThan(once)
  })

  it.effect("work quicker than a slice never yields, however many batches it takes", () =>
    Effect.gen(function*() {
      // Nobody moves the TestClock: no time goes by, so a fiber waiting its turn gets none until the work is done.
      const order: Array<string> = []
      const other = yield* Effect.forkChild(Effect.sync(() => order.push("other")))
      order.push(`work ${yield* counting(50_000)}`)
      yield* Fiber.join(other)
      expect(order).toEqual(["work 50000", "other"])
    }))

  it.effect("longer work yields once sliceMs has gone by, and an interrupt lands there", () =>
    Effect.gen(function*() {
      const clock = hand(yield* TestClock.testClockWith(Effect.succeed))
      const started = yield* Deferred.make<void>()
      let steps = 0
      // 3 ms a batch in slices of 4 ms: it yields after every second batch.
      const work = counting(1e9, () => {
        steps++
        Deferred.doneUnsafe(started, Effect.void)
        clock.move(3)
      }).pipe(
        Effect.provideService(Kernel.Budget, capped(1e12)),
        Effect.provideService(Clock.Clock, clock.clock)
      )
      const fiber = yield* Effect.forkChild(work)
      yield* Deferred.await(started)
      yield* Fiber.interrupt(fiber)
      const ran = steps
      expect(ran).toBeGreaterThanOrEqual(2)
      expect(ran % 2).toBe(0)
      yield* Effect.yieldNow
      expect(steps).toBe(ran)
    }))

  it.effect("of work waiting its turn on one dispatcher, the lower priority goes on first", () =>
    Effect.gen(function*() {
      // A fiber's dispatcher is its own by default (effect 4.2.1): a priority orders the fibers that share one.
      const dispatcher = new Scheduler.MixedScheduler().makeDispatcher()
      const shared = Object.assign(new Scheduler.MixedScheduler(), { makeDispatcher: () => dispatcher })
      const clock = hand(yield* TestClock.testClockWith(Effect.succeed))
      const order: Array<string> = []
      const work = (name: string, priority: number) =>
        counting(3_000, () => {
          order.push(name)
          clock.move(4)
        }, priority)
      yield* Effect.all([work("background", 10), work("foreground", 0), work("drag", -10)], {
        concurrency: 3
      }).pipe(Effect.provideService(Clock.Clock, clock.clock), Effect.provideService(Scheduler.Scheduler, shared))
      // Each does its first batch as it starts, then they go on by priority, not by who yielded first.
      expect(order).toEqual(["background", "foreground", "drag", "drag", "foreground", "background"])
    }))

  it.effect("Provisional is handed each new value its peek gives, and not the finished one", () =>
    Effect.gen(function*() {
      const seen: Array<unknown> = []
      const watched = Effect.provideService(Kernel.Provisional, (value: unknown) => void seen.push(value))
      expect(yield* counting(50_000).pipe(watched)).toBe(50_000)
      expect(seen).toEqual([2_000, 10_000, 42_000])
      // The same value peeked again is told once, and work with no best yet tells nothing.
      const still: Array<unknown> = []
      const steps = { n: 0 }
      yield* Kernel.cooperative<{ n: number }, string>({
        init: () => steps,
        step: (s, budget) => ({ units: budget, done: ++s.n > 4 ? "done" : undefined }),
        peek: (s) => (s.n === 1 ? undefined : "best")
      }).pipe(Effect.provideService(Kernel.Provisional, (value: unknown) => void still.push(value)))
      expect(still).toEqual(["best"])
    }))

  it.effect("fails with BudgetExceeded past maxUnits, a step that finishes over it or reports no units too", () =>
    Effect.gen(function*() {
      const under = (units: number) => Effect.provideService(Kernel.Budget, capped(units))
      expect(yield* counting(1_000).pipe(under(1_000))).toBe(1_000)
      const error = yield* Effect.flip(counting(50_000).pipe(under(1_000)))
      expect(error).toBeInstanceOf(Kernel.BudgetExceeded)
      expect(error).toMatchObject({ _tag: "BudgetExceeded", over: 1_000, max: 1_000 })
      const heavy = Kernel.cooperative({ init: () => null, step: () => ({ units: 10, done: "x" }) })
      expect(yield* Effect.flip(heavy.pipe(under(5)))).toMatchObject({ over: 10, max: 5 })
      let steps = 0
      const idle = Kernel.cooperative<null, never>({ init: () => null, step: () => (steps++, { units: 0 }) })
      expect(yield* Effect.flip(idle.pipe(under(5)))).toMatchObject({ over: 5, max: 5 })
      expect(steps).toBe(5)
    }))

  it.effect("the runs of a budget with a meter share its cap and its slice", () =>
    Effect.gen(function*() {
      const meter = { units: 0 }
      const twice = Effect.andThen(counting(600), counting(600))
      const error = yield* Effect.flip(twice.pipe(Effect.provideService(Kernel.Budget, { ...capped(1_000), meter })))
      expect(error).toMatchObject({ over: 1_000, max: 1_000 })
      expect(meter.units).toBe(1_000)
      // With none, each has the cap to itself.
      expect(yield* twice.pipe(Effect.provideService(Kernel.Budget, capped(1_000)))).toBe(600)
      // Runs of 3 ms each, none as long as a slice: together they are, so the second yields.
      const clock = hand(yield* TestClock.testClockWith(Effect.succeed))
      const order: Array<string> = []
      const work = (name: string) =>
        counting(3_000, () => {
          order.push(name)
          clock.move(1.5)
        })
      const draw = Effect.andThen(work("first"), work("second")).pipe(
        Effect.provideService(Kernel.Budget, { ...Kernel.limits(), meter: { units: 0 } }),
        Effect.provideService(Clock.Clock, clock.clock)
      )
      yield* Effect.all([draw, Effect.sync(() => order.push("other"))], { concurrency: 2 })
      expect(order).toEqual(["first", "first", "second", "other", "second"])
    }))
})
