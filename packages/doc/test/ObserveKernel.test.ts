/**
 * Kernel, observed: each batch of cooperative work told as a `KernelSlice` (its units, its time against the budget's,
 * the quantum after it, whether the work finished with it), and with a sink that takes none, the same work gives the
 * same result and nothing is told.
 */
import * as Kernel from "@effect-diagram/doc/Kernel"
import * as Observe from "@effect-diagram/doc/Observe"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Clock from "effect/Clock"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as TestClock from "effect/testing/TestClock"
import { hand } from "./hand.ts"

/** The library's events this file tells apart. */
const isKernelSlice = /*#__PURE__*/ Data.taggedEnum<Observe.Event>().$is("KernelSlice")

/** A recorder that keeps every category. */
const recorder = Observe.make({ mask: Observe.ALL, capacity: 100_000 })

/** The slices a recorder kept. */
const slicesOf = (kept: Observe.FlightRecorder) =>
  Array.flatMap(kept.snapshot(), ({ event }) => (isKernelSlice(event) ? [event] : []))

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
      // One step of 10 ms that finishes the work: a slice of 10 ms, over the 4 ms budget.
      const timed = Kernel.cooperative({
        init: () => ({}),
        step: () => {
          hand.at += 10_000_000n
          return { units: 1, done: 1 }
        }
      })
      yield* timed.pipe(Effect.provideService(Clock.Clock, far), Observe.withSink(kept))
      expect(Array.map(slicesOf(kept), (s) => [s.ms, s.overrun, s.done])).toEqual([[10, true, true]])
    }))

  it.effect("tells nothing to a sink that does not take KERNEL", () =>
    Effect.gen(function*() {
      const wide = yield* Observe.make({ mask: Observe.WIDE })
      const clock = hand(yield* TestClock.testClockWith(Effect.succeed))
      expect(yield* taking(clock, [0, 0]).pipe(Observe.withSink(wide))).toBe(2)
      expect(wide.written).toBe(0)
    }))
})
