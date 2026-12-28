/**
 * A stage's keys take a line as a pointer does (D7, FINISH.md), as a board's do (`../board/keyGrabs.test.ts`): Space
 * or Enter picks the hovered part up at its middle, and Shift with either picks a line up at its end `from`, where a
 * press within that end's zone takes it; Shift with either again, that end in hand, takes the other, `to`.
 *
 * Worked by hand on a stage of the sequence A, B and C (`../catalog/grabs.test.ts`), its first state drawn in the room
 * of its own drawing at its own size, its camera at rest, so a view px is the scene's: one (A to B) runs from (56, 121)
 * to (119.9, 121). The pointer moved onto one's middle, (87.95, 121), hovers it. Shift+Space picks it up at its end
 * `from`, (56, 121), where the drag's first preview has the pointer. That end's places, from B and from C, lie right
 * of it (at B's and C's boxes, centres (128, 52) and (200, 52), until drawn; on one's row at their lifelines,
 * (128, 121) and (200, 121), once drawn), within 45° of straight right either way, B the nearer: ArrowRight shows the
 * move from B, and Enter lands it, one from B to B. Shift+Space again lets that end go, landing nothing, and picks one
 * up at its end `to`, (119.9, 121). That end's places, to A and to C, lie at A's and C's boxes until drawn (centres
 * (56, 52) and (200, 52)), then at their lifelines on one's row; C lies right of it either way, within 45° of straight
 * right, A left: ArrowRight shows the move to C, and Enter lands it, one from A to C.
 *
 * Shown failing on the stage with Shift dropped from its keys: Space alone picks one up at its middle, by its body,
 * and Space again drops it.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as DragTarget from "effect-diagram/DragTarget"
import * as Stage from "effect-diagram/Stage"
import * as Testing from "effect-diagram/testing/text"
import { type Model_ as Model, Sequence } from "effect-diagram/types/sequence"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as SubscriptionRef from "effect/SubscriptionRef"
import { answered, key, move, rejects, rewriting } from "./kit.ts"

/** Whether an input is a key. */
const isKey = /*#__PURE__*/ Data.taggedEnum<Stage.Input>().$is("Key")

const ABC: Model = {
  participants: [{ id: "a", label: "A" }, { id: "b", label: "B" }, { id: "c", label: "C" }],
  steps: [
    { type: "message", from: "a", to: "b", text: "one" },
    { type: "message", from: "b", to: "c", text: "two" },
    { type: "message", from: "c", to: "a", text: "three" }
  ]
}

/** One hovered, picked up with Shift+Space, carried right and dropped with Enter. */
const byEnd = (stage: Stage.Stage<Model, Diagram.Choice>) =>
  Effect.gen(function*() {
    yield* stage.input(move(87.95, 0, 1, 121))
    expect(yield* SubscriptionRef.get(stage.interaction)).toEqual({ _tag: "Hover", part: "steps/a->b" })
    yield* stage.input(key("Space", true))
    expect((yield* answered(stage, 0)).pointer).toEqual({ x: 56, y: 121 })
    yield* stage.input(key("ArrowRight"))
    expect(Option.map((yield* answered(stage, 1)).choice, (c) => c.key)).toEqual(Option.some("end:from:participants/b"))
    yield* stage.input(key("Enter"))
    expect((yield* SubscriptionRef.get(stage.state)).steps[0]).toEqual({
      type: "message",
      from: "b",
      to: "b",
      text: "one"
    })
  })

/** One hovered, picked up with Shift+Space by its start, then by its end with Shift+Space again, carried right, dropped. */
const byTo = (stage: Stage.Stage<Model, Diagram.Choice>) =>
  Effect.gen(function*() {
    yield* stage.input(move(87.95, 0, 1, 121))
    yield* stage.input(key("Space", true))
    yield* stage.input(key("Space", true))
    expect((yield* answered(stage, 0)).pointer).toEqual({ x: 119.9, y: 121 })
    yield* stage.input(key("ArrowRight"))
    expect(Option.map((yield* answered(stage, 1)).choice, (c) => c.key)).toEqual(Option.some("end:to:participants/c"))
    yield* stage.input(key("Enter"))
    expect((yield* SubscriptionRef.get(stage.state)).steps[0]).toEqual({
      type: "message",
      from: "a",
      to: "c",
      text: "one"
    })
  })

describe("Stage: the keys take a line as a pointer does (D7)", () => {
  it.live("Shift+Space picks a line up at its end from: ArrowRight points it elsewhere", () =>
    Effect.gen(function*() {
      const { scene } = yield* Diagram.drawTotal(Sequence, ABC)
      const made = Stage.make({ state: ABC, target: DragTarget.make(Sequence), scene })
      yield* byEnd(yield* made)
      // Broken: Shift dropped from the keys.
      const stage = yield* made
      yield* rejects(byEnd(rewriting(stage, (i) => (isKey(i) ? [{ _tag: "Key", key: i.key }] : [i]))))
    }).pipe(Effect.provide(Testing.fixedText())))

  it.live("Shift+Space again takes the line at its end to: ArrowRight points it elsewhere", () =>
    Effect.gen(function*() {
      const { scene } = yield* Diagram.drawTotal(Sequence, ABC)
      const made = Stage.make({ state: ABC, target: DragTarget.make(Sequence), scene })
      yield* byTo(yield* made)
      // Broken: Shift dropped from the keys.
      const stage = yield* made
      yield* rejects(byTo(rewriting(stage, (i) => (isKey(i) ? [{ _tag: "Key", key: i.key }] : [i]))))
    }).pipe(Effect.provide(Testing.fixedText())))
})
