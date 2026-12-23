// @vitest-environment happy-dom
/**
 * The gesture mount's catches the M2 audit found (`gestures.ts`), each driven on the mount itself in a box of the page,
 * its events fired as Chrome fires them. The box shows no drawing, so the mount reads a point from the box's own top
 * left, where it is now (its `getBoundingClientRect`): 640 x 172 at the screen's (0, `top`), `top` 0 till the test
 * scrolls the page. Each gesture is written `tag pointer x,y`.
 *
 * - A scroll the board is not in: the mouse moves to (100, 50), and a sidebar beside the box scrolls; the box does not
 *   move, so nothing is sent. Then the page scrolls 20 px down (`top` -20), heard at a box the board is in and then at
 *   the document: the still mouse is over the box's (100, 70) each time. Was: the sidebar's scroll sent the mouse's
 *   point again.
 * - A scroll that takes the box from under the mouse with no `pointerleave` before it: the mouse at (100, 50), the
 *   page scrolls 150 px down, the box from -150 to 22 on the screen, above the mouse: the scroll is its leave, a
 *   cancel, and a second scroll sends nothing. Was: a move to the box's (100, 200), twice. Under a press the drag goes
 *   on there: pressed at (100, 50), the same scroll sends a move to (100, 200).
 * - A wheel is the mouse's: the mouse at (100, 50), a wheel the page takes at (300, 60), and the page scrolls 10 px
 *   down: the still mouse is over the box's (300, 70). Was: (100, 60), the move's point.
 * - A press whose capture the page refuses, let go off the box at (700, 50): the box never hears its release, only
 *   the document does. Its end is the press's up there, and a finger's tap at (200, 50) after it is a tap: its press
 *   and its release. Was: the mouse stayed steady, so every finger after it was spent, unsent. A finger that lands while
 *   the mouse holds its press is spent; lifted off the box, it is spent no more, so its pointer's leave later lets the
 *   hover go (a cancel). Was: the leave was taken as the spent finger's, and nothing was sent.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Board from "effect-diagram/Board"
import * as Text from "effect-diagram/Text"
import { Kanban } from "effect-diagram/types/kanban"
import type { Model_ as KanbanModel } from "effect-diagram/types/kanban"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import { Mount } from "effect/ui"
import { TestHost } from "effect/ui/testing"
import { TakeInput } from "../../../board/src/ui/board/gestures.ts"
import { inputsOf } from "./inputs.ts"

const services = Layer.merge(TestHost.layer(), Text.layerBuiltin)

/** A box in a page, beside a sidebar, the gesture mount on it: what it sends, and where the page has scrolled it. */
const mounted = Effect.gen(function*() {
  const page = document.createElement("div")
  const node = document.createElement("div")
  const side = document.createElement("div")
  page.append(node)
  document.body.replaceChildren(page, side)
  const box = { top: 0 }
  Object.defineProperty(node, "getBoundingClientRect", { value: () => new DOMRect(0, box.top, 640, 172) })
  Object.defineProperty(node, "setPointerCapture", {
    value: () => {
      throw new DOMException("refused", "NotFoundError")
    }
  })
  const board = yield* Board.make(Kanban, Kanban.guide.example as KanbanModel, { width: 640 })
  const { props, given } = inputsOf(board)
  yield* Effect.forkScoped(
    Mount.run(TakeInput, { node, args: props, send: () => Effect.void }),
    { startImmediately: true }
  )
  const got = () =>
    Array.map(given, (g) => "pointer" in g ? `${g._tag} ${g.pointer} ${g.sample.at.x},${g.sample.at.y}` : g._tag)
  return { page, node, side, box, got }
})

const pointer = (type: string, x: number, y: number, id = 1, kind = "mouse") =>
  new PointerEvent(type, {
    clientX: x,
    clientY: y,
    pointerId: id,
    pointerType: kind,
    isPrimary: true,
    button: type === "pointerdown" || type === "pointerup" ? 0 : -1,
    buttons: type === "pointerdown" ? 1 : 0,
    bubbles: type !== "pointerleave",
    cancelable: true,
    composed: true
  })

/** A wheel at a point, no key held: happy-dom's `WheelEvent` keeps only the deltas, so the point is set on it. */
const wheel = (x: number, y: number) =>
  Object.defineProperties(new WheelEvent("wheel", { deltaY: 40, bubbles: true, cancelable: true }), {
    clientX: { value: x },
    clientY: { value: y },
    ctrlKey: { value: false },
    metaKey: { value: false }
  })

const scroll = () => new Event("scroll")

describe("the gesture mount's catches (M2's audit)", () => {
  it.effect("a scroll the board is not in sends nothing; the page's, heard at a box it is in or the document, does", () =>
    Effect.gen(function*() {
      const { page, node, side, box, got } = yield* mounted
      node.dispatchEvent(pointer("pointermove", 100, 50))
      side.dispatchEvent(scroll())
      box.top = -20
      page.dispatchEvent(scroll())
      document.dispatchEvent(scroll())
      yield* TestHost.settle
      expect(got()).toEqual(["Move 1 100,50", "Move 1 100,70", "Move 1 100,70"])
    }).pipe(Effect.scoped, Effect.provide(services)))

  it.effect("a scroll that takes the box from under the mouse, no leave before it, is its leave; a press goes on", () =>
    Effect.gen(function*() {
      const { node, box, got } = yield* mounted
      node.dispatchEvent(pointer("pointermove", 100, 50))
      box.top = -150
      document.dispatchEvent(scroll())
      document.dispatchEvent(scroll())
      box.top = 0
      node.dispatchEvent(pointer("pointermove", 100, 50))
      node.dispatchEvent(pointer("pointerdown", 100, 50))
      box.top = -150
      document.dispatchEvent(scroll())
      yield* TestHost.settle
      expect(got()).toEqual(["Move 1 100,50", "Cancel 1 0,0", "Move 1 100,50", "Down 1 100,50", "Move 1 100,200"])
    }).pipe(Effect.scoped, Effect.provide(services)))

  it.effect("a wheel is the mouse's: the page's scroll after it re-hovers at the wheel's point", () =>
    Effect.gen(function*() {
      const { node, box, got } = yield* mounted
      node.dispatchEvent(pointer("pointermove", 100, 50))
      node.dispatchEvent(wheel(300, 60))
      box.top = -10
      document.dispatchEvent(scroll())
      yield* TestHost.settle
      expect(got()).toEqual(["Move 1 100,50", "Move 1 300,70"])
    }).pipe(Effect.scoped, Effect.provide(services)))

  it.effect("a press let go off the box, its capture refused, ends there: a finger's tap after it is a tap", () =>
    Effect.gen(function*() {
      const { node, got } = yield* mounted
      node.dispatchEvent(pointer("pointerdown", 100, 50))
      document.body.dispatchEvent(pointer("pointerup", 700, 50))
      node.dispatchEvent(pointer("pointerdown", 200, 50, 2, "touch"))
      node.dispatchEvent(pointer("pointerup", 200, 50, 2, "touch"))
      // A finger spent under the mouse's press, lifted off the box; the mouse lets go on it.
      node.dispatchEvent(pointer("pointerdown", 100, 50))
      node.dispatchEvent(pointer("pointerdown", 300, 50, 5, "touch"))
      document.body.dispatchEvent(pointer("pointerup", 700, 60, 5, "touch"))
      node.dispatchEvent(pointer("pointerup", 100, 50))
      node.dispatchEvent(pointer("pointerleave", 300, 50, 5, "touch"))
      yield* TestHost.settle
      expect(got()).toEqual([
        "Down 1 100,50",
        "Up 1 700,50",
        "Down 2 200,50",
        "Up 2 200,50",
        "Down 1 100,50",
        "Up 1 100,50",
        "Cancel 5 0,0"
      ])
    }).pipe(Effect.scoped, Effect.provide(services)))
})
