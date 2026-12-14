/**
 * The real `effect-diagram/Board` held to contract C4 (`../contracts/board.ts`), whole: the history duals,
 * `Persistence` and `Entry`, `Event`, `State` with its `interaction` (the stage's `Interaction` over the diagram's
 * `Choice`, its `preview` a new `Drag.Preview`), `Snapshot`, the `ViewAdapter` with its `state` and `dispatch` (the
 * stage's `Input`, its pointer events carrying a `Drag.PointerSample`), `Hlc`, `AcceptResult`, `Change`,
 * `BatchOptions`, `Options` with its `target` (a `Diagram.DragTarget`, which replaced v1's `Options.drag`), the
 * board's members with its `state` and `input`, and `make`'s two forms. The adapter's `changes`, `forms` and `camera`,
 * which M2 added for the view as C4 allows, are in the contract too; its `wheelBehavior` (m2-view: the board's
 * `Options.camera.wheelBehavior` as given, which a view reads to know which wheels are the board's) waits for the
 * lead to add it, so the adapter is held to the contract without it, and the member to the option. Each check is a
 * function that compiles and is never called.
 */
import { describe, expect, expectTypeOf, it } from "@effect/vitest"
import * as Board from "effect-diagram/Board"
import * as Diagram from "effect-diagram/Diagram"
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

  it("its interaction and its input: the stage's, the interaction over the diagram's Choice", () => {
    const interaction = () => expectTypeOf<Board.Interaction>().toEqualTypeOf<Contract.Interaction>()
    const input = () => expectTypeOf<Board.Input>().toEqualTypeOf<Contract.Input>()
    const camera = () => expectTypeOf<Board.CameraOptions>().toEqualTypeOf<Contract.CameraOptions>()
    holds(interaction, input, camera)
  })

  it("its state, its view adapter and its options", () => {
    const state = () => expectTypeOf<Board.State<M>>().toEqualTypeOf<Contract.State<M>>()
    // (m2-view) C4 gains the adapter's wheelBehavior when the lead adds it: until then, the rest is the contract's.
    const adapter = () =>
      expectTypeOf<Omit<Board.ViewAdapter<M>, "wheelBehavior">>().toEqualTypeOf<Contract.ViewAdapter<M>>()
    const wheel = () =>
      expectTypeOf<Board.ViewAdapter<M>["wheelBehavior"]>().toEqualTypeOf<
        NonNullable<Contract.Options<M>["camera"]>["wheelBehavior"]
      >()
    const options = () =>
      expectTypeOf<Board.Options<M, Text.TextMetrics>>().toEqualTypeOf<Contract.Options<M, Text.TextMetrics>>()
    holds(state, adapter, wheel, options)
  })

  it("its target: the diagram's own, or a page's drags over the type's; v1's drag option is gone", () => {
    const own = () => expectTypeOf(Diagram.dragTarget(Flowchart)).toExtend<NonNullable<Board.Options<M>["target"]>>()
    const page = () =>
      expectTypeOf(Diagram.dragTarget(Flowchart, { drag: (generated) => generated.stay })).toExtend<
        NonNullable<Board.Options<M>["target"]>
      >()
    const gone = () => expectTypeOf<Board.Options<M>>().not.toHaveProperty("drag")
    holds(own, page, gone)
  })

  it("its members, the state and the input with them; its view adapter the one above", () => {
    const members = () =>
      expectTypeOf<Omit<Board.Board<M>, "viewAdapter">>().toEqualTypeOf<Omit<Contract.Board<M>, "viewAdapter">>()
    const adapter = () => expectTypeOf<Board.Board<M>["viewAdapter"]>().toEqualTypeOf<Board.ViewAdapter<M>>()
    holds(members, adapter)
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
