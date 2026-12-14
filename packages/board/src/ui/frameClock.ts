/**
 * The frame clock on the browser's animation frames (curation/04's `FrameClock.layerUi`; motion holds no platform code,
 * so it lives with the views): a frame for each animation frame its source gives, stamped with the `Clock`'s time as it
 * comes, since a `Player` counts a frame's time against the `Clock` (as on the paced clock this one replaces). Where
 * frames come faster than they are read, the latest is kept. The source has the shape of effect/ui's
 * `HtmlSubscription.AnimationFrames`, without loading effect/ui: `Layers.browser` gives the window's frames, a test
 * `TestAnimationFrames.make()`.
 */
import { FrameClock } from "@effect-diagram/motion/FrameClock"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Queue from "effect/Queue"
import * as Stream from "effect/Stream"

/** A source of animation frames: `listen` calls its listener on each frame until the function it returns is called. */
export interface Frames {
  readonly listen: (listener: (time: number) => void) => () => void
}

/** The frame clock on `frames`, for everything inside: listened to while its ticks are read. */
export const layerUi = (frames: Frames): Layer.Layer<never> =>
  Layer.succeed(FrameClock)(FrameClock.of({
    ticks: Stream.callback<number>(
      (queue) =>
        Effect.gen(function*() {
          const clock = yield* Clock.Clock
          yield* Effect.acquireRelease(
            Effect.sync(() => frames.listen(() => Queue.offerUnsafe(queue, clock.currentTimeMillisUnsafe()))),
            (stop) => Effect.sync(stop)
          )
        }),
      { bufferSize: 1, strategy: "sliding" }
    )
  }))
