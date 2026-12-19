// @vitest-environment happy-dom
/**
 * The hover follows the mouse (spec 04 §3.3, decided in M2): the board remembers the last point of a mouse or a pen,
 * and every camera change re-hovers there, in the state that shows the camera, and tells the page (`Hovered`) where the
 * part changed: a wheel, a pinch, a zoom key, the page moving the camera (`board.camera`, as a minimap does). A touch
 * never hovers. Round 6 had a pinch hover the part under the fingers, so a touchscreen's pinch left a hover no mouse
 * made, and a zoom key or the page's camera left the hover on a part the mouse was no longer over.
 *
 * Worked by hand on the kanban guide's board, 640 px wide, through `TestBoard`'s hands. Its camera frames the drawing
 * as drawn, 468 x 172: its point is the scene point at the view's middle, (234, 86), so a view point v shows the scene's
 * point + (v - (234, 86)) / zoom; at zoom 1 a view px is the scene's own. Write the docs (`cards/docs`) is 192 x 56 at
 * (32, 76), Parse the grammar (`cards/#1`) the same at (236, 76), inside Todo's column (200 x 108 at (28, 28)) and
 * Done's (at (232, 28)); a mark is hit within 4 px of it. p = (128, 104) is the docs' middle, q = (332, 104) #1's.
 *
 * - A touchscreen's pinch, no mouse: two fingers spread 1.5 times about q, from 100 px apart to 150. No state hovers
 *   anything, and nothing is told; the zoom is the pinches' product, 1.5.
 * - The mouse resting on p, the same pinch: each finger's move zooms about the fingers' middle, always 332 across, so p
 *   shows the scene's 332 - 204 / zoom across, 128 at zoom 1 and 196 at 1.5, and 103.5 to 104 down: the docs
 *   throughout, though #1 is under the fingers. Then two fingers pinch a third about q: each finger's move takes the
 *   zoom down by 0.125, 1.375, 1.25 and on, and p shows 101 to 104 down, and across 60 at 0.75, still the docs, then
 *   5.6 at 0.625, left of Todo's column (28, less 4): nothing, in the state that shows zoom 0.625. Every state from the
 *   mouse's hover on shows the part p shows through that state's camera. Told: the docs, then none.
 * - A zoom key under a still mouse at m = (128, 150), under the docs and below Todo's column (to 136, and 4): nothing.
 *   `+` zooms to 1.5 about the view's middle, so m shows (234, 86) + (-106, 64) / 1.5 = (163.33, 128.67): the docs.
 *   `0` takes the zoom back to 1: (128, 150), nothing. Told: the docs, then none.
 * - The page moves the camera's point from (234, 86) to (438, 86), the mouse resting on p: p shows (332, 104), #1, in
 *   the state that shows the camera. Told: the docs, then #1.
 * - The mouse carries the docs 12 px right, and the page moves the camera the same way: the drag is still shown, and
 *   no hover is read under the mouse while a part is in hand. Told: the docs, as the mouse came to them, alone.
 * - A finger taps q, the mouse resting on p: the tap selects #1, and the hover stays on the docs, the finger's leaving
 *   the screen (its `pointerleave`, which the mount sends the board as the finger's cancel) the finger's own, not the
 *   mouse's. `+` then re-hovers at p, which shows (163.33, 98): still the docs, so nothing more is told.
 * - A finger carries the docs, and the page removes them under it: the drag ends, and the finger, still down, moves on
 *   to q and lifts. Nothing is hovered, before, during or after the drag, and nothing told: a pointer is the mouse only
 *   once it moves with no press of its own, which a touch never does.
 *
 * Shown failing on the board before, and on mutants planted for the check (not kept): the camera's follower that only
 * publishes (`board.ts`), the page's case; a follower that re-hovers where the board framed the drawing too,
 * `../board/drag.test.ts`'s drop, idle after it; a re-hover over a part in hand (`live.ts`), the drag's; the re-hover
 * read through the camera before it moved, or its change not told, the pinch's, the key's and the page's; every
 * cancel letting the hover go (`input.ts`), the tap's; every pointer's move hovering, or a pressed pointer's move taken
 * for the mouse's (`../../../board/src/internal/stage/pointers.ts`), the finger's whose drag ended. Two change nothing
 * these cases see: a camera input whose own state re-hovers nothing (`input.ts`'s `look`), as the camera's follower
 * re-hovers once the input is handled (look's own keeps the next input reading the camera it moved), and a re-hover
 * with no mouse letting the hover go, as on a board only the mouse hovers.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Board from "effect-diagram/Board"
import * as BoardView from "effect-diagram/BoardView"
import * as Camera from "effect-diagram/Camera"
import * as Scene from "effect-diagram/Scene"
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
type State = Board.State<KanbanModel>

/** Write the docs' middle. */
const p = { x: 128, y: 104 }
/** Parse the grammar's middle. */
const q = { x: 332, y: 104 }
/** Under Write the docs, and below Todo's column. */
const m = { x: 128, y: 150 }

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

/**
 * The part a view point shows through a state's camera, as worked by hand: the scene point at the view's middle
 * (234, 86), plus the point's offset from it over the zoom; "Idle" over nothing.
 */
const shownAt = (s: State, at: Scene.Point) => {
  const point = { x: s.camera.x + (at.x - 234) / s.camera.zoom, y: s.camera.y + (at.y - 86) / s.camera.zoom }
  return Option.getOrElse(
    Option.flatMap(Scene.hit(s.scene, point), (mark) => Option.fromUndefinedOr(mark.part)),
    () => "Idle"
  )
}

describe("the hover follows the mouse: every camera change re-hovers at its last point, and a touch never hovers", () => {
  it.effect("a touchscreen's pinch, with no mouse: no hover", () =>
    run(Effect.gen(function*() {
      const { t, recorded } = yield* mounted
      const seen = yield* states(t)
      yield* t.pinch(q, 1.5)
      expect(Array.dedupeAdjacent(Array.map(seen, hoverOf))).toEqual(["Idle"])
      expect(yield* told(recorded)).toEqual([])
      expect(t.camera().zoom).toBeCloseTo(1.5, 9)
    })))

  it.effect("a pinch under the resting mouse: the hover is the part under the mouse, not under the fingers", () =>
    run(Effect.gen(function*() {
      const { t, recorded } = yield* mounted
      const seen = yield* states(t)
      yield* t.hover(p)
      yield* t.pinch(q, 1.5)
      expect(hoverOf(yield* SubscriptionRef.get(t.board.state))).toBe("cards/docs")
      yield* t.pinch(q, 1 / 3)
      expect(Array.dedupeAdjacent(Array.map(seen, hoverOf))).toEqual(["Idle", "cards/docs", "Idle"])
      const hovered = Array.dropWhile(seen, (s) => hoverOf(s) !== "cards/docs")
      const left = Array.findFirst(hovered, (s) => hoverOf(s) === "Idle")
      expect(Option.getOrUndefined(Option.map(left, (s) => s.camera.zoom))).toBeCloseTo(0.625, 9)
      expect(Array.filter(hovered, (s) => hoverOf(s) !== shownAt(s, p))).toEqual([])
      expect(yield* told(recorded)).toEqual(["cards/docs", "none"])
    })))

  it.effect("a zoom key under a still mouse: the hover is the part now under it", () =>
    run(Effect.gen(function*() {
      const { t, recorded } = yield* mounted
      const seen = yield* states(t)
      yield* t.hover(m)
      yield* t.zoomKey("+")
      yield* t.zoomKey("0")
      expect(Array.dedupeAdjacent(Array.map(seen, (s) => `${Math.round(s.camera.zoom * 100)}% ${hoverOf(s)}`)))
        .toEqual(["100% Idle", "150% cards/docs", "100% Idle"])
      expect(yield* told(recorded)).toEqual(["cards/docs", "none"])
    })))

  it.effect("the page moving the camera under a still mouse: the hover is the part now under it", () =>
    run(Effect.gen(function*() {
      const { t, recorded } = yield* mounted
      const seen = yield* states(t)
      yield* t.hover(p)
      yield* SubscriptionRef.set(t.board.camera, Camera.make({ x: 438, y: 86 }))
      yield* t.frame()
      expect(Array.dedupeAdjacent(Array.map(seen, (s) => `(${s.camera.x}, ${s.camera.y}) ${hoverOf(s)}`))).toEqual([
        "(234, 86) Idle",
        "(234, 86) cards/docs",
        "(438, 86) cards/#1"
      ])
      expect(yield* told(recorded)).toEqual(["cards/docs", "cards/#1"])
    })))

  it.effect("the page moving the camera with a part in hand: the drag stays shown, and nothing is hovered", () =>
    run(Effect.gen(function*() {
      const { t, recorded } = yield* mounted
      yield* t.hover(p)
      yield* t.down(p)
      yield* t.move({ x: p.x + 12, y: p.y })
      yield* SubscriptionRef.set(t.board.camera, Camera.make({ x: 438, y: 86 }))
      yield* t.frame()
      expect(hoverOf(yield* SubscriptionRef.get(t.board.state))).toBe("Dragging")
      expect(yield* told(recorded)).toEqual(["cards/docs"])
    })))

  it.effect("a finger's tap under a resting mouse: it selects, and the hover stays the mouse's", () =>
    run(Effect.gen(function*() {
      const { t, recorded } = yield* mounted
      const seen = yield* states(t)
      yield* t.hover(p)
      yield* t.touchDown(q)
      yield* t.touchUp(q)
      expect((yield* SubscriptionRef.get(t.board.state)).selection).toEqual(["cards/#1"])
      yield* t.zoomKey("+")
      expect(Array.dedupeAdjacent(Array.map(seen, hoverOf))).toEqual(["Idle", "cards/docs"])
      expect(yield* told(recorded)).toEqual(["cards/docs"])
    })))

  it.effect("a finger whose drag the page ended moves on over a card: no hover", () =>
    run(Effect.gen(function*() {
      const { t, recorded } = yield* mounted
      const seen = yield* states(t)
      yield* t.touchDown(p)
      yield* t.touchMove({ x: p.x + 12, y: p.y })
      yield* recorded.board.edit([{ op: "remove", path: "/cards/docs" }])
      yield* t.frame()
      yield* t.touchMove(q)
      yield* t.touchUp(q)
      expect(Array.dedupeAdjacent(Array.map(seen, hoverOf))).toEqual(["Idle", "Dragging", "Idle"])
      expect(yield* told(recorded)).toEqual([])
    })))
})
