/**
 * A live board's answers to the docs character's asks (`dropAsk.ts`, DESIGN-3 §11). Before a drop, where a part held
 * at a point goes when it drops into another part, in the board's scene: the state is the one a press there reaches
 * that puts the part into the other (an `into` gesture), and the point is read off that state drawn (`Drag.targetOf`).
 * After it, where the board's model puts the part: in the part its parent field names (`Board.landed`). The board
 * island answers with them; the tests place them as the island does. `placeDrop` answers on the new drag; `dropPlace`
 * on v1, for the v1 board till it moves (M2).
 */
import * as Board from "effect-diagram/Board"
import type * as Diagram from "effect-diagram/Diagram"
import * as Drag from "effect-diagram/Drag"
import * as DragV1 from "effect-diagram/DragV1"
import * as Part from "effect-diagram/Part"
import type * as Scene from "effect-diagram/Scene"
import * as Script from "effect-diagram/Script"
import type * as Text from "effect-diagram/Text"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import * as SubscriptionRef from "effect/SubscriptionRef"

/** The `into` choice among `choices` that drops `drop.part` into `drop.into`. */
const intoOf = <C extends { readonly gesture: string; readonly key: string }>(
  choices: ReadonlyArray<C>,
  drop: { readonly part: string; readonly into: string }
): Effect.Effect<C, Script.Unreachable> =>
  Effect.fromOption(
    Array.findFirst(choices, (c) => c.gesture === "into" && String.endsWith(c.key, `:${drop.into}`)),
    () => new Script.Unreachable({ reason: `${drop.part} can't be dropped into ${drop.into}.` })
  )

/**
 * Where a part held at `drop.at` goes when it drops into `drop.into`, on the new drag: the `into` choice a press there
 * reaches (the page's drags are the target's, `Diagram.dragTarget`'s `drag`), its grabbed point read off that state
 * drawn (`Drag.targetOf`).
 */
export const placeDrop = <M>(
  target: Diagram.DragTarget<M>,
  model: M,
  scene: Scene.Scene,
  drop: { readonly part: string; readonly into: string; readonly at: Scene.Point }
): Effect.Effect<Scene.Point, Script.ScriptError, Text.TextMetrics> =>
  Effect.gen(function*() {
    yield* Effect.fromOption(Part.fromKey(drop.part), () => new Script.UnknownPart({ part: drop.part }))
    const state = yield* intoOf(Drag.reach(target.specAt(model, scene, drop.part, drop.at), target), drop)
    return yield* Drag.targetOf(target, model, scene, drop.part, drop.at, state)
  })

/** `placeDrop` on v1, the page's drags given apart: the v1 board's answer till it moves (M2). */
export const dropPlace = <M>(
  target: DragV1.Target<M>,
  model: M,
  scene: Scene.Scene,
  drop: { readonly part: string; readonly into: string; readonly at: Scene.Point },
  drag?: DragV1.Override<M>
): Effect.Effect<Scene.Point, Script.ScriptError, Text.TextMetrics> =>
  Effect.gen(function*() {
    const ref = yield* Effect.fromOption(Part.fromKey(drop.part), () => new Script.UnknownPart({ part: drop.part }))
    const state = yield* intoOf(DragV1.reach(DragV1.specAt(target)(model, scene, ref, drop.at, { drag })), drop)
    return yield* DragV1.targetOf(target)(model, scene, ref, drop.at, state)
  })

/**
 * Where a drop left a part, the board's model read back once the drop has landed (`Board.landed`): the first state
 * after version `since` (the board's version before the release), or the board as it is after `wait` ms with none
 * (the drop refused, or nothing held). None where the model doesn't say.
 */
export const landed = <M>(
  board: Board.Board<M>,
  drop: { readonly part: string; readonly into: string },
  since: number,
  wait = 400
): Effect.Effect<Option.Option<Board.Landed>> =>
  SubscriptionRef.changes(board.state).pipe(
    Stream.filter((s) => s.version > since),
    Stream.runHead,
    Effect.timeoutOption(wait),
    Effect.andThen(Board.landed(board, drop))
  )
