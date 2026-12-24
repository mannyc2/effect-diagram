/**
 * Two changes contend (contract C4's commit, spec 04 §3.3): each runs the page's `accept` outside any transaction, so
 * both can be in it at once, and the one that commits second finds the document moved. Made against a base, it is
 * refused; made against the document now, it is made again on the new document. Checked against `v2/p4-board`'s
 * commit, which held a `Semaphore(1)` across `accept` (live.ts:245, land.ts:155): no second change got into `accept`
 * while the first was there, so its compare-and-set never contended.
 */
import { describe, expect, it } from "@effect/vitest"
import type * as Board from "effect-diagram/Board"
import type * as Patch from "effect-diagram/Patch"
import type * as Problem from "effect-diagram/Problem"
import * as Testing from "effect-diagram/testing/text"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import * as Semaphore from "effect/Semaphore"
import { gate, holding, made, type Model, MOVE, move, named, RENAME, rename, within } from "./kit.ts"

/** Whether an event tells a drawing. */
const isDrawn = /*#__PURE__*/ Data.taggedEnum<Board.Event>().$is("Drawn")

/** How a test makes a change on a board, against `base` (none: the document now). */
type Editor = (
  board: Board.Board<Model>
) => (patch: Patch.Patch, base: number | undefined) => Effect.Effect<number, Problem.DiagramError>

const own: Editor = (board) => (patch, base) => board.edit(patch, { base })

/** `v2/p4-board`'s commit: every change, its `accept` included, under one permit. */
const p4: Effect.Effect<Editor> = Effect.map(
  Semaphore.make(1),
  (lock) => (board) => (patch, base) => lock.withPermits(1)(board.edit(patch, { base }))
)

const outcome = (exit: Exit.Exit<number, Problem.DiagramError>) => (Exit.isSuccess(exit) ? exit.value : "refused")

/**
 * A (renames the column Todo to Doing) and B (moves the card docs into Done), both made against `base`, each held in
 * the page's `accept`: A asked first, then B. B is let go first, and A once B has landed or could not. Whether B was
 * asked while A was, whether B landed while A was held, what came of each, how often each was asked, and the document
 * and the edits told at the end.
 */
const contend = (editor: Editor, base: number | undefined) =>
  Effect.gen(function*() {
    const a = yield* gate
    const b = yield* gate
    const { board, live, told } = yield* made({ accept: holding({ [RENAME]: a, [MOVE]: b }) })
    const edit = editor(board)
    const fa = yield* Effect.forkChild(Effect.exit(edit(rename("Doing"), base)), { startImmediately: true })
    yield* Deferred.await(a.entered)
    const fb = yield* Effect.forkChild(Effect.exit(edit(move("done"), base)), { startImmediately: true })
    const together = yield* within(Deferred.await(b.entered))
    yield* Deferred.succeed(b.release, undefined)
    const bFirst = yield* within(Fiber.join(fb))
    yield* Deferred.succeed(a.release, undefined)
    const ea = yield* Fiber.join(fa)
    const eb = yield* Fiber.join(fb)
    const { column, todo } = named(live.committed.value.doc.model)
    return {
      together,
      bFirst,
      a: outcome(ea),
      b: outcome(eb),
      asked: [a.asked, b.asked],
      version: live.committed.value.doc.version,
      model: { todo, column },
      told: Array.flatMap(yield* told, (e) => (isDrawn(e) ? [] : [e._tag]))
    }
  }).pipe(Effect.scoped, Effect.provide(Testing.fixedText()))

describe("two changes contend", () => {
  it.effect("made against one base: the first to commit lands, the other is refused; p4's lock never let them meet", () =>
    Effect.gen(function*() {
      // B commits at version 1 while A is still asked; A, made against version 0, finds version 1 and is refused.
      expect(yield* contend(own, 0)).toEqual({
        together: true,
        bFirst: true,
        a: "refused",
        b: 1,
        asked: [1, 1],
        version: 1,
        model: { todo: "Todo", column: "done" },
        told: ["Edited", "Refused"]
      })
      // Under p4's lock B waits for A to land, then is made again on A's document: nothing ever contends.
      expect(yield* contend(yield* p4, 0)).toEqual({
        together: false,
        bFirst: false,
        a: 1,
        b: 2,
        asked: [1, 1],
        version: 2,
        model: { todo: "Doing", column: "done" },
        told: ["Edited", "Edited"]
      })
    }))

  it.effect("made against the document now: both land, the second made again on the first's; p4's ran them in turn", () =>
    Effect.gen(function*() {
      // B lands at 1; A finds version 1, is made again on it (asked again) and lands at 2, both patches in the model.
      expect(yield* contend(own, undefined)).toEqual({
        together: true,
        bFirst: true,
        a: 2,
        b: 1,
        asked: [2, 1],
        version: 2,
        model: { todo: "Doing", column: "done" },
        told: ["Edited", "Edited"]
      })
      expect(yield* contend(yield* p4, undefined)).toEqual({
        together: false,
        bFirst: false,
        a: 1,
        b: 2,
        asked: [1, 1],
        version: 2,
        model: { todo: "Doing", column: "done" },
        told: ["Edited", "Edited"]
      })
    }))
})
