// @vitest-environment happy-dom
/**
 * A board's view lets go of the presses it left on its board when it ends, and of its own alone (`pressed.ts`): each
 * view keeps the pointers it pressed, so a page that drops one of two views of a board mid-drag ends that view's drag.
 *
 * Two views of the Kanban board, 640 px wide, on one page, the first above the second. The first view's gesture mount
 * reports a press of pointer 1 on Write the docs (Todo's first card, at (128, 94)) and four moves 10 px right,
 * a frame apart: past the board's 3 px slop, so the board drags. The page then drops the first view and keeps the
 * second: the first's end cancels its press, as the pointer's own cancel would, so the board is idle again at the
 * version it began at.
 *
 * Planted for the check (not kept): the views sharing one set of pressed pointers (`component.ts` providing it with no
 * `local`), whose end waits for the last view of the page to end, so the board stays Dragging under the view kept.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Board from "effect-diagram/Board"
import * as BoardView from "effect-diagram/BoardView"
import * as Text from "effect-diagram/Text"
import { Kanban } from "effect-diagram/types/kanban"
import type { Model_ as KanbanModel } from "effect-diagram/types/kanban"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import type * as Scope from "effect/Scope"
import * as SubscriptionRef from "effect/SubscriptionRef"
import * as TestClock from "effect/testing/TestClock"
import { Html } from "effect/ui/html"
import { TestAnimationFrames } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { Gesture, TrackGestures } from "../../../board/src/ui/board/gestures.ts"

type Needs = TestHost.TestHost | TestAnimationFrames.TestAnimationFrames | Scope.Scope | Text.TextMetrics
const run = <A, E>(f: Effect.Effect<A, E, Needs>) =>
  f.pipe(Effect.scoped, Effect.provide(Layer.mergeAll(TestHost.layer(), TestAnimationFrames.layer, Text.layerBuiltin)))

const kanban = Kanban.guide.example as KanbanModel

/** Write the docs, Todo's first card (192 x 56 at (32, 76)): a point on it, its middle across, 18 px down. */
const docs = { x: 128, y: 94 }

/** A page with two views of one board: the first shown while its props say `both`, the second always. */
const twoViews = (board: Board.Board<KanbanModel>) =>
  Html.component({
    name: "TwoViews",
    props: Schema.Struct({ both: Schema.Boolean }),
    model: Schema.Null,
    message: Schema.Never
  }).make({
    init: () => null,
    update: ($) => $.model,
    view: (h) =>
      h.div.children(
        ...(h.props.both ? [BoardView.make(board, { key: "first" })(h)] : []),
        BoardView.make(board, { key: "second" })(h)
      )
  })

describe("a board's view's end", () => {
  it.effect("lets go of its own presses alone: a page that drops one of two views mid-drag ends its drag", () =>
    run(Effect.gen(function*() {
      const recorded = yield* Board.makeRecorded(Kanban)(kanban, { width: 640 })
      const now = Effect.map(SubscriptionRef.get(recorded.board.state), (s) => ({
        interaction: s.interaction._tag,
        version: s.version
      }))
      const began = (yield* now).version
      const settle = Effect.all([TestHost.settle, recorded.settle, TestHost.settle, recorded.settle, TestHost.settle], {
        concurrency: 1,
        discard: true
      })
      const host = yield* TestHost.TestHost
      const root = yield* TestHost.mount(twoViews(recorded.board), { both: true })
      yield* settle
      // The first view's gesture mount: the one on the first board's box.
      const box = Option.getOrThrow(Array.head(root.all(Locator.attr("role", "application"))))
      const first = Option.getOrThrow(
        Array.findFirst(host.host.mounts(), (m) => m.mount.name === TrackGestures.name && m.node === box)
      )
      first.answer(Gesture.Down({ ...docs, pointer: 1 }))
      yield* settle
      for (let i = 1; i <= 4; i++) {
        first.answer(Gesture.Move({ x: docs.x + 10 * i, y: docs.y, pointer: 1 }))
        yield* TestClock.adjust(16)
        yield* TestAnimationFrames.fire(16)
        yield* settle
      }
      expect((yield* now).interaction).toBe("Dragging")
      root.setProps({ both: false })
      yield* settle
      expect(yield* now).toEqual({ interaction: "Idle", version: began })
    })))
})
