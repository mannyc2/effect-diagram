/** A reader's drag on a recorded board, and where a board grabs a part: what the posing tests press and pull. */
import type * as Board from "effect-diagram/Board"
import * as Drag from "effect-diagram/DragV1"
import * as Scene from "effect-diagram/Scene"
import * as Effect from "effect/Effect"
import * as SubscriptionRef from "effect/SubscriptionRef"

/** A part's main mark's box, as a board grabs it. */
export const boxOf = (scene: Scene.Scene, part: string): Scene.Box => {
  const m = Drag.mainMarks(scene).get(part)
  return Scene.bounds(m === undefined ? [] : [m])
}

export const centre = (b: Scene.Box): Scene.Point => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 })

/** A reader's drag: pressed at `from`, moved to `to` in 2 px steps with each frame's renders landed, let go there. */
export const drag = <M>(recorded: Board.Recorded<M>, from: Scene.Point, to: Scene.Point) =>
  Effect.gen(function*() {
    const board = recorded.board
    yield* board.input({ _tag: "Down", at: from, pointer: 1 })
    const n = Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / 2)
    for (let i = 1; i <= n; i++) {
      const at = { x: from.x + ((to.x - from.x) * i) / n, y: from.y + ((to.y - from.y) * i) / n }
      yield* board.input({ _tag: "Move", at, pointer: 1 })
      yield* recorded.settle
    }
    const shown = yield* SubscriptionRef.get(board.state)
    yield* board.input({ _tag: "Up", at: to, pointer: 1 })
    yield* recorded.settle
    return shown.interaction
  })
