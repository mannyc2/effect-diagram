/**
 * The live board's update, a slice per message, and the Commands it runs: each input goes to the session
 * (`Board.input`, `Board.resize`) in order, and a copy runs the page's `copy`.
 */
import * as Effect from "effect/Effect"
import { Command, Component } from "effect/ui"
import { pressedAt, type Viewed, viewOf } from "../../internal/board/board.ts"
import { mainMarks } from "../../internal/drag/memory.ts"
import * as Scene from "../../Scene.ts"
import { memo } from "../memo.ts"
import { type CopyFn, DiagramBoardDef, type Session } from "./definition.ts"
import { COPY_ARGS, KEY_ARGS, type LiveMessage, POINTER, RESIZE_ARGS } from "./messages.ts"
import { labelOf, SAID, sayOf } from "./words.ts"
import { UNZOOMED, zoomSaid } from "./zoom.ts"

/** The session's Commands, made once per session, since a Command's body reaches only what it closes over. */
const commands = /*#__PURE__*/ new WeakMap<Session, ReturnType<typeof commandsFor>>()
const commandsFor = (board: Session) => ({
  pointer: Command.make(
    "BoardPointer",
    { args: POINTER },
    ({ phase, x, y, pointer }) => board.input({ _tag: phase, at: { x, y }, pointer }).pipe(Effect.as(Component.noop))
  ),
  key: Command.make(
    "BoardKey",
    { args: KEY_ARGS },
    ({ key, shift }) => board.input({ _tag: "Key", key, shift }).pipe(Effect.as(Component.noop))
  ),
  resize: Command.make(
    "BoardResize",
    { args: RESIZE_ARGS },
    ({ width, sizes }) =>
      board.resize(width, Object.keys(sizes).length === 0 ? undefined : sizes).pipe(Effect.as(Component.noop))
  )
})
const commandsOf = (board: Session) => memo(commands, board, () => commandsFor(board))

const makeCopyCommand = (v: Viewed, write: CopyFn) =>
  Command.make("BoardCopy", { args: COPY_ARGS, mode: "switch" }, ({ scheme }) => write(v, scheme))
const copyCommands = /*#__PURE__*/ new WeakMap<Session, WeakMap<object, ReturnType<typeof makeCopyCommand>>>()
const copyCommandOf = (board: Session, v: Viewed, write: CopyFn) =>
  memo(memo(copyCommands, board, () => new WeakMap()), write, () => makeCopyCommand(v, write))

type Props = (typeof DiagramBoardDef)["props"]["Type"]
type Model = (typeof DiagramBoardDef)["model"]["Type"]

/**
 * What each message does to the Model, and the Commands it runs.
 * @stability experimental
 */
export const update: (
  $: Component.Update<Model, LiveMessage, never, Props>,
  message: LiveMessage
) => Model | Component.Step<Model, LiveMessage, never> = /*#__PURE__*/ DiagramBoardDef.update({
  Pointed: ($, { phase, x, y, pointer }) => {
    const scene = viewOf($.props.board)?.onScreen()
    const by = $.props.zoom?.zoomed
    const at = Scene.fromSpace({ ...$.model.zoom, rotate: 0 }, { x, y })
    const run = $.run(commandsOf($.props.board).pointer.make({ phase, x: at.x, y: at.y, pointer }))
    const pan = $.model.pan
    // A press on the ground of a board that zooms pans it; a reader's press ends a build (feature 58).
    if (
      phase === "Down" && pan === undefined && by !== undefined && scene !== undefined &&
      pressedAt(scene, at) === undefined
    ) {
      return run.evolve({ pan: { x, y, pointer }, walk: undefined })
    }
    if (pan !== undefined && pan.pointer === pointer && scene !== undefined && by !== undefined) {
      const next = by($.model.zoom, scene, 1, { x: 0, y: 0 }, { x: x - pan.x, y: y - pan.y })
      return phase === "Move" ? $.evolve({ zoom: next, pan: { x, y, pointer } }) : run.evolve({ pan: undefined })
    }
    // A pointer cancelled puts a held part back, as Escape does.
    if (phase === "Cancel") return run.evolve({ lands: undefined })
    return phase === "Down" ? run.evolve({ walk: undefined }) : run
  },
  Pressed: ($, { key, shift }) =>
    $.run(commandsOf($.props.board).key.make({ key, shift }))
      .evolve({ walk: undefined, lands: (l) => (key === "Escape" ? undefined : l) }),
  Zoomed: ($, { by, x, y }) => {
    const scene = viewOf($.props.board)?.onScreen()
    const zoomBy = $.props.zoom?.zoomed
    const zoom = scene === undefined || zoomBy === undefined ? undefined : zoomBy($.model.zoom, scene, by, { x, y })
    if (zoom === undefined) return $.model
    const changedPct = Math.round(zoom.scale * 100) !== Math.round($.model.zoom.scale * 100)
    return changedPct ? $.evolve({ zoom, said: zoomSaid(zoom) }) : $.evolve({ zoom })
  },
  Unzoomed: ($) => $.evolve({ zoom: UNZOOMED, said: zoomSaid(UNZOOMED) }),
  // Focus from the keyboard (Tab) announces key navigation only when at least one part moves.
  Focused: ($) => {
    const v = viewOf($.props.board)
    const hasMovable = v !== undefined && [...mainMarks(v.state().scene).keys()].some(v.moves)
    return hasMovable ? $.evolve({ said: `Arrow keys choose a part. ${SAID.picked}` }) : $.model
  },
  Copy: ($) => {
    const v = viewOf($.props.board)
    const write = $.props.copy?.copy
    return v === undefined || write === undefined
      ? $.model
      : $.run(copyCommandOf($.props.board, v, write).make({ scheme: $.props.scheme }))
  },
  Copied: ($, { said }) => $.evolve({ said }),
  Resized: ($, { width, sizes }) => $.run(commandsOf($.props.board).resize.make({ width, sizes })),
  Changed: ($) => {
    const seen = $.model.seen + 1
    const v = viewOf($.props.board)
    const s = v?.state()
    if (v === undefined || s === undefined) return $.evolve({ seen })
    const { held, last } = $.model
    const drag = s.interaction._tag === "Dragging" ? s.interaction : undefined
    const part = drag === undefined ? s.selection[0] : undefined
    const choice = drag?.frame.choice
    // A drag just ended says where its part went, which stands while that part stays selected.
    const said = drag === undefined && held !== undefined
      ? `${labelOf(s.scene, held)} ${$.model.lands === undefined ? "put back" : "dropped"}.`
      : part !== undefined && part === last
      ? $.model.said
      : sayOf(s, v, part === undefined ? last : undefined)
    const lands = choice === undefined || choice.key === "stay" ? undefined : choice.label
    return $.evolve({ seen, last: part, said, held: drag?.part, lands })
  },
  Ticked: ($, { delta }) => {
    const s = viewOf($.props.board)?.state()
    const walk = ($.model.walk ?? 0) + Math.min(delta, 100)
    const t = s === undefined ? undefined : $.props.build?.walk?.(s.scene)
    return $.evolve({ walk: t === undefined || walk >= t.duration ? undefined : walk })
  }
})
