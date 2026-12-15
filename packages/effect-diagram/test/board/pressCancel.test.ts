/**
 * A press cancelled before its drag begins leaves the selection as it was (PINCH_SELECTS, spec 04 §3.3): a press shows
 * the selection it makes at once and says it as the press lands, at its release; its pointer's cancel, or Escape,
 * before it moves past the board's 3 px slop puts the selection back as it was, unsaid. So a pinch's first finger,
 * whose press the second's cancels (`gestures.ts`'s `pinchOf`), and a touch the page takes for a scroll leave the
 * selection alone. Round 6's board took a press's selection at once, said it, and kept it through the cancel. Driven
 * through `TestSession`, its pointer 1, the TestClock from 0, the page's announcer the test's recorder.
 *
 * Worked by hand on the board of the sequence A, B and C, 640 px wide, drawn at its own size (`keyGrabs.test.ts`): one
 * (A to B) runs from (56, 121) to (119.9, 121), so a press at its middle, (87.95, 121), 31.95 px from either end, takes
 * its body; the drawing spans x 32 to 224, so (300, 121) is the ground, no part within its 24 px plate.
 *
 * - Nothing selected, one pressed and moved 2 px, within the slop, then cancelled: one shows selected while pressed,
 *   then nothing is, and nothing is said. Pressed so, then Escape: the same.
 * - One clicked, pressed at 0 and released at 100, says "one selected. Space picks it up." at 100, its release. The
 *   ground pressed at 350 shows nothing selected; cancelled, one is selected again, and nothing more is said.
 * - Where presses pin, one clicked at 0 says "one, pinned.". The ground pressed at 250 shows the pin let go; cancelled,
 *   one is pinned again, and "one, unpinned." is never said.
 * - One pressed and carried 10 px right, past the slop, drags, its first preview choosing no place: "Holding one. Arrow
 *   keys choose a place, Space drops, Escape cancels." at 0, the selection unsaid, as a drag says its own words. The
 *   cancel at 250 ends the drag: "one put back.", nothing landed, and one stays selected, the press having begun its
 *   drag.
 */
import { describe, expect, it } from "@effect/vitest"
import * as A11y from "effect-diagram/A11y"
import type * as Board from "effect-diagram/Board"
import * as Testing from "effect-diagram/testing"
import type * as Text from "effect-diagram/Text"
import { type Model_ as Model, Sequence } from "effect-diagram/types/sequence"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import type * as Scope from "effect/Scope"

const { TestSession } = Testing

const ABC: Model = {
  participants: [{ id: "a", label: "A" }, { id: "b", label: "B" }, { id: "c", label: "C" }],
  steps: [
    { type: "message", from: "a", to: "b", text: "one" },
    { type: "message", from: "b", to: "c", text: "two" },
    { type: "message", from: "c", to: "a", text: "three" }
  ]
}
const ONE = "steps/a->b"
/** One's middle, where a press takes its body. */
const MID = { x: 87.95, y: 121 }
/** The ground, right of the drawing on one's row. */
const GROUND = { x: 300, y: 121 }

const SELECTED = "one selected. Space picks it up."
const PINNED = "one, pinned."
const HOLDING = "Holding one. Arrow keys choose a place, Space drops, Escape cancels."
const PUT_BACK = "one put back."

/** What the board said, each as `words@ms`. */
const said = Effect.flatMap(A11y.AnnouncementLog, (log) => log.said).pipe(
  Effect.map((all) => Array.map(all, (a) => `${a.message}@${a.at}`))
)

/** A board of the sequence, 640 px wide, with `options`. */
const session = (options?: Board.Options<Model>) =>
  TestSession.make(Sequence)(ABC, { animate: false, width: 640, ...options })

/** Pointer 1 pressed at `at`, moved `dx` px right, and held. */
const pressed = (s: Testing.TestSession.TestSession<Model>, at: { readonly x: number; readonly y: number }, dx = 0) =>
  s.drag(at, { x: at.x + dx, y: at.y }, { steps: 1, release: false })

type Needs = A11y.AnnouncementLog | A11y.Announcer | Text.TextMetrics | Scope.Scope
const run = <A, E>(f: Effect.Effect<A, E, Needs>) =>
  f.pipe(Effect.scoped, Effect.provide(Layer.merge(Testing.fixedText(), A11y.layerRecorder)))

describe("a press cancelled before its drag begins leaves the selection as it was (PINCH_SELECTS)", () => {
  it.effect("a press on a part, cancelled or escaped within the slop, selects nothing and says nothing", () =>
    run(Effect.gen(function*() {
      const s = yield* session()
      yield* pressed(s, MID, 2)
      expect([(yield* s.state).selection, (yield* s.state).interaction._tag]).toEqual([[ONE], "Idle"])
      yield* s.cancel
      expect((yield* s.state).selection).toEqual([])
      yield* pressed(s, MID, 2)
      yield* s.key("Escape")
      const after = yield* s.state
      expect([after.selection, after.interaction._tag, after.version]).toEqual([[], "Idle", 0])
      expect(yield* said).toEqual([])
    })))

  it.effect("a click says the part selected at its release; a press on the ground, cancelled, keeps it unsaid", () =>
    run(Effect.gen(function*() {
      const s = yield* session()
      yield* pressed(s, MID)
      yield* s.frame(100)
      yield* s.release(MID)
      expect((yield* s.state).selection).toEqual([ONE])
      yield* s.frame(A11y.WINDOW_MS)
      yield* pressed(s, GROUND)
      expect((yield* s.state).selection).toEqual([])
      yield* s.cancel
      expect((yield* s.state).selection).toEqual([ONE])
      expect(yield* said).toEqual([`${SELECTED}@100`])
    })))

  it.effect("where presses pin, a press on the ground, cancelled, keeps the pin and never says it let go", () =>
    run(Effect.gen(function*() {
      const s = yield* session({ pin: true })
      yield* s.press(MID)
      expect((yield* s.state).selection).toEqual([ONE])
      yield* s.frame(A11y.WINDOW_MS)
      yield* pressed(s, GROUND)
      expect((yield* s.state).selection).toEqual([])
      yield* s.cancel
      expect((yield* s.state).selection).toEqual([ONE])
      expect(yield* said).toEqual([`${PINNED}@0`])
    })))

  it.effect("a press past the slop drags, says its own words, and its cancel puts the part back, still selected", () =>
    run(Effect.gen(function*() {
      const s = yield* session()
      yield* pressed(s, MID, 10)
      expect((yield* s.state).interaction._tag).toBe("Dragging")
      yield* s.frame(A11y.WINDOW_MS)
      yield* s.cancel
      const after = yield* s.state
      expect([after.selection, after.interaction._tag, after.version]).toEqual([[ONE], "Idle", 0])
      expect(yield* said).toEqual([`${HOLDING}@0`, `${PUT_BACK}@250`])
    })))
})
