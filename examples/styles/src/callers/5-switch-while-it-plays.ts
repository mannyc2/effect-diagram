/** A style switched while a film plays: the film is laid out and timed once, and each frame is painted as it is shown. */
import * as Look from "effect-diagram/Look"
import * as Motion from "effect-diagram/Motion"
import * as Scene from "effect-diagram/Scene"
import * as Effect from "effect/Effect"
import * as Stream from "effect/Stream"
import * as SubscriptionRef from "effect/SubscriptionRef"
import { road } from "./2-one-truck-two-scenes.ts"

const film = Effect.map(road, (scene) =>
  Motion.empty.pipe(
    Motion.add(Motion.show(scene)),
    Motion.add(Motion.animate("truck", [{ pose: { x: -500 } }, { pose: { x: 0 } }], { duration: 3000 }))
  ))

/** The frames in the look of the moment: `SubscriptionRef.set(current, blueprint)` switches it on the next one. */
export const played = Effect.gen(function*() {
  const { current } = yield* Look.ThemeService
  return Motion.frames(yield* film).pipe(
    Stream.mapEffect((frame) => Effect.map(SubscriptionRef.get(current), (look) => Scene.repaint(frame, look)))
  )
})
