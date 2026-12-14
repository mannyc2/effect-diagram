/**
 * The real `effect-diagram/Board` held to contract C4 (`../contracts/board.ts`) for what M2's board lane builds: the
 * history duals, `Persistence` and `Entry`, `Event`, `State` but its `interaction`, `Snapshot`, the `ViewAdapter` but
 * its `state` and `dispatch`, `Hlc`, `AcceptResult`, `Change`, `BatchOptions`, `Options` but its drags, the board's
 * other members, and `make`'s two forms.
 *
 * What waits for the drag-wiring lane, which moves the board onto the new `Drag` and `Stage`: `State.interaction` (the
 * stage's `Interaction` over the diagram's `Choice`, its `preview`; v1's `Dragging` frame today), and through it
 * `ViewAdapter.state` and `Board.state`; `ViewAdapter.dispatch` and `Board.input` (the stage's `Input`, its pointer
 * events carrying a `Drag.PointerSample`; v1's `at` today); and `Options.target` (a `Diagram.DragTarget`, which
 * replaces v1's `Options.drag`). Each check is a function that compiles and is never called: the contract is
 * declarations only.
 */
import { describe, expect, expectTypeOf, it } from "@effect/vitest"
import * as Board from "effect-diagram/Board"
import type * as Text from "effect-diagram/Text"
import { Flowchart } from "effect-diagram/types/flowchart"
import type * as Flow from "effect-diagram/types/flowchart"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import type * as Scope from "effect/Scope"
import type * as Contract from "../contracts/board.ts"

/** A check compiles; it never runs. */
const holds = (...checks: ReadonlyArray<(...args: never) => unknown>) =>
  expect(Array.every(checks, (c) => typeof c === "function")).toBe(true)

type M = Flow.Model_
declare const model: M
declare const board: Board.Board<M>
declare const contract: Contract.Board<M>
/** The contract's duals, to call on its board: what the real ones give the real board. */
declare const dual: {
  readonly batch: typeof Contract.batch
  readonly mark: typeof Contract.mark
  readonly squashToMark: typeof Contract.squashToMark
  readonly bailToMark: typeof Contract.bailToMark
}
/** An effect whose error and services a batch keeps exact. */
declare const work: Effect.Effect<number, "failed", Text.TextMetrics>

describe("Board against contract C4", () => {
  it("its values: Hlc, Entry, Event, AcceptResult, Change, BatchOptions, Snapshot", () => {
    const values = () => {
      expectTypeOf<Board.Hlc>().toEqualTypeOf<Contract.Hlc>()
      expectTypeOf<Board.Entry>().toEqualTypeOf<Contract.Entry>()
      expectTypeOf<Board.Event>().toEqualTypeOf<Contract.Event>()
      expectTypeOf<Board.AcceptResult>().toEqualTypeOf<Contract.AcceptResult>()
      expectTypeOf<Board.Change<M>>().toEqualTypeOf<Contract.Change<M>>()
      expectTypeOf<Board.BatchOptions>().toEqualTypeOf<Contract.BatchOptions>()
      expectTypeOf<Board.Snapshot<M>>().toEqualTypeOf<Contract.Snapshot<M>>()
      expectTypeOf<Board.Author>().toEqualTypeOf<Contract.Author>()
    }
    holds(values)
  })

  it("its state but the interaction, its view adapter but the state and dispatch, its options but the drags", () => {
    const state = () =>
      expectTypeOf<Omit<Board.State<M>, "interaction">>().toEqualTypeOf<Omit<Contract.State<M>, "interaction">>()
    // The adapter may carry more than the contract names (M2 adds `changes` and `forms`, which a view redraws on).
    const adapter = () =>
      expectTypeOf<Omit<Board.ViewAdapter<M>, "state" | "dispatch" | "changes" | "forms">>().toEqualTypeOf<
        Omit<Contract.ViewAdapter<M>, "state" | "dispatch">
      >()
    const options = () =>
      expectTypeOf<Omit<Board.Options<M, Text.TextMetrics>, "drag">>().toEqualTypeOf<
        Omit<Contract.Options<M, Text.TextMetrics>, "target">
      >()
    holds(state, adapter, options)
  })

  it("its members but the state and the input, which read the stage's types", () => {
    const members = () =>
      expectTypeOf<Omit<Board.Board<M>, "state" | "viewAdapter" | "input">>().toEqualTypeOf<
        Omit<Contract.Board<M>, "state" | "viewAdapter" | "input">
      >()
    holds(members)
  })

  it("Persistence: the same service, under the same key", () => {
    const service = () =>
      expectTypeOf<typeof Board.Persistence.Service>().toEqualTypeOf<typeof Contract.Persistence.Service>()
    const key = () => expectTypeOf(Board.Persistence.key).toEqualTypeOf<"~effect-diagram/board/Persistence">()
    holds(service, key)
  })

  it("the history duals: the board first or last, nothing added to R, the effect's own kept exact", () => {
    type Kept = Effect.Effect<number, "failed", Text.TextMetrics>
    const batch = () => {
      expectTypeOf(Board.batch(board, work, { history: "squash" })).toEqualTypeOf<Kept>()
      expectTypeOf(board.pipe(Board.batch(work, { history: "record", mark: "m" }))).toEqualTypeOf<Kept>()
      expectTypeOf(Board.batch(board, work, { history: "ignore" })).toEqualTypeOf(
        dual.batch(contract, work, { history: "ignore" })
      )
    }
    const marks = () => {
      for (const f of [Board.mark, Board.squashToMark, Board.bailToMark]) {
        expectTypeOf(f(board, "m")).toEqualTypeOf<Effect.Effect<void>>()
        expectTypeOf(board.pipe(f("m"))).toEqualTypeOf<Effect.Effect<void>>()
      }
      for (const f of [dual.mark, dual.squashToMark, dual.bailToMark]) {
        expectTypeOf(f(contract, "m")).toEqualTypeOf<Effect.Effect<void>>()
      }
    }
    holds(batch, marks)
  })

  it("make: the diagram first or last, its error never, its R the scope, the text metrics and accept's", () => {
    const first = () =>
      expectTypeOf(Board.make(Flowchart, model)).toEqualTypeOf<
        Effect.Effect<Board.Board<M>, never, Scope.Scope | Text.TextMetrics>
      >()
    const last = () => expectTypeOf(Flowchart.pipe(Board.make(model))).toEqualTypeOf(Board.make(Flowchart, model))
    const accepting = () =>
      expectTypeOf(
        Board.make(Flowchart, model, { accept: () => Effect.as(Effect.service(Board.Persistence), Board.accepted) })
      ).toEqualTypeOf<Effect.Effect<Board.Board<M>, never, Scope.Scope | Text.TextMetrics | Board.Persistence>>()
    // The page's accept answers; it cannot fail.
    const failing = () =>
      expectTypeOf<() => Effect.Effect<Board.AcceptResult, string>>().not.toExtend<
        NonNullable<Board.Options<M>["accept"]>
      >()
    holds(first, last, accepting, failing)
  })
})
