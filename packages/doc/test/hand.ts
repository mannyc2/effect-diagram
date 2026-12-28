/**
 * Time for the slicing tests. A `TestClock` moves only through `adjust` and `setTime`, effects that wait a turn, which
 * a run's step (plain code inside one slice) cannot run: `Effect.runSync` refuses them. So a step that must take time
 * moves a hand on the clock instead, and a step that must take real time spends it.
 */
import type * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"

/** `clock` (a TestClock in a test) with a hand that `move` puts ahead, `ms` milliseconds at a time, at once. */
export const hand = (clock: Clock.Clock) => {
  let ahead = 0n
  const wall = () => clock.currentTimeNanosUnsafe() + ahead
  const monotonic = () => clock.monotonicTimeNanosUnsafe() + ahead
  const moved: Clock.Clock = {
    currentTimeMillisUnsafe: () => clock.currentTimeMillisUnsafe() + Number(ahead) / 1_000_000,
    currentTimeMillis: Effect.sync(() => clock.currentTimeMillisUnsafe() + Number(ahead) / 1_000_000),
    currentTimeNanosUnsafe: wall,
    currentTimeNanos: Effect.sync(wall),
    monotonicTimeNanosUnsafe: monotonic,
    monotonicTimeNanos: Effect.sync(monotonic),
    sleep: (duration) => clock.sleep(duration)
  }
  return {
    clock: moved,
    move: (ms: number): void => {
      ahead += BigInt(Math.round(ms * 1_000_000))
    }
  }
}

/** Spends `ms` milliseconds of real time, busy: what a slow step does to the wall clock. */
export const spend = (ms: number): void => {
  const end = performance.now() + ms
  while (performance.now() < end) {
    // busy: the time is the point
  }
}
