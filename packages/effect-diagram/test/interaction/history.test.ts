/**
 * Suite 2 of the interaction laws (`InteractionLaws`, spec 04 §4.2): a drag a hand completes lands one change, one undo
 * step that undo puts back and redo puts again, as `board.update` and `board.modify` do (`oneDragOneUndoLaw`); a drag
 * escaped or cancelled lands nothing, and a press so ended before its drag begins leaves the selection as it was
 * (`escapeNoHistoryLaw`); and throughout a pointer's drag the board drags exactly when `ToolState.pointer` is in
 * `dragging`. Both pass on the board for a kanban and a flowchart, and reject a board whose drop lands its change
 * twice, one whose redo puts nothing back, one whose Escape leaves an undo step, and one whose press, cancelled before
 * it moves, keeps the selection it made (PINCH_SELECTS); and the chart as it was before this suite (dragging on a
 * press's first move, deaf to Enter, losing the press that ends a pinch), each of its three faults alone.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Board from "effect-diagram/Board"
import type * as Diagram from "effect-diagram/Diagram"
import * as Testing from "effect-diagram/testing"
import type * as Text from "effect-diagram/Text"
import * as ToolState from "effect-diagram/ToolState"
import { Flowchart } from "effect-diagram/types/flowchart"
import { Kanban } from "effect-diagram/types/kanban"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as SubscriptionRef from "effect/SubscriptionRef"
import type { ByTag } from "../../../board/src/internal/stage/stageTypes.ts"

/** Whether the board's pointer drags a part. */
const isDragging = /*#__PURE__*/ Data.taggedEnum<Board.Interaction>().$is("Dragging")

/** The inputs' guards, a pointer's events one variant a tag. */
const { $is: isInput } = /*#__PURE__*/ Data.taggedEnum<ByTag<Board.Input>>()
const isMove = /*#__PURE__*/ isInput("Move")
const isUp = /*#__PURE__*/ isInput("Up")
const isCancel = /*#__PURE__*/ isInput("Cancel")
const isKey = /*#__PURE__*/ isInput("Key")
const isPinch = /*#__PURE__*/ isInput("Pinch")

const { InteractionLaws } = Testing

type Maker<M> = Testing.InteractionLaws.BoardMaker<M, Text.TextMetrics>

/** The board for a diagram, as `Board.makeRecorded` makes it. */
const boardFor = <M, E>(diagram: Diagram.Diagram<M, E>): Maker<M> => (model, options) =>
  Board.makeRecorded(diagram)(model, options)

/** The change a board shows for the part it drags: none where it drags nothing, or shows `stay`. */
const shown = <M>(s: Board.State<M>) =>
  isDragging(s.interaction)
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
          const dragging = isDragging((yield* SubscriptionRef.get(made.board.state)).interaction)
          if (ends(input) && !dragging && Option.isSome(showed)) yield* after(made.board, showed.value)
        })
    }
  }))

const isDrop = (input: Board.Input) => isUp(input) || (isKey(input) && input.key === "Enter")

/** Broken: a board whose drop, by a release or Enter, lands the change it showed a second time. */
const twice = <M, E>(diagram: Diagram.Diagram<M, E>) =>
  besides(diagram, isDrop, (board, c) => Effect.ignore(board.edit(c.patch)))

/** Broken: a board whose Escape, from a drag that showed a change, lands it: the escape leaves an undo step. */
const escapeLands = <M, E>(diagram: Diagram.Diagram<M, E>) =>
  besides(
    diagram,
    (input) => isKey(input) && input.key === "Escape",
    (board, c) => Effect.ignore(board.edit(c.patch))
  )

/** Broken: a board whose redo puts nothing back. */
const noRedo = <M, E>(diagram: Diagram.Diagram<M, E>): Maker<M> => (model, options) =>
  Effect.map(Board.makeRecorded(diagram)(model, options), (made) => ({
    ...made,
    board: { ...made.board, redo: Effect.void }
  }))

/**
 * Broken: a board whose press, cancelled or escaped before its drag begins, keeps the selection it made, as the board
 * did before M2's round 7 (PINCH_SELECTS): the selection before the cancel set again after it.
 */
const keepsPress = <M, E>(diagram: Diagram.Diagram<M, E>): Maker<M> => (model, options) =>
  Effect.map(Board.makeRecorded(diagram)(model, options), (made) => ({
    ...made,
    board: {
      ...made.board,
      input: (input: Board.Input) =>
        Effect.gen(function*() {
          const was = yield* SubscriptionRef.get(made.board.state)
          yield* made.board.input(input)
          yield* made.settle
          const cancels = isCancel(input) || (isKey(input) && input.key === "Escape")
          if (cancels && !isDragging(was.interaction)) yield* made.board.select(was.selection)
        })
    }
  }))

type Chart = ToolState.ToolState<ToolState.PointerContext>

/** `ToolState.pointer` with its state `id` answering as `on` does. */
const withState = (id: string, on: Chart["on"]): Chart => ({
  ...ToolState.pointer,
  children: Array.map(ToolState.pointer.children ?? [], (c) => (c.id === id ? { ...c, on } : c))
})

/** Broken: a chart whose press drags on its pointer's first move, slop or none. */
const noSlop = withState(
  "pointing",
  (input, ctx) => isMove(input) && input.pointer === ctx.pointer ? ToolState.enter("dragging") : ToolState.stay()
)

/** Broken: a chart whose pinch ends at a press, the press lost. */
const pinchLoses = withState(
  "pinching",
  (input) => isPinch(input) ? ToolState.stay() : ToolState.enter("idle", { pointer: undefined })
)

/** Broken: a chart deaf to Enter and Space, which drop a pointer's drag on the board. */
const deafToEnter: Chart = {
  ...ToolState.pointer,
  on: (input, ctx) =>
    isKey(input) && (input.key === "Enter" || input.key === "Space")
      ? ToolState.stay()
      : ToolState.pointer.on(input, ctx)
}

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

  it.effect("oneDragOneUndoLaw fails with a chart that drags within the slop, loses a pinch's press, or ignores Enter", () =>
    Effect.gen(function*() {
      const run = (chart: Chart) =>
        Effect.map(InteractionLaws.oneDragOneUndoLaw(Kanban, boardFor(Kanban), { chart }), (r) => [r.ok, r.message])
      expect(yield* run(noSlop)).toEqual([
        false,
        "after pointer 1's Move the board is Idle where the chart is in dragging"
      ])
      expect(yield* run(pinchLoses)).toEqual([
        false,
        "after pointer 1's Move the board is Dragging where the chart is in idle"
      ])
      expect(yield* run(deafToEnter)).toEqual([false, "after Enter the board is Idle where the chart is in dragging"])
    }).pipe(Effect.provide(Testing.fixedText())))

  // On each target the law runs on: its random drags reached a press kept within the slop on the flowchart alone, so
  // on the kanban the planted board passed.
  it.effect("escapeNoHistoryLaw fails on a board whose press, cancelled before it moves, keeps the selection it made", () =>
    Effect.gen(function*() {
      const kept = <M, E>(diagram: Diagram.Diagram<M, E>) =>
        Effect.map(InteractionLaws.escapeNoHistoryLaw(diagram, keepsPress(diagram)), (r) => [r.ok, r.message])
      const fails = [
        false,
        expect.stringMatching(
          /^(Cancel|Escape) on no change, its drag not begun, left the selection \[\S+\] where it was \[\]: a press cancelled before it moves leaves the selection as it was$/
        )
      ]
      expect(yield* kept(Kanban)).toEqual(fails)
      expect(yield* kept(Flowchart)).toEqual(fails)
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
