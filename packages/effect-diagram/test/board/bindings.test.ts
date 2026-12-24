/**
 * A binding's reaction lands with the edit that set it off (contract C4's `Binding`, spec 04 §3.3): in the same
 * commit, the same event and the same undo step, and the page's `accept` is asked once, about the model with both,
 * which keeps the binding. Checked against `v2/p4-board`'s bindings (land.ts:216-252), each reaction its own commit
 * after the edit, merged into the edit's undo step: the page was asked about a model that broke the binding, and a
 * reader saw a version that broke it.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Board from "effect-diagram/Board"
import type * as Patch from "effect-diagram/Patch"
import type * as Problem from "effect-diagram/Problem"
import * as Testing from "effect-diagram/testing/text"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as SubscriptionRef from "effect/SubscriptionRef"
import { made, type Model, move, named } from "./kit.ts"

/** Whether an event tells an edit. */
const isEdited = /*#__PURE__*/ Data.taggedEnum<Board.Event>().$is("Edited")

/** The card docs, once in Done, is assigned to "shipped". */
const shipped = (model: Model): Option.Option<Patch.Patch> => {
  const { assigned, column } = named(model)
  return column === "done" && assigned !== "shipped"
    ? Option.some([{ op: "replace", path: "/cards/docs/assigned", value: "shipped" }])
    : Option.none()
}
const binding: Board.Binding<Model> = {
  type: "shipped",
  from: { collection: "cards", id: "docs" },
  to: { collection: "columns", id: "done" },
  react: (model) => shipped(model)
}

/** How a test makes an edit on a board that keeps the binding: its bindings, and the edit. */
interface Keeping {
  readonly bindings: ReadonlyArray<Board.Binding<Model>>
  readonly edit: (board: Board.Board<Model>, patch: Patch.Patch) => Effect.Effect<number, Problem.DiagramError>
}

const own: Keeping = { bindings: [binding], edit: (board, patch) => board.edit(patch) }

/** `v2/p4-board`'s: the edit, then its reaction, on the model it left, as a commit of its own, one undo step for both. */
const p4: Keeping = {
  bindings: [],
  edit: (board, patch) =>
    board.batch(
      Effect.gen(function*() {
        const version = yield* board.edit(patch)
        return yield* Option.match(shipped((yield* SubscriptionRef.get(board.state)).model), {
          onNone: () => Effect.succeed(version),
          onSome: (fix) => board.edit(fix)
        })
      }),
      { history: "squash" }
    )
}

const paths = (patch: Patch.Patch) => Array.map(patch, (op) => op.path)

/**
 * The card docs moved into Done on a board that keeps the binding as `keeping` does. What the page was asked (each
 * change's paths, and whether its model keeps the binding), the edits told, the undo steps, and what one undo leaves.
 */
const moved = (keeping: Keeping) =>
  Effect.gen(function*() {
    const asked: Array<{ readonly paths: ReadonlyArray<string>; readonly keeps: boolean }> = []
    const { board, live, told } = yield* made({
      bindings: keeping.bindings,
      accept: (change) =>
        Effect.sync(() => {
          asked.push({
            paths: paths(change.patch),
            keeps: change.target === "model" && Option.isNone(shipped(change.next))
          })
          return Board.accepted
        })
    })
    yield* keeping.edit(board, move("done"))
    const edited = Array.flatMap(yield* told, (e) => (isEdited(e) ? [{ [e.version]: paths(e.patch) }] : []))
    const steps = Array.map(live.committed.value.doc.history.done, (e) => paths(e.patch))
    const before = [...asked]
    yield* board.undo
    const { assigned, column } = named(live.committed.value.doc.model)
    return { asked: before, edited, steps, undone: { column, assigned } }
  }).pipe(Effect.scoped, Effect.provide(Testing.fixedText()))

describe("a binding's reaction", () => {
  it.effect("lands in its edit's commit, event and undo step, asked of the page whole; p4's was a commit apart", () =>
    Effect.gen(function*() {
      const both = ["/cards/docs/column", "/cards/docs/assigned"]
      expect(yield* moved(own)).toEqual({
        asked: [{ paths: both, keeps: true }],
        edited: [{ 1: both }],
        steps: [both],
        undone: { column: "todo", assigned: "knsv" }
      })
      // p4's: the page asked about the card in Done but not shipped, and version 1 told as that; one undo step still.
      expect(yield* moved(p4)).toEqual({
        asked: [{ paths: ["/cards/docs/column"], keeps: false }, { paths: ["/cards/docs/assigned"], keeps: true }],
        edited: [{ 1: ["/cards/docs/column"] }, { 2: ["/cards/docs/assigned"] }],
        steps: [both],
        undone: { column: "todo", assigned: "knsv" }
      })
    }))
})
