// @vitest-environment happy-dom
/**
 * A wheel moves the board's hover with the board (spec 04 §3.3): once a wheel has panned the board under a still
 * mouse, the board's hover is the part now under the wheel's point, which is the mouse's. The wheel carries its point,
 * as the gesture mount reads it; the browser's `pointerover`, which the mount hears for the mouse's point alone, sending
 * nothing, plays no part. A pinch, a zoom key, the page's camera and the page's scroll re-hover at the mouse's point
 * too (`./hoverFollows.test.ts`, `./pageScrollHover.test.ts`).
 * Found in Chrome 151 (m2's `ui-events.md`, round 5, its run `commandWheelPan`): under "pan", a plain wheel of (30, 40)
 * brought Keys under a still mouse over Dark, Chrome firing `pointerout` and `pointerover` with no move between, and the
 * board's hover stayed on Dark.
 *
 * Worked by hand on the kanban guide's board, 640 px wide, given `wheelBehavior` "pan", through `TestBoard`'s hands.
 * Its camera frames the drawing as drawn, 468 x 172: its point the drawing's middle (234, 86), at zoom 1, so a view px
 * is the scene's own, and a wheel with no key moves the point by its deltas over the zoom. Write the docs, Todo's first
 * card, is 192 x 56 at (32, 76), its middle p = (128, 104); Done's card, Parse the grammar (`cards/#1`), is the same at
 * (236, 76), 204 px to its right, its middle (332, 104).
 *
 * - Every state the board publishes, read as its camera's point and its hover: the mouse moves onto p, and the board
 *   hovers Write the docs. The wheel turned 204 px across at p, the mouse still: the camera's point goes to (438, 86),
 *   so p shows the scene's (332, 104), Parse the grammar's middle, and the board hovers it, in the state that moves
 *   the camera. 204 px back: Write the docs again. Then 100 px down: the point at (234, 186), p shows (128, 204), under
 *   the drawing, and the board hovers nothing. Its bus is told each change (`Hovered`): Write the docs, Parse the
 *   grammar, Write the docs, none.
 *
 * Shown failing on the board before, whose hover stayed on the part the mouse last moved over, and on mutants planted
 * in `input.ts` and `live.ts` for the check (not kept): the hover read through the camera before it moved; the camera
 * moved before the state that shows the hover, or outside the state's lock, a state showing the board moved and the
 * hover left behind; the hover never let go to none as the camera moves; its change not told.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Board from "effect-diagram/Board"
import * as BoardView from "effect-diagram/BoardView"
import * as Text from "effect-diagram/Text"
import { Kanban } from "effect-diagram/types/kanban"
import type { Model_ as KanbanModel } from "effect-diagram/types/kanban"
import * as TestBoard from "effect-diagram/ui/testing"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import type * as Scope from "effect/Scope"
import * as Stream from "effect/Stream"
import * as SubscriptionRef from "effect/SubscriptionRef"
import { TestAnimationFrames } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"

/** Whether the board's pointer hovers a part. */
const isHover = /*#__PURE__*/ Data.taggedEnum<Board.Interaction>().$is("Hover")

/** Whether an event tells the part under the mouse. */
const isHovered = /*#__PURE__*/ Data.taggedEnum<Board.Event>().$is("Hovered")

type Needs = TestHost.TestHost | TestAnimationFrames.TestAnimationFrames | Scope.Scope | Text.TextMetrics
const run = <A, E>(f: Effect.Effect<A, E, Needs>) =>
  f.pipe(Effect.scoped, Effect.provide(Layer.mergeAll(TestHost.layer(), TestAnimationFrames.layer, Text.layerBuiltin)))

const kanban = Kanban.guide.example as KanbanModel

/** Write the docs, Todo's first card (192 x 56 at (32, 76)): its middle. */
const p = { x: 128, y: 104 }

/** The kanban board 640 px wide in its view, given `wheelBehavior` "pan", for `TestBoard`'s hands. */
const mounted = Effect.gen(function*() {
  const recorded = yield* Board.makeRecorded(Kanban)(kanban, { width: 640, camera: { wheelBehavior: "pan" } })
  return { t: yield* TestBoard.mount(recorded, BoardView.make(recorded.board.viewAdapter)), recorded }
})

/** The part a board's state hovers, or its interaction's tag where it hovers none. */
const hoverOf = <M>(s: Board.State<M>) => (isHover(s.interaction) ? s.interaction.part : s.interaction._tag)

/** Every state the board publishes from now on, the one now first, as its camera's point and its hover. */
const states = <M>(t: TestBoard.TestBoard<M>) =>
  Effect.gen(function*() {
    const seen: Array<string> = []
    yield* Effect.forkScoped(
      Stream.runForEach(
        SubscriptionRef.changes(t.board.state),
        (s) => Effect.sync(() => void seen.push(`(${s.camera.x}, ${s.camera.y}) ${hoverOf(s)}`))
      ),
      { startImmediately: true }
    )
    return seen
  })

/** The parts the board's bus was told the mouse is over (`Hovered`), in order: none as "none". */
const told = <M>(recorded: Board.Recorded<M>) =>
  Effect.map(
    recorded.events,
    Array.filterMap((e) => isHovered(e) ? Result.succeed(Option.getOrElse(e.part, () => "none")) : Result.failVoid)
  )

describe("a wheel moves the board's hover with the board", () => {
  it.effect("a wheel that pans the board under a still mouse: the hover is the part now under the wheel's point", () =>
    run(Effect.gen(function*() {
      const { t, recorded } = yield* mounted
      const seen = yield* states(t)
      yield* t.hover(p)
      yield* t.scroll(p, { x: 204, y: 0 })
      yield* t.scroll(p, { x: -204, y: 0 })
      yield* t.scroll(p, { x: 0, y: 100 })
      yield* Effect.yieldNow
      expect(Array.dedupeAdjacent(seen)).toEqual([
        "(234, 86) Idle",
        "(234, 86) cards/docs",
        "(438, 86) cards/#1",
        "(234, 86) cards/docs",
        "(234, 186) Idle"
      ])
      expect(yield* told(recorded)).toEqual(["cards/docs", "cards/#1", "cards/docs", "none"])
    })))
})
