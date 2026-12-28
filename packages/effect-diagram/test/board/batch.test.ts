/**
 * A batch is its fiber's (contract C4's `batch`, spec 04 §3.3): the changes its effect makes keep their history as it
 * says, and a change another fiber makes meanwhile stays its own undo step. Checked against `v2/p4-board`'s squash
 * batch, a mark before the effect and everything since squashed after it, which took in whatever landed meanwhile.
 */
import { describe, expect, it } from "@effect/vitest"
import type * as Board from "effect-diagram/Board"
import * as Testing from "effect-diagram/testing/text"
import * as Array from "effect/Array"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import { made, type Model, move, named, rename, retitle } from "./kit.ts"

/** How a test runs a squash batch on a board. */
type Batching = <A, E, R>(board: Board.Board<Model>, effect: Effect.Effect<A, E, R>) => Effect.Effect<A, E, R>

const own: Batching = (board, effect) => board.batch(effect, { history: "squash" })

/** `v2/p4-board`'s squash batch: a mark, the effect, then everything since the mark squashed. */
const p4: Batching = (board, effect) =>
  Effect.gen(function*() {
    yield* board.mark("~batch")
    const a = yield* effect
    yield* board.squashToMark("~batch")
    return a
  })

/**
 * One fiber's squash batch names the card docs "a" and moves it into Done; while the batch is open, another fiber
 * renames the column Todo. The undo steps kept, each by the paths it changes; then, one undo later, what stands.
 */
const meanwhile = (batch: Batching) =>
  Effect.gen(function*() {
    const { board, live } = yield* made()
    const half = yield* Deferred.make<void>()
    const rest = yield* Deferred.make<void>()
    const batched = yield* Effect.forkChild(batch(
      board,
      Effect.gen(function*() {
        yield* board.edit(retitle("a"))
        yield* board.edit(move("done"))
        yield* Deferred.succeed(half, undefined)
        yield* Deferred.await(rest)
      })
    ))
    yield* Deferred.await(half)
    yield* board.edit(rename("Doing"))
    yield* Deferred.succeed(rest, undefined)
    yield* Fiber.join(batched)
    const steps = Array.map(live.committed.value.doc.history.done, (e) => Array.map(e.patch, (op) => op.path))
    yield* board.undo
    return { steps, afterUndo: named(live.committed.value.doc.model) }
  }).pipe(Effect.scoped, Effect.provide(Testing.fixedText()))

describe("a batch is its fiber's", () => {
  it.effect("squashes its own changes into one step and leaves another fiber's its own; p4's swallowed it", () =>
    Effect.gen(function*() {
      // The batch's two changes are one step, the rename its own: one undo takes back the rename alone.
      expect(yield* meanwhile(own)).toEqual({
        steps: [["/cards/docs/name", "/cards/docs/column"], ["/columns/todo/name"]],
        afterUndo: { todo: "Todo", column: "done", title: "a", assigned: "knsv" }
      })
      // p4's squashes the rename into the batch's step: one undo takes back all three.
      expect(yield* meanwhile(p4)).toEqual({
        steps: [["/cards/docs/name", "/cards/docs/column", "/columns/todo/name"]],
        afterUndo: { todo: "Todo", column: "todo", title: "Write the docs", assigned: "knsv" }
      })
    }))
})
