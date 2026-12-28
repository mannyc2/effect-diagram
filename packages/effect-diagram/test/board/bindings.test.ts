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
import { Flowchart } from "effect-diagram/types/flowchart"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as SubscriptionRef from "effect/SubscriptionRef"
import { made, type Model, move, named } from "./kit.ts"

/** Whether an event tells an edit. */
const isEdited = /*#__PURE__*/ Data.taggedEnum<Board.Event>().$is("Edited")

/** The card docs, once in Done, is assigned to "shipped". */
const shipped: Board.Binding<Model> = (model) => {
  const { assigned, column } = named(model)
  return column === "done" && assigned !== "shipped"
    ? Option.some([{ op: "replace", path: "/cards/docs/assigned", value: "shipped" }])
    : Option.none()
}

/** How a test makes an edit on a board that keeps the binding: its bindings, and the edit. */
interface Keeping {
  readonly bindings: ReadonlyArray<Board.Binding<Model>>
  readonly edit: (board: Board.Board<Model>, patch: Patch.Patch) => Effect.Effect<number, Problem.DiagramError>
}

const own: Keeping = { bindings: [shipped], edit: (board, patch) => board.edit(patch) }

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

  it.effect("lands whole, where it repeats an op: two lines of one key taken away, twelve parts appended", () =>
    Effect.gen(function*() {
      /** A line goes with the box at either of its ends. */
      const follows: Board.Binding<Flowchart> = (model) => {
        const boxes = Array.map(model.nodes, (n) => n.id)
        const edges = Array.filter(model.edges, (e) => boxes.includes(e.from) && boxes.includes(e.to))
        return edges.length === model.edges.length
          ? Option.none()
          : Option.some(Flowchart.differ.diff(model, { ...model, edges }))
      }
      // Neither line has an id, so both go by `edges/a->b`, the second once the first is gone.
      const twice: Flowchart = {
        nodes: [{ id: "a", label: "A" }, { id: "b", label: "B" }],
        edges: [{ from: "a", to: "b", label: "yes" }, { from: "a", to: "b", label: "no" }]
      }
      const board = yield* Board.make(Flowchart, twice, { animate: false, bindings: [follows] })
      yield* board.edit([{ op: "remove", path: "/nodes/a" }])
      const left = board.state.value.model
      expect([Array.map(left.nodes, (n) => n.id), left.edges]).toEqual([["b"], []])

      /** The first box leads to every other. */
      const leads: Board.Binding<Flowchart> = (model) => {
        const missing = Array.filter(model.nodes.slice(1), (n) => !Array.some(model.edges, (e) => e.to === n.id))
        const edges = [...model.edges, ...Array.map(missing, (n) => ({ from: "n0", to: n.id }))]
        return missing.length === 0 ? Option.none() : Option.some(Flowchart.differ.diff(model, { ...model, edges }))
      }
      // More than the eight rounds bindings are asked in.
      const nodes = Array.makeBy(13, (i) => ({ id: `n${i}`, label: `${i}` }))
      const star = yield* Board.make(Flowchart, { nodes, edges: [] }, { animate: false, bindings: [leads] })
      yield* star.edit([{ op: "replace", path: "/nodes/n0/label", value: "First" }])
      expect(star.state.value.model.edges).toHaveLength(12)
    }).pipe(Effect.scoped, Effect.provide(Testing.fixedText())))
})
