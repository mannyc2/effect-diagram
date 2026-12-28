/**
 * A stage switches a held line's ends as a board does (D7, spec 04 §3.3, `../ui/switchEnds.test.ts`): Shift with Space,
 * a line held by an end the keys took, lets that end go and takes the other in its place, the stage going straight
 * from holding the one to holding the other. It showed `Idle` between the two, as the board did.
 *
 * Worked by hand on a stage of the sequence A, B and C (`./keyGrabs.test.ts` works the places): the pointer moved onto
 * one's middle, (87.95, 121), hovers it; Shift+Space takes it by its start, Shift+Space again by its end, at
 * (119.9, 121); ArrowRight shows the move to C, and Enter lands one from A to C. Each interaction the stage shows, a run
 * of the same read once: idle, then one hovered, then held from the first Shift+Space on, through the switch and the
 * arrow, then hovered again once the drop lands, since the keys stay on what they dropped.
 *
 * Shown failing on the stage before, idle between the two holds, and on a mutant planted in `stage.ts` for the check
 * (not kept): no end of a drag shown idle.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as DragTarget from "effect-diagram/DragTarget"
import * as Stage from "effect-diagram/Stage"
import * as Testing from "effect-diagram/testing/text"
import { type Model_ as Model, Sequence } from "effect-diagram/types/sequence"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Stream from "effect/Stream"
import * as SubscriptionRef from "effect/SubscriptionRef"
import { answered, key, move } from "./kit.ts"

const ABC: Model = {
  participants: [{ id: "a", label: "A" }, { id: "b", label: "B" }, { id: "c", label: "C" }],
  steps: [
    { type: "message", from: "a", to: "b", text: "one" },
    { type: "message", from: "b", to: "c", text: "two" },
    { type: "message", from: "c", to: "a", text: "three" }
  ]
}

describe("Stage: switching a held line's ends", () => {
  it.live("goes straight from holding one end to holding the other: every interaction from the first hold to the drop is a hold", () =>
    Effect.gen(function*() {
      const { scene } = yield* Diagram.drawTotal(Sequence, ABC)
      const stage = yield* Stage.make({ state: ABC, target: DragTarget.make(Sequence), scene })
      const seen: Array<string> = []
      yield* Effect.forkScoped(
        Stream.runForEach(SubscriptionRef.changes(stage.interaction), (i) => Effect.sync(() => void seen.push(i._tag))),
        { startImmediately: true }
      )
      yield* stage.input(move(87.95, 0, 1, 121))
      yield* stage.input(key("Space", true))
      yield* stage.input(key("Space", true))
      expect((yield* answered(stage, 0)).pointer).toEqual({ x: 119.9, y: 121 })
      yield* stage.input(key("ArrowRight"))
      expect(Option.map((yield* answered(stage, 1)).choice, (c) => c.key)).toEqual(Option.some("end:to:participants/c"))
      yield* stage.input(key("Enter"))
      yield* Effect.yieldNow
      expect(Array.dedupeAdjacent(seen)).toEqual(["Idle", "Hover", "Dragging", "Hover"])
      expect((yield* SubscriptionRef.get(stage.state)).steps[0]).toEqual({
        type: "message",
        from: "a",
        to: "c",
        text: "one"
      })
    }).pipe(Effect.scoped, Effect.provide(Testing.fixedText())))
})
