/**
 * The live board's update, a slice per message, and the Commands it runs: each input goes to the session
 * (`Board.input`, `Board.resize`) in order, and a copy runs the page's `copy`. It reads only the Model, the props and
 * the message: what the session says arrives in `ChangedBoard`, and a press names the part it hit.
 */
import * as Drag from "@effect-diagram/drag/Drag"
import * as Camera from "@effect-diagram/scene/Camera"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Record from "effect/Record"
import { Command, Component } from "effect/ui"
import { toScreen } from "../../internal/board/space.ts"
import { memo } from "../memo.ts"
import { type BoardFeature, type Code, type CopyFn, DiagramBoardDef, type Session } from "./definition.ts"
import { COPY_ARGS, type DiagramBoardMessage, KEY_ARGS, POINTER, RESIZE_ARGS } from "./messages.ts"
import { SAID } from "./words.ts"
import { UNZOOMED, zoomSaid } from "./zoom.ts"

/** The session's Commands, made once per session, since a Command's body reaches only what it closes over. */
// Benign memo (PAT-19): a pure function of its key, so a copy or a proxy of the key only misses the cache.
const commands = /*#__PURE__*/ new WeakMap<Session, ReturnType<typeof commandsFor>>()
const commandsFor = (board: Session) => {
  let seq = 0
  return {
    // The point, in the drawing's box, sampled where the board's camera shows it, now.
    SendPointer: Command.make(
      "effect-diagram/board/SendPointer",
      { args: POINTER },
      ({ phase, x, y, pointer }) =>
        Effect.gen(function*() {
          const s = board.viewAdapter.state.value
          const sample = Drag.sample(toScreen(s, { x, y }), ++seq, yield* Clock.currentTimeMillis)
          yield* board.viewAdapter.dispatch({ _tag: phase, sample, pointer })
          return Component.noop
        })
    ),
    SendKey: Command.make(
      "effect-diagram/board/SendKey",
      { args: KEY_ARGS },
      ({ key, shift }) => board.viewAdapter.dispatch({ _tag: "Key", key, shift }).pipe(Effect.as(Component.noop))
    ),
    ResizeBoard: Command.make(
      "effect-diagram/board/ResizeBoard",
      { args: RESIZE_ARGS },
      ({ width, sizes }) =>
        board.viewAdapter.resize(width, Record.isEmptyRecord(sizes) ? undefined : sizes).pipe(
          Effect.as(Component.noop)
        )
    )
  }
}
/**
 * The session's Commands, the same for every call with one session: what a Story resolves the board's input with.
 * @stability experimental
 */
export const commandsOf = (board: Session) => memo(commands, board, () => commandsFor(board))

const makeCopyPicture = (board: Session, write: CopyFn) =>
  Command.make(
    "effect-diagram/board/CopyPicture",
    { args: COPY_ARGS, mode: "switch" },
    ({ scheme }): Effect.Effect<DiagramBoardMessage | Component.Noop> => write(board.viewAdapter, scheme)
  )
// Benign memo (PAT-19): a pure function of its key, so a copy or a proxy of the key only misses the cache.
const copyCommands = /*#__PURE__*/ new WeakMap<Session, WeakMap<object, ReturnType<typeof makeCopyPicture>>>()
/**
 * The copy Command for a session and the page's `copy`, the same for every call with the pair (none for a feature with
 * no code): what a Story resolves a copy with.
 * @stability experimental
 */
export const copyPictureOf = (board: Session, feature: BoardFeature<"Copy"> & Code) => {
  const write = feature.copy
  return write === undefined
    ? undefined
    : memo(memo(copyCommands, board, () => new WeakMap()), write, () => makeCopyPicture(board, write))
}

type Props = (typeof DiagramBoardDef)["props"]["Type"]
type Model = (typeof DiagramBoardDef)["model"]["Type"]
type Update = Component.Update<Model, DiagramBoardMessage, never, Props>
type Next = Model | Component.Step<Model, DiagramBoardMessage, never>
interface Point {
  readonly x: number
  readonly y: number
  readonly pointer: number
}

/**
 * A pointer's message: the point goes to the session through the view's zoom. A press on the ground of a board that
 * zooms pans it, and a move of that pointer moves the view; a reader's press ends a build (feature 58).
 */
const pointed = (
  $: Update,
  phase: "Down" | "Move" | "Up" | "Cancel",
  { x, y, pointer }: Point,
  part?: string
): Next => {
  const by = $.props.zoom?.zoomed
  const size = $.model.size
  const at = Camera.fromSpace({ ...$.model.zoom, rotate: 0 }, { x, y })
  const run = $.run(commandsOf($.props.board).SendPointer.make({ phase, x: at.x, y: at.y, pointer }))
  const pan = $.model.pan
  if (phase === "Down" && pan === undefined && by !== undefined && size !== undefined && part === undefined) {
    return run.evolve({ pan: { x, y, pointer }, walk: undefined })
  }
  if (pan !== undefined && pan.pointer === pointer && size !== undefined && by !== undefined) {
    const next = by($.model.zoom, size, 1, { x: 0, y: 0 }, { x: x - pan.x, y: y - pan.y })
    return phase === "Move" ? $.evolve({ zoom: next, pan: { x, y, pointer } }) : run.evolve({ pan: undefined })
  }
  // A pointer cancelled puts a held part back, as Escape does.
  if (phase === "Cancel") return run.evolve({ lands: undefined })
  return phase === "Down" ? run.evolve({ walk: undefined }) : run
}

/**
 * What each message does to the Model, and the Commands it runs.
 * @stability experimental
 */
export const update: ($: Update, message: DiagramBoardMessage) => Next = /*#__PURE__*/ DiagramBoardDef.update({
  PressedPointer: ($, { x, y, pointer, part }) => pointed($, "Down", { x, y, pointer }, part),
  MovedPointer: ($, point) => pointed($, "Move", point),
  ReleasedPointer: ($, point) => pointed($, "Up", point),
  CancelledPointer: ($, point) => pointed($, "Cancel", point),
  PressedKey: ($, { key, shift }) =>
    $.run(commandsOf($.props.board).SendKey.make({ key, shift }))
      .evolve({ walk: undefined, lands: (l) => (key === "Escape" ? undefined : l) }),
  RequestedZoom: ($, { by, x, y }) => {
    const size = $.model.size
    const zoomBy = $.props.zoom?.zoomed
    const zoom = size === undefined || zoomBy === undefined ? undefined : zoomBy($.model.zoom, size, by, { x, y })
    if (zoom === undefined) return $.model
    const changedPct = Math.round(zoom.scale * 100) !== Math.round($.model.zoom.scale * 100)
    return changedPct ? $.evolve({ zoom, said: zoomSaid(zoom) }) : $.evolve({ zoom })
  },
  RequestedZoomReset: ($) => $.evolve({ zoom: UNZOOMED, said: zoomSaid(UNZOOMED) }),
  // Focus from the keyboard (Tab) announces key navigation; the view sends it only when at least one part moves.
  FocusedBoard: ($) => $.evolve({ said: `Arrow keys choose a part. ${SAID.picked}` }),
  PressedCopyShortcut: ($) => {
    const feature = $.props.copy
    const command = feature === undefined ? undefined : copyPictureOf($.props.board, feature)
    return command === undefined ? $.model : $.run(command.make({ scheme: $.props.scheme }))
  },
  SucceededCopyPicture: ($) => $.evolve({ said: "Picture copied." }),
  FailedCopyPicture: ($, { reason }) => $.evolve({ said: `Couldn't copy the picture: ${reason}` }),
  MeasuredBoard: ($, { width, sizes }) => $.run(commandsOf($.props.board).ResizeBoard.make({ width, sizes })),
  ChangedBoard: ($, { selected, lands, said, dropped, width, height, length }) => {
    // A drag just ended says where its part went, which stands while that part stays selected.
    const words = dropped !== undefined
      ? `${dropped} ${$.model.lands === undefined ? "put back" : "dropped"}.`
      : selected !== undefined && selected === $.model.last
      ? $.model.said
      : said
    return $.evolve({
      seen: $.model.seen + 1,
      last: selected,
      said: words,
      lands,
      size: { width, height },
      length,
      // A board whose build is gone stops walking.
      walk: (walk) => (length === undefined ? undefined : walk)
    })
  },
  TickedFrame: ($, { delta }) => {
    const walk = ($.model.walk ?? 0) + Math.min(delta, 100)
    const length = $.model.length
    return $.evolve({ walk: length !== undefined && walk >= length ? undefined : walk })
  }
})
