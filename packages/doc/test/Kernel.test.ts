/** Kernel: plain work done in time slices under `Budget`, capped by `maxUnits`, showing its best output so far. */
import * as Kernel from "@effect-diagram/doc/Kernel"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Clock from "effect/Clock"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Scheduler from "effect/Scheduler"
import * as TestClock from "effect/testing/TestClock"
import { hand, spend } from "./hand.ts"

/**
 * Work that takes every unit it is given, recording each step's units, and finishes after as many steps as `took`
 * has entries: each step first does `took[i]` (moves a clock, spends real time).
 */
const recorded = (
  budgets: Array<number>,
  took: ReadonlyArray<() => void>
): Effect.Effect<number, Kernel.BudgetExceeded> =>
  Kernel.cooperative({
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
      yield* recorded(budgets, globalThis.Array.from({ length: 8 }, () => () => spend(1.5))).pipe(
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
      yield* recorded(slow, globalThis.Array.from({ length: 7 }, () => taking(8))).pipe(
        Effect.provideService(Clock.Clock, clock.clock)
      )
      expect(slow).toEqual([2_000, 1_000, 500, 250, 125, 100, 100])
      // Each slice's time sets the next one's units: 8 ms halves them, none or 1 ms quadruples, 4 ms keeps, 2 ms doubles.
      const mixed: Array<number> = []
      yield* recorded(mixed, Array.map([8, 8, 0, 1, 4, 2, 0], taking)).pipe(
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
      // Limits that are no such thing are made ones: a whole cap, and a slice that has a length.
      const odd = { sliceMs: NaN, maxParts: -1, maxSource: 10, maxUnits: 5.4 }
      expect(yield* Effect.flip(heavy.pipe(Effect.provideService(Kernel.Budget, odd)))).toMatchObject({ max: 5 })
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
