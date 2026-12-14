/**
 * A node dragged on a board (contract C4's drags, on the new `Drag` through `Options.target`): the flowchart's node b
 * dragged along the catalog's hand path lands the catalog's hand-written patch as one change, one commit, one event
 * and one undo step, `accept` seeing that patch; a refusal lands nothing; undo puts the model back exactly.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Board from "effect-diagram/Board"
import type * as Diagram from "effect-diagram/Diagram"
import * as Testing from "effect-diagram/testing"
import type * as Text from "effect-diagram/Text"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import type * as Scope from "effect/Scope"
import { carry, handPath, made, type Model, model, RANK_OF_C, RANK_OF_C_LABEL, target } from "./flow.ts"

const scoped = <A, E>(f: Effect.Effect<A, E, Scope.Scope | Text.TextMetrics>) =>
  f.pipe(Effect.scoped, Effect.provide(Testing.TestTextMetrics.layer()))

/** The patches of the edits told, in order. */
const edited = (events: ReadonlyArray<Board.Event>) =>
  Array.flatMap(events, (e) => (e._tag === "Edited" ? [[e.version, e.patch, e.by] as const] : []))

/** The model the hand-written patch makes: b in c's rank, ordered before it. */
const RANKED: Model = {
  ...model,
  layout: {
    rules: [
      { _tag: "Rank", targets: ["b", "c"], rank: "same" },
      { _tag: "Order", targets: ["b", "c"], axis: "across" }
    ]
  }
} as Model

describe("a node dragged on a board", () => {
  it.effect("lands the hand-written patch as one commit, one event and one undo step", () =>
    scoped(Effect.gen(function*() {
      const m = yield* made()
      const path = handPath((yield* m.state).scene)
      yield* carry(m, path)
      // Held at the path's end, the drag shows the catalog's drop there: its words and its patch.
      const held = (yield* m.state).interaction
      const shown = held._tag === "Dragging" ? Option.getOrUndefined(held.preview.choice) : undefined
      expect([held._tag, shown?.label, shown?.patch]).toEqual(["Dragging", RANK_OF_C_LABEL, RANK_OF_C])
      yield* m.send("Up", path[path.length - 1] ?? { x: 0, y: 0 })
      const s = yield* m.state
      expect(edited(yield* m.told)).toEqual([[1, RANK_OF_C, "user"]])
      expect([s.version, s.model, s.canUndo, s.interaction]).toEqual([1, RANKED, true, { _tag: "Idle" }])
      yield* m.board.undo
      const back = yield* m.state
      expect([back.model, back.canUndo, back.canRedo]).toEqual([model, false, true])
    })))

  it.effect("accept sees the choice's patch, and a refusal lands nothing", () =>
    scoped(Effect.gen(function*() {
      const asked: Array<Board.Change<Model>> = []
      const m = yield* made({
        accept: (change) =>
          Effect.sync(() => {
            asked.push(change)
            return Board.rejected("not here")
          })
      })
      const path = handPath((yield* m.state).scene)
      yield* carry(m, path)
      yield* m.send("Up", path[path.length - 1] ?? { x: 0, y: 0 })
      const s = yield* m.state
      expect(Array.map(asked, (c) => [c.target, c.patch, c.by])).toEqual([["model", RANK_OF_C, "user"]])
      expect([s.version, s.model, s.canUndo]).toEqual([0, model, false])
      expect(Array.map(yield* m.told, (e) => e._tag)).toEqual(["Refused"])
    })))

  it.effect("a page's target is the one the board drags", () =>
    scoped(Effect.gen(function*() {
      const none: Diagram.DragTarget<Model> = { ...target, apply: () => ({ _tag: "None" }) as never }
      const m = yield* made({ target: none })
      const path = handPath((yield* m.state).scene)
      yield* carry(m, path)
      yield* m.send("Up", path[path.length - 1] ?? { x: 0, y: 0 })
      expect([(yield* m.state).version, edited(yield* m.told)]).toEqual([0, []])
    })))
})
