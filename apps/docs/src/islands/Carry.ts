/**
 * A live board's answers to the docs character's asks (`dropAsk.ts`, DESIGN-3 §11). Before a drop, where a part held
 * at a point goes when it drops into another part, in the board's scene: the state is the one a press there reaches
 * that puts the part into the other (an `into` gesture), and the point is read off that state drawn (`Drag.targetOf`).
 * After it, where the board's model puts the part: in the part its parent field names (`Board.landed`). The board
 * island answers with them; the tests place them as the island does.
 */
import * as Board from "effect-diagram/Board"
import * as Drag from "effect-diagram/DragV1"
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

export const dropPlace = <M>(
  target: Drag.Target<M>,
  model: M,
  scene: Scene.Scene,
  drop: { readonly part: string; readonly into: string; readonly at: Scene.Point },
  drag?: Drag.Override<M>
): Effect.Effect<Scene.Point, Script.ScriptError, Text.TextMetrics> =>
  Effect.gen(function*() {
    const ref = yield* Effect.fromOption(Part.fromKey(drop.part), () => new Script.UnknownPart({ part: drop.part }))
    const states = Drag.reach(Drag.specAt(target)(model, scene, ref, drop.at, { drag }))
    const state = yield* Effect.fromOption(
      Array.findFirst(states, (c) => c.gesture === "into" && String.endsWith(c.key, `:${drop.into}`)),
      () => new Script.Unreachable({ reason: `${drop.part} can't be dropped into ${drop.into}.` })
    )
    return yield* Drag.targetOf(target)(model, scene, ref, drop.at, state)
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
