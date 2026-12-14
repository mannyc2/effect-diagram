/** The live board's messages, and the Schemas of what they and the board's Commands carry. */
import * as Schema from "effect/Schema"
import { UiSchema } from "effect/ui"

export const Keys = [
  "Space",
  "Enter",
  "Escape",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Home",
  "End"
] as const
const Key = /*#__PURE__*/ Schema.Literals(Keys)
export const Scheme = /*#__PURE__*/ Schema.Literals(["light", "dark", "attribute", "auto"])
const Phase = /*#__PURE__*/ Schema.Literals(["Down", "Move", "Up", "Cancel"])
const Size = /*#__PURE__*/ Schema.Struct({
  width: /*#__PURE__*/ Schema.optionalKey(Schema.Finite),
  height: /*#__PURE__*/ Schema.optionalKey(Schema.Finite)
})
const Sizes = /*#__PURE__*/ Schema.Record(Schema.String, Size)
/** A pointer's point in the drawing's box (the viewBox, before the view's zoom). */
const POINT = { x: Schema.Finite, y: Schema.Finite, pointer: Schema.Finite }
export const POINTER = { phase: Phase, x: Schema.Finite, y: Schema.Finite, pointer: Schema.Finite }
export const KEY_ARGS = { key: Key, shift: Schema.Boolean }
export const RESIZE_ARGS = { width: Schema.Finite, sizes: Sizes }
export const COPY_ARGS = { scheme: /*#__PURE__*/ Schema.optional(Scheme) }

/**
 * What the session says at each change and frame, read where `update` can't read it: the part selected (none while a
 * part is held), the words of where a drop would land, the live region's words for the state, the words for the part
 * a drag held at the last change when this change lets it go, the size of the scene on screen, and how long the page's
 * build plays on the scene.
 */
const CHANGE = {
  selected: /*#__PURE__*/ Schema.optional(Schema.String),
  lands: /*#__PURE__*/ Schema.optional(Schema.String),
  said: Schema.String,
  dropped: /*#__PURE__*/ Schema.optional(Schema.String),
  width: Schema.Finite,
  height: Schema.Finite,
  length: /*#__PURE__*/ Schema.optional(Schema.Finite)
}

/**
 * The board's messages. Points are in the drawing's box (the viewBox, before the view's zoom); a press names the part
 * it hit on the scene on screen, if any.
 */
export const DiagramBoardMessage = /*#__PURE__*/ UiSchema.TaggedEnum({
  PressedPointer: {
    x: Schema.Finite,
    y: Schema.Finite,
    pointer: Schema.Finite,
    part: /*#__PURE__*/ Schema.optional(Schema.String)
  },
  MovedPointer: POINT,
  ReleasedPointer: POINT,
  CancelledPointer: POINT,
  PressedKey: KEY_ARGS,
  RequestedZoom: { by: Schema.Finite, x: Schema.Finite, y: Schema.Finite },
  RequestedZoomReset: {},
  FocusedBoard: {},
  MeasuredBoard: RESIZE_ARGS,
  ChangedBoard: CHANGE,
  TickedFrame: { delta: Schema.Finite },
  PressedCopyShortcut: {},
  SucceededCopyPicture: {},
  FailedCopyPicture: { reason: Schema.String }
})
export type DiagramBoardMessage = typeof DiagramBoardMessage.Type
