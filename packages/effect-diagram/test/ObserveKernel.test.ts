/**
 * Kernel, observed: each time slice of a run told as a `KernelSlice` (its units, its time against the budget's, the
 * quantum after it, whether the run finished with it), each candidate `best` finishes as an `EngineRound`, and with no
 * sink, or one that takes neither, the same runs give the same results and nothing is told.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Kernel from "effect-diagram/Kernel"
import * as Observe from "effect-diagram/Observe"
import * as Array from "effect/Array"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Stream from "effect/Stream"
import * as TestClock from "effect/testing/TestClock"
import { hand } from "./hand.ts"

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

/** A recorder that keeps every category. */
const recorder = Observe.make({ mask: Observe.ALL, capacity: 100_000 })

/** The slices a recorder kept. */
const slicesOf = (kept: Observe.FlightRecorder) =>
  Array.flatMap(kept.snapshot(), ({ event }) => (event._tag === "KernelSlice" ? [event] : []))

/** The engine rounds a recorder kept. */
const roundsOf = (kept: Observe.FlightRecorder) =>
  Array.flatMap(kept.snapshot(), ({ event }) => (event._tag === "EngineRound" ? [event] : []))

describe("Kernel's slices, observed", () => {
  it.effect("run tells each slice: the units sum to the run's, the quantum grows on a TestClock, the last is done", () =>
    Effect.gen(function*() {
      const kept = yield* recorder
      const work = count(50_000)
      expect(yield* Kernel.run(work, "count").pipe(Observe.withSink(kept))).toBe(50_000)
      const slices = slicesOf(kept)
      const slice = { _tag: "KernelSlice", run: "count", ms: 0, budgetMs: 4, overrun: false } as const
      // No one moves the TestClock: each slice takes no time, so each next one is given four times the units.
      expect(slices).toEqual([
        { ...slice, slice: 0, units: 2_000, per: 8_000, done: false },
        { ...slice, slice: 1, units: 8_000, per: 32_000, done: false },
        { ...slice, slice: 2, units: 32_000, per: 128_000, done: false },
        { ...slice, slice: 3, units: 8_000, per: 128_000, done: true }
      ])
      expect(Number.sumAll(Array.map(slices, (s) => s.units))).toBe(work.units)
      // Each is filed under the run's span, the one span the loop runs in.
      const entries = kept.snapshot()
      expect(Array.every(entries, (e) => e.trace !== undefined && e.span === entries[0]?.span)).toBe(true)
    }))

  it.effect("a slice over sliceMs by the fiber's clock is an overrun, and shrinks the next one's units", () =>
    Effect.gen(function*() {
      const kept = yield* recorder
      const clock = hand(yield* TestClock.testClockWith(Effect.succeed))
      // Each step takes every unit it is given: the first 8 ms of a 4 ms slice, the next two 1 ms.
      const took = [8, 1, 1]
      const timed = Kernel.make({
        init: () => ({ i: 0 }),
        step: (state, budget) => {
          clock.move(took[state.i] ?? 0)
          state.i++
          return { units: budget, done: state.i >= took.length ? state.i : undefined }
        }
      })
      yield* Kernel.sliced(timed, Kernel.limits()).pipe(
        Effect.provideService(Clock.Clock, clock.clock),
        Effect.withSpan("outer"),
        Observe.withSink(kept)
      )
      // `sliced` has no name of its own: its run is the span it runs in.
      const slice = { _tag: "KernelSlice", run: "outer", budgetMs: 4 } as const
      expect(slicesOf(kept)).toEqual([
        { ...slice, slice: 0, units: 2_000, ms: 8, per: 1_000, overrun: true, done: false },
        { ...slice, slice: 1, units: 1_000, ms: 1, per: 4_000, overrun: false, done: false },
        { ...slice, slice: 2, units: 4_000, ms: 1, per: 4_000, overrun: false, done: true }
      ])
      // Outside any span, the run is `kernel/sliced`.
      const bare = yield* recorder
      yield* Kernel.sliced(count(10), Kernel.limits()).pipe(Observe.withSink(bare))
      expect(Array.map(slicesOf(bare), (s) => [s.run, s.units, s.done])).toEqual([["kernel/sliced", 10, true]])
    }))

  it.effect("in a span the tracer made off, a slice is filed under no trace, and the run keeps the span's name", () =>
    Effect.gen(function*() {
      const kept = yield* recorder
      yield* Kernel.run(count(10), "count").pipe(Effect.withTracerEnabled(false), Observe.withSink(kept))
      yield* Kernel.sliced(count(10), Kernel.limits()).pipe(
        Effect.withSpan("outer"),
        Effect.withTracerEnabled(false),
        Observe.withSink(kept)
      )
      expect(Array.map(slicesOf(kept), (s) => [s.run, s.units, s.done])).toEqual([["count", 10, true], [
        "outer",
        10,
        true
      ]])
      expect(Array.map(kept.snapshot(), (e) => [e.trace, e.span])).toEqual([[undefined, undefined], [
        undefined,
        undefined
      ]])
    }))

  it.effect("a slice is timed by the clock's monotonic nanoseconds to the nanosecond, however far past 2^53 they are", () =>
    Effect.gen(function*() {
      const kept = yield* recorder
      // Monotonic nanoseconds from 2^62: a `Number` of them alone is a multiple of 1,024 ns, and 10 ms from there
      // made a number before it is taken from the start would be 10.0009765625 ms.
      const hand = { at: 2n ** 62n }
      const far: Clock.Clock = {
        currentTimeMillisUnsafe: () => 0,
        currentTimeMillis: Effect.succeed(0),
        currentTimeNanosUnsafe: () => 0n,
        currentTimeNanos: Effect.succeed(0n),
        monotonicTimeNanosUnsafe: () => hand.at,
        monotonicTimeNanos: Effect.sync(() => hand.at),
        sleep: () => Effect.void
      }
      // One step of 10 ms that finishes the run: a slice of 10 ms, over the 4 ms budget.
      const timed = Kernel.make({
        init: () => ({}),
        step: () => {
          hand.at += 10_000_000n
          return { units: 1, done: 1 }
        }
      })
      yield* Kernel.sliced(timed, Kernel.limits()).pipe(Effect.provideService(Clock.Clock, far), Observe.withSink(kept))
      expect(Array.map(slicesOf(kept), (s) => [s.ms, s.overrun, s.done])).toEqual([[10, true, true]])
    }))

  it.effect("a run that goes over the units cap ends on a slice that is not done", () =>
    Effect.gen(function*() {
      const kept = yield* recorder
      const budget = { sliceMs: 4, maxParts: 2_000, maxSource: 200_000, maxUnits: 1_000 }
      const error = yield* Effect.flip(
        Kernel.run(count(50_000), "capped").pipe(Effect.provideService(Kernel.Budget, budget), Observe.withSink(kept))
      )
      expect(error.reason).toMatchObject({ _tag: "TooLarge", limit: "units", max: 1_000 })
      expect(slicesOf(kept)).toEqual([
        {
          _tag: "KernelSlice",
          run: "capped",
          slice: 0,
          units: 1_000,
          ms: 0,
          budgetMs: 4,
          per: 2_000,
          overrun: false,
          done: false
        }
      ])
    }))

  it.effect("progress tells the slices it streams, as run does", () =>
    Effect.gen(function*() {
      const kept = yield* recorder
      const steps = yield* Stream.runCollect(Kernel.progress(count(50_000), "stream")).pipe(Observe.withSink(kept))
      const slices = slicesOf(kept)
      expect(Array.map(slices, (s) => [s.run, s.slice, s.done])).toEqual([
        ["stream", 0, false],
        ["stream", 1, false],
        ["stream", 2, false],
        ["stream", 3, true]
      ])
      // The units each step reports are the slices' so far.
      let sum = 0
      expect(Array.map(slices, (s) => (sum += s.units))).toEqual(Array.map(steps, (s) => s.units))
    }))
})

describe("Kernel.cooperative, observed", () => {
  /** Work of one step a batch, each taking every unit it is given and `took` milliseconds of `clock`. */
  const taking = (clock: ReturnType<typeof hand>, took: ReadonlyArray<number>, name?: string) =>
    Kernel.cooperative({
      init: () => ({ i: 0 }),
      step: (state, budget) => {
        clock.move(took[state.i] ?? 0)
        state.i++
        return { units: budget, done: state.i >= took.length ? state.i : undefined }
      },
      name
    })

  it.effect("tells each batch: its units, its time against the budget's, the next one's units, the last done", () =>
    Effect.gen(function*() {
      const kept = yield* recorder
      const clock = hand(yield* TestClock.testClockWith(Effect.succeed))
      yield* taking(clock, [8, 1, 1]).pipe(
        Effect.provideService(Clock.Clock, clock.clock),
        Effect.withSpan("outer"),
        Observe.withSink(kept)
      )
      const slice = { _tag: "KernelSlice", run: "outer", budgetMs: 4 } as const
      expect(slicesOf(kept)).toEqual([
        { ...slice, slice: 0, units: 2_000, ms: 8, per: 1_000, overrun: true, done: false },
        { ...slice, slice: 1, units: 1_000, ms: 1, per: 4_000, overrun: false, done: false },
        { ...slice, slice: 2, units: 4_000, ms: 1, per: 4_000, overrun: false, done: true }
      ])
      // Each is filed under the span the work runs in.
      const entries = kept.snapshot()
      expect(Array.every(entries, (e) => e.trace !== undefined && e.span === entries[0]?.span)).toBe(true)
    }))

  it.effect("is named by its own name, else its span's, else kernel/sliced, and filed under no trace made off", () =>
    Effect.gen(function*() {
      const kept = yield* recorder
      const clock = hand(yield* TestClock.testClockWith(Effect.succeed))
      yield* taking(clock, [0], "named").pipe(Effect.withSpan("outer"), Observe.withSink(kept))
      yield* taking(clock, [0]).pipe(Observe.withSink(kept))
      yield* taking(clock, [0]).pipe(
        Effect.withSpan("outer"),
        Effect.withTracerEnabled(false),
        Observe.withSink(kept)
      )
      expect(Array.map(slicesOf(kept), (s) => s.run)).toEqual(["named", "kernel/sliced", "outer"])
      expect(Array.map(kept.snapshot(), (e) => e.trace === undefined)).toEqual([false, true, true])
    }))

  it.effect("work that goes over the units cap ends on a slice that is not done", () =>
    Effect.gen(function*() {
      const kept = yield* recorder
      const clock = hand(yield* TestClock.testClockWith(Effect.succeed))
      const error = yield* Effect.flip(
        taking(clock, [0, 0, 0], "capped").pipe(
          Effect.provideService(Kernel.Budget, { ...Kernel.limits(), maxUnits: 1_000 }),
          Observe.withSink(kept)
        )
      )
      expect(error).toMatchObject({ _tag: "BudgetExceeded", over: 1_000, max: 1_000 })
      expect(Array.map(slicesOf(kept), (s) => [s.run, s.units, s.done])).toEqual([["capped", 1_000, false]])
    }))

  it.effect("tells nothing to a sink that does not take KERNEL", () =>
    Effect.gen(function*() {
      const wide = yield* Observe.make({ mask: Observe.WIDE })
      const clock = hand(yield* TestClock.testClockWith(Effect.succeed))
      expect(yield* taking(clock, [0, 0]).pipe(Observe.withSink(wide))).toBe(2)
      expect(wide.written).toBe(0)
    }))
})

describe("Kernel.best, observed", () => {
  it.effect("tells each candidate it finishes, in order, with its score: one that scored no number as the worst", () =>
    Effect.gen(function*() {
      const kept = yield* recorder
      const runs = [count(3), count(1), Kernel.map(count(2), () => NaN)]
      expect(yield* Kernel.run(Kernel.best(runs, (n) => n, kept), "best")).toBe(1)
      const round = { _tag: "EngineRound", engine: "kernel/best", phase: "candidate" } as const
      expect(roundsOf(kept)).toEqual([
        { ...round, round: 0, value: 3 },
        { ...round, round: 1, value: 1 },
        { ...round, round: 2, value: globalThis.Number.MAX_VALUE }
      ])
    }))
})

describe("Kernel, unobserved", () => {
  it.effect("with no sink, or one that takes neither kernel nor solver, the same runs give the same and tell nothing", () =>
    Effect.gen(function*() {
      const plain = yield* Stream.runCollect(Kernel.progress(count(50_000), "count"))
      const wide = yield* Observe.make({ mask: Observe.WIDE })
      const watched = yield* Stream.runCollect(Kernel.progress(count(50_000), "count")).pipe(Observe.withSink(wide))
      expect(watched).toEqual(plain)
      const runs = () => [count(3), count(1), count(2)]
      expect(yield* Kernel.run(Kernel.best(runs(), (n) => n, wide), "best").pipe(Observe.withSink(wide))).toBe(
        yield* Kernel.run(Kernel.best(runs(), (n) => n), "best")
      )
      expect(wide.written).toBe(0)
    }))
})
