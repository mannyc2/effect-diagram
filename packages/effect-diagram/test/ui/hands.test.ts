// @vitest-environment happy-dom
/**
 * `TestBoard`'s hands where the test has a DOM: each fires at the view's own gesture mount the events Chrome fires for
 * its gesture, and the board gets what the mount makes of them. Before this, the hands answered the mount with what it
 * was assumed to report, so a release the mount misread (Chrome's `lostpointercapture` after `pointerup`, taken as a
 * cancel: a drop announced "put back") never showed in a `TestBoard` test.
 *
 * Worked by hand from the events recorded in headless Chrome 151 (m2's `ui-events.md`) and the mount's reading of them
 * (`gestures.ts`). A mouse that comes to a point from elsewhere moves there first with no button held, a hover
 * (`Move`); a press is `Down`; each move while pressed a `Move`; the release `Up`, and the `lostpointercapture` and the
 * `click` Chrome fires after it nothing more. Two fingers are touches 2 and 3, each pressed at what the view drew where
 * it lands: the first's press waits in the mount till it is known (spec 04 §3.3), and the second lands before the
 * first moves, so it is never sent; each finger's move is then a `Pinch`, two to a step over four steps; both fingers
 * are the pinch's, so their lifts are nothing more. Chrome's own run of the same pinch gave the board, before the
 * touch's press waited, the first's `Down`, its `Cancel` at the second's press, the pinches, the first's `Up` and a
 * `Cancel` as it left the screen. The pinch's moves spread the fingers
 * from 100 px apart to 150, each finger's move a pinch of the new gap over the last, so the board's zoom ends at the
 * product of them, 150 / 100. Control with the wheel is the board's where its page gives no `wheelBehavior` ("only
 * Control or Command with the wheel", spec 04 §3), the mouse coming to it first, zooming it by `2 ^ (100 / 500)` for
 * a wheel up 100 px; and the page's where it gives "none", so the board hears the mouse come and no wheel. The mouse's
 * hover is a `Move` where it comes from elsewhere, and nothing where it is there already. The wheel with no key held is
 * the board's under "pan", which pans the camera by its deltas: (30, 40) takes its point from the drawing's middle,
 * (234, 86), to (264, 126); and the page's where the page gives no `wheelBehavior`, so the board hears the mouse come
 * and no wheel. With no DOM, the hands answer the mount, whose reading they cannot run: the board hears no hover before
 * a press, one pinch, and every wheel.
 *
 * A point given to a hand is the view's, wherever the page has scrolled the box: with the page 40 px down the box is
 * at the screen's -40, and the docs' point (128, 94) at the screen's (128, 54), where the wheel's event is; the board
 * is told of a wheel at (128, 94). In 3.0 the event was at the screen's (128, 94), and the board was told (128, 134).
 *
 * Planted in `gestures.ts` for the check (not kept): the mount's release as it was before m2-interaction's round 5,
 * which took the `lostpointercapture` after a release as a cancel, gives the board a `Cancel` after the press's `Up`
 * and after each finger's lift, and the press's and the pinch's checks fail.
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
import type * as Scope from "effect/Scope"
import * as SubscriptionRef from "effect/SubscriptionRef"
import { TestAnimationFrames } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { inputsOf } from "./inputs.ts"

type Needs = TestHost.TestHost | TestAnimationFrames.TestAnimationFrames | Scope.Scope | Text.TextMetrics
const run = <A, E>(f: Effect.Effect<A, E, Needs>) =>
  f.pipe(Effect.scoped, Effect.provide(Layer.mergeAll(TestHost.layer(), TestAnimationFrames.layer, Text.layerBuiltin)))

const kanban = Kanban.guide.example as KanbanModel

/** The board's zoom now, as its state holds it. */
const zoomOf = <M>(t: TestBoard.TestBoard<M>) => Effect.map(SubscriptionRef.get(t.board.state), (s) => s.camera.zoom)

/** Write the docs, Todo's first card (192 x 56 at (32, 76)): a point on it, its middle across, 18 px down. */
const docs = { x: 128, y: 94 }

/** A board's view whose adapter records each input the view gives the board: its tag, and its pointer's id. */
const recordedView = (options?: Board.Options<KanbanModel>) =>
  Effect.gen(function*() {
    const recorded = yield* Board.makeRecorded(Kanban)(kanban, { width: 640, ...options })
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
    const t = yield* TestBoard.mount(recorded, BoardView.make(recording))
    return { t, given }
  })

describe("TestBoard's hands, with a DOM: the board gets what the gesture mount makes of Chrome's events", () => {
  it.effect("a press, then a drag from where it pressed: a hover there first, then each pointer's end once", () =>
    run(Effect.gen(function*() {
      const { t, given } = yield* recordedView()
      yield* t.press(docs)
      const pressed = given.length
      expect(given).toEqual(["Move 1", "Down 1", "Up 1"])
      yield* t.drag(docs, { x: docs.x + 40, y: docs.y }, 4)
      expect(Array.drop(given, pressed)).toEqual(["Down 1", "Move 1", "Move 1", "Move 1", "Move 1", "Up 1"])
    })))

  it.effect("two fingers: the first's press never sent, a pinch per finger's move, and nothing of their lifts", () =>
    run(Effect.gen(function*() {
      const { t, given } = yield* recordedView()
      yield* t.pinch({ x: 300, y: 150 }, 1.5)
      expect(given).toEqual(Array.replicate("Pinch", 8))
      expect((yield* zoomOf(t)) - 1.5).toBeCloseTo(0, 9)
    })))

  it.effect("Control with the wheel: the board's with no wheelBehavior given, the page's under \"none\"", () =>
    run(Effect.gen(function*() {
      const taken = yield* recordedView()
      yield* taken.t.wheel({ x: 100, y: 50 }, -100)
      expect(taken.given).toEqual(["Move 1", "Wheel"])
      expect((yield* zoomOf(taken.t)) - 2 ** (100 / 500)).toBeCloseTo(0, 9)
      // The page keeps the wheel, and the board is told nothing of it: a tool it steps with each input sees none.
      const left = yield* recordedView({ camera: { wheelBehavior: "none" } })
      yield* left.t.wheel({ x: 100, y: 50 }, -100)
      expect(left.given).toEqual(["Move 1"])
      expect(yield* zoomOf(left.t)).toBe(1)
    })))

  it.effect("the mouse's hover, and the wheel with no key: the board's under \"pan\", the page's with no wheelBehavior", () =>
    run(Effect.gen(function*() {
      const panned = yield* recordedView({ camera: { wheelBehavior: "pan" } })
      yield* panned.t.hover(docs)
      yield* panned.t.hover(docs)
      yield* panned.t.scroll(docs, { x: 30, y: 40 })
      expect(panned.given).toEqual(["Move 1", "Wheel"])
      const c = panned.t.camera()
      expect([c.x, c.y, c.zoom]).toEqual([264, 126, 1])
      const left = yield* recordedView()
      yield* left.t.scroll(docs, { x: 30, y: 40 })
      expect(left.given).toEqual(["Move 1"])
      const still = left.t.camera()
      expect([still.x, still.y, still.zoom]).toEqual([234, 86, 1])
    })))

  it.effect("the wheel on a page that has scrolled: at the view's point it was given", () =>
    run(Effect.gen(function*() {
      const recorded = yield* Board.makeRecorded(Kanban)(kanban, { width: 640, camera: { wheelBehavior: "pan" } })
      const { adapter, given } = inputsOf(recorded.board)
      const t = yield* TestBoard.mount(recorded, BoardView.make(adapter))
      yield* t.scrollPage({ x: 0, y: 40 })
      yield* t.scroll(docs, { x: 30, y: 0 })
      expect(Array.flatMap(given, (g) => "deltaX" in g ? [g.at] : [])).toEqual([docs])
    })))
})
