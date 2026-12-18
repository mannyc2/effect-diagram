/**
 * The clock frames are drawn on: a stream of frame times (ms on the `Clock`) as each comes due. By default frames come
 * at 60 a second, paced on Effect's `Clock`, so a `TestClock` drives them in a test and real time on a page;
 * `layerFixed` sets another rate (exact, as `[30000, 1001]`). A frame's time is worked out from the rate's integers,
 * never by adding up frame lengths; a frame already past when the stream is read again is skipped, not drawn late.
 *
 * A clock on the browser's animation frames (`requestAnimationFrame`) is platform code, which motion holds none of:
 * `Layers.browser` provides one (kept with the board's views), as a layer providing this same reference.
 *
 * @since 1.0.0
 * @stability unstable
 */
import * as Observe from "@effect-diagram/doc/Observe"
import type * as Units from "@effect-diagram/scene/Units"
import * as Clock from "effect/Clock"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Stream from "effect/Stream"
import * as Meter from "./internal/motion/meter.ts"
import { frameTime } from "./internal/motion/signal.ts"

/** A source of frame times: each frame's time in ms on the `Clock`, as it comes due. */
export interface FrameClockService {
  readonly ticks: Stream.Stream<number>
  /**
   * The rate it ticks at, where it keeps one (`paced` does): what a player measures a frame against. A clock on a
   * display's frames leaves it out, and a frame is then taken to be a 60th of a second.
   */
  readonly fps?: Units.Fps | undefined
}

/**
 * Frames at `fps` from when the stream is read: frame `i` due at the start plus `frameTime(i, fps)` (to the whole ms,
 * a clock's grain), slept for on the `Clock`; a frame already past is skipped. Where a sink in effect as the stream is
 * read takes `INTERACTIVE`, each tick is a `MotionFrame` of `frameclock`: its time since the last by the `Clock`, the
 * frames skipped before it, and its drift from the schedule. Those are read on one clock, the `Clock`'s finest
 * (`currentTimeNanos`), the schedule's start too: never a tick by it against a start by the whole ms.
 */
export const paced = (fps: Units.Fps): FrameClockService => ({
  ticks: Stream.unwrap(Effect.gen(function*() {
    const clock = yield* Clock.Clock
    const sink = yield* Observe.bound(Observe.INTERACTIVE)
    const start = clock.currentTimeMillisUnsafe()
    // Where the schedule starts on the clock the ticks are told by (`Meter.millisOf`), read with `start`.
    const origin = sink === undefined ? 0 : Meter.millisOf(clock)
    let last = origin
    return Stream.unfold(0, (i) =>
      Effect.gen(function*() {
        const now = yield* Clock.currentTimeMillis
        let k = i
        while (start + Math.round(frameTime(k, fps)) < now) k++
        const due = start + Math.round(frameTime(k, fps))
        if (due > now) yield* Effect.sleep(due - now)
        if (sink !== undefined && (sink.mask & Observe.INTERACTIVE) !== 0) {
          last = Meter.ticked(sink, clock, frameTime(1, fps), k, k - i, last, origin + frameTime(k, fps))
        }
        return [due, k + 1] as const
      }))
  })),
  fps
})

/** The frame clock everything inside draws on: 60 frames a second on the `Clock` unless a layer says otherwise. */
export class FrameClock
  extends /*#__PURE__*/ Context.Reference<FrameClockService>("~effect-diagram/motion/FrameClock", {
    defaultValue: () => paced(60)
  })
{}

/** Frames at a fixed rate on the `Clock` for everything inside. */
export const layerFixed = (fps: Units.Fps): Layer.Layer<never> => Layer.succeed(FrameClock)(paced(fps))
