/**
 * The board's view's update, a slice per message, and the Commands it runs: each input goes to the board through its
 * adapter (`ViewAdapter.dispatch`, `resize`) in order, and a chord runs the plugin's that takes it. It reads only the
 * Model, the props, the message and the board as seen (`$.reads.board`): what the board says arrives as `ChangedBoard`.
 */
import * as Drag from "@effect-diagram/drag/Drag"
import * as Array from "effect/Array"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import { Command, Component } from "effect/ui"
import { memo } from "../memo.ts"
import { BoardViewDef, type Placed } from "./definition.ts"
import { BoardViewMessage, CHORD_RUN, KEY_ARGS, PINCH_ARGS, POINTER, RESIZE_ARGS, WHEEL_ARGS } from "./messages.ts"
import type { Viewed } from "./seen.ts"
import { labelOf, SAID, sayOf } from "./words.ts"

const commandsFor = (adapter: Viewed) => ({
  SendPointer: Command.make(
    "effect-diagram/BoardView/SendPointer",
    { args: POINTER },
    ({ phase, x, y, pointer, seq }) =>
      Effect.gen(function*() {
        const sample = Drag.sample({ x, y }, seq, yield* Clock.currentTimeMillis)
        yield* adapter.dispatch({ _tag: phase, sample, pointer })
        return Component.noop
      })
  ),
  SendKey: Command.make(
    "effect-diagram/BoardView/SendKey",
    { args: KEY_ARGS },
    ({ key, shift }) => Effect.as(adapter.dispatch({ _tag: "Key", key, shift }), Component.noop)
  ),
  SendWheel: Command.make(
    "effect-diagram/BoardView/SendWheel",
    { args: WHEEL_ARGS },
    ({ x, y, deltaX, deltaY, ctrl }) =>
      Effect.as(adapter.dispatch({ _tag: "Wheel", at: { x, y }, deltaX, deltaY, ctrl }), Component.noop)
  ),
  SendPinch: Command.make(
    "effect-diagram/BoardView/SendPinch",
    { args: PINCH_ARGS },
    ({ x, y, scale }) => Effect.as(adapter.dispatch({ _tag: "Pinch", at: { x, y }, scale }), Component.noop)
  ),
  ResizeBoard: Command.make(
    "effect-diagram/BoardView/ResizeBoard",
    { args: RESIZE_ARGS },
    ({ width, sizes }) =>
      Effect.as(adapter.resize(width, Record.isEmptyRecord(sizes) ? undefined : sizes), Component.noop)
  )
})
// Benign memo (PAT-19): a pure function of its key, so a copy or a proxy of the key only misses the cache and makes
// Commands that send to the same board. The pointer's count is the Model's, never the Commands'.
const commands = /*#__PURE__*/ new WeakMap<Viewed, ReturnType<typeof commandsFor>>()

/**
 * The Commands that send to a board through its adapter, the same for every call with one adapter: what a Story
 * resolves the board's input with.
 * @stability experimental
 */
export const commandsOf = (adapter: Viewed) => memo(commands, adapter, () => commandsFor(adapter))

const chordFor = (plugins: ReadonlyArray<Placed>) =>
  Command.make(
    "effect-diagram/BoardView/RunChord",
    { args: CHORD_RUN, mode: "switch" },
    ({ key, scheme }): Effect.Effect<BoardViewMessage | Component.Noop> =>
      Option.match(Array.findFirst(plugins, (p) => Option.fromUndefinedOr(p.chord?.(key, scheme))), {
        onNone: () => Effect.succeed(Component.noop),
        onSome: (saying) => Effect.map(saying, (words) => BoardViewMessage.Said({ words }))
      })
  )
// Benign memo (PAT-19): a pure function of its key, the page's plugins as placed.
const chords = /*#__PURE__*/ new WeakMap<ReadonlyArray<Placed>, ReturnType<typeof chordFor>>()

/**
 * The Command that runs a chord through the first of the page's plugins that takes it, the same for every call with one
 * array of plugins: what a Story resolves a chord with.
 * @stability experimental
 */
export const chordOf = (plugins: ReadonlyArray<Placed>) => memo(chords, plugins, () => chordFor(plugins))

/** The live region's words, as a plugin's chord says them. */
const said = /*#__PURE__*/ BoardViewDef.update("Said", ($, { words }) => $.evolve({ said: words }))

type Props = (typeof BoardViewDef)["props"]["Type"]
type Model = (typeof BoardViewDef)["model"]["Type"]
type Reads = NonNullable<(typeof BoardViewDef)["reads"]>
/** `$` in the update, named so a declaration can name it: the view has no queries (`{}`) and reads the board. */
type Update = Component.Update<Model, BoardViewMessage, never, Props, {}, BoardViewMessage, Reads>
/** What a message makes of the Model: the Model, or a step that runs a Command. */
type Next = Model | Component.Step<Model, BoardViewMessage, never>
interface Point {
  readonly x: number
  readonly y: number
  readonly pointer: number
}

/** A pointer's message: the point goes to the board as the next sample, in the view's px. */
const pointed = ($: Update, phase: "Down" | "Move" | "Up" | "Cancel", { x, y, pointer }: Point) => {
  const seq = $.model.seq + 1
  return $.run(commandsOf($.props.adapter).SendPointer.make({ phase, x, y, pointer, seq })).evolve({ seq })
}

/**
 * The live region's words for the board as it is now, read against what the last change said: a zoom in percent, a
 * drag's end (dropped, or put back), the part a selection names (kept while it stays selected), or what the state says.
 */
const changed = /*#__PURE__*/ BoardViewDef.update("ChangedBoard", ($) => {
  const s = $.reads.board.state
  const zoom = Math.round(s.camera.zoom * 100)
  const drag = s.interaction._tag === "Dragging" ? s.interaction : undefined
  const selected = drag === undefined ? s.selection[0] : undefined
  const choice = drag === undefined ? undefined : Option.getOrUndefined(drag.preview.choice)
  const lands = choice === undefined || choice.key === "stay" ? undefined : choice.label
  const dropped = drag === undefined && $.model.held !== undefined ? labelOf(s.scene, $.model.held) : undefined
  const words = zoom !== $.model.zoom
    ? `Zoomed to ${zoom}%.`
    : dropped !== undefined
    ? `${dropped} ${$.model.lands === undefined ? "put back" : "dropped"}.`
    : selected !== undefined && selected === $.model.last
    ? $.model.said
    : sayOf(s, $.props.adapter, selected === undefined ? $.model.last : undefined)
  return $.evolve({ last: selected, held: drag?.part, said: words, lands, zoom })
})

/**
 * What each message does to the Model, and the Commands it runs.
 * @stability experimental
 */
export const update: ($: Update, message: BoardViewMessage) => Next = /*#__PURE__*/ BoardViewDef.update({
  PressedPointer: ($, point) => pointed($, "Down", point),
  MovedPointer: ($, point) => pointed($, "Move", point),
  ReleasedPointer: ($, point) => pointed($, "Up", point),
  // A pointer cancelled puts a held part back, as Escape does.
  CancelledPointer: ($, point) => pointed($, "Cancel", point).evolve({ lands: undefined }),
  PressedKey: ($, { key, shift }) =>
    $.run(commandsOf($.props.adapter).SendKey.make({ key, shift }))
      .evolve({ lands: (l) => (key === "Escape" ? undefined : l) }),
  // A chord no plugin takes is the page's: nothing runs.
  PressedChord: ($, { key }) =>
    Array.some($.props.plugins, (p) => p.chord?.(key, $.props.scheme) !== undefined)
      ? $.run(chordOf($.props.plugins).make({ key, scheme: $.props.scheme }))
      : $.model,
  Wheeled: ($, { x, y, deltaX, deltaY, ctrl }) =>
    $.run(commandsOf($.props.adapter).SendWheel.make({ x, y, deltaX, deltaY, ctrl })),
  Pinched: ($, { x, y, scale }) => $.run(commandsOf($.props.adapter).SendPinch.make({ x, y, scale })),
  // Focus from the keyboard (Tab) says how the keys walk; the view sends it only when at least one part moves.
  FocusedBoard: ($) => $.evolve({ said: `Arrow keys choose a part. ${SAID.picked}` }),
  MeasuredBoard: ($, { width, sizes }) => $.run(commandsOf($.props.adapter).ResizeBoard.make({ width, sizes })),
  ChangedBoard: changed,
  Said: said
})
