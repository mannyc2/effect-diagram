/**
 * `TestBoard`'s finger where the test has no DOM: its hand tells the board what the view's input mount would of a touch
 * (`hands.ts`, `heard`), so a board's test plays one in plain Node. In 3.0 a finger needed a DOM, and died here.
 *
 * The answers are those `touch.test.ts` works out for the same touches with a DOM, on the same board, the kanban
 * guide's, 640 px wide: d = (128, 94) is on Write the docs, which moves, so its touch is the board's; nothing is drawn
 * at the corner (6, 166), so the page may take a touch there, and does as it moves.
 *
 * - A tap on d: nothing as the finger lands; its press and its release as it lifts, then its cancel as it leaves the
 *   screen, and Write the docs is selected.
 * - A drag of d, landing at TestClock `c` and moved 30 px right at `c + 16`: the press at its own point and time, then
 *   the move at its; let go there, in the docs' own place, it lands nothing.
 * - A touch on the corner, moved 20 px up and lifted: the page's scroll takes it, so the board is told nothing, and the
 *   docs, selected before it, stay so. A tap after it is a tap.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Board from "effect-diagram/Board"
import * as BoardView from "effect-diagram/BoardView"
import * as Text from "effect-diagram/Text"
import { Kanban } from "effect-diagram/types/kanban"
import type { Model_ as KanbanModel } from "effect-diagram/types/kanban"
import * as TestBoard from "effect-diagram/ui/testing"
import * as Array from "effect/Array"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import type * as Scope from "effect/Scope"
import * as SubscriptionRef from "effect/SubscriptionRef"
import { TestAnimationFrames } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { inputsOf } from "./inputs.ts"

type Needs = TestHost.TestHost | TestAnimationFrames.TestAnimationFrames | Scope.Scope | Text.TextMetrics
const run = <A, E>(f: Effect.Effect<A, E, Needs>) =>
  f.pipe(Effect.scoped, Effect.provide(Layer.mergeAll(TestHost.layer(), TestAnimationFrames.layer, Text.layerBuiltin)))

/** A point on Write the docs, 18 px down its middle, and the drawing's empty corner. */
const d = { x: 128, y: 94 }
const corner = { x: 6, y: 166 }

/** The kanban board in its view, the inputs the view gives it as `Down 2`, and what it holds. */
const mounted = Effect.gen(function*() {
  const recorded = yield* Board.makeRecorded(Kanban)(Kanban.guide.example as KanbanModel, { width: 640 })
  const { adapter, given } = inputsOf(recorded.board)
  const t = yield* TestBoard.mount(recorded, BoardView.make(adapter))
  const told = () => Array.map(given, (g) => "pointer" in g ? `${g._tag} ${g.pointer}` : g._tag)
  const holds = Effect.map(SubscriptionRef.get(t.board.state), ({ interaction, selection, version }) => ({
    interaction: interaction._tag,
    selection,
    version
  }))
  return { t, given, told, holds }
})

describe("TestBoard's finger, with no DOM", () => {
  it.effect("a tap is a press and its release as the finger lifts, and selects the card", () =>
    run(Effect.gen(function*() {
      const { t, told, holds } = yield* mounted
      yield* t.touchDown(d)
      expect([told(), yield* holds]).toEqual([[], { interaction: "Idle", selection: [], version: 0 }])
      yield* t.touchUp(d)
      expect([told(), yield* holds]).toEqual([
        ["Down 2", "Up 2", "Cancel 2"],
        { interaction: "Idle", selection: ["cards/docs"], version: 0 }
      ])
    })))

  it.effect("a drag is the press at its own point and time, its move, and its release", () =>
    run(Effect.gen(function*() {
      const { t, given, told, holds } = yield* mounted
      const c = yield* Clock.currentTimeMillis
      const to = { x: d.x + 30, y: d.y }
      yield* t.touchDown(d)
      yield* t.frame(16)
      yield* t.touchMove(to)
      expect([...given]).toEqual([
        { _tag: "Down", pointer: 2, sample: { at: d, seq: 1, t: c } },
        { _tag: "Move", pointer: 2, sample: { at: to, seq: 2, t: c + 16 } }
      ])
      expect((yield* holds).interaction).toBe("Dragging")
      yield* t.touchUp(to)
      expect([told(), yield* holds]).toEqual([
        ["Down 2", "Move 2", "Up 2", "Cancel 2"],
        { interaction: "Idle", selection: ["cards/docs"], version: 0 }
      ])
    })))

  it.effect("a touch the page takes for its scroll is nothing of the board's, and the tap after it is a tap", () =>
    run(Effect.gen(function*() {
      const { t, told, holds } = yield* mounted
      yield* t.board.select(["cards/docs"])
      yield* t.touchDown(corner)
      yield* t.touchMove({ x: corner.x, y: corner.y - 20 })
      yield* t.touchUp({ x: corner.x, y: corner.y - 20 })
      expect([told(), yield* holds]).toEqual([[], { interaction: "Idle", selection: ["cards/docs"], version: 0 }])
      yield* t.touchDown({ x: 332, y: 104 })
      yield* t.touchUp({ x: 332, y: 104 })
      expect([told(), (yield* holds).selection]).toEqual([["Down 2", "Up 2", "Cancel 2"], ["cards/#1"]])
    })))
})
