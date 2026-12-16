// @vitest-environment happy-dom
/**
 * The board under the events Chrome fires, where they leave it wrong: each found by recording Chrome 151's events for a
 * gesture over a Kanban board and the inputs the board got (m2's `ui-events.md`), cut down here to the smallest case
 * that shows it, its answer worked by hand from the recording and the board's rules. Each is `it.fails` till its fix
 * lands, naming the bug, where it lives and its owner; each fixed names its fix.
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
import { Mount } from "effect/ui"
import { TestAnimationFrames } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { Gesture, TrackGestures } from "../../../board/src/ui/board/gestures.ts"

type Needs = TestHost.TestHost | TestAnimationFrames.TestAnimationFrames | Scope.Scope | Text.TextMetrics
const run = <A, E>(f: Effect.Effect<A, E, Needs>) =>
  f.pipe(Effect.scoped, Effect.provide(Layer.mergeAll(TestHost.layer(), TestAnimationFrames.layer, Text.layerBuiltin)))

const kanban = Kanban.guide.example as KanbanModel

/** Write the docs, Todo's first card (192 x 56 at (32, 76)): a point on it, its middle across, 18 px down. */
const docs = { x: 128, y: 94 }

describe("the board under the events Chrome fires", () => {
  /**
   * UNMOUNT_HELD. A page that unmounts the board's view mid-drag leaves the board holding the part. In Chrome (the
   * "unmount" run: Share link pressed, carried over In progress in four moves, then the view's mount interrupted) the
   * board stayed Dragging, its choice into In progress, and heard nothing more: the moves and the release that
   * followed landed on the page. The board outlives its view, so a view mounted again over it shows the part held, and
   * the mouse's next moves carry it with no button held (each a `Move` from the pointer that holds it), its next click
   * dropping it there. Expected: a view's end ends the drag its pointer holds, as the pointer's cancel would: the board
   * idle again at the version it began at. A view mounted again over it then carries nothing: the mouse's move with no
   * button held, 20 px on from where the drag was let go, is a hover, and the board stays at that version. Fixed: the
   * view keeps the pointers it pressed on the board, and its end cancels each it left there (`pressed.ts`).
   */
  it.effect(
    "a view unmounted mid-drag leaves its board holding nothing: idle, at the version it began at, and a view mounted again carries nothing (UNMOUNT_HELD)",
    () =>
      run(Effect.gen(function*() {
        const recorded = yield* Board.makeRecorded(Kanban)(kanban, { width: 640 })
        const began = (yield* SubscriptionRef.get(recorded.board.state)).version
        const now = Effect.map(SubscriptionRef.get(recorded.board.state), (s) => ({
          interaction: s.interaction._tag,
          version: s.version
        }))
        yield* Effect.scoped(Effect.gen(function*() {
          const t = yield* TestBoard.mount(recorded, BoardView.make(recorded.board))
          // Pressed on it and carried 40 px right: past the board's 3 px slop, so it drags.
          yield* t.answer(TrackGestures.name, Gesture.Down({ ...docs, pointer: 1 }))
          for (let i = 1; i <= 4; i++) {
            yield* t.answer(TrackGestures.name, Gesture.Move({ x: docs.x + 10 * i, y: docs.y, pointer: 1 }))
            yield* t.frame(16)
          }
          expect((yield* now).interaction).toBe("Dragging")
        }))
        yield* recorded.settle
        expect(yield* now).toEqual({ interaction: "Idle", version: began })
        yield* Effect.scoped(Effect.gen(function*() {
          const again = yield* TestBoard.mount(recorded, BoardView.make(recorded.board))
          yield* again.answer(TrackGestures.name, Gesture.Move({ x: docs.x + 60, y: docs.y, pointer: 1 }))
          yield* again.frame(16)
          expect((yield* now).interaction).not.toBe("Dragging")
          expect((yield* now).version).toBe(began)
        }))
      }))
  )

  /**
   * REMOVED_HELD. A page that takes the board's box out of the document mid-press ends the press's pointer capture,
   * and Chrome fires the `lostpointercapture` at the document, the box having left it. In Chrome (the "removeDom" run:
   * Share link carried over In progress in four moves, then its box's parent emptied, `replaceChildren()`) the
   * `lostpointercapture` came at the document, its `buttons` 1, and the moves and the release after it at the element
   * under the pointer. The mount hears its box alone, so it reports nothing more, and the board holds the part, as
   * above. Expected, by the mount's own word for a capture lost while its pointer is pressed ("one lost while it is
   * pressed cancels it", `gestures.ts`): the press, its moves, then a cancel of its pointer. Fixed: the mount hears a
   * capture lost at its box's document too. A press and release on the box before it, its capture lost after the
   * release at the box and so at the document too as it bubbles there, is its press and release alone.
   */
  it.effect(
    "a press whose box the page takes out of the document is cancelled, its capture lost at the document (REMOVED_HELD)",
    () =>
      run(Effect.gen(function*() {
        const page = document.createElement("div")
        const node = document.createElement("div")
        page.append(node)
        document.body.append(page)
        const got: Array<string> = []
        yield* Effect.forkScoped(
          Mount.run(TrackGestures, {
            node,
            args: { wheelBehavior: undefined },
            send: (g) => Effect.sync(() => void got.push("pointer" in g ? `${g._tag} ${g.pointer}` : g._tag))
          }),
          { startImmediately: true }
        )
        // The mouse as Chrome fired it: pressed, its capture shown at its first move, two moves with the button held.
        const mouse = (type: string, x: number, button: number, buttons: number) =>
          new PointerEvent(type, {
            clientX: x,
            clientY: docs.y,
            pointerId: 1,
            pointerType: "mouse",
            isPrimary: true,
            button,
            buttons,
            bubbles: true,
            cancelable: true,
            composed: true
          })
        // A click first, its capture lost at the box after its release, as Chrome fires it.
        for (const type of ["pointerdown", "pointerup", "lostpointercapture"]) {
          node.dispatchEvent(mouse(type, docs.x, 0, type === "pointerdown" ? 1 : 0))
        }
        for (const e of [mouse("pointerdown", docs.x, 0, 1), mouse("gotpointercapture", docs.x + 10, -1, 1)]) {
          node.dispatchEvent(e)
        }
        node.dispatchEvent(mouse("pointermove", docs.x + 10, -1, 1))
        node.dispatchEvent(mouse("pointermove", docs.x + 20, -1, 1))
        page.replaceChildren()
        document.dispatchEvent(mouse("lostpointercapture", docs.x + 20, -1, 1))
        // The moves and the release after it, at what is under the pointer now: the page's own ground.
        document.body.dispatchEvent(mouse("pointermove", docs.x + 30, -1, 1))
        document.body.dispatchEvent(mouse("pointerup", docs.x + 30, 0, 0))
        yield* TestHost.settle
        expect(got).toEqual(["Down 1", "Up 1", "Down 1", "Move 1", "Move 1", "Cancel 1"])
      }))
  )

  /**
   * PINCH_SELECTS. Two fingers land one after the other, and the mount reports the first's press before the second
   * lands. The second's press cancels the first's (`pinchOf`), but the board has taken the press already: on a part it
   * selected the part, and on nothing it cleared the selection; a cancel before any move ends the press and keeps
   * what it did. In Chrome (the "pinchTouch" run: two fingers about the drawing's middle, the first on In progress's
   * lane) the board said "In progress selected. Space picks it up." before it zoomed, and kept In progress selected,
   * every part it does not tie faded to 0.2 (view.ts `optionsOf`). `TestBoard`'s first finger lands 50 px above the
   * pinch's point: about (128, 144) on Write the docs' middle, about (6, 240) on the drawing's empty corner at
   * (6, 190), where Chrome's touch began the page's scroll. Expected: two fingers zoom and leave the selection as it
   * was, none on a board that had none, and Write the docs where a press had selected it.
   */
  it.effect(
    "two fingers leave the selection as it was: a pinch whose first finger lands on a card selects nothing, and one whose first finger lands on nothing keeps the card selected (PINCH_SELECTS: the first finger's press reaches the board, gestures.ts pinchOf or the board's cancel of a press; m2-interaction, M2)",
    () =>
      run(Effect.gen(function*() {
        const selectionOf = <M>(t: TestBoard.TestBoard<M>) =>
          Effect.map(SubscriptionRef.get(t.board.state), (s) => s.selection)
        const none = yield* TestBoard.make(Kanban)(kanban, { width: 640 })
        yield* none.pinch({ x: docs.x, y: docs.y + 50 }, 1.5)
        const one = yield* TestBoard.make(Kanban)(kanban, { width: 640 })
        yield* one.press(docs)
        yield* one.pinch({ x: 6, y: 240 }, 1.5)
        expect([yield* selectionOf(none), yield* selectionOf(one)]).toEqual([[], ["cards/docs"]])
      }))
  )
})
