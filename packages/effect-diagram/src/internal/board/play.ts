/** Motion between two scenes on the live board: a change plays from the scene on screen, frame by frame. */
import * as Array from "effect/Array"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as FiberHandle from "effect/FiberHandle"
import * as Motion from "../../Motion.ts"
import type * as Scene from "../../Scene.ts"
import { reducedTransition } from "../motion/tween.ts"
import { emit, type Live, syncLatch } from "./live.ts"

/** A frame of a transition with the held part as the target draws it: the part never lags the pointer. */
const keep = (scene: Scene.Scene, target: Scene.Scene, part: string | undefined): Scene.Scene =>
  part === undefined
    ? scene
    : {
      ...scene,
      marks: [
        ...Array.filter(scene.marks, (m) => m.part !== part),
        ...Array.filter(target.marks, (m) => m.part === part)
      ]
    }

/**
 * Plays from the scene on screen to `to()` for the transition's time on the Clock: in its reduced form (a cut or
 * a cross-fade) for a reader who asks for less motion, or synchronously after clearing any running transition
 * when `animate: false`. The reduced form is tween.ts's, what `Motion.reduced` gives a transition: the public
 * one also takes a Timeline, so it would bring the timeline's builder into every bundle with a board.
 */
export const play = <M, E>(
  live: Live<M, E>,
  to: () => Scene.Scene,
  motion?: Motion.TransitionOptions,
  part?: string
) =>
  Effect.suspend(() => {
    if (live.options.animate === false) {
      return FiberHandle.clear(live.playing).pipe(
        Effect.andThen(Effect.sync(() => {
          live.play = undefined
          live.busy = false
          syncLatch(live)
        })),
        Effect.andThen(emit(live, to()))
      )
    }
    const token = {}
    live.play = token
    live.busy = true
    syncLatch(live)
    const frames = Effect.gen(function*() {
      const full = Motion.between(live.onScreen, to(), { duration: 200, ...motion })
      const t = live.options.reduced === true ? reducedTransition(full) : full
      const t0 = yield* Clock.currentTimeMillis
      for (let at = 0; at < t.duration; at = (yield* Clock.currentTimeMillis) - t0) {
        yield* emit(live, keep(t.at(at), to(), part))
        live.busy = false
        syncLatch(live)
        yield* Effect.sleep(16)
        live.busy = true
        syncLatch(live)
      }
      yield* emit(live, to())
    }).pipe(Effect.ensuring(Effect.sync(() => {
      if (live.play !== token) return
      live.play = undefined
      live.busy = false
      syncLatch(live)
    })))
    return Effect.asVoid(FiberHandle.run(live.playing, frames))
  })
