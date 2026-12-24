/**
 * A board's undo marks once its history is trimmed (contract C4's `mark`, `squashToMark`, `bailToMark`): with three
 * steps kept, a mark set after a, b and c, then d and e (which trim a and b), names d and e, whatever was trimmed. Each
 * step names the card docs; the model says which stand. Checked against `v2/p4-board`'s marks, which held an index
 * (history.ts:20,30): after the trim it pointed past the steps kept, so nothing was since it.
 */
import { describe, expect, it } from "@effect/vitest"
import type * as Board from "effect-diagram/Board"
import * as Testing from "effect-diagram/testing/text"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Histories from "../../../board/src/internal/board/history.ts"
import { made, type Model, named, retitle } from "./kit.ts"

/** `v2/p4-board`'s marks: the number of steps done when the mark was set, an index into the steps kept. */
const byIndex: Histories.Marks = {
  mark: (h, name) => ({ ...h, marks: new Map(h.marks).set(name, h.done.length) }),
  since: (h, name) => Option.map(Option.fromUndefinedOr(h.marks.get(name)), (at) => Array.drop(h.done, at))
}

/**
 * A board keeping three steps, its marks as `marks` names them: a, b and c, the mark, d and e; then `after`. The
 * card's title, the version, whether there is a step to undo, and whether the mark is kept.
 */
const trimmed = (marks: Histories.Marks, after: (board: Board.Board<Model>) => Effect.Effect<void>) =>
  Effect.gen(function*() {
    const { board, live } = yield* made({ history: 3 }, { marks })
    for (const name of ["a", "b", "c"]) yield* board.edit(retitle(name))
    yield* board.mark("m")
    for (const name of ["d", "e"]) yield* board.edit(retitle(name))
    yield* after(board)
    const doc = live.committed.value.doc
    return {
      title: named(doc.model).title,
      version: doc.version,
      canUndo: doc.history.done.length > 0,
      marked: doc.history.marks.has("m")
    }
  }).pipe(Effect.scoped, Effect.provide(Testing.fixedText()))

describe("undo marks after the history is trimmed", () => {
  it.effect("squashes d and e into one step; p4's index squashed nothing", () =>
    Effect.gen(function*() {
      const squashThenUndo = (board: Board.Board<Model>) => Effect.andThen(board.squashToMark("m"), board.undo)
      // d and e are one step: one undo puts back c's title (version 6: the undo is a change).
      expect(yield* trimmed(Histories.byId, squashThenUndo)).toEqual({
        title: "c",
        version: 6,
        canUndo: true,
        marked: true
      })
      // p4's mark is index 3, past the three steps kept: nothing to squash, so the undo takes back e alone.
      expect(yield* trimmed(byIndex, squashThenUndo)).toEqual({ title: "d", version: 6, canUndo: true, marked: true })
    }))

  it.effect("bails out of d and e, each undone through the page, and forgets the mark; p4's index bailed nothing", () =>
    Effect.gen(function*() {
      const bail = (board: Board.Board<Model>) => board.bailToMark("m")
      // e, then d, undone (versions 6 and 7): c's title, and c still kept to undo.
      expect(yield* trimmed(Histories.byId, bail)).toEqual({ title: "c", version: 7, canUndo: true, marked: false })
      expect(yield* trimmed(byIndex, bail)).toEqual({ title: "e", version: 5, canUndo: true, marked: false })
    }))
})
