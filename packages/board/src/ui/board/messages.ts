/** The board's view's messages, and the Schemas of what they and its Commands carry. */
import * as Schema from "effect/Schema"
import { UiSchema } from "effect/ui"

/** The keys the board takes on its box: the walk, the pick and the drop, and the camera's (`+ = - 0`). */
export const Keys = [
  "Space",
  "Enter",
  "Escape",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Home",
  "End",
  "+",
  "=",
  "-",
  "0"
] as const
const Key = /*#__PURE__*/ Schema.Literals(Keys)
export const Scheme = /*#__PURE__*/ Schema.Literals(["light", "dark", "attribute", "auto"])
const Phase = /*#__PURE__*/ Schema.Literals(["Down", "Move", "Up", "Cancel"])
const Size = /*#__PURE__*/ Schema.Struct({
  width: /*#__PURE__*/ Schema.optionalKey(Schema.Finite),
  height: /*#__PURE__*/ Schema.optionalKey(Schema.Finite)
})
const Sizes = /*#__PURE__*/ Schema.Record(Schema.String, Size)
/** A pointer's point in the view's px (the drawing's viewBox), which the board reads through its camera. */
const POINT = { x: Schema.Finite, y: Schema.Finite, pointer: Schema.Finite }
/** A pointer's sample for the board: its phase, its point, its pointer and its place in the view's order. */
export const POINTER = { phase: Phase, x: Schema.Finite, y: Schema.Finite, pointer: Schema.Finite, seq: Schema.Finite }
export const KEY_ARGS = { key: Key, shift: Schema.Boolean }
export const RESIZE_ARGS = { width: Schema.Finite, sizes: Sizes }
/**
 * A wheel the board takes: `deltaX` and `deltaY` px at a point of the view, with Control held or not (`ctrl`), and
 * Command (`meta`) apart from it.
 */
export const WHEEL_ARGS = {
  x: Schema.Finite,
  y: Schema.Finite,
  deltaX: Schema.Finite,
  deltaY: Schema.Finite,
  ctrl: Schema.Boolean,
  meta: Schema.Boolean
}
/** Two fingers spread `scale` times about a point of the view. */
export const PINCH_ARGS = { x: Schema.Finite, y: Schema.Finite, scale: Schema.Finite }
/** Control or Command with a key, for the plugin that takes it. */
export const CHORD_ARGS = { key: Schema.String }
/** A chord run by the plugin that takes it, with the scheme the board is drawn in. */
export const CHORD_RUN = { key: Schema.String, scheme: /*#__PURE__*/ Schema.optional(Scheme) }

/**
 * The board's view's messages. Points are in the view's px (the drawing's viewBox), which the board reads through its
 * camera. `ChangedBoard` says the board changed: the update reads what it is now (`$.reads.board`).
 */
export const BoardViewMessage = /*#__PURE__*/ UiSchema.TaggedEnum({
  PressedPointer: POINT,
  MovedPointer: POINT,
  ReleasedPointer: POINT,
  CancelledPointer: POINT,
  PressedKey: KEY_ARGS,
  PressedChord: CHORD_ARGS,
  Wheeled: WHEEL_ARGS,
  Pinched: PINCH_ARGS,
  FocusedBoard: {},
  MeasuredBoard: RESIZE_ARGS,
  ChangedBoard: {},
  Said: { words: Schema.String }
})
export type BoardViewMessage = typeof BoardViewMessage.Type
