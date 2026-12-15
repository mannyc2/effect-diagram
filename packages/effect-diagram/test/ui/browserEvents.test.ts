// @vitest-environment happy-dom
/**
 * The board under the events Chrome fires, where they leave it wrong: each found by recording Chrome 151's events for a
 * gesture over a Kanban board and the inputs the board got (m2's `ui-events.md`), cut down here to the smallest case
 * that shows it, its answer worked by hand from the recording and the board's rules. Each is `it.fails` till its fix
 * lands, naming the bug, where it lives and its owner.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Board from "effect-diagram/Board"
import * as BoardView from "effect-diagram/BoardView"
import * as Text from "effect-diagram/Text"
import { Kanban } from "effect-diagram/types/kanban"
import type { Model_ as KanbanModel } from "effect-diagram/types/kanban"
import * as TestBoard from "effect-diagram/ui/testing"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import type * as Scope from "effect/Scope"
import * as SubscriptionRef from "effect/SubscriptionRef"
import { TestAnimationFrames } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { Gesture, TrackGestures } from "../../../board/src/ui/board/gestures.ts"

type Needs = TestHost.TestHost | TestAnimationFrames.TestAnimationFrames | Scope.Scope | Text.TextMetrics
const run = <A, E>(f: Effect.Effect<A, E, Needs>) =>
  f.pipe(Effect.scoped, Effect.provide(Layer.mergeAll(TestHost.layer(), TestAnimationFrames.layer, Text.layerBuiltin)))

const kanban = Kanban.guide.example as KanbanModel

/** Write the docs, Todo's first card (192 x 36 at (32, 76)): its middle. */
const docs = { x: 128, y: 94 }

describe("the board under the events Chrome fires", () => {
  /**
   * UNMOUNT_HELD. A page that unmounts the board's view mid-drag leaves the board holding the part. In Chrome (the
   * "unmount" run: Share link pressed, carried over In progress in four moves, then the view's mount interrupted) the
   * board stayed Dragging, its choice into In progress, and heard nothing more: the moves and the release that
   * followed landed on the page. The board outlives its view, so a view mounted again over it shows the part held, and
   * the mouse's next moves carry it with no button held (each a `Move` from the pointer that holds it), its next click
   * dropping it there. Expected: a view's end ends the drag its pointer holds, as the pointer's cancel would: the board
   * idle again at the version it began at.
   */
  it.effect.fails(
    "a view unmounted mid-drag leaves its board holding nothing: idle, at the version it began at (UNMOUNT_HELD: the view's end sends the board nothing, gestures.ts or component.ts; m2-interaction, M2)",
    () =>
      run(Effect.gen(function*() {
        const recorded = yield* Board.makeRecorded(Kanban)(kanban, { width: 640 })
        const began = (yield* SubscriptionRef.get(recorded.board.state)).version
        yield* Effect.scoped(Effect.gen(function*() {
          const t = yield* TestBoard.mount(recorded, BoardView.make(recorded.board))
          // Pressed at its middle and carried 40 px right: past the board's 3 px slop, so it drags.
          yield* t.answer(TrackGestures.name, Gesture.Down({ ...docs, pointer: 1 }))
          for (let i = 1; i <= 4; i++) {
            yield* t.answer(TrackGestures.name, Gesture.Move({ x: docs.x + 10 * i, y: docs.y, pointer: 1 }))
            yield* t.frame(16)
          }
          expect((yield* SubscriptionRef.get(recorded.board.state)).interaction._tag).toBe("Dragging")
        }))
        yield* recorded.settle
        const s = yield* SubscriptionRef.get(recorded.board.state)
        expect({ interaction: s.interaction._tag, version: s.version }).toEqual({ interaction: "Idle", version: began })
      }))
  )
})
