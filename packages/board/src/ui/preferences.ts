/**
 * The reader's motion preferences from the page (curation/04's `Preferences.layerUi`; motion holds no platform code,
 * so it lives with the views): `reducedMotion` is whether `(prefers-reduced-motion: reduce)` matches, and follows it as
 * it changes, through the source's `listen` into the `SubscriptionRef` a `Player` reads each frame (spec 04 §3.3:
 * never a `Context.Reference` set from `onMediaQuery`). The source has the shape of effect/ui's
 * `HtmlSubscription.MediaQueries`, without loading effect/ui: `Layers.browser` gives the window's queries, a test
 * `TestMediaQueries.make()`.
 */
import * as Preferences from "@effect-diagram/motion/Preferences"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Queue from "effect/Queue"
import * as SubscriptionRef from "effect/SubscriptionRef"

/**
 * A source of media queries: whether one matches now (`undefined` where the source cannot say), and its changes, each
 * told to the listener until the function `listen` returns is called.
 */
export interface Queries {
  readonly matches: (query: string) => boolean | undefined
  readonly listen: (query: string, listener: (matches: boolean) => void) => () => void
}

/** The media query the preferences follow. */
export const REDUCED_MOTION = "(prefers-reduced-motion: reduce)"

/**
 * Preferences that follow the reader's media query in `queries`: listened to before it is first read, so no change
 * between the two is lost, and each change set in turn while the layer lives. A source that cannot say starts them at
 * full motion.
 */
export const layerUi = (queries: Queries): Layer.Layer<Preferences.Preferences> =>
  Layer.effect(
    Preferences.Preferences,
    Effect.gen(function*() {
      const changes = yield* Queue.sliding<boolean>(1)
      yield* Effect.acquireRelease(
        Effect.sync(() => queries.listen(REDUCED_MOTION, (matches) => Queue.offerUnsafe(changes, matches))),
        (stop) => Effect.sync(stop)
      )
      const reducedMotion = yield* SubscriptionRef.make(queries.matches(REDUCED_MOTION) ?? false)
      yield* Effect.forkScoped(
        Effect.forever(Effect.flatMap(Queue.take(changes), (matches) => SubscriptionRef.set(reducedMotion, matches)))
      )
      return Preferences.Preferences.of({ reducedMotion })
    })
  )
