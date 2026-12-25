// @vitest-environment happy-dom
/**
 * What becomes of a press that something other than its release breaks into, and what the board holds once it is over.
 * The orders a pointer's own events come in are `../board/presses.test.ts`'s; here is what only the input mount
 * (`gestures.ts`) or the board knows: which button, the window's focus, the view's end, the board's 3 px slop, Escape.
 *
 * Worked by hand on the kanban guide's board, 640 px wide. Write the docs is 192 x 56 at (32, 76), its middle
 * p = (128, 104); a drop 20 px below is in its own place still, and lands nothing (`drop.test.ts`). Parse the grammar
 * (`cards/#1`) has its middle at q = (332, 104). Where a test fires the events itself, the box shows no drawing and
 * happy-dom lays nothing out, so a point of the page is the view's own.
 *
 * - The right button pressed over the docs, moved 20 px down and let go: a hover, its release told, and nothing in
 *   hand or selected. Pressed and let go in the middle of a drag, where a browser fires a `pointermove` for each
 *   (Pointer Events 3, "Chorded button interactions"): the drag goes on, and the first button's release ends it.
 * - The window loses its focus in the middle of a drag: the browser keeps the pointer on the box it is captured to, so
 *   the drag goes on till its release. Where the browser takes the capture as well, that loss is the press's cancel.
 * - The view ends in the middle of a drag: the press is cancelled, at (0, 0), and no listener is left on the box or the
 *   document, nor a size watched.
 * - A finger moved 3 px from where it landed has pressed the docs, and drags them at 4 px: past the slop, not at it.
 * - Escape in the middle of a drag puts the docs back. The pointer is down still: a mouse hovers as it moves on, a
 *   finger does nothing, and neither's release lands or selects a thing. The next press is a press.
 */
import { describe, expect, it, vi } from "@effect/vitest"
import * as Board from "effect-diagram/Board"
import type * as Scene from "effect-diagram/Scene"
import * as Text from "effect-diagram/Text"
import { Kanban } from "effect-diagram/types/kanban"
import type { Model_ as KanbanModel } from "effect-diagram/types/kanban"
import * as TestBoard from "effect-diagram/ui/testing"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import type * as Scope from "effect/Scope"
import * as SubscriptionRef from "effect/SubscriptionRef"
import { Mount } from "effect/ui"
import { TestAnimationFrames } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { TakeInput } from "../../../board/src/ui/board/gestures.ts"
import { inputsOf } from "./inputs.ts"

type Needs = TestHost.TestHost | TestAnimationFrames.TestAnimationFrames | Scope.Scope | Text.TextMetrics
const run = <A, E>(f: Effect.Effect<A, E, Needs>) =>
  f.pipe(Effect.scoped, Effect.provide(Layer.mergeAll(TestHost.layer(), TestAnimationFrames.layer, Text.layerBuiltin)))

const kanban = Kanban.guide.example as KanbanModel

/** Write the docs' middle, a point 20 px below it, and Parse the grammar's middle. */
const p = { x: 128, y: 104 }
const below = { x: 128, y: 124 }
const q = { x: 332, y: 104 }

/** What a board holds: whether a part is in hand or hovered, the parts selected, and its version. */
const holds = <M>(board: Board.Board<M>) =>
  Effect.map(SubscriptionRef.get(board.state), ({ interaction, selection, version }) => ({
    interaction: interaction._tag,
    selection,
    version
  }))

/** The kanban board and a box of the page for its input mount, `mount`; `after`, what it was told and what it holds. */
const made = Effect.gen(function*() {
  const node = document.createElement("div")
  document.body.replaceChildren(node)
  const { board, settle } = yield* Board.makeRecorded(Kanban)(kanban, { width: 640 })
  const { props, given } = inputsOf(board)
  const mount = Effect.forkScoped(
    Mount.run(TakeInput, { node, args: props, send: () => Effect.void }),
    { startImmediately: true }
  )
  const after = Effect.gen(function*() {
    yield* TestHost.settle
    yield* settle
    const told = Array.map(
      given,
      (g) => "pointer" in g ? `${g._tag} ${g.pointer} ${g.sample.at.x},${g.sample.at.y}` : g._tag
    )
    return { told, ...(yield* holds(board)) }
  })
  return { node, mount, after }
})

/** The mouse's event at a point of the page: the button that changed, -1 for none, and the buttons held after it. */
const mouse = (type: string, at: Scene.Point, button: number, buttons: number) =>
  new PointerEvent(type, {
    clientX: at.x,
    clientY: at.y,
    pointerId: 1,
    pointerType: "mouse",
    isPrimary: true,
    button,
    buttons,
    bubbles: true,
    cancelable: true,
    composed: true
  })

/** The names of the listeners given to a target from here on that it has still: one whose signal aborted is off it. */
const listenersOn = (target: EventTarget) =>
  Effect.gen(function*() {
    const added = yield* Effect.acquireRelease(
      Effect.sync(() => vi.spyOn(target, "addEventListener")),
      (spy) => Effect.sync(() => spy.mockRestore())
    )
    return () => {
      const kept = Array.filter(added.mock.calls, ([, , o]) => !(typeof o === "object" && o.signal?.aborted === true))
      return Array.map(kept, ([name]) => name)
    }
  })

/** The elements a `ResizeObserver` of the page watches, by a stand-in for happy-dom's, for the scope's life. */
const watched = Effect.acquireRelease(
  Effect.sync(() => {
    const elements = new Set<Element>()
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe(element: Element) {
          elements.add(element)
        }
        disconnect() {
          elements.clear()
        }
      }
    )
    return elements
  }),
  () => Effect.sync(() => vi.unstubAllGlobals())
)

describe("a press on the board's box, and what breaks into it", () => {
  it.effect("the right button presses nothing: the board hovers, and holds and selects nothing", () =>
    run(Effect.gen(function*() {
      const { node, mount, after } = yield* made
      yield* mount
      node.dispatchEvent(mouse("pointermove", p, -1, 0))
      node.dispatchEvent(mouse("pointerdown", p, 2, 2))
      node.dispatchEvent(mouse("pointermove", below, -1, 2))
      node.dispatchEvent(mouse("pointerup", below, 2, 0))
      expect(yield* after).toEqual({
        told: ["Move 1 128,104", "Move 1 128,124", "Up 1 128,124"],
        interaction: "Hover",
        selection: [],
        version: 0
      })
    })))

  it.effect("the right button in the middle of a drag leaves it in hand, till the first button's release", () =>
    run(Effect.gen(function*() {
      const { node, mount, after } = yield* made
      yield* mount
      node.dispatchEvent(mouse("pointerdown", p, 0, 1))
      node.dispatchEvent(mouse("pointermove", below, -1, 1))
      node.dispatchEvent(mouse("pointermove", below, 2, 3))
      node.dispatchEvent(mouse("pointermove", below, 2, 1))
      const dragged = ["Down 1 128,104", "Move 1 128,124", "Move 1 128,124", "Move 1 128,124"]
      expect(yield* after).toEqual({ told: dragged, interaction: "Dragging", selection: ["cards/docs"], version: 0 })
      node.dispatchEvent(mouse("pointerup", below, 0, 0))
      node.dispatchEvent(mouse("lostpointercapture", below, 0, 0))
      expect(yield* after).toEqual({
        told: [...dragged, "Up 1 128,124"],
        interaction: "Idle",
        selection: ["cards/docs"],
        version: 0
      })
    })))

  it.effect("the window's loss of focus ends no drag: its release does", () =>
    run(Effect.gen(function*() {
      const { node, mount, after } = yield* made
      yield* mount
      node.dispatchEvent(mouse("pointerdown", p, 0, 1))
      window.dispatchEvent(new Event("blur"))
      node.dispatchEvent(mouse("pointermove", below, -1, 1))
      expect((yield* after).interaction).toBe("Dragging")
      node.dispatchEvent(mouse("pointerup", below, 0, 0))
      node.dispatchEvent(mouse("lostpointercapture", below, 0, 0))
      expect(yield* after).toEqual({
        told: ["Down 1 128,104", "Move 1 128,124", "Up 1 128,124"],
        interaction: "Idle",
        selection: ["cards/docs"],
        version: 0
      })
    })))

  it.effect("a capture lost with the window's focus is the drag's cancel, though no release follows", () =>
    run(Effect.gen(function*() {
      const { node, mount, after } = yield* made
      yield* mount
      node.dispatchEvent(mouse("pointerdown", p, 0, 1))
      node.dispatchEvent(mouse("pointermove", below, -1, 1))
      window.dispatchEvent(new Event("blur"))
      node.dispatchEvent(mouse("lostpointercapture", below, -1, 1))
      expect(yield* after).toEqual({
        told: ["Down 1 128,104", "Move 1 128,124", "Cancel 1 128,124"],
        interaction: "Idle",
        selection: ["cards/docs"],
        version: 0
      })
    })))

  it.effect("the view's end in the middle of a drag cancels it, and leaves no listener and no size watched", () =>
    run(Effect.gen(function*() {
      const { node, mount, after } = yield* made
      const onBox = yield* listenersOn(node)
      const onPage = yield* listenersOn(document)
      const sizes = yield* watched
      yield* Effect.scoped(Effect.gen(function*() {
        yield* mount
        node.dispatchEvent(mouse("pointerdown", p, 0, 1))
        node.dispatchEvent(mouse("pointermove", below, -1, 1))
        expect((yield* after).interaction).toBe("Dragging")
        expect(onBox()).toContain("pointerdown")
        expect(onPage()).toContain("pointerup")
        expect(sizes.size).toBe(1)
      }))
      expect({ onBox: onBox(), onPage: onPage(), sizes: sizes.size }).toEqual({ onBox: [], onPage: [], sizes: 0 })
      expect(yield* after).toEqual({
        told: ["Down 1 128,104", "Move 1 128,124", "Cancel 1 0,0"],
        interaction: "Idle",
        selection: ["cards/docs"],
        version: 0
      })
    })))
})

describe("a press on the board's view, and what the board makes of it", () => {
  it.effect("a finger's press moved 3 px is a press still, and at 4 px a drag", () =>
    run(Effect.gen(function*() {
      const t = yield* TestBoard.make(Kanban)(kanban, { width: 640 })
      yield* t.touchDown(p)
      yield* t.touchMove({ x: p.x + 3, y: p.y })
      expect(yield* holds(t.board)).toEqual({ interaction: "Idle", selection: ["cards/docs"], version: 0 })
      yield* t.touchMove({ x: p.x + 4, y: p.y })
      expect((yield* holds(t.board)).interaction).toBe("Dragging")
      yield* t.touchUp({ x: p.x + 4, y: p.y })
      expect(yield* holds(t.board)).toEqual({ interaction: "Idle", selection: ["cards/docs"], version: 0 })
    })))

  it.effect("Escape in the middle of a mouse's drag puts the card back, and the held button carries nothing", () =>
    run(Effect.gen(function*() {
      const t = yield* TestBoard.make(Kanban)(kanban, { width: 640 })
      yield* t.down(p)
      yield* t.move({ x: p.x + 40, y: p.y })
      expect((yield* holds(t.board)).interaction).toBe("Dragging")
      yield* t.key("Escape")
      expect(yield* holds(t.board)).toEqual({ interaction: "Idle", selection: ["cards/docs"], version: 0 })
      // 60 px right of the docs' middle, on them still: a hover.
      yield* t.move({ x: p.x + 60, y: p.y })
      yield* t.up({ x: p.x + 60, y: p.y })
      expect(yield* holds(t.board)).toEqual({ interaction: "Hover", selection: ["cards/docs"], version: 0 })
      for (let i = 0; i < 30; i++) yield* t.frame()
      expect(t.said()).toBe("Write the docs put back.")
      yield* t.press(q)
      expect(yield* holds(t.board)).toEqual({ interaction: "Hover", selection: ["cards/#1"], version: 0 })
    })))

  it.effect("Escape in the middle of a finger's drag puts the card back, and the finger carries nothing", () =>
    run(Effect.gen(function*() {
      const t = yield* TestBoard.make(Kanban)(kanban, { width: 640 })
      yield* t.touchDown(p)
      yield* t.touchMove({ x: p.x + 40, y: p.y })
      expect((yield* holds(t.board)).interaction).toBe("Dragging")
      yield* t.key("Escape")
      yield* t.touchMove({ x: p.x + 60, y: p.y })
      yield* t.touchUp({ x: p.x + 60, y: p.y })
      expect(yield* holds(t.board)).toEqual({ interaction: "Idle", selection: ["cards/docs"], version: 0 })
      yield* t.touchDown(q)
      yield* t.touchUp(q)
      expect(yield* holds(t.board)).toEqual({ interaction: "Idle", selection: ["cards/#1"], version: 0 })
    })))
})
