/** Motion between two scenes on the live board: a change plays from the scene on screen, frame by frame. */
import * as Transition from "@effect-diagram/morph/Transition"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as FiberHandle from "effect/FiberHandle"
import { emit, type Live, syncLatch } from "./live.ts"

/** A frame of a transition with the held part as the target draws it: the part never lags the pointer. */
export const keep = (scene: Scene.Scene, target: Scene.Scene, part: string | undefined): Scene.Scene =>
  part === undefined
    ? scene
    : {
      ...scene,
      marks: [
        ...Array.filter(scene.marks, (m) => m.part !== part),
        ...Array.filter(target.marks, (m) => m.part === part)
      ]
    }

/** Waits for the next frame, 16 ms on the Clock, the board settled meanwhile: a test steps a change frame by frame. */
export const nextFrame = <M, E>(live: Live<M, E>) =>
  Effect.gen(function*() {
    live.busy = false
    syncLatch(live)
    yield* Effect.sleep(16)
    live.busy = true
    syncLatch(live)
  })

/** Runs a change's frames on the board's one playing fiber: a newer change interrupts it. */
export const running = <M, E>(live: Live<M, E>, frames: Effect.Effect<void>) =>
  Effect.suspend(() => {
    const token = {}
    live.play = token
    live.busy = true
    syncLatch(live)
    const played = frames.pipe(Effect.ensuring(Effect.sync(() => {
      if (live.play !== token) return
      live.play = undefined
      live.busy = false
      syncLatch(live)
    })))
    return Effect.asVoid(FiberHandle.run(live.playing, played))
  })

/** Shows a scene at once, after clearing any change that plays. */
export const cut = <M, E>(live: Live<M, E>, scene: Scene.Scene) =>
  FiberHandle.clear(live.playing).pipe(
    Effect.andThen(Effect.sync(() => {
      live.play = undefined
      live.busy = false
      syncLatch(live)
    })),
    Effect.andThen(emit(live, scene)),
    Effect.asVoid
  )

/**
 * A change from one scene to another as the board plays it: `Transition.between` for 200 ms unless `motion` says
 * otherwise, in its reduced form (a cut or a cross-fade) for a reader who asks for less motion.
 */
export const changeOf = (
  reduced: boolean,
  from: Scene.Scene,
  to: Scene.Scene,
  motion?: Transition.TransitionOptions
): Transition.Transition => {
  const full = Transition.between(from, to, { duration: 200, ...motion })
  return reduced ? Transition.reduced(full) : full
}

/**
 * Plays from the scene on screen to `to()` for the transition's time on the Clock: in its reduced form (a cut or
 * a cross-fade) for a reader who asks for less motion, or synchronously after clearing any running transition
 * when `animate: false`. The reduced form is `Transition.reduced`: `Motion.reduced` also takes a Timeline, so
 * it would bring the timeline's builder into every bundle with a board. A `to()` that moves while it plays (a drag's
 * newest preview, which its rebase reflows) is followed from the same start: each frame is the way from there to
 * `to()` as it stands then, so what came meanwhile shows as it comes, and the change never ends on a jump.
 */
export const play = <M, E>(
  live: Live<M, E>,
  to: () => Scene.Scene,
  motion?: Transition.TransitionOptions,
  part?: string
) =>
  Effect.suspend(() => {
    if (live.options.animate === false) return cut(live, to())
    const frames = Effect.gen(function*() {
      const from = live.onScreen
      let [target, t] = [to(), changeOf(live.reduced(), from, to(), motion)]
      const t0 = yield* Clock.currentTimeMillis
      for (let at = 0; at < t.durationMs; at = (yield* Clock.currentTimeMillis) - t0) {
        const now = to()
        if (now !== target) [target, t] = [now, changeOf(live.reduced(), from, now, motion)]
        yield* emit(live, keep(t.sample(at), now, part))
        yield* nextFrame(live)
      }
      yield* emit(live, to())
    })
    return running(live, frames)
  })
