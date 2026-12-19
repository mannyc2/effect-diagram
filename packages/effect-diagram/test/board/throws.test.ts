/**
 * A page's code that throws in the board's turn fails that input alone, as the stage's does ("a defect in one ends that
 * one, not the actor"): the board leaves the input unhandled, logs the defect with its cause (no caller waits on an
 * input: `Board.input` answers once it is offered), and goes on with the inputs after it. Here the page's own drags
 * (`Diagram.dragTarget(Kanban, { drag })`) throw as the board asks them for a press's drag, once.
 *
 * Worked by hand on the kanban guide's board (`hand.ts`): the card docs pressed at its middle and let go, the page's
 * drags throwing as the press asks them: nothing is held or selected, the card still in Todo at version 0, and one
 * error is logged carrying the throw. Then the card carried into Done and let go lands, at version 1, the card selected.
 * Before, the board's one fiber that reads its inputs died with the defect, so it never answered another input.
 */
import { describe, expect, it } from "@effect/vitest"
import type * as Board from "effect-diagram/Board"
import * as Diagram from "effect-diagram/Diagram"
import { Kanban } from "effect-diagram/types/kanban"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import type { ByTag } from "../../../board/src/internal/stage/stageTypes.ts"
import { type Hand, handOn, rejects, run } from "./hand.ts"

/** Whether an input presses a pointer. */
const isDown = /*#__PURE__*/ Data.taggedEnum<ByTag<Board.Input>>().$is("Down")

/** What the page's drags throw: the very value the log must carry. */
const broken = new Error("the page's drag broke")

/** The type's drags, the page's over them throwing the first time they are asked for a press's drag. */
const throwingOnce = () => {
  const armed = { on: true }
  return Diagram.dragTarget(Kanban, {
    drag: (generated) => {
      if (!armed.on) return generated.all
      armed.on = false
      throw broken
    }
  })
}

/** The press the page's drags throw on, then the card carried into Done: the press is left unhandled, the drop lands. */
const outlives = (hand: Hand) =>
  Effect.gen(function*() {
    yield* hand.press
    expect(yield* hand.standing).toEqual({ version: 0, column: "todo", selection: [] })
    yield* hand.carry
    expect(yield* hand.standing).toEqual({ version: 1, column: "done", selection: ["cards/docs"] })
  })

describe("Board: a page's code that throws in its turn", () => {
  it.effect("a page's drag that throws on a press fails that press alone: the board logs it and goes on", () =>
    Effect.gen(function*() {
      const [, logged] = yield* run(Effect.flatMap(handOn({ target: throwingOnce() }), outlives))
      expect(logged).toEqual([{ level: "Error", defects: [broken] }])
      // Mutant: a board deaf to presses after the throw.
      const deaf = handOn({ target: throwingOnce() }, (i) => (isDown(i) && i.sample.seq > 2 ? [] : [i]))
      yield* run(rejects(Effect.flatMap(deaf, outlives)))
    }))

  // The same drags, never armed: the hand's carry lands as the checks above expect of it.
  it.effect("the page's drags, once they answer, carry the card into Done", () =>
    Effect.gen(function*() {
      const target = Diagram.dragTarget(Kanban, { drag: (generated) => generated.all })
      const [standing] = yield* run(
        Effect.flatMap(handOn({ target }), (hand) => Effect.andThen(hand.carry, hand.standing))
      )
      expect(standing).toEqual({ version: 1, column: "done", selection: ["cards/docs"] })
    }))
})
