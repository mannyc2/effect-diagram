// @vitest-environment happy-dom
/**
 * A wheel or a pinch moves the board's hover with the board (spec 04 §3.3): once a wheel or a pinch has panned or
 * zoomed the board under a still pointer, the board's hover is the part now under the input's point. The wheel carries
 * its point, as the gesture mount reads it; the browser's `pointerover`, which the mount does not hear, plays no part.
 * Found in Chrome 151 (m2's `ui-events.md`, round 5, its run `commandWheelPan`): under "pan", a plain wheel of (30, 40)
 * brought Keys under a still mouse over Dark, Chrome firing `pointerout` and `pointerover` with no move between, and the
 * board's hover stayed on Dark.
 *
 * Worked by hand on the kanban guide's board, 640 px wide, given `wheelBehavior` "pan", through `TestBoard`'s hands.
 * Its camera frames the drawing as drawn, 468 x 172: its point the drawing's middle (234, 86), at zoom 1, so a view px
 * is the scene's own, and a wheel with no key moves the point by its deltas over the zoom. Write the docs, Todo's first
 * card, is 192 x 56 at (32, 76), its middle p = (128, 104); Done's card, Parse the grammar (`cards/#1`), is the same at
 * (236, 76), 204 px to its right, its middle q = (332, 104).
 *
 * - Every state the board publishes, read as its camera's point and its hover: the mouse moves onto p, and the board
 *   hovers Write the docs. The wheel turned 204 px across at p, the mouse still: the camera's point goes to (438, 86),
 *   so p shows the scene's (332, 104), Parse the grammar's middle, and the board hovers it, in the state that moves
 *   the camera. 204 px back: Write the docs again. Then 100 px down: the point at (234, 186), p shows (128, 204), under
 *   the drawing, and the board hovers nothing. Its bus is told each change (`Hovered`): Write the docs, Parse the
 *   grammar, Write the docs, none.
 * - The mouse on p, two fingers pinch 1.5 times about q: their first move spreads them from 100 px apart to 106.25,
 *   the first finger's, so the first pinch zooms about (332, 100.875), on Parse the grammar, and the board hovers it
 *   from then on; the pinches' product, 1.5, is its zoom. Its bus is told Write the docs, then Parse the grammar.
 *
 * Shown failing on the board before, whose hover stayed on the part the mouse last moved over, and on mutants planted
 * in `input.ts` and `live.ts` for the check (not kept): the hover read through the camera before it moved, the wheel's
 * check fails; a pinch that moves no hover, the pinch's; the camera moved before the state that shows the hover, or
 * outside the state's lock, the wheel's, a state showing the board moved and the hover left behind; the hover never
 * let go to none as the camera moves, the wheel's; its change not told, both.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Board from "effect-diagram/Board"
import * as BoardView from "effect-diagram/BoardView"
import * as Text from "effect-diagram/Text"
import { Kanban } from "effect-diagram/types/kanban"
import type { Model_ as KanbanModel } from "effect-diagram/types/kanban"
import * as TestBoard from "effect-diagram/ui/testing"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import type * as Scope from "effect/Scope"
import * as Stream from "effect/Stream"
import * as SubscriptionRef from "effect/SubscriptionRef"
import { TestAnimationFrames } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"

type Needs = TestHost.TestHost | TestAnimationFrames.TestAnimationFrames | Scope.Scope | Text.TextMetrics
const run = <A, E>(f: Effect.Effect<A, E, Needs>) =>
  f.pipe(Effect.scoped, Effect.provide(Layer.mergeAll(TestHost.layer(), TestAnimationFrames.layer, Text.layerBuiltin)))

const kanban = Kanban.guide.example as KanbanModel

/** Write the docs, Todo's first card (192 x 56 at (32, 76)): its middle. */
const p = { x: 128, y: 104 }
/** Parse the grammar, Done's card (192 x 56 at (236, 76)): its middle. */
const q = { x: 332, y: 104 }

/** The kanban board 640 px wide in its view, given `wheelBehavior` "pan", for `TestBoard`'s hands. */
const mounted = Effect.gen(function*() {
  const recorded = yield* Board.makeRecorded(Kanban)(kanban, { width: 640, camera: { wheelBehavior: "pan" } })
  return { t: yield* TestBoard.mount(recorded, BoardView.make(recorded.board.viewAdapter)), recorded }
})

/** The part a board's state hovers, or its interaction's tag where it hovers none. */
const hoverOf = <M>(s: Board.State<M>) => (s.interaction._tag === "Hover" ? s.interaction.part : s.interaction._tag)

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
    Array.filterMap((e) =>
      e._tag === "Hovered" ? Result.succeed(Option.getOrElse(e.part, () => "none")) : Result.failVoid
    )
  )

describe("a wheel or a pinch moves the board's hover with the board", () => {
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

  it.effect("a pinch: the hover is the part now under the pinch's point", () =>
    run(Effect.gen(function*() {
      const { t, recorded } = yield* mounted
      yield* t.hover(p)
      yield* t.pinch(q, 1.5)
      const s = yield* SubscriptionRef.get(t.board.state)
      expect(hoverOf(s)).toBe("cards/#1")
      expect(s.camera.zoom - 1.5).toBeCloseTo(0, 9)
      expect(yield* told(recorded)).toEqual(["cards/docs", "cards/#1"])
    })))
})
