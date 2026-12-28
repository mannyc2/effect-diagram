/**
 * Switching a held line's ends never shows the board idle (D7, spec 04 §3.3): Shift with Space, a line held by an end
 * the keys took, lets that end go, landing nothing and saying nothing, and takes the other in its place, the board
 * going straight from holding the one to holding the other. Found in Chrome 151 (m2's `ui-events.md`, round 5): over
 * 40 switches the board's state went `Idle` for about 2 ms at each, between the two holds. Nothing drew it, but a page
 * reading `board.state` saw the line let go.
 *
 * Worked by hand on a board of the sequence A, B and C, 640 px wide, its text at fixed metrics, through `TestBoard`
 * (`../board/keyGrabs.test.ts` works the places): one (A to B) selected, Shift+Space takes it by its start, Shift+Space
 * again by its end, ArrowRight shows the move to C, and Enter lands one from A to C, the board's version 1. Each state
 * the board publishes, read as its interaction and its version, a run of the same read once: idle at version 0, one
 * selected; held from the first Shift+Space on, through the switch, the arrow and the drop; idle at version 1 from the
 * drop's own commit. The words and the drop are as before (`../board/voice.test.ts` says each): the region's last
 * words, once the drag's window has passed, are the drop's.
 *
 * Shown failing on the board before, whose switch let the line go and so showed it idle at version 0 between the two
 * holds, and on a mutant planted in `input.ts` for the check (not kept): the switch shown idle whatever it takes.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Testing from "effect-diagram/testing/text"
import type * as Text from "effect-diagram/Text"
import { type Model_ as Model, Sequence } from "effect-diagram/types/sequence"
import * as TestBoard from "effect-diagram/ui/testing"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import type * as Scope from "effect/Scope"
import * as Stream from "effect/Stream"
import * as SubscriptionRef from "effect/SubscriptionRef"
import { TestAnimationFrames } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"

type Needs = TestHost.TestHost | TestAnimationFrames.TestAnimationFrames | Scope.Scope | Text.TextMetrics
const run = <A, E>(f: Effect.Effect<A, E, Needs>) =>
  f.pipe(
    Effect.scoped,
    Effect.provide(Layer.mergeAll(TestHost.layer(), TestAnimationFrames.layer, Testing.fixedText()))
  )

const ABC: Model = {
  participants: [{ id: "a", label: "A" }, { id: "b", label: "B" }, { id: "c", label: "C" }],
  steps: [
    { type: "message", from: "a", to: "b", text: "one" },
    { type: "message", from: "b", to: "c", text: "two" },
    { type: "message", from: "c", to: "a", text: "three" }
  ]
}
const ONE = "steps/a->b"

/** Each state the board publishes from now on, the one now first, as its interaction and its version. */
const states = <M>(t: TestBoard.TestBoard<M>) =>
  Effect.gen(function*() {
    const seen: Array<string> = []
    yield* Effect.forkScoped(
      Stream.runForEach(
        SubscriptionRef.changes(t.board.state),
        (s) => Effect.sync(() => void seen.push(`${s.interaction._tag} at ${s.version}`))
      ),
      { startImmediately: true }
    )
    return seen
  })

/** The states heard so far, a run of the same once. */
const runs = (seen: ReadonlyArray<string>) => Effect.map(Effect.yieldNow, () => Array.dedupeAdjacent(seen))

describe("switching a held line's ends", () => {
  it.effect("goes straight from holding one end to holding the other: every state from the first hold to the drop is a hold", () =>
    run(Effect.gen(function*() {
      const t = yield* TestBoard.make(Sequence)(ABC, { width: 640 })
      yield* t.board.select([ONE])
      const seen = yield* states(t)
      yield* t.key("Space", true)
      yield* t.key("Space", true)
      yield* t.key("ArrowRight")
      yield* t.key("Enter")
      expect(yield* runs(seen)).toEqual(["Idle at 0", "Dragging at 0", "Idle at 1"])
      const steps = (yield* SubscriptionRef.get(t.board.state)).model.steps
      expect(Array.map(steps, (m) => (m.type === "message" ? `${m.from}->${m.to} ${m.text}` : m.type))).toEqual([
        "a->c one",
        "b->c two",
        "c->a three"
      ])
      yield* t.frame(300)
      expect(t.said()).toBe("one dropped.")
    })))
})
