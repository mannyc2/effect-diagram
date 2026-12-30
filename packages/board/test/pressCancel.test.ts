/**
 * A press cancelled before its drag begins leaves the selection as it was (PINCH_SELECTS, spec 04 §3.3): a press shows
 * the selection it makes at once and says it as the press lands, at its release; its pointer's cancel, or Escape,
 * before it moves past the board's 3 px slop puts the selection back as it was, unsaid. So a pinch's first finger,
 * whose press the second's cancels, and a touch the page takes for a scroll leave the selection alone. Driven by a hand
 * (`hand.ts`), the TestClock from 0, the page's announcer the test's recorder.
 *
 * Worked by hand on the talk of A, B and C (`talk.ts`): one (A to B) runs from (50, 100) to (150, 100), so a press at its
 * middle, 50 px from either end, takes its body; nothing is drawn within 24 px of (300, 100), so it is the ground.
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
import * as A11y from "@effect-diagram/board/A11y"
import type * as Board from "@effect-diagram/board/Board"
import type * as Text from "@effect-diagram/text/Text"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import type * as Scope from "effect/Scope"
import { measured } from "./fixtures.ts"
import { handOn } from "./hand.ts"
import { Talk } from "./talk.ts"

const ONE = "steps/a->b"
/** One's middle, where a press takes its body. */
const MID = { x: 100, y: 100 }
/** The ground, right of the last person on one's row. */
const GROUND = { x: 300, y: 100 }

const SELECTED = "one selected. Space picks it up."
const PINNED = "one, pinned."
const HOLDING = "Holding one. Arrow keys choose a place, Space drops, Escape cancels."
const PUT_BACK = "one put back."

/** What the board said, each as `words@ms`. */
const said = Effect.flatMap(A11y.AnnouncementLog, (log) => log.said).pipe(
  Effect.map((all) => Array.map(all, (a) => `${a.message}@${a.at}`))
)

/** The talk's board, and a hand on it. */
const session = (options?: Board.Options<Talk>) => handOn(Talk, Talk.guide.example, options)

type Needs = A11y.AnnouncementLog | A11y.Announcer | Text.TextMetrics | Scope.Scope
const run = <A, E>(f: Effect.Effect<A, E, Needs>) =>
  f.pipe(Effect.scoped, Effect.provide(Layer.merge(measured, A11y.layerRecorder)))

describe("a press cancelled before its drag begins leaves the selection as it was (PINCH_SELECTS)", () => {
  it.effect("a press on a part, cancelled or escaped within the slop, selects nothing and says nothing", () =>
    run(Effect.gen(function*() {
      const s = yield* session()
      yield* s.carry(MID, { x: MID.x + 2, y: MID.y }, 1)
      expect([(yield* s.state).selection, (yield* s.state).interaction._tag]).toEqual([[ONE], "Idle"])
      yield* s.cancel
      expect((yield* s.state).selection).toEqual([])
      yield* s.carry(MID, { x: MID.x + 2, y: MID.y }, 1)
      yield* s.key("Escape")
      const after = yield* s.state
      expect([after.selection, after.interaction._tag, after.version]).toEqual([[], "Idle", 0])
      expect(yield* said).toEqual([])
    })))

  it.effect("a click says the part selected at its release; a press on the ground, cancelled, keeps it unsaid", () =>
    run(Effect.gen(function*() {
      const s = yield* session()
      yield* s.down(MID)
      yield* s.after(100)
      yield* s.up(MID)
      expect((yield* s.state).selection).toEqual([ONE])
      yield* s.after(A11y.WINDOW_MS)
      yield* s.down(GROUND)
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
      yield* s.after(A11y.WINDOW_MS)
      yield* s.down(GROUND)
      expect((yield* s.state).selection).toEqual([])
      yield* s.cancel
      expect((yield* s.state).selection).toEqual([ONE])
      expect(yield* said).toEqual([`${PINNED}@0`])
    })))

  it.effect("a press past the slop drags, says its own words, and its cancel puts the part back, still selected", () =>
    run(Effect.gen(function*() {
      const s = yield* session()
      yield* s.carry(MID, { x: MID.x + 10, y: MID.y }, 1)
      expect((yield* s.state).interaction._tag).toBe("Dragging")
      yield* s.after(A11y.WINDOW_MS)
      yield* s.cancel
      const after = yield* s.state
      expect([after.selection, after.interaction._tag, after.version]).toEqual([[ONE], "Idle", 0])
      expect(yield* said).toEqual([`${HOLDING}@0`, `${PUT_BACK}@250`])
    })))
})
