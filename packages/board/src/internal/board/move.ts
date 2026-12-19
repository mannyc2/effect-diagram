/**
 * A character's changes on the live board (DESIGN-3 §17): a switch of its drag's state, its drop and its way home play
 * as its own move (`Diagram.DragTarget.move`), each state of the move drawn as the drag draws its states, where a plain
 * type cross-fades the two drawings (`play.ts`). A state that moves with the pointer shows as it comes. For a reader
 * who asks for less motion, or with `animate: false`, a character plays as a plain type does: it has no mover.
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import type * as Drag from "@effect-diagram/drag/Drag"
import type * as Transition from "@effect-diagram/morph/Transition"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Clock from "effect/Clock"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Equal from "effect/Equal"
import * as Exit from "effect/Exit"
import * as Option from "effect/Option"
import * as Ref from "effect/Ref"
import * as SubscriptionRef from "effect/SubscriptionRef"
import { amend, type Mover, statusOf } from "./actor.ts"
import { emit, type Live } from "./live.ts"
import { cut, play, running } from "./play.ts"

/** A preview of a diagram's drag. */
type Preview = Drag.Preview<Diagram.Choice>

/**
 * A drag's mover, where its target moves by a manner and the board plays motion in full; else none. `start` is the
 * model the drag's actions apply to (its press's, or a rebase's) and `scene` its drawing.
 */
export const moverOf = <M, E>(
  live: Live<M, E>,
  target: Diagram.DragTarget<M>,
  start: M,
  scene: Scene.Scene
): Mover<M> | undefined => {
  const move = target.move
  if (move === undefined || live.reduced() || live.options.animate === false) return undefined
  return {
    move,
    render: (model) => target.render(model, scene),
    shownIn: (preview) =>
      Option.match(preview.shown, {
        onNone: () => start,
        onSome: (choice) => Option.getOrUndefined(target.apply(start, choice))
      })
  }
}

/** The state on screen: the one a move drew last, while its drawing is on screen; else the one `shown` says. */
const onScreen = <M, E>(live: Live<M, E>, shown: M | undefined): Effect.Effect<M | undefined> =>
  Effect.map(Ref.get(live.actor), (a) => a.drawnAs?.scene === a.onScreen ? a.drawnAs.model : shown)

/** A move that takes some time, and ends. */
export const lasts = (length: Duration.Duration): boolean => Duration.isPositive(length) && Duration.isFinite(length)

/**
 * Plays a change of a character's state as its move, from the state on screen to `to`, each of its states drawn on
 * the Clock's frames, then shows `last`. Where there is nothing to move (the same state, a move of no length or of
 * none that ends) or no move to be had, `plain` plays instead.
 */
const playMove = <M, E>(
  live: Live<M, E>,
  mover: Mover<M>,
  shown: M | undefined,
  to: M,
  last: Effect.Effect<Scene.Scene>,
  plain: Effect.Effect<void>
) =>
  Effect.gen(function*() {
    const from = yield* onScreen(live, shown)
    if (from === undefined || Equal.equals(from, to)) return yield* plain
    const planned = yield* Effect.exit(Effect.provideContext(mover.move(from, to), live.services))
    if (Exit.isFailure(planned) || !lasts(planned.value.duration)) return yield* plain
    const [played, length] = [planned.value, Duration.toMillis(planned.value.duration)]
    yield* running(live, (next) =>
      Effect.gen(function*() {
        const t0 = yield* Clock.currentTimeMillis
        for (let at = 0; at < length; at = (yield* Clock.currentTimeMillis) - t0) {
          const model = yield* played.at(at)
          const scene = yield* mover.render(model)
          yield* amend(live, { drawnAs: { scene, model } })
          yield* emit(live, scene)
          yield* next
        }
        yield* emit(live, yield* last)
      }).pipe(Effect.provideContext(live.services)))
  })

/**
 * A character's drag preview: a switch to another of the spec's states plays its move from the state on screen to the
 * one shown; a state that moves with the pointer shows at once, any change that plays cut short; the first, with a
 * change still playing as the drag begins, plays on from the scene on screen (`plain`); any other preview shows once
 * no change plays. `latest` is the newest preview's scene, which a switch ends on.
 */
export const follow = <M, E>(
  live: Live<M, E>,
  mover: Mover<M>,
  prev: Preview,
  preview: Preview,
  initial: boolean,
  latest: Effect.Effect<Scene.Scene>,
  plain: Effect.Effect<void>
) =>
  Effect.gen(function*() {
    if (preview.continuous) return yield* cut(live, preview.scene)
    if (initial || (!prev.continuous && prev.matchId === preview.matchId)) {
      if ((yield* statusOf(live)).play === undefined) yield* emit(live, preview.scene)
      else if (initial) yield* plain
      return
    }
    const to = mover.shownIn(preview)
    yield* to === undefined ? plain : playMove(live, mover, mover.shownIn(prev), to, latest, plain)
  })

/**
 * How a character's drop plays where it lands (`land`'s): as its move from the state on screen to the state landed,
 * ending on its drawing; with nothing to move, as a plain type's drop does.
 */
export const landing = <M, E>(
  live: Live<M, E>,
  mover: Mover<M>,
  last: Preview,
  motion: Transition.TransitionOptions | undefined
) =>
(scene: Scene.Scene, model: M): Effect.Effect<void> =>
  playMove(live, mover, mover.shownIn(last), model, Effect.succeed(scene), play(live, Effect.succeed(scene), motion))

/** A character's way home, after a cancel or a refused drop: its move back to the board's state. */
export const home = <M, E>(
  live: Live<M, E>,
  mover: Mover<M>,
  last: Preview,
  motion: Transition.TransitionOptions | undefined
): Effect.Effect<void> =>
  Effect.gen(function*() {
    const scene = Effect.map(SubscriptionRef.get(live.ref), (s) => s.scene)
    const to = (yield* SubscriptionRef.get(live.ref)).model
    yield* playMove(live, mover, mover.shownIn(last), to, scene, play(live, scene, motion))
  })
