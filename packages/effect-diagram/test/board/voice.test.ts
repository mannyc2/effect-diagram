/**
 * A board says aloud what it does through the page's `A11y.Announcer`, with no view (spec 04 §3.3, `A11y.ts`): the
 * part selected, a part picked up (a line by its start with Shift), the place its drag shows, its drop. The board's
 * view said these words before M2 (`update.ts`), so a page with no view heard nothing. A key says at most one thing
 * every 250 ms, the latest of a burst when its window ends (`announceRateLaw`); the board says its drag's words under
 * one key and a selection's under another. Driven through `TestSession`, time the TestClock's, from 0.
 *
 * Worked by hand on the board of the sequence A, B and C, 640 px wide (`keyGrabs.test.ts`), whose first message, one
 * (A to B), is labelled "one" and moves (its drags reach the steps' places):
 *
 * - Selected: "one selected. Space picks it up." Space picks it up by its body: "Holding one. Arrow keys choose a
 *   place, Space drops, Escape cancels." ArrowDown shows the place before three, whose words are its move's, "Put one
 *   before three". Enter lands it: "one dropped." Each 250 ms after the one before, each is said as it comes: at 0,
 *   250, 500 and 750.
 * - Shift+Space picks one up by its start, the end `from`: "Holding one by its start. Arrow keys choose where it
 *   starts, Shift+Space takes its end, Space drops, Escape cancels." ArrowRight shows the move from B, "Connect one
 *   from B", and Enter lands it.
 * - Shift+Space again takes it by its end, `to`, the start let go unsaid (nothing landed, nothing over): "Holding one by
 *   its end. Arrow keys choose where it ends, Shift+Space takes its start, Space drops, Escape cancels." ArrowRight
 *   shows the move to C, "Connect one to C", and Enter lands it: at 0, 250, 500, 750 and 1000.
 * - In one burst at 0, the selection and the pick-up each open their key's window and are said at once; the place
 *   and the drop wait in the drag's window, the drop the latest, said as the window ends at 250. An announcer with no
 *   window says all four at 0.
 */
import { describe, expect, it } from "@effect/vitest"
import * as A11y from "effect-diagram/A11y"
import * as Testing from "effect-diagram/testing"
import { type Model_ as Model, Sequence } from "effect-diagram/types/sequence"
import * as Array from "effect/Array"
import * as Clock from "effect/Clock"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Layer from "effect/Layer"
import * as Ref from "effect/Ref"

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

const SELECTED = "one selected. Space picks it up."
const HOLDING = "Holding one. Arrow keys choose a place, Space drops, Escape cancels."
const BY_START =
  "Holding one by its start. Arrow keys choose where it starts, Shift+Space takes its end, Space drops, Escape cancels."
const BY_END =
  "Holding one by its end. Arrow keys choose where it ends, Shift+Space takes its start, Space drops, Escape cancels."
const BEFORE_THREE = "Put one before three"
const FROM_B = "Connect one from B"
const TO_C = "Connect one to C"
const DROPPED = "one dropped."

/** Broken: an announcer that says everything at once, with no window, and keeps it as the recorder does. */
const noWindow: Layer.Layer<A11y.Announcer | A11y.AnnouncementLog> = Layer.effectContext(
  Effect.gen(function*() {
    const log = yield* Ref.make<ReadonlyArray<A11y.Announcement>>([])
    const announcer = A11y.Announcer.of({
      announce: (message, options) =>
        Effect.flatMap(
          Clock.currentTimeMillis,
          (at) =>
            Ref.update(
              log,
              (all) => [...all, { message, level: options?.level ?? "polite", key: options?.key ?? "", at }]
            )
        )
    })
    return Context.make(A11y.Announcer, announcer).pipe(
      Context.add(A11y.AnnouncementLog, A11y.AnnouncementLog.of({ said: Ref.get(log) }))
    )
  })
)

/** What the board said, each as `words@ms`. */
const said = Effect.flatMap(A11y.AnnouncementLog, (log) => log.said).pipe(
  Effect.map((all) => Array.map(all, (a) => `${a.message}@${a.at}`))
)

/**
 * One selected, then picked up (by its start where `shift`), carried with `arrow` and dropped with Enter, `gap` ms
 * after each step: what the board said, read once the last window has ended.
 */
const carried = (shift: boolean, arrow: "ArrowDown" | "ArrowRight", gap: number) =>
  Effect.gen(function*() {
    const s = yield* TestSession.make(Sequence)(ABC, { animate: false, width: 640 })
    yield* s.board.select([ONE])
    yield* s.settle
    yield* s.frame(gap)
    yield* s.key("Space", shift)
    yield* s.frame(gap)
    yield* s.key(arrow)
    yield* s.frame(gap)
    yield* s.key("Enter")
    yield* s.frame(A11y.WINDOW_MS)
    return yield* said
  }).pipe(Effect.scoped, Effect.provide(Testing.fixedText()))

/** One selected, picked up by its start, then by its end, carried right and dropped, a step each 250 ms: what was said. */
const switched = Effect.gen(function*() {
  const s = yield* TestSession.make(Sequence)(ABC, { animate: false, width: 640 })
  yield* s.board.select([ONE])
  yield* s.settle
  for (const step of [s.key("Space", true), s.key("Space", true), s.key("ArrowRight"), s.key("Enter")]) {
    yield* s.frame(A11y.WINDOW_MS)
    yield* step
  }
  yield* s.frame(A11y.WINDOW_MS)
  return yield* said
}).pipe(Effect.scoped, Effect.provide(Testing.fixedText()))

/** A check that must fail. */
const rejects = <A, E, R>(check: Effect.Effect<A, E, R>) =>
  Effect.map(Effect.exit(check), (exit) => expect(Exit.isFailure(exit)).toBe(true))

describe("a board says what it does through the page's announcer, with no view", () => {
  it.effect("a keyboard drag, a step each 250 ms: selected, picked up, the place shown, dropped", () =>
    Effect.gen(function*() {
      expect(yield* carried(false, "ArrowDown", A11y.WINDOW_MS)).toEqual([
        `${SELECTED}@0`,
        `${HOLDING}@250`,
        `${BEFORE_THREE}@500`,
        `${DROPPED}@750`
      ])
    }).pipe(Effect.provide(A11y.layerRecorder)))

  it.effect("a line picked up by its start with Shift says so", () =>
    Effect.gen(function*() {
      expect(yield* carried(true, "ArrowRight", A11y.WINDOW_MS)).toEqual([
        `${SELECTED}@0`,
        `${BY_START}@250`,
        `${FROM_B}@500`,
        `${DROPPED}@750`
      ])
    }).pipe(Effect.provide(A11y.layerRecorder)))

  it.effect("Shift+Space again takes the line by its end and says so, the start let go unsaid", () =>
    Effect.gen(function*() {
      expect(yield* switched).toEqual([
        `${SELECTED}@0`,
        `${BY_START}@250`,
        `${BY_END}@500`,
        `${TO_C}@750`,
        `${DROPPED}@1000`
      ])
    }).pipe(Effect.provide(A11y.layerRecorder)))

  it.effect("a burst says each key's first at once and the drag's latest as its window ends", () =>
    Effect.gen(function*() {
      const burst = [`${SELECTED}@0`, `${HOLDING}@0`, `${DROPPED}@250`]
      expect(yield* carried(false, "ArrowDown", 0).pipe(Effect.provide(A11y.layerRecorder))).toEqual(burst)
      yield* rejects(
        Effect.map(carried(false, "ArrowDown", 0).pipe(Effect.provide(noWindow)), (got) => expect(got).toEqual(burst))
      )
    }))
})
