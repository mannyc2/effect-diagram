// @vitest-environment happy-dom
/**
 * A pointer's drop on a board's view as a browser fires it, and what the live region says of it (round 5's report,
 * found in Chrome on a kanban board: a card dragged into Done, rested on and let go, landed, and the region said it
 * was put back). The view is hydrated over the server's markup in happy-dom (`ssr`), so its gesture mount listens on a
 * real box and each pointer event is a DOM event fired over the drawing; happy-dom lays nothing out, so a point of the
 * page is the view's own. A press captures its pointer (the mount's `setPointerCapture`), so a browser follows its
 * `pointerup` at once with a `lostpointercapture` (Pointer Events, "Implicit release of pointer capture"), both before
 * any change of the board's comes back: they are fired together. Time is the TestClock's: a frame moves it 16 ms and
 * fires an animation frame.
 *
 * Worked by hand on the kanban guide's board, 640 px wide (Todo holds Write the docs, Done holds Parse the grammar):
 * the card is pressed at its middle and carried in 20 moves, a frame each, to the middle of Done across and 20 px above
 * its foot, where it goes into Done; the hand rests 250 ms (16 frames) and lets go. The drop lands: the board tells one
 * `Edited`, its version 1, the card in Done, and the region says "Write the docs dropped.". Carried 20 px down instead,
 * the card is still in its place, the only card in Todo: nothing lands, nothing is told, version 0, and the region
 * says "Write the docs put back.". Carried into Done on a board whose page refuses every change: the board tells one
 * `Refused`, version 0, the card in Todo, "Write the docs put back.". The words are what the board did, whatever the
 * last preview showed and whatever the browser fires after the release.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Board from "effect-diagram/Board"
import * as BoardView from "effect-diagram/BoardView"
import * as Scene from "effect-diagram/Scene"
import * as Text from "effect-diagram/Text"
import { Kanban } from "effect-diagram/types/kanban"
import type { Model_ as KanbanModel } from "effect-diagram/types/kanban"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import type * as Scope from "effect/Scope"
import * as SubscriptionRef from "effect/SubscriptionRef"
import * as TestClock from "effect/testing/TestClock"
import type { View } from "effect/ui"
import { Html } from "effect/ui/html"
import { ssr, TestAnimationFrames } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"

/** The events' guards. */
const { $is: isEvent } = /*#__PURE__*/ Data.taggedEnum<Board.Event>()
const isEdited = /*#__PURE__*/ isEvent("Edited")
const isRefused = /*#__PURE__*/ isEvent("Refused")

const kanban = Kanban.guide.example as KanbanModel
type Needs = TestHost.TestHost | TestAnimationFrames.TestAnimationFrames | Scope.Scope | Text.TextMetrics

const run = <A, E>(f: Effect.Effect<A, E, Needs>) =>
  f.pipe(Effect.scoped, Effect.provide(Layer.mergeAll(TestHost.layer(), TestAnimationFrames.layer, Text.layerBuiltin)))

const page = (view: (h: Html.H<never>) => View.Content<never>) =>
  Html.component({ name: "Page", model: Schema.Null, message: Schema.Never }).make({
    init: () => null,
    update: ($) => $.model,
    view
  })

/** A pointer's event as a browser fires it, at a point of the page: the first pointer, its main button. */
const pointer = (type: string, at: Scene.Point) =>
  new PointerEvent(type, { clientX: at.x, clientY: at.y, pointerId: 1, button: 0, bubbles: true, cancelable: true })

const middle = (b: Scene.Box): Scene.Point => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 })

/** What a drop did: the edits and refusals the board told, its version, the card's column, and the region's words. */
interface Dropped {
  readonly told: ReadonlyArray<string>
  readonly version: number
  readonly column: string | undefined
  readonly said: string
}

/**
 * The kanban board's view in happy-dom (`options` over its 640 px width), Write the docs pressed at its middle, carried
 * in 20 moves (a frame each) to `to(card, done)`, rested on for 250 ms and let go as a browser lets go, then 30 frames
 * for the drop to play: what the drop did, and the inputs the view gave the board.
 */
const carried = (
  to: (card: Scene.Box, done: Scene.Box) => Scene.Point,
  options?: Board.Options<KanbanModel>
) =>
  Effect.gen(function*() {
    const recorded = yield* Board.makeRecorded(Kanban)(kanban, { width: 640, ...options })
    const adapter = recorded.board.viewAdapter
    const given: Array<string> = []
    const recording: Board.ViewAdapter<KanbanModel> = {
      ...adapter,
      dispatch: (input) => Effect.andThen(Effect.sync(() => given.push(input._tag)), adapter.dispatch(input))
    }
    const { container } = yield* ssr(page(BoardView.make(recording)), {})
    const settle = TestHost.settle.pipe(Effect.andThen(recorded.settle), Effect.andThen(TestHost.settle))
    const frame = TestClock.adjust(16).pipe(Effect.andThen(TestAnimationFrames.fire(16)), Effect.andThen(settle))
    yield* settle
    const drawing = container.querySelector("[role=application] svg")
    if (drawing === null) return yield* Effect.die(new Error("the view drew no board"))
    const { scene } = yield* SubscriptionRef.get(recorded.board.state)
    const card = Scene.bounds(Scene.ofPart(scene, "cards/docs"))
    const from = middle(card)
    const end = to(card, Scene.bounds(Scene.ofPart(scene, "columns/done")))
    drawing.dispatchEvent(pointer("pointerdown", from))
    yield* settle
    for (let i = 1; i <= 20; i++) {
      const at = { x: from.x + ((end.x - from.x) * i) / 20, y: from.y + ((end.y - from.y) * i) / 20 }
      drawing.dispatchEvent(pointer("pointermove", at))
      yield* frame
    }
    for (let i = 0; i < 16; i++) yield* frame
    // Let go as a browser lets go: the release, and at once the capture's end, before the board's change comes back.
    drawing.dispatchEvent(pointer("pointerup", end))
    drawing.dispatchEvent(pointer("lostpointercapture", end))
    yield* settle
    for (let i = 0; i < 30; i++) yield* frame
    const s = yield* SubscriptionRef.get(recorded.board.state)
    const told = Array.map(
      Array.filter(yield* recorded.events, (e) => isEdited(e) || isRefused(e)),
      (e) => e._tag
    )
    const dropped: Dropped = {
      told,
      version: s.version,
      column: Option.getOrUndefined(Array.findFirst(s.model.cards, (c) => c.id === "docs"))?.column,
      said: container.querySelector("[role=status]")?.textContent ?? ""
    }
    return { dropped, given }
  })

/** Into Done: the middle of the column across, 20 px above its foot. */
const intoDone = (_card: Scene.Box, done: Scene.Box): Scene.Point => ({
  x: done.x + done.width / 2,
  y: done.y + done.height - 20
})

/** 20 px down from the card's middle: still its own place. */
const stays = (card: Scene.Box): Scene.Point => ({ x: card.x + card.width / 2, y: card.y + card.height / 2 + 20 })

describe("BoardView: a pointer's drop, let go as a browser lets go", () => {
  it.effect("a drop that lands is said dropped, after a rest and a release as a browser fires it", () =>
    run(Effect.gen(function*() {
      const { dropped } = yield* carried(intoDone)
      expect(dropped).toEqual({ told: ["Edited"], version: 1, column: "done", said: "Write the docs dropped." })
    })))

  // The gesture mount reports each pointer's end once: the lostpointercapture a browser fires after the pointerup ends
  // a press that has ended already, and is no cancel of it (the board, and a page's tools, would hear one after every
  // release, and lose the part under the pointer).
  it.effect("a press, its carry and its release, fired as a browser fires them, reach the board as one press, the moves and one release", () =>
    run(Effect.gen(function*() {
      const { given } = yield* carried(intoDone)
      expect(given).toEqual(["Down", ...Array.replicate("Move", 20), "Up"])
    })))

  it.effect("a drop that lands nothing is said put back: let go in its own place, or refused by the page", () =>
    run(Effect.gen(function*() {
      expect((yield* carried(stays)).dropped).toEqual({
        told: [],
        version: 0,
        column: "todo",
        said: "Write the docs put back."
      })
      const refused = yield* carried(intoDone, { accept: () => Effect.succeed(Board.rejected("not now")) })
      expect(refused.dropped).toEqual({
        told: ["Refused"],
        version: 0,
        column: "todo",
        said: "Write the docs put back."
      })
    })))
})
