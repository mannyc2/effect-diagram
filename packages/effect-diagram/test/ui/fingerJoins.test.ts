// @vitest-environment happy-dom
/**
 * A pinch is two fingers (spec 04 §3.3, decided in M2): a mouse's or a pen's press with a finger is no pinch. While a
 * mouse or a pen holds a press, a finger that lands is ignored, and the press or its drag carries on. The gesture
 * mount took any second pointer for a pinch's: a finger landing on a mouse's drag cancelled the drag (the second
 * pointer's press ends the first's, `joined`), and the mouse's and the finger's moves then zoomed the board.
 *
 * Worked by hand on the kanban guide's board, 640 px wide, through `TestBoard`'s hands (`drop.test.ts`'s drop, with a
 * finger on it). Write the docs (192 x 56 at (32, 76)) is pressed at its middle, p = (128, 104), and carried in 20
 * moves, a frame each, into Done: its middle across, 20 px above its foot, (332, 116). After the 10th, a finger lands
 * on Parse the grammar's middle, (332, 104), drawn as a part that moves (`touch-action: none`, so the page leaves the
 * touch to the board), and moves 30 px down. The mouse carries on, rests 250 ms (16 frames) and lets go; then the
 * finger lifts, and 30 frames let the drop play. The board hears the mouse alone: its move to p, its press, its 20
 * moves and its release, nothing of the finger, and no pinch. The camera still frames the drawing as drawn (its point
 * the drawing's middle, at zoom 1: no pinch zoomed or moved it), the drop lands (version 1, the card in Done), and the
 * region says "Write the docs dropped.".
 *
 * Once the mouse lets go, a finger is the board's again: the mouse presses and lets go on p, then a finger taps q. The
 * board hears the mouse's move, press and release, then the finger's press and release, sent at its release, and its
 * leaving the screen as its cancel; the tap selects Parse the grammar.
 *
 * Nor is a finger already down a pinch's with a mouse: a finger rests on q, its press held till it is known, and the
 * mouse drags the docs 20 px down in 4 moves, their own place, and lets go; then the finger lifts. The board hears the
 * mouse's move, press, 4 moves and release, then the finger's tap, which selects Parse the grammar.
 *
 * Shown failing on the mount before, and on mutants planted in `gestures.ts` for the check (not kept): a finger that
 * lands on a mouse's press not ignored, the drag's case (the board hears its press, moves and tap); a mouse's events
 * taken for a pinch's, as before, the resting finger's (the mouse's press joins it, and its moves pinch); a mouse's
 * press never let go, the tap after it, ignored.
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
import type * as Scope from "effect/Scope"
import * as SubscriptionRef from "effect/SubscriptionRef"
import { TestAnimationFrames } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"

/** Whether an event tells an edit. */
const isEdited = /*#__PURE__*/ Data.taggedEnum<Board.Event>().$is("Edited")

type Needs = TestHost.TestHost | TestAnimationFrames.TestAnimationFrames | Scope.Scope | Text.TextMetrics
const run = <A, E>(f: Effect.Effect<A, E, Needs>) =>
  f.pipe(Effect.scoped, Effect.provide(Layer.mergeAll(TestHost.layer(), TestAnimationFrames.layer, Text.layerBuiltin)))

const kanban = Kanban.guide.example as KanbanModel

/** Write the docs' middle, where the mouse presses. */
const p = { x: 128, y: 104 }
/** Into Done: its middle across, 20 px above its foot. */
const end = { x: 332, y: 116 }
/** Parse the grammar's middle, where the finger lands. */
const q = { x: 332, y: 104 }

/** A board's view whose adapter records each input the view gives the board: its tag, and its pointer's id. */
const recordedView = Effect.gen(function*() {
  const recorded = yield* Board.makeRecorded(Kanban)(kanban, { width: 640 })
  const adapter = recorded.board.viewAdapter
  const given: Array<string> = []
  const recording: Board.ViewAdapter<KanbanModel> = {
    ...adapter,
    dispatch: (input) =>
      Effect.andThen(
        Effect.sync(() => given.push("pointer" in input ? `${input._tag} ${input.pointer}` : input._tag)),
        adapter.dispatch(input)
      )
  }
  return { t: yield* TestBoard.mount(recorded, BoardView.make(recording)), recorded, given }
})

describe("a pinch is two fingers: a finger that lands on a mouse's press is ignored", () => {
  it.effect("a mouse's drag that a finger joins carries on to its drop, with no pinch and no zoom", () =>
    run(Effect.gen(function*() {
      const { t, recorded, given } = yield* recordedView
      yield* t.down(p)
      for (let i = 1; i <= 20; i++) {
        yield* t.move({ x: p.x + ((end.x - p.x) * i) / 20, y: p.y + ((end.y - p.y) * i) / 20 })
        yield* t.frame()
        if (i === 10) {
          yield* t.touchDown(q)
          yield* t.touchMove({ x: q.x, y: q.y + 30 })
        }
      }
      for (let i = 0; i < 16; i++) yield* t.frame()
      yield* t.up(end)
      yield* t.touchUp({ x: q.x, y: q.y + 30 })
      for (let i = 0; i < 30; i++) yield* t.frame()
      expect(given).toEqual(["Move 1", "Down 1", ...Array.replicate("Move 1", 20), "Up 1"])
      const s = yield* SubscriptionRef.get(t.board.state)
      expect([s.camera.x, s.camera.y, s.camera.zoom]).toEqual([s.scene.width / 2, s.scene.height / 2, 1])
      const docs = Array.findFirst(s.model.cards, (c) => c.id === "docs")
      expect([s.version, Option.getOrUndefined(docs)?.column]).toEqual([1, "done"])
      expect(t.said()).toBe("Write the docs dropped.")
      expect(Array.filter(yield* recorded.events, isEdited).length).toBe(1)
    })))

  it.effect("a finger already down makes no pinch with the mouse's press, which goes at once", () =>
    run(Effect.gen(function*() {
      const { t, given } = yield* recordedView
      yield* t.touchDown(q)
      yield* t.drag(p, { x: p.x, y: p.y + 20 }, 4)
      yield* t.touchUp(q)
      expect(given).toEqual([
        "Move 1",
        "Down 1",
        ...Array.replicate("Move 1", 4),
        "Up 1",
        "Down 2",
        "Up 2",
        "Cancel 2"
      ])
      expect((yield* SubscriptionRef.get(t.board.state)).selection).toEqual(["cards/#1"])
    })))

  it.effect("once the mouse lets go, a finger's tap is the board's again", () =>
    run(Effect.gen(function*() {
      const { t, given } = yield* recordedView
      yield* t.press(p)
      yield* t.touchDown(q)
      yield* t.touchUp(q)
      expect(given).toEqual(["Move 1", "Down 1", "Up 1", "Down 2", "Up 2", "Cancel 2"])
      expect((yield* SubscriptionRef.get(t.board.state)).selection).toEqual(["cards/#1"])
    })))
})
