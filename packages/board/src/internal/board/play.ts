/** Motion between two scenes on the live board: a change plays from the scene on screen, frame by frame. */
import * as Transition from "@effect-diagram/morph/Transition"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as FiberHandle from "effect/FiberHandle"
import * as Ref from "effect/Ref"
import { restatus } from "./actor.ts"
import { emit, type Live } from "./live.ts"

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
 * Runs a change's frames on the board's one playing fiber: a newer change interrupts it. `frames` is given the wait for
 * the next frame (`Live.frame`) on the Clock, the board settled meanwhile: a test steps a change frame by frame. The status is
 * the newest change's to write: an older one, interrupted, leaves it alone.
 */
export const running = <M, E>(live: Live<M, E>, frames: (next: Effect.Effect<void>) => Effect.Effect<void>) =>
  Effect.suspend(() => {
    const token = {}
    const busy = (on: boolean) => restatus(live, (s) => (s.play === token ? { ...s, busy: on } : s))
    const next = Effect.andThen(busy(false), Effect.andThen(Effect.sleep(live.frame), busy(true)))
    const over = restatus(live, (s) => (s.play === token ? { ...s, play: undefined, busy: false } : s))
    return Effect.uninterruptible(Effect.andThen(
      restatus(live, (s) => ({ ...s, play: token, busy: true })),
      Effect.asVoid(FiberHandle.run(live.playing, Effect.ensuring(frames(next), over)))
    ))
  })

/** Shows a scene at once, after clearing any change that plays. */
export const cut = <M, E>(live: Live<M, E>, scene: Scene.Scene): Effect.Effect<void> =>
  FiberHandle.clear(live.playing).pipe(
    Effect.andThen(restatus(live, (s) => ({ ...s, play: undefined, busy: false }))),
    Effect.andThen(emit(live, scene)),
    Effect.asVoid
  )

/**
 * A change from one scene to another as the board plays it: `Transition.between` for 200 ms unless `motion` says
 * otherwise, in its reduced form (a cut or a cross-fade) for a reader who asks for less motion.
 */
const changeOf = (
  reduced: boolean,
  from: Scene.Scene,
  to: Scene.Scene,
  motion?: Transition.TransitionOptions
): Transition.Transition => {
  const full = Transition.between(from, to, { duration: 200, ...motion })
  return reduced ? Transition.reduced(full) : full
}

/**
 * Plays from the scene on screen to `to`'s for the transition's time on the Clock: in its reduced form (a cut or
 * a cross-fade) for a reader who asks for less motion, or synchronously after clearing any running transition
 * when `animate: false`. The reduced form is `Transition.reduced`: `Motion.reduced` also takes a Timeline, so
 * it would bring the timeline's builder into every bundle with a board. A `to` that moves while it plays (a drag's
 * newest preview, which its rebase reflows) is followed from the same start: each frame is the way from there to
 * `to` as it stands then, so what came meanwhile shows as it comes, and the change never ends on a jump.
 */
export const play = <M, E>(
  live: Live<M, E>,
  to: Effect.Effect<Scene.Scene>,
  motion?: Transition.TransitionOptions,
  part?: string
): Effect.Effect<void> =>
  live.options.animate === false
    ? Effect.flatMap(to, (scene) => cut(live, scene))
    : running(live, (next) =>
      Effect.gen(function*() {
        const from = (yield* Ref.get(live.actor)).onScreen
        let target = yield* to
        let t = changeOf(live.reduced(), from, target, motion)
        const t0 = yield* Clock.currentTimeMillis
        for (let at = 0; at < t.durationMs; at = (yield* Clock.currentTimeMillis) - t0) {
          const now = yield* to
          if (now !== target) [target, t] = [now, changeOf(live.reduced(), from, now, motion)]
          yield* emit(live, keep(t.sample(at), now, part))
          yield* next
        }
        yield* emit(live, yield* to)
      }))
