/** A reader's drag on a recorded board, and where a board grabs a part: what the posing tests press and pull. */
import * as Board from "effect-diagram/Board"
import * as Drag from "effect-diagram/Drag"
import * as Scene from "effect-diagram/Scene"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as SubscriptionRef from "effect/SubscriptionRef"

/** A part's main mark's box, as a board grabs it. */
export const boxOf = (scene: Scene.Scene, part: string): Scene.Box => {
  const m = Drag.mainMarks(scene).get(part)
  return Scene.bounds(m === undefined ? [] : [m])
}

export const centre = (b: Scene.Box): Scene.Point => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 })

/**
 * A reader's drag: pressed at `from`, moved to `to` in 2 px steps with each frame's renders landed, let go there. Each
 * point is sampled where the board's view shows it (`Board.toScreen`), stamped with the next `seq` and the clock's time.
 */
export const drag = <M>(recorded: Board.Recorded<M>, from: Scene.Point, to: Scene.Point) =>
  Effect.gen(function*() {
    const board = recorded.board
    let seq = 0
    const send = (tag: "Down" | "Move" | "Up", at: Scene.Point) =>
      Effect.gen(function*() {
        const s = yield* SubscriptionRef.get(board.state)
        const sample = Drag.sample(Board.toScreen(s, at), ++seq, yield* Clock.currentTimeMillis)
        yield* board.input({ _tag: tag, sample, pointer: 1 })
      })
    yield* send("Down", from)
    const n = Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / 2)
    for (let i = 1; i <= n; i++) {
      yield* send("Move", { x: from.x + ((to.x - from.x) * i) / n, y: from.y + ((to.y - from.y) * i) / n })
      yield* recorded.settle
    }
    const shown = yield* SubscriptionRef.get(board.state)
    yield* send("Up", to)
    yield* recorded.settle
    return shown.interaction
  })
