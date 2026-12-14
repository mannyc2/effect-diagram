/**
 * Suite 2 of the interaction laws (`InteractionLaws`, spec 04 §4.2): a drag a hand completes lands one change, one undo
 * step that undo puts back and redo puts again, as `board.update` and `board.modify` do (`oneDragOneUndoLaw`); a drag
 * escaped or cancelled lands nothing (`escapeNoHistoryLaw`); and throughout a pointer's drag the board drags exactly
 * when `ToolState.pointer` is in `dragging`. Both pass on the board for a kanban and a flowchart, and reject a board
 * whose drop lands its change twice, one whose redo puts nothing back, and one whose Escape leaves an undo step.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Board from "effect-diagram/Board"
import type * as Diagram from "effect-diagram/Diagram"
import * as Testing from "effect-diagram/testing"
import type * as Text from "effect-diagram/Text"
import { Flowchart } from "effect-diagram/types/flowchart"
import { Kanban } from "effect-diagram/types/kanban"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as SubscriptionRef from "effect/SubscriptionRef"

const { InteractionLaws } = Testing

type Maker<M> = Testing.InteractionLaws.BoardMaker<M, Text.TextMetrics>

/** The board for a diagram, as `Board.makeRecorded` makes it. */
const boardFor = <M, E>(diagram: Diagram.Diagram<M, E>): Maker<M> => (model, options) =>
  Board.makeRecorded(diagram)(model, options)

/** The change a board shows for the part it drags: none where it drags nothing, or shows `stay`. */
const shown = <M>(s: Board.State<M>) =>
  s.interaction._tag === "Dragging"
    ? Option.filter(s.interaction.preview.choice, (c) => c.patch.length > 0)
    : Option.none()

/**
 * The board for a diagram, each input that ends its drag with `ends` followed by `after`, given the change the drag
 * showed: what a planted mutant does besides.
 */
const besides = <M, E>(
  diagram: Diagram.Diagram<M, E>,
  ends: (input: Board.Input) => boolean,
  after: (board: Board.Board<M>, showed: Diagram.Choice) => Effect.Effect<void>
): Maker<M> =>
(model, options) =>
  Effect.map(Board.makeRecorded(diagram)(model, options), (made) => ({
    ...made,
    board: {
      ...made.board,
      input: (input: Board.Input) =>
        Effect.gen(function*() {
          const showed = shown(yield* SubscriptionRef.get(made.board.state))
          yield* made.board.input(input)
          yield* made.settle
          const dragging = (yield* SubscriptionRef.get(made.board.state)).interaction._tag === "Dragging"
          if (ends(input) && !dragging && Option.isSome(showed)) yield* after(made.board, showed.value)
        })
    }
  }))

const isDrop = (input: Board.Input) => input._tag === "Up" || (input._tag === "Key" && input.key === "Enter")

/** Broken: a board whose drop, by a release or Enter, lands the change it showed a second time. */
const twice = <M, E>(diagram: Diagram.Diagram<M, E>) =>
  besides(diagram, isDrop, (board, c) => Effect.ignore(board.edit(c.patch)))

/** Broken: a board whose Escape, from a drag that showed a change, lands it: the escape leaves an undo step. */
const escapeLands = <M, E>(diagram: Diagram.Diagram<M, E>) =>
  besides(
    diagram,
    (input) => input._tag === "Key" && input.key === "Escape",
    (board, c) => Effect.ignore(board.edit(c.patch))
  )

/** Broken: a board whose redo puts nothing back. */
const noRedo = <M, E>(diagram: Diagram.Diagram<M, E>): Maker<M> => (model, options) =>
  Effect.map(Board.makeRecorded(diagram)(model, options), (made) => ({
    ...made,
    board: { ...made.board, redo: Effect.void }
  }))

const OK = (law: string) => ({ law, ok: true })

describe("InteractionLaws, suite 2: a board's history and its pointer's phases", () => {
  it.effect("oneDragOneUndoLaw and escapeNoHistoryLaw hold on the board for a kanban and a flowchart", () =>
    Effect.gen(function*() {
      expect(yield* InteractionLaws.oneDragOneUndoLaw(Kanban, boardFor(Kanban))).toEqual(OK("oneDragOneUndoLaw"))
      expect(yield* InteractionLaws.oneDragOneUndoLaw(Flowchart, boardFor(Flowchart))).toEqual(
        OK("oneDragOneUndoLaw")
      )
      expect(yield* InteractionLaws.escapeNoHistoryLaw(Kanban, boardFor(Kanban))).toEqual(OK("escapeNoHistoryLaw"))
      expect(yield* InteractionLaws.escapeNoHistoryLaw(Flowchart, boardFor(Flowchart))).toEqual(
        OK("escapeNoHistoryLaw")
      )
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("oneDragOneUndoLaw fails on a board whose drop lands twice, and on one whose redo puts nothing back", () =>
    Effect.gen(function*() {
      const double = yield* InteractionLaws.oneDragOneUndoLaw(Kanban, twice(Kanban))
      expect([double.ok, double.message]).toEqual([
        false,
        expect.stringMatching(/^(Up|Enter) on \S+ told 2 edits and moved the version from 0 to 2: it lands one change$/)
      ])
      const stuck = yield* InteractionLaws.oneDragOneUndoLaw(Kanban, noRedo(Kanban))
      expect([stuck.ok, stuck.message]).toEqual([
        false,
        expect.stringMatching(/^redo did not put it back, moving the version from 2 to 2 and telling 0 edits/)
      ])
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("escapeNoHistoryLaw fails on a board whose Escape lands the change its drag showed", () =>
    Effect.gen(function*() {
      const left = yield* InteractionLaws.escapeNoHistoryLaw(Kanban, escapeLands(Kanban))
      expect([left.ok, left.message]).toEqual([
        false,
        expect.stringMatching(/^Escape on \S+ left 1 edits and version 1: it lands nothing$/)
      ])
    }).pipe(Effect.provide(Testing.fixedText())))
})
