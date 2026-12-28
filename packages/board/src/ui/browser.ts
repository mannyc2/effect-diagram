/**
 * A page's own services for `Layers.browser`: the frame clock on the window's animation frames, the motion preferences
 * from its `prefers-reduced-motion` query, and the announcer's live regions in its document. Motion holds no platform
 * code, so the first two live here (curation/04's `FrameClock.layerUi` and `Preferences.layerUi`). The window is read as
 * the layer is built, and a build with none dies saying so.
 *
 * With them an `AtomRegistry`: a board's view brings its own, but a page that has used up its slice of time as it mounts
 * the view (`HtmlScheduler`) builds that a turn later, and the view's first read fails where nothing above it has one.
 * The type doesn't name it, as it is unstable in Effect and a page's preset is not.
 */
import { FrameClock } from "@effect-diagram/motion/FrameClock"
import * as Preferences from "@effect-diagram/motion/Preferences"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Queue from "effect/Queue"
import * as AtomRegistry from "effect/reactivity/AtomRegistry"
import * as Stream from "effect/Stream"
import * as SubscriptionRef from "effect/SubscriptionRef"
import type * as A11y from "../internal/board/a11y.ts"
import * as Announcer from "./announcer.ts"

/**
 * A frame for each animation frame of the window, while its ticks are read: stamped with the `Clock`'s time as it comes,
 * since a `Player` counts a frame's time against the `Clock`. Where frames come faster than they are read, the latest is
 * kept.
 */
const frames = (window: Window): Layer.Layer<never> =>
  Layer.succeed(FrameClock)(FrameClock.of({
    ticks: Stream.callback<number>(
      (queue) =>
        Effect.gen(function*() {
          const clock = yield* Clock.Clock
          let id = 0
          const tick = () => {
            id = window.requestAnimationFrame(tick)
            Queue.offerUnsafe(queue, clock.currentTimeMillisUnsafe())
          }
          yield* Effect.acquireRelease(
            Effect.sync(() => (id = window.requestAnimationFrame(tick))),
            () => Effect.sync(() => window.cancelAnimationFrame(id))
          )
        }),
      { bufferSize: 1, strategy: "sliding" }
    )
  }))

/**
 * Whether the reader asks for less motion, followed as it changes while the layer lives, into the `SubscriptionRef` a
 * `Player` reads each frame (spec 04 §3.3): listened to before it is first read, so no change between the two is lost.
 */
const preferences = (window: Window): Layer.Layer<Preferences.Preferences> =>
  Layer.effect(
    Preferences.Preferences,
    Effect.gen(function*() {
      const query = window.matchMedia("(prefers-reduced-motion: reduce)")
      const changes = yield* Queue.sliding<boolean>(1)
      const changed = (event: MediaQueryListEvent) => Queue.offerUnsafe(changes, event.matches)
      yield* Effect.acquireRelease(
        Effect.sync(() => query.addEventListener("change", changed)),
        () => Effect.sync(() => query.removeEventListener("change", changed))
      )
      const reducedMotion = yield* SubscriptionRef.make(query.matches)
      yield* Effect.forkScoped(
        Effect.forever(Effect.flatMap(Queue.take(changes), (matches) => SubscriptionRef.set(reducedMotion, matches)))
      )
      return Preferences.Preferences.of({ reducedMotion })
    })
  )

/** The page's frame clock, motion preferences and announcer, on the window the layer is built in, and its registry. */
export const layer: Layer.Layer<Preferences.Preferences | A11y.Announcer> = /*#__PURE__*/ Layer.unwrap(
  /*#__PURE__*/ Effect.suspend(() => {
    const window = globalThis.window
    if (window === undefined) return Effect.die("Layers.browser is a page's preset: it needs a window")
    return Effect.succeed(
      Layer.mergeAll(frames(window), preferences(window), Announcer.layerOn(window.document), AtomRegistry.layer)
    )
  })
)
