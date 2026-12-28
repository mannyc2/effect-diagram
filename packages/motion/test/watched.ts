/**
 * A player watched: what it draws and what it tells as time goes by, ten frames a second on the `TestClock`. Its clip
 * takes `a` 100 px to the right in a second at an even pace, so how far it is in a frame, in px, is the frame's time in
 * tenths of a second times ten.
 */
import * as FrameClock from "@effect-diagram/motion/FrameClock"
import * as Motion from "@effect-diagram/motion/Motion"
import * as Position from "@effect-diagram/motion/Position"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import { pipe } from "effect/Function"
import * as Stream from "effect/Stream"
import * as SubscriptionRef from "effect/SubscriptionRef"
import * as TestClock from "effect/testing/TestClock"
import { middleOf, rounded, uneven } from "./boxes.ts"

/** How far `a` is to the right of its place. */
export const across = (scene: Scene.Scene) => rounded((middleOf(scene, "a")?.[0] ?? NaN) - 30)

/** `a` to so many px right of its place. */
export const right = (by: number, duration: number) =>
  Motion.animate("a", [{ pose: { x: by } }], { duration, curve: "linear" })

/** A second: `a` on its way, a label at 400 ms and a hold with it from 450 to 500. */
export const second = pipe(
  Motion.empty,
  Motion.add(Motion.show(uneven)),
  Motion.add(Motion.hold(50), Position.at(450)),
  Motion.label("mark", Position.at(400)),
  Motion.add(right(100, 1000), Position.at(0))
)

type Options = NonNullable<Parameters<typeof Motion.player>[1]>

/** A player that waits to be played, with every frame it draws and all it tells from then on. */
export const watched = (clip: Motion.Clip | Motion.Timeline = second, options: Options = { autoplay: false }) =>
  Effect.gen(function*() {
    const drawn: Array<number> = []
    const told: Array<string> = []
    const player = yield* Motion.player(clip, options).pipe(Effect.provide(FrameClock.layerFixed(10)))
    yield* Effect.forkScoped(Stream.runForEach(player.frames, (s) => Effect.sync(() => drawn.push(across(s)))))
    yield* Effect.forkScoped(
      Stream.runForEach(player.events, (e) =>
        Effect.sync(() => {
          const what = "clipId" in e ? e.clipId : "label" in e ? e.label : e._tag
          told.push(`${what} ${e.timeMs}`)
        }))
    )
    yield* Effect.yieldNow
    /** What is drawn and told while `during` runs and `ms` go by, and how the player stands then. */
    const over = (ms: number, during: Effect.Effect<void> = Effect.void) =>
      Effect.gen(function*() {
        drawn.length = 0
        told.length = 0
        yield* during
        yield* TestClock.adjust(ms)
        const { durationMs, rate, status, timeMs } = yield* SubscriptionRef.get(player.state)
        return { drawn: Array.copy(drawn), told: Array.copy(told), now: [status, timeMs, durationMs, rate] }
      })
    return { player, over }
  })
