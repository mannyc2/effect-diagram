/**
 * A stage says what it does through the page's `A11y.Announcer`, as a board does (spec 04 §3.3,
 * `../board/voice.test.ts`): the part the keys walk to, a part picked up (a line by its start with Shift), the place
 * its drag shows (its own label, else the target's for its action), its drop, and a zoom. Given no announcer, its view
 * hears it (`../ui/stageView.test.ts`).
 * Time is the TestClock's, from 0, and the announcer the test's recorder, a window (`A11y.WINDOW_MS`) a key.
 *
 * Worked by hand on a stage of the sequence A, B and C (`./keyGrabs.test.ts`), its first state drawn at its own size,
 * its camera at rest: one (A to B) runs from (56, 121) to (119.9, 121), labelled "one".
 *
 * - The pointer on one's middle hovers it, which says nothing. Shift+Space picks it up by its start: "Holding one by
 *   its start. Arrow keys choose where it starts, Shift+Space takes its end, Space drops, Escape cancels." At 250,
 *   ArrowRight shows the move from B, whose label is "Connect one from B"; at 500, Enter lands it: "one dropped.".
 * - Picked up so at 0, at 250 Shift+Space again takes it by its end, the start let go unsaid: "Holding one by its end.
 *   Arrow keys choose where it ends, Shift+Space takes its start, Space drops, Escape cancels." At 500 ArrowRight
 *   shows the move to C, "Connect one to C"; at 750 Enter lands it: "one dropped.".
 * - With nothing in hand, ArrowDown walks to the first part that moves: A, the first participant (the participants
 *   are ordered, so each moves among them), "A selected. Space picks it up."; + steps the zoom from 1 to 1.5, "Zoomed
 *   to 150%.", under a key of its own, so both are said at once.
 *
 * And on the slider at 50 (`../drag/slider.ts`), whose stops 50, 150 and 250 each have words of their own, "Stop 150":
 *
 * - ArrowRight walks to the knob and Space takes it; ArrowRight shows the stop at 150, "Stop 150", though the target
 *   words every action "a stop"; Enter drops it there. The keys stay on the knob: Space takes it again, with no walk.
 * - Where its drag reaches only the state it has, an equal value made anew, the knob does not move: the keys walk past
 *   it, Space takes nothing, a press holds nothing, and nothing is said.
 */
import { describe, expect, it } from "@effect/vitest"
import * as A11y from "effect-diagram/A11y"
import * as Diagram from "effect-diagram/Diagram"
import * as Drag from "effect-diagram/Drag"
import * as DragTarget from "effect-diagram/DragTarget"
import * as Stage from "effect-diagram/Stage"
import * as Testing from "effect-diagram/testing/text"
import type * as Text from "effect-diagram/Text"
import { type Model_ as Model, Sequence } from "effect-diagram/types/sequence"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import type * as Scope from "effect/Scope"
import * as SubscriptionRef from "effect/SubscriptionRef"
import * as TestClock from "effect/testing/TestClock"
import { KNOB, knobAt, sceneAt, type Slider, slider, STOPS } from "../drag/slider.ts"
import { answered, down, key, move } from "./kit.ts"

const ABC: Model = {
  participants: [{ id: "a", label: "A" }, { id: "b", label: "B" }, { id: "c", label: "C" }],
  steps: [
    { type: "message", from: "a", to: "b", text: "one" },
    { type: "message", from: "b", to: "c", text: "two" },
    { type: "message", from: "c", to: "a", text: "three" }
  ]
}

const BY_START =
  "Holding one by its start. Arrow keys choose where it starts, Shift+Space takes its end, Space drops, Escape cancels."
const BY_END =
  "Holding one by its end. Arrow keys choose where it ends, Shift+Space takes its start, Space drops, Escape cancels."
const FROM_B = "Connect one from B"
const TO_C = "Connect one to C"
const DROPPED = "one dropped."

/** What the stage said, each as `words@ms`. */
const said = Effect.flatMap(A11y.AnnouncementLog, (log) => log.said).pipe(
  Effect.map((all) => Array.map(all, (a) => `${a.message}@${a.at}`))
)

/**
 * The drag's settled preview for the first key's move (`answered`), waited for in the scheduler's turns (10 000):
 * `answered`'s own bound is 2 s of the clock, which stands still here, so a stage that never shows the move would
 * hang until vitest's 120 s; this fails at once, saying so.
 */
const shown = <S, A>(stage: Stage.Stage<S, A>) =>
  Effect.raceFirst(
    answered(stage, 1),
    Effect.andThen(Effect.repeat(Effect.yieldNow, { times: 10_000 }), Effect.die("the stage never showed the move"))
  )

const stageOf = Effect.flatMap(
  Diagram.drawTotal(Sequence, ABC),
  ({ scene }) => Stage.make({ state: ABC, target: DragTarget.make(Sequence), scene })
)

type Needs = A11y.AnnouncementLog | A11y.Announcer | Text.TextMetrics | Scope.Scope
const provided = <A, E>(f: Effect.Effect<A, E, Needs>) =>
  f.pipe(Effect.scoped, Effect.provide(Layer.merge(A11y.layerRecorder, Testing.fixedText())))

describe("Stage: what it says through the page's announcer", () => {
  it.effect("a keyboard drag, a step each 250 ms: picked up by its start, the place shown, dropped", () =>
    provided(Effect.gen(function*() {
      const stage = yield* stageOf
      yield* stage.input(move(87.95, 0, 1, 121))
      expect(yield* SubscriptionRef.get(stage.interaction)).toEqual({ _tag: "Hover", part: "steps/a->b" })
      yield* stage.input(key("Space", true))
      yield* TestClock.adjust(A11y.WINDOW_MS)
      yield* stage.input(key("ArrowRight"))
      yield* shown(stage)
      yield* TestClock.adjust(A11y.WINDOW_MS)
      yield* stage.input(key("Enter"))
      expect(yield* said).toEqual([`${BY_START}@0`, `${FROM_B}@250`, `${DROPPED}@500`])
    })))

  it.effect("Shift+Space again takes the line by its end and says so, the start let go unsaid", () =>
    provided(Effect.gen(function*() {
      const stage = yield* stageOf
      yield* stage.input(move(87.95, 0, 1, 121))
      yield* stage.input(key("Space", true))
      yield* TestClock.adjust(A11y.WINDOW_MS)
      yield* stage.input(key("Space", true))
      yield* TestClock.adjust(A11y.WINDOW_MS)
      yield* stage.input(key("ArrowRight"))
      yield* shown(stage)
      yield* TestClock.adjust(A11y.WINDOW_MS)
      yield* stage.input(key("Enter"))
      expect(yield* said).toEqual([`${BY_START}@0`, `${BY_END}@250`, `${TO_C}@500`, `${DROPPED}@750`])
    })))

  it.effect("the keys' walk names the part they reach, and a zoom is said under its own key", () =>
    provided(Effect.gen(function*() {
      const stage = yield* stageOf
      yield* stage.input(key("ArrowDown"))
      yield* stage.input(key("+"))
      expect(yield* said).toEqual(["A selected. Space picks it up.@0", "Zoomed to 150%.@0"])
    })))

  it.effect("a place's own words before the target's, and the keys on the part they dropped", () =>
    provided(Effect.gen(function*() {
      const target = Drag.target<Slider>({
        render: (state) => Effect.succeed(sceneAt(state.value)),
        specAt: () =>
          Drag.closest(
            Array.map(STOPS, (value) => Drag.state<Slider>({ value }, { guess: knobAt(value), label: `Stop ${value}` }))
          ),
        labelOf: () => "a stop"
      })
      const stage = yield* Stage.make({ state: { value: 50 }, target })
      const wait = TestClock.adjust(A11y.WINDOW_MS)
      yield* stage.input(key("ArrowRight"))
      yield* stage.input(key("Space"))
      yield* wait
      yield* stage.input(key("ArrowRight"))
      yield* shown(stage)
      yield* wait
      yield* stage.input(key("Enter"))
      expect(yield* SubscriptionRef.get(stage.state)).toEqual({ value: 150 })
      expect(yield* SubscriptionRef.get(stage.interaction)).toEqual({ _tag: "Hover", part: KNOB })
      yield* wait
      yield* stage.input(key("Space"))
      const held = "Holding knob. Arrow keys choose a place, Space drops, Escape cancels."
      expect(yield* said).toEqual([
        "knob selected. Space picks it up.@0",
        `${held}@0`,
        "Stop 150@250",
        "knob dropped.@500",
        `${held}@750`
      ])
    })))

  it.effect("nothing of a part whose drag reaches only the state it has", () =>
    provided(Effect.gen(function*() {
      const stage = yield* Stage.make({
        state: { value: 50 },
        target: slider({ spec: ({ value }) => Drag.state<Slider>({ value }) })
      })
      for (const k of ["ArrowRight", "Space"] as const) yield* stage.input(key(k))
      expect(yield* SubscriptionRef.get(stage.interaction)).toEqual({ _tag: "Idle" })
      yield* stage.input(down(50, 0))
      expect(yield* SubscriptionRef.get(stage.interaction)).toEqual({ _tag: "Idle" })
      expect(yield* said).toEqual([])
    })))
})
