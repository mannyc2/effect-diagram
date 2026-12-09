/**
 * The slice loop `Kernel.run` and `Diagram.draw` share. It fails with plain numbers, not `Problem.DiagramError` (a
 * Schema class), so a page that only draws loads no Schema; `Kernel.run` makes the error.
 */
import type * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Plain from "./run.ts"

/**
 * `clock`'s time in milliseconds, by its monotonic reading: as fine as `performance.now` (the live clock reads that
 * in a page, and hrtime, the same source, under Bun and Node), and a `TestClock` sets it. Its wall-clock readings are
 * whole milliseconds (`currentTimeMillisUnsafe`), or jump where the wall clock is corrected (`currentTimeNanosUnsafe`).
 */
export const millis = (clock: Clock.Clock) => (): number => Number(clock.monotonicTimeNanosUnsafe()) / 1_000_000

/**
 * Runs in slices of about `sliceMs` by the fiber's `Clock`, yielding between them, so an interrupt lands within one
 * slice.
 */
export const sliced = <Out>(run: Plain.Run<Out>, budget: Plain.Limits): Effect.Effect<Out, Plain.Over> =>
  Effect.clockWith((clock) => {
    const next = Plain.slices(run, budget, millis(clock))
    const loop: Effect.Effect<Out, Plain.Over> = Effect.suspend(() => {
      const r = next()
      if (r === undefined) return Effect.andThen(Effect.yieldNow, loop)
      return "over" in r ? Effect.fail(r) : Effect.succeed(r.value)
    })
    return loop
  })
