// @vitest-environment happy-dom
/**
 * A page's scroll under a still mouse re-hovers (spec 04 §3.3, decided in M2): the view hears the page scroll, and
 * gives the board the mouse's last point again, read against where the board's box is now, so the board's hover is the
 * part now under the mouse. Chrome fires `scroll` and no move as the page scrolls under a still mouse, so the board kept
 * its hover on the part the mouse was over before, as it did under a wheel that moved the board (`wheelHover.test.ts`).
 * Before the `scroll`, Chrome fires the box's `pointerleave` where the box has left the mouse, and a `pointerover` where
 * the box has come under it (m2's `ui-events.md`, its `wheel` runs).
 *
 * Worked by hand on the kanban guide's board, 640 px wide, through `TestBoard`'s hands. Its camera frames the drawing
 * as drawn, 468 x 172, at zoom 1, so a view px is the scene's own, and the box is as big. Write the docs is 192 x 56 at
 * (32, 76), its middle p = (128, 104); Parse the grammar (`cards/#1`) is the same at (236, 76), 204 px to its right,
 * its middle (332, 104).
 *
 * - The mouse rests on p: the docs. The page scrolls 204 px across: the box moves 204 px left on the screen, so the
 *   still mouse is over the view's (332, 104): #1. 204 px back: the docs. 100 px down: the mouse is at the view's
 *   (128, 204), below the box, which it has left: none. Then the mouse moves to where the view's (332, 104) now is on
 *   the screen, (332, 4): read against the box, now 100 px up, it is (332, 104) of the view: #1. Told: the docs, #1,
 *   the docs, none, #1. The camera never moves.
 * - The mouse rests on p, and the page scrolls 100 px down, the box from under it: none. Then 204 px across and 100 px
 *   up: the box comes back under the still mouse, 204 px left of where it was, so the mouse is over the view's
 *   (332, 104): #1. Told: the docs, none, #1.
 * - The docs pressed on p and carried 10 px right, past the 3 px slop: in hand. The page scrolls 100 px down: the still
 *   mouse is at the view's (138, 204), below the box, and holds its press, so the drag goes on there, as a captured
 *   pointer's moves do off the box. Then 194 px across and 88 px up: the mouse is over (332, 116), into Done 20 px
 *   above its foot (`drop.test.ts`); it rests 250 ms (16 frames) and lets go where it is. The drop lands: one `Edited`,
 *   version 1, the docs in Done, and the region says "Write the docs dropped.".
 * - Zoomed in to 2 by the keys (`+` twice, about the view's middle, the camera's point kept at (234, 86)), a view
 *   point v shows the scene's (117, 43) + v / 2, and the mouse on p still shows the docs, (181, 95). The page scrolls
 *   120 px up, the box 120 px down on the screen: the mouse is at the view's (128, -16), above the box, where the
 *   camera shows (181, 35), inside Todo's column (28 to 228 across, 28 to 136 down), which the view cuts off at its
 *   top (43). The box's leave comes first, so the hover lets go, and the scroll after it re-hovers nothing. Told: the
 *   docs, none.
 * - The mouse rests on p, and a finger taps q: Parse the grammar selected, the hover still the docs, a touch never
 *   hovering. The page scrolls 204 px across: the hover follows the mouse, not the finger, to #1. Told: the docs, #1.
 *
 * Shown failing on the mount before, and on mutants planted in `gestures.ts` for the check (not kept): no scroll heard,
 * every case but the zoomed one's; a point read from the screen's (0, 0), not the box's, the first, the second, the
 * drag's and the finger's; the mouse's point not taken from a `pointerover`, the second; the mouse's leave that keeps
 * its point, the zoomed one's; a finger's point taken for the mouse's, the finger's.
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

/** The events' guards. */
const { $is: isEvent } = /*#__PURE__*/ Data.taggedEnum<Board.Event>()
const isHovered = /*#__PURE__*/ isEvent("Hovered")
const isEdited = /*#__PURE__*/ isEvent("Edited")

type Needs = TestHost.TestHost | TestAnimationFrames.TestAnimationFrames | Scope.Scope | Text.TextMetrics
const run = <A, E>(f: Effect.Effect<A, E, Needs>) =>
  f.pipe(Effect.scoped, Effect.provide(Layer.mergeAll(TestHost.layer(), TestAnimationFrames.layer, Text.layerBuiltin)))

const kanban = Kanban.guide.example as KanbanModel
type State = Board.State<KanbanModel>

/** Write the docs' middle. */
const p = { x: 128, y: 104 }
/** Parse the grammar's middle. */
const q = { x: 332, y: 104 }
/** Into Done: its middle across, 20 px above its foot. */
const end = { x: 332, y: 116 }

/** The kanban board 640 px wide in its view, for `TestBoard`'s hands. */
const mounted = Effect.gen(function*() {
  const recorded = yield* Board.makeRecorded(Kanban)(kanban, { width: 640 })
  return { t: yield* TestBoard.mount(recorded, BoardView.make(recorded.board.viewAdapter)), recorded }
})

/** The part a state hovers, or its interaction's tag where it hovers none. */
const hoverOf = (s: State) => (isHover(s.interaction) ? s.interaction.part : s.interaction._tag)

/** Every state the board publishes from now on, the one now first. */
const states = (t: TestBoard.TestBoard<KanbanModel>) =>
  Effect.gen(function*() {
    const seen: Array<State> = []
    yield* Effect.forkScoped(
      Stream.runForEach(SubscriptionRef.changes(t.board.state), (s) => Effect.sync(() => void seen.push(s))),
      { startImmediately: true }
    )
    return seen
  })

/** The parts the board's bus was told the mouse is over (`Hovered`), in order: none as "none". */
const told = (recorded: Board.Recorded<KanbanModel>) =>
  Effect.map(
    recorded.events,
    Array.filterMap((e) => isHovered(e) ? Result.succeed(Option.getOrElse(e.part, () => "none")) : Result.failVoid)
  )

describe("a page's scroll under a still mouse re-hovers", () => {
  it.effect("the hover is the part now under the mouse, read against where the box is now", () =>
    run(Effect.gen(function*() {
      const { t, recorded } = yield* mounted
      const seen = yield* states(t)
      yield* t.hover(p)
      yield* t.scrollPage({ x: 204, y: 0 })
      yield* t.scrollPage({ x: -204, y: 0 })
      yield* t.scrollPage({ x: 0, y: 100 })
      yield* t.hover(q)
      expect(Array.dedupeAdjacent(Array.map(seen, hoverOf))).toEqual([
        "Idle",
        "cards/docs",
        "cards/#1",
        "cards/docs",
        "Idle",
        "cards/#1"
      ])
      expect(yield* told(recorded)).toEqual(["cards/docs", "cards/#1", "cards/docs", "none", "cards/#1"])
      const c = t.camera()
      expect([c.x, c.y, c.zoom]).toEqual([234, 86, 1])
    })))

  it.effect("the box the page brings back under the still mouse: the hover is the part now under it", () =>
    run(Effect.gen(function*() {
      const { t, recorded } = yield* mounted
      const seen = yield* states(t)
      yield* t.hover(p)
      yield* t.scrollPage({ x: 0, y: 100 })
      yield* t.scrollPage({ x: 204, y: -100 })
      expect(Array.dedupeAdjacent(Array.map(seen, hoverOf))).toEqual(["Idle", "cards/docs", "Idle", "cards/#1"])
      expect(yield* told(recorded)).toEqual(["cards/docs", "none", "cards/#1"])
    })))

  it.effect("a drag the page scrolls under goes on with the mouse, off the box and back, to its drop", () =>
    run(Effect.gen(function*() {
      const { t, recorded } = yield* mounted
      yield* t.down(p)
      yield* t.move({ x: p.x + 10, y: p.y })
      yield* t.frame()
      yield* t.scrollPage({ x: 0, y: 100 })
      yield* t.frame()
      yield* t.scrollPage({ x: 194, y: -88 })
      for (let i = 0; i < 16; i++) yield* t.frame()
      yield* t.up(end)
      for (let i = 0; i < 30; i++) yield* t.frame()
      const s = yield* SubscriptionRef.get(t.board.state)
      const docs = Array.findFirst(s.model.cards, (c) => c.id === "docs")
      expect([s.version, Option.getOrUndefined(docs)?.column]).toEqual([1, "done"])
      expect(t.said()).toBe("Write the docs dropped.")
      expect(Array.filter(yield* recorded.events, isEdited).length).toBe(1)
    })))

  it.effect("the box the page takes from under the mouse, zoomed in: the hover lets go, though a part lies there", () =>
    run(Effect.gen(function*() {
      const { t, recorded } = yield* mounted
      const seen = yield* states(t)
      yield* t.hover(p)
      yield* t.zoomKey("+")
      yield* t.zoomKey("+")
      yield* t.scrollPage({ x: 0, y: -120 })
      expect(Array.dedupeAdjacent(Array.map(seen, (s) => `${Math.round(s.camera.zoom * 100)}% ${hoverOf(s)}`)))
        .toEqual(["100% Idle", "100% cards/docs", "150% cards/docs", "200% cards/docs", "200% Idle"])
      expect(yield* told(recorded)).toEqual(["cards/docs", "none"])
      const c = t.camera()
      expect([c.x, c.y, c.zoom]).toEqual([234, 86, 2])
    })))

  it.effect("a finger's tap under the resting mouse: the page's scroll after it re-hovers at the mouse's point", () =>
    run(Effect.gen(function*() {
      const { t, recorded } = yield* mounted
      const seen = yield* states(t)
      yield* t.hover(p)
      yield* t.touchDown(q)
      yield* t.touchUp(q)
      yield* t.scrollPage({ x: 204, y: 0 })
      expect(Array.dedupeAdjacent(Array.map(seen, hoverOf))).toEqual(["Idle", "cards/docs", "cards/#1"])
      expect(yield* told(recorded)).toEqual(["cards/docs", "cards/#1"])
      expect((yield* SubscriptionRef.get(t.board.state)).selection).toEqual(["cards/#1"])
    })))
})
