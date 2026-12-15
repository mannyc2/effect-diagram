/**
 * Suite 2 of spec 04 §4.2: a board's history as a hand makes it, and its phases as `ToolState.pointer` charts them. A
 * drag a hand completes, by a pointer or by the keys, lands one change: one edit told, one undo step, which undo puts
 * back and redo puts again; so do `board.update` and `board.modify` (`oneDragOneUndoLaw`). A drag escaped or cancelled
 * lands nothing, and a press escaped or cancelled before its drag begins leaves the selection as it was
 * (`escapeNoHistoryLaw`). Throughout a pointer's drag, in both, the board drags exactly when the chart is in
 * `dragging`.
 *
 * @stability unstable
 * @since 1.0.0
 */
import * as Board from "@effect-diagram/board/Board"
import * as ToolState from "@effect-diagram/board/ToolState"
import type * as Diagram from "@effect-diagram/core/Diagram"
import * as Arbitrary from "effect/Arbitrary"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Equal from "effect/Equal"
import * as Optic from "effect/Optic"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as TestClock from "effect/testing/TestClock"
import {
  Arrow,
  type BoardMaker,
  counted,
  editsOf,
  hands,
  overModelsDrawn,
  pick,
  pressOn,
  type Tested,
  toldSince
} from "../../internal/testing/interaction.ts"
import { broken } from "../../internal/testing/run.ts"
import { type Edit, edits } from "../edits.ts"
import type { LawResult } from "../law.ts"
import type { LawOptions } from "../models.ts"

/** The laws' options: the chart a pointer's drag is checked against, `ToolState.pointer` unless given. */
export interface ChartOptions extends LawOptions {
  readonly chart?: ToolState.ToolState<ToolState.PointerContext> | undefined
}

/** How a pointer's drag ends: its release or cancel, or a key. */
type End = "Up" | "Enter" | "Cancel" | "Escape"

const Part = /*#__PURE__*/ Schema.Int.check(/*#__PURE__*/ Schema.isBetween({ minimum: 0, maximum: 255 }))

/** A pointer's step, in the view's px: often within the board's 3 px slop, else up to 80. */
const Offset = /*#__PURE__*/ Schema.Union([
  /*#__PURE__*/ Schema.Literals([0, 1, 2, 3, -1, -3]),
  /*#__PURE__*/ Schema.Int.check(/*#__PURE__*/ Schema.isBetween({ minimum: -80, maximum: 80 }))
])

/** One step of a pointer's drag: the pointer pressed moved by `dx`, `dy`, and what a second pointer does first. */
const Step = /*#__PURE__*/ Schema.Struct({
  dx: Offset,
  dy: Offset,
  other: /*#__PURE__*/ Schema.Literals(["none", "move", "press"])
})

/**
 * The drags a law draws: by a pointer (a pinch just before its press or not, one to six steps, and one of `ends`), or
 * by the keys (Space, one to four arrows, and one of `keys`); each of a part counted round the parts that move.
 */
const dragsEnding = (ends: ReadonlyArray<End>, keys: ReadonlyArray<"Enter" | "Escape">) =>
  Schema.Union([
    Schema.Struct({
      by: Schema.Literal("pointer"),
      part: Part,
      pinch: Schema.Boolean,
      steps: Schema.Array(Step).check(Schema.isBetweenLength(1, 6)),
      end: Schema.Literals(ends)
    }),
    Schema.Struct({
      by: Schema.Literal("keys"),
      part: Part,
      arrows: Schema.Array(Arrow).check(Schema.isBetweenLength(1, 4)),
      end: Schema.Literals(keys)
    })
  ])

const Drops = /*#__PURE__*/ dragsEnding(["Up", "Enter"], ["Enter"])
const Escapes = /*#__PURE__*/ dragsEnding(["Cancel", "Escape"], ["Escape"])

/** A step of a press kept within the slop: at most 1 px each way, so two reach 2.83 px at most, the board's slop 3. */
const Nudge = /*#__PURE__*/ Schema.Literals([-1, 0, 1])

/**
 * A pointer's press kept within the slop, ended by its cancel or Escape, as a pinch's first finger and a touch the
 * page takes for a scroll are (PINCH_SELECTS): a pinch just before it or not, one or two steps of at most 1 px each
 * way, a second pointer about as `Escapes` has it. The drags `Escapes` draws reach one rarely, their steps up to 80 px
 * (on the kanban, none in 100 cases), so `escapeNoHistoryLaw` draws these too, on every model it checks.
 */
const KeptPress = /*#__PURE__*/ Schema.Struct({
  by: /*#__PURE__*/ Schema.Literal("pointer"),
  part: Part,
  pinch: Schema.Boolean,
  steps: /*#__PURE__*/ Schema.Array(
    /*#__PURE__*/ Schema.Struct({
      dx: Nudge,
      dy: Nudge,
      other: /*#__PURE__*/ Schema.Literals(["none", "move", "press"])
    })
  ).check(/*#__PURE__*/ Schema.isBetweenLength(1, 2)),
  end: /*#__PURE__*/ Schema.Literals(["Cancel", "Escape"])
})
/** A drag drawn: either law's, whose ends differ only in the values drawn. */
type Gesture = typeof Drops.Type
type ByPointer = Extract<Gesture, { readonly by: "pointer" }>

/** An input as a message names it. */
const named = (input: Board.Input): string =>
  input._tag === "Key"
    ? input.key
    : input._tag === "Wheel" || input._tag === "Pinch"
    ? `a ${input._tag}`
    : `pointer ${input.pointer}'s ${input._tag}`

/**
 * What a drag left before its end: the choice the board showed (a change, none for `stay`), the events before it, and
 * whether it began (a pointer's press kept within the slop never does).
 */
interface Dragged {
  readonly choice: Option.Option<Diagram.Choice>
  readonly told: number
  readonly began: boolean
}

const shownOf = <M>(s: Board.State<M>): Option.Option<Diagram.Choice> =>
  s.interaction._tag === "Dragging"
    ? Option.filter(s.interaction.preview.choice, (c) => c.patch.length > 0)
    : Option.none()

/**
 * A pointer's drag of `part` as `g` makes it, `chart` stepped through each input the board is sent: a pinch first
 * where `g` has one, then pointer 1's press where `pressOn` presses the part, its steps a frame apart (a second
 * pointer moving, or pressing and letting go, before a step where it says), and its end. After every input the board
 * drags exactly when the chart is in `dragging`. None where the press holds no part: the chart reads no scene, so a
 * press on nothing is no press of its.
 */
const byPointer = <M>(
  tested: Tested<M>,
  chart: ToolState.ToolState<ToolState.PointerContext>,
  part: string,
  g: ByPointer,
  at: unknown
) =>
  Effect.gen(function*() {
    const hand = hands(tested)
    const start = yield* hand.state
    const press = pressOn(start.scene, part)
    if (Option.isNone(press)) return Option.none<Dragged>()
    let active = ToolState.start(chart, { pointer: undefined })
    const sent = (made: Effect.Effect<Board.Input>) =>
      Effect.gen(function*() {
        const input = yield* made
        active = ToolState.step(chart, active, input)
        const now = (yield* hand.state).interaction._tag
        if (ToolState.isIn(active, "dragging") !== (now === "Dragging")) {
          const leaf = Option.getOrElse(Array.last(active.path), () => chart.id)
          return yield* broken(
            { at, input: named(input), chart: active.path },
            `after ${named(input)} the board is ${now} where the chart is in ${leaf}`
          )
        }
      })
    const told = (yield* tested.events).length
    if (g.pinch) yield* sent(hand.send({ _tag: "Pinch", at: Board.toScreen(start, press.value), scale: 1.25 }))
    yield* sent(hand.pointer("Down", press.value))
    const held = (yield* hand.state).selection
    if (held.length !== 1 || held[0] !== part) return Option.none<Dragged>()
    let p = press.value
    for (const step of g.steps) {
      yield* TestClock.adjust(16)
      if (step.other === "move") yield* sent(hand.pointer("Move", { x: p.x + 40, y: p.y + 40 }, 2))
      if (step.other === "press") {
        yield* sent(hand.pointer("Down", { x: p.x - 40, y: p.y }, 2))
        yield* sent(hand.pointer("Up", { x: p.x - 40, y: p.y }, 2))
      }
      p = { x: p.x + step.dx, y: p.y + step.dy }
      yield* sent(hand.pointer("Move", p))
    }
    const before = yield* hand.state
    yield* sent(g.end === "Up" || g.end === "Cancel" ? hand.pointer(g.end, p) : hand.key(g.end))
    const done: Dragged = { choice: shownOf(before), told, began: before.interaction._tag === "Dragging" }
    return Option.some(done)
  })

/** A drag by the keys: `part` selected, Space, the arrows, and the end. */
const byKeys = <M>(tested: Tested<M>, part: string, g: Extract<Gesture, { readonly by: "keys" }>) =>
  Effect.gen(function*() {
    const hand = hands(tested)
    const told = (yield* tested.events).length
    yield* tested.board.select([part])
    yield* hand.key("Space")
    for (const arrow of g.arrows) yield* hand.key(arrow.key, arrow.shift)
    const choice = shownOf(yield* hand.state)
    yield* hand.key(g.end)
    const done: Dragged = { choice, told, began: true }
    return Option.some(done)
  })

/**
 * The board's state after one undo or redo, which `step` names: the model `to`, one version on from `from`, and one
 * edit told. Fails where it is otherwise.
 */
const stepped = <M>(tested: Tested<M>, step: "undo" | "redo", from: Board.State<M>, to: M, at: unknown) =>
  Effect.gen(function*() {
    const told = (yield* tested.events).length
    yield* step === "undo" ? tested.board.undo : tested.board.redo
    yield* tested.settle
    const now = yield* hands(tested).state
    const n = editsOf(yield* toldSince(tested, told)).length
    if (!Equal.equals(now.model, to) || now.version !== from.version + 1 || n !== 1) {
      return yield* broken(
        { at, version: [from.version, now.version], edits: n },
        `${step} ${Equal.equals(now.model, to) ? "put it back" : "did not put it back"}, moving the version from ` +
          `${from.version} to ${now.version} and telling ${n} edits: each undo and redo is one change`
      )
    }
    return now
  })

/**
 * What a change left: one edit and one version on from `before`, an undo step and nothing to redo; one undo puts the
 * model back and leaves nothing to undo, one redo puts the change again and leaves nothing to redo.
 */
const oneStep = <M>(tested: Tested<M>, what: string, before: Board.State<M>, told: number, at: unknown) =>
  Effect.gen(function*() {
    const after = yield* hands(tested).state
    const n = editsOf(yield* toldSince(tested, told)).length
    if (n !== 1 || after.version !== before.version + 1 || !after.canUndo || after.canRedo) {
      return yield* broken(
        { at, version: [before.version, after.version], edits: n },
        `${what} told ${n} edits and moved the version from ${before.version} to ${after.version}` +
          `${after.canUndo ? "" : ", leaving nothing to undo"}: it lands one change`
      )
    }
    const undone = yield* stepped(tested, "undo", after, before.model, at)
    if (undone.canUndo !== before.canUndo || !undone.canRedo) {
      return yield* broken(at, `one undo of ${what} left ${undone.canUndo ? "more to undo" : "nothing to redo"}`)
    }
    const redone = yield* stepped(tested, "redo", undone, after.model, at)
    if (!redone.canUndo || redone.canRedo) {
      return yield* broken(at, `one redo of ${what} left ${redone.canRedo ? "more to redo" : "nothing to undo"}`)
    }
  })

/** What a drag that lands nothing left: no edit, no version, no undo or redo step, the model as it was. */
const noStep = <M>(tested: Tested<M>, what: string, before: Board.State<M>, told: number, at: unknown) =>
  Effect.gen(function*() {
    const after = yield* hands(tested).state
    const n = editsOf(yield* toldSince(tested, told)).length
    const left = n > 0 || after.version !== before.version
      ? `${n} edits and version ${after.version}`
      : after.canUndo || after.canRedo
      ? `a step to ${after.canUndo ? "undo" : "redo"}`
      : Equal.equals(after.model, before.model)
      ? undefined
      : "the model moved"
    if (left !== undefined) return yield* broken({ at, edits: n }, `${what} left ${left}: it lands nothing`)
  })

/** A selection as a message names it. */
const listed = (selection: ReadonlyArray<string>) => `[${Array.join(selection, ", ")}]`

/**
 * What a press ended before its drag began left: the selection as it was before the press (PINCH_SELECTS: a pinch's
 * first finger, a touch the page takes for a scroll).
 */
const selectionKept = <M>(tested: Tested<M>, what: string, before: Board.State<M>, at: unknown) =>
  Effect.gen(function*() {
    const now = (yield* hands(tested).state).selection
    if (listed(now) !== listed(before.selection)) {
      return yield* broken(
        { at, selection: [before.selection, now] },
        `${what}, its drag not begun, left the selection ${listed(now)} where it was ${listed(before.selection)}: a ` +
          "press cancelled before it moves leaves the selection as it was"
      )
    }
  })

/** A drag of the case's part as `g` makes it, on a board made for `model`; none where no part moves or none is held. */
const drag = <M, R>(
  make: BoardMaker<M, R>,
  chart: ToolState.ToolState<ToolState.PointerContext>,
  model: M,
  g: Gesture
) =>
  Effect.gen(function*() {
    const tested = yield* make(model, { animate: false })
    const start = yield* hands(tested).state
    const part = pick(tested, start.scene, g.part)
    if (Option.isNone(part)) return Option.none()
    const at = { model, part: part.value, g }
    const dragged = g.by === "pointer"
      ? yield* byPointer(tested, chart, part.value, g, at)
      : yield* byKeys(tested, part.value, g)
    return Option.map(dragged, (d) => ({ ...d, tested, start, at }))
  })

/**
 * `board.update` or `board.modify` (through `Optic.id`) of the model `edit` made, undone and redone: where it lands
 * (the model is no other already), one change, which undo puts back and redo puts again.
 */
const changed = <M>(tested: Tested<M>, edit: Edit<M>, how: "update" | "modify", at: unknown) =>
  Effect.gen(function*() {
    const before = yield* hands(tested).state
    const told = (yield* tested.events).length
    yield* Effect.exit(
      how === "update"
        ? tested.board.update(() => edit.model)
        : tested.board.modify(Optic.id<M>(), () => edit.model)
    )
    yield* tested.settle
    if ((yield* hands(tested).state).version === before.version) return
    yield* oneStep(tested, `board.${how}`, before, told, { at, edit: edit.patch })
  })

/**
 * A drag a hand completes lands one change: on a board made for a model, a part that moves dragged by a pointer
 * (pressed where `pressOn` presses it, one to six steps a frame apart, often within the slop, a second pointer and a
 * pinch about, let go or dropped with Enter) or by the keys (Space, arrows, Enter). Where the board showed a change
 * when it was let go, the drop tells one edit and moves the version by one, leaving an undo step; one undo puts the
 * model back (one more version: versions only grow, an undo being a change, so the version that comes back equal is
 * the count of changes, one each), leaving nothing to undo and the step to redo; one redo puts the drop again. Where it
 * showed none, nothing lands. A `board.update` or a `board.modify` of a drawn edit is undone and redone alike.
 * Throughout a pointer's drag the board drags exactly when the chart (`ToolState.pointer`) is in `dragging`. The guide
 * example and the models `arbitrary` draws (those given in their place), each with a drag and an edit drawn for it.
 */
export const oneDragOneUndoLaw = <M, E, R>(
  diagram: Diagram.Diagram<M, E>,
  make: BoardMaker<M, R>,
  options?: ChartOptions
): Effect.Effect<LawResult, never, R> =>
  counted("no model drew a part that a drag holds", (tally) => {
    const chart = options?.chart ?? ToolState.pointer
    const holds = (
      [model, [g, made, how]]: readonly [M, readonly [Gesture, ReadonlyArray<Edit<M>>, "update" | "modify"]]
    ) =>
      Effect.scoped(Effect.gen(function*() {
        const dragged = yield* drag(make, chart, model, g)
        if (Option.isNone(dragged)) return
        const { at, choice, start, tested, told } = dragged.value
        tally.checked += 1
        yield* Option.match(choice, {
          onNone: () => noStep(tested, `${g.end} on no change`, start, told, at),
          onSome: (c) => oneStep(tested, `${g.end} on ${c.key}`, start, told, at)
        })
        const edit = Array.head(made)
        if (Option.isSome(edit)) yield* changed(tested, edit.value, how, at)
      }))
    const how = Schema.Literals(["update", "modify"])
    return overModelsDrawn(
      "oneDragOneUndoLaw",
      diagram,
      (model) => Arbitrary.all([Arbitrary.schema(Drops), edits(diagram, model, { count: 1 }), Arbitrary.schema(how)]),
      holds,
      { ...options, runs: options?.runs ?? 100 }
    )
  })

/**
 * A drag escaped or cancelled lands nothing: on a board made for a model, a part that moves dragged by a pointer (as
 * `oneDragOneUndoLaw` drags it) and ended by its cancel or Escape, or by the keys and ended by Escape, tells no edit,
 * moves no version, leaves no step to undo or redo, and leaves the model as it was. A pointer's press so ended before
 * its drag began (each of its steps kept within the slop) leaves the selection as it was before the press. Throughout
 * a pointer's drag the board drags exactly when the chart (`ToolState.pointer`) is in `dragging`. The guide example
 * and the models `arbitrary` draws (those given in their place), each with a drag drawn for it (`Escapes`); then each
 * with a press kept within the slop (`KeptPress`), which the drags reach rarely, so that every target the law runs on
 * meets one: where none holds a part, the law checked nothing, and fails.
 */
export const escapeNoHistoryLaw = <M, E, R>(
  diagram: Diagram.Diagram<M, E>,
  make: BoardMaker<M, R>,
  options?: ChartOptions
): Effect.Effect<LawResult, never, R> => {
  const chart = options?.chart ?? ToolState.pointer
  const over = (gestures: typeof Escapes | typeof KeptPress, why: string) =>
    counted(why, (tally) => {
      const holds = ([model, g]: readonly [M, Gesture]) =>
        Effect.scoped(Effect.gen(function*() {
          const dragged = yield* drag(make, chart, model, g)
          if (Option.isNone(dragged)) return
          const { at, began, choice, start, tested, told } = dragged.value
          tally.checked += 1
          const what = `${g.end} on ${Option.match(choice, { onNone: () => "no change", onSome: (c) => c.key })}`
          yield* noStep(tested, what, start, told, at)
          if (!began) yield* selectionKept(tested, what, start, at)
        }))
      return overModelsDrawn("escapeNoHistoryLaw", diagram, () => Arbitrary.schema(gestures), holds, {
        ...options,
        runs: options?.runs ?? 100
      })
    })
  // The drags' result where it failed, else the kept presses'.
  return Effect.filterOrElse(
    over(Escapes, "no model drew a part that a drag holds"),
    (drawn) => !drawn.ok,
    () => over(KeptPress, "no model drew a part that a press kept within the slop holds")
  )
}
