/**
 * A drop's end is settled as landed or not before the board shows it or says it (spec 04 §3.3, the board's drags): a
 * drop waits in the page's `accept` while another change commits under it, then the page refuses it. Round 5's view
 * read the end from the version: the drag shown ended at the first change that landed after the release, and "dropped"
 * said where the version had moved, so this drop, refused, was said dropped. Driven through `TestSession`, the
 * TestClock from 0, the page's announcer the test's recorder, a window (`A11y.WINDOW_MS`) a key.
 *
 * Worked by hand on the board of the sequence A, B and C, 640 px wide (`keyGrabs.test.ts`, `voice.test.ts`):
 *
 * - One (A to B) selected at 0: "one selected. Space picks it up." At 250 Space picks it up by its body: "Holding one.
 *   Arrow keys choose a place, Space drops, Escape cancels." At 500 ArrowDown shows the place before three, "Put one
 *   before three". At 750 Enter drops it there: the drop's change waits in the page's `accept` (the hand's, by
 *   `"user"`).
 * - Meanwhile an agent renames C to Cee (`by: "agent:helper"`, which the page accepts at once): version 1. The drop's
 *   end is not known yet, so the board still shows one in hand: `Dragging` one, at version 1.
 * - The page refuses the drop. Nothing more lands: version 1, the steps still one, two, three, C named Cee; the board
 *   shows one let go (`Idle`) and says, at 750, its drag's window long over, "one put back.", never "one dropped.".
 */
import { describe, expect, it } from "@effect/vitest"
import * as A11y from "effect-diagram/A11y"
import * as Board from "effect-diagram/Board"
import * as Testing from "effect-diagram/testing"
import { type Model_ as Model, Sequence } from "effect-diagram/types/sequence"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"

/** Whether the board's pointer drags a part. */
const isDragging = /*#__PURE__*/ Data.taggedEnum<Board.Interaction>().$is("Dragging")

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
const BEFORE_THREE = "Put one before three"
const PUT_BACK = "one put back."

/** What the board said, each as `words@ms`. */
const said = Effect.flatMap(A11y.AnnouncementLog, (log) => log.said).pipe(
  Effect.map((all) => Array.map(all, (a) => `${a.message}@${a.at}`))
)

/**
 * `wait`, bounded in the scheduler's turns (10 000), not in time, since the TestClock stands still between frames: a
 * board that never gets there fails at once, saying what it never did, not at vitest's 120 s.
 */
const soon = <A, E, R>(wait: Effect.Effect<A, E, R>, never: string): Effect.Effect<A, E, R> =>
  Effect.raceFirst(wait, Effect.andThen(Effect.repeat(Effect.yieldNow, { times: 10_000 }), Effect.die(never)))

/** C renamed Cee: an agent's change. */
const renameC = (m: Model): Model => ({
  ...m,
  participants: Array.map(m.participants, (p) => (p.id === "c" ? { ...p, label: "Cee" } : p))
})

/** What the board shows of the model: the steps' texts, in order, and the participants' names. */
const shown = (m: Model) => ({
  steps: Array.map(m.steps, (s) => ("text" in s ? s.text : s.type)),
  names: Array.map(m.participants, (p) => p.label)
})

describe("a drop's end is settled as landed or not", () => {
  it.effect("a drop the page refuses after another change landed under it shows in hand till then, and is put back", () =>
    Effect.gen(function*() {
      const entered = yield* Deferred.make<void>()
      const release = yield* Deferred.make<void>()
      const accept = (change: Board.Change<Model>) =>
        change.by === "user"
          ? Effect.andThen(
            Deferred.succeed(entered, undefined),
            Effect.as(Deferred.await(release), Board.rejected("the page refuses the drop"))
          )
          : Effect.succeed(Board.accepted)
      const s = yield* TestSession.make(Sequence)(ABC, { animate: false, width: 640, accept })
      yield* s.board.select([ONE])
      yield* s.settle
      yield* s.frame(A11y.WINDOW_MS)
      yield* s.key("Space")
      yield* s.frame(A11y.WINDOW_MS)
      yield* s.key("ArrowDown")
      yield* s.frame(A11y.WINDOW_MS)
      yield* s.board.input({ _tag: "Key", key: "Enter" })
      yield* soon(Deferred.await(entered), "the drop never reached the page's accept")

      const agent = s.board.update(renameC, { by: "agent:helper" })
      expect(yield* soon(agent, "the agent's change never landed while the drop waited")).toBe(1)
      const meanwhile = yield* s.state
      expect([meanwhile.version, meanwhile.interaction._tag]).toEqual([1, "Dragging"])
      expect(isDragging(meanwhile.interaction) && meanwhile.interaction.part).toBe(ONE)

      yield* Deferred.succeed(release, undefined)
      yield* s.settle
      yield* s.frame(A11y.WINDOW_MS)
      const after = yield* s.state
      expect([after.version, after.interaction._tag]).toEqual([1, "Idle"])
      expect(shown(after.model)).toEqual({ steps: ["one", "two", "three"], names: ["A", "B", "Cee"] })
      expect(yield* said).toEqual([`${SELECTED}@0`, `${HOLDING}@250`, `${BEFORE_THREE}@500`, `${PUT_BACK}@750`])
    }).pipe(Effect.scoped, Effect.provide(Layer.merge(Testing.fixedText(), A11y.layerRecorder))))
})
