/**
 * The board's view's update, a slice per message, and the Commands it runs: each input goes to the board through its
 * adapter (`ViewAdapter.dispatch`, `resize`) in order, a pointer's sample at its event's time with a move's merged
 * points (`gestures.ts`), the pointers it presses kept for the view's end to let go of (`pressed.ts`), and a chord
 * runs the plugin's that takes it. It reads only the Model, the props, the message and the board as seen
 * (`$.reads.board`): what the board says arrives as `Said`, from what the view hears (`Heard`).
 */
import * as Drag from "@effect-diagram/drag/Drag"
import type * as Look from "@effect-diagram/scene/Look"
import * as Array from "effect/Array"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import { Command, Component } from "effect/ui"
import { PICKED } from "../../internal/board/words.ts"
import { memo } from "../memo.ts"
import { BoardViewDef, type Placed } from "./definition.ts"
import { BoardViewMessage, CHORD_RUN, KEY_ARGS, PINCH_ARGS, POINTER, RESIZE_ARGS, WHEEL_ARGS } from "./messages.ts"
import { Pressed } from "./pressed.ts"
import type { Viewed } from "./seen.ts"

const commandsFor = (adapter: Viewed) => ({
  SendPointer: Command.make(
    "effect-diagram/BoardView/SendPointer",
    { args: POINTER },
    ({ phase, x, y, pointer, seq, t, coalesced }) =>
      Effect.gen(function*() {
        // At its event's time, where the gesture mount heard one, else now; a move's merged points before its own.
        const own = Drag.sample({ x, y }, seq, t ?? (yield* Clock.currentTimeMillis))
        const sample: Drag.PointerSample = coalesced === undefined || coalesced.length === 0
          ? own
          : { ...own, coalesced: Array.map(coalesced, (c) => ({ at: { x: c.x, y: c.y }, t: c.t })) }
        // The view's own pressed pointers (`pressed.ts`): a press told before the board takes it, the rest after.
        const pressed = yield* Effect.serviceOption(Pressed)
        const sent = () => Option.isSome(pressed) && pressed.value.sent(phase, pointer, seq, adapter)
        if (phase === "Down") sent()
        yield* adapter.dispatch({ _tag: phase, sample, pointer })
        if (phase !== "Down") sent()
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
    ({ x, y, deltaX, deltaY, ctrl, meta }) =>
      // Command apart from Control, as `meta`, given only where it is held.
      Effect.as(
        adapter.dispatch({ _tag: "Wheel", at: { x, y }, deltaX, deltaY, ctrl, ...(meta ? { meta } : {}) }),
        Component.noop
      )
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

interface PendingChord {
  readonly key: string
  readonly scheme: Look.Scheme | undefined
  readonly effect: Effect.Effect<string>
  fromView: boolean
}

const findChord = (
  plugins: ReadonlyArray<Placed>,
  key: string,
  scheme: Look.Scheme | undefined
): Option.Option<Effect.Effect<string>> =>
  Array.findFirst(plugins, (p) => Option.fromUndefinedOr(p.chord?.(key, scheme)))

// One-slot handoff from `view.ts`'s keydown check through `update.ts` into `RunChord`, so a matched chord evaluates
// `plugin.chord` at most once per keypress; weakly keyed by `plugins` and deleted once `RunChord` takes it.
const pendingChords = /*#__PURE__*/ new WeakMap<ReadonlyArray<Placed>, PendingChord>()

/**
 * Whether any plugin takes `(key, scheme)`, caching the matched effect for `update.ts` and `RunChord` so `plugin.chord`
 * is evaluated once per handled keypress.
 * @stability experimental
 */
export const matchChord = (
  plugins: ReadonlyArray<Placed>,
  key: string,
  scheme: Look.Scheme | undefined,
  fromView = false
): boolean => {
  const found = findChord(plugins, key, scheme)
  if (Option.isNone(found)) return false
  pendingChords.set(plugins, { key, scheme, effect: found.value, fromView })
  return true
}

const hasChord = (plugins: ReadonlyArray<Placed>, key: string, scheme: Look.Scheme | undefined): boolean => {
  const held = pendingChords.get(plugins)
  if (held !== undefined && held.fromView && held.key === key && held.scheme === scheme) {
    held.fromView = false
    return true
  }
  return matchChord(plugins, key, scheme, false)
}

const takeChord = (
  plugins: ReadonlyArray<Placed>,
  key: string,
  scheme: Look.Scheme | undefined
): Option.Option<Effect.Effect<string>> => {
  const held = pendingChords.get(plugins)
  if (held !== undefined && held.key === key && held.scheme === scheme) {
    pendingChords.delete(plugins)
    return Option.some(held.effect)
  }
  return findChord(plugins, key, scheme)
}

const chordFor = (plugins: ReadonlyArray<Placed>) =>
  Command.make(
    "effect-diagram/BoardView/RunChord",
    { args: CHORD_RUN, mode: "switch" },
    ({ key, scheme }): Effect.Effect<BoardViewMessage | Component.Noop> =>
      Option.match(takeChord(plugins, key, scheme), {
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

/** The live region's words: the board's, as the view hears them, or a plugin's chord's. */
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
  readonly t?: number | undefined
  readonly coalesced?: ReadonlyArray<{ readonly x: number; readonly y: number; readonly t: number }> | undefined
}

/**
 * A pointer's message: the point goes to the board as the next sample, in the view's px, with its event's time and a
 * move's merged points where the gesture mount gave them.
 */
const pointed = ($: Update, phase: "Down" | "Move" | "Up" | "Cancel", { x, y, pointer, t, coalesced }: Point) => {
  const seq = $.model.seq + 1
  const sent = {
    phase,
    x,
    y,
    pointer,
    seq,
    ...(t === undefined ? {} : { t }),
    ...(coalesced === undefined ? {} : { coalesced })
  }
  return $.run(commandsOf($.props.adapter).SendPointer.make(sent)).evolve({ seq })
}

/**
 * What each message does to the Model, and the Commands it runs.
 * @stability experimental
 */
export const update: ($: Update, message: BoardViewMessage) => Next = /*#__PURE__*/ BoardViewDef.update({
  PressedPointer: ($, point) => pointed($, "Down", point),
  MovedPointer: ($, point) => pointed($, "Move", point),
  ReleasedPointer: ($, point) => pointed($, "Up", point),
  CancelledPointer: ($, point) => pointed($, "Cancel", point),
  PressedKey: ($, { key, shift }) => $.run(commandsOf($.props.adapter).SendKey.make({ key, shift })),
  // A chord no plugin takes is the page's: nothing runs.
  PressedChord: ($, { key }) =>
    hasChord($.props.plugins, key, $.props.scheme)
      ? $.run(chordOf($.props.plugins).make({ key, scheme: $.props.scheme }))
      : $.model,
  Wheeled: ($, { x, y, deltaX, deltaY, ctrl, meta }) =>
    $.run(commandsOf($.props.adapter).SendWheel.make({ x, y, deltaX, deltaY, ctrl, meta })),
  Pinched: ($, { x, y, scale }) => $.run(commandsOf($.props.adapter).SendPinch.make({ x, y, scale })),
  // Focus from the keyboard (Tab) says how the keys walk; the view sends it only when at least one part moves.
  FocusedBoard: ($) => $.evolve({ said: `Arrow keys choose a part. ${PICKED}` }),
  MeasuredBoard: ($, { width, sizes }) => $.run(commandsOf($.props.adapter).ResizeBoard.make({ width, sizes })),
  Said: said
})
