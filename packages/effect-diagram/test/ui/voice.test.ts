/**
 * A board's view shows what the board says aloud (spec 04 §3.3, `A11y.ts`): where the page gives the board no
 * announcer, the board speaks through its own (`A11y.layerRef` over a ref of its own), and the view's live region shows
 * its words, the same the page's announcer hears (`../board/voice.test.ts`), with its window: a key says at most one
 * thing every 250 ms, the latest of a burst when its window ends. Driven through `TestBoard`, time the TestClock's.
 *
 * Worked by hand on the board of the sequence A, B and C, 640 px wide (`../board/keyGrabs.test.ts`), its first message
 * one (A to B) selected: Space picks it up by its body, "Holding one. Arrow keys choose a place, Space drops, Escape
 * cancels."; ArrowDown shows the place before three, "Put one before three"; Enter lands it, "one dropped.". A step
 * each 250 ms, the region says each as it comes. In one burst, it says the pick-up at once and holds it while the place
 * and the drop wait in the drag's window, then says the drop, the latest, as the window ends. A view that made its own
 * words said the drop at once.
 */
import { describe, expect, it } from "@effect/vitest"
import * as A11y from "effect-diagram/A11y"
import * as Testing from "effect-diagram/testing/text"
import type * as Text from "effect-diagram/Text"
import { type Model_ as Model, Sequence } from "effect-diagram/types/sequence"
import * as TestBoard from "effect-diagram/ui/testing"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import type * as Scope from "effect/Scope"
import { TestAnimationFrames } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"

const ABC: Model = {
  participants: [{ id: "a", label: "A" }, { id: "b", label: "B" }, { id: "c", label: "C" }],
  steps: [
    { type: "message", from: "a", to: "b", text: "one" },
    { type: "message", from: "b", to: "c", text: "two" },
    { type: "message", from: "c", to: "a", text: "three" }
  ]
}
const ONE = "steps/a->b"

const SELECTED = "one selected. Space picks it up."
const HOLDING = "Holding one. Arrow keys choose a place, Space drops, Escape cancels."
const BEFORE_THREE = "Put one before three"
const DROPPED = "one dropped."

type Needs = TestHost.TestHost | TestAnimationFrames.TestAnimationFrames | Scope.Scope | Text.TextMetrics
const run = <A, E>(f: Effect.Effect<A, E, Needs>) =>
  f.pipe(
    Effect.scoped,
    Effect.provide(Layer.mergeAll(TestHost.layer(), TestAnimationFrames.layer, Testing.fixedText()))
  )

/** The board's view, one selected and the selection's words said: the region's words after each later step. */
const selected = Effect.gen(function*() {
  const t = yield* TestBoard.make(Sequence)(ABC, { animate: false, width: 640 })
  yield* t.board.select([ONE])
  yield* t.frame(A11y.WINDOW_MS)
  expect(t.said()).toBe(SELECTED)
  return t
})

describe("BoardView shows what the board says aloud", () => {
  it.effect("a keyboard drag, a step each 250 ms: the region says each step as the board says it", () =>
    run(Effect.gen(function*() {
      const t = yield* selected
      yield* t.key("Space")
      expect(t.said()).toBe(HOLDING)
      yield* t.frame(A11y.WINDOW_MS)
      yield* t.key("ArrowDown")
      expect(t.said()).toBe(BEFORE_THREE)
      yield* t.frame(A11y.WINDOW_MS)
      yield* t.key("Enter")
      expect(t.said()).toBe(DROPPED)
    })))

  it.effect("in one burst, the region holds the pick-up till the drag's window ends, then says the drop", () =>
    run(Effect.gen(function*() {
      const t = yield* selected
      yield* t.key("Space")
      yield* t.key("ArrowDown")
      yield* t.key("Enter")
      expect(t.said()).toBe(HOLDING)
      yield* t.frame(A11y.WINDOW_MS)
      expect(t.said()).toBe(DROPPED)
    })))
})
