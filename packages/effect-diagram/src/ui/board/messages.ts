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
  width: /*#__PURE__*/ Schema.optional(Schema.Finite),
  height: /*#__PURE__*/ Schema.optional(Schema.Finite)
})
const Sizes = /*#__PURE__*/ Schema.Record(Schema.String, Size)
export const POINTER = { phase: Phase, x: Schema.Finite, y: Schema.Finite, pointer: Schema.Finite }
export const KEY_ARGS = { key: Key, shift: Schema.Boolean }
export const RESIZE_ARGS = { width: Schema.Finite, sizes: Sizes }
export const COPY_ARGS = { scheme: /*#__PURE__*/ Schema.optional(Scheme) }

/**
 * The board's messages, points in the drawing's box (the viewBox, before the view's zoom). `TestBoard` answers for
 * the gesture mount with them, as plain objects.
 */
export const LiveMessage = /*#__PURE__*/ UiSchema.TaggedEnum({
  Pointed: POINTER,
  Pressed: KEY_ARGS,
  Zoomed: { by: Schema.Finite, x: Schema.Finite, y: Schema.Finite },
  Unzoomed: {},
  Focused: {},
  Resized: RESIZE_ARGS,
  Changed: {},
  Ticked: { delta: Schema.Finite },
  Copy: {},
  Copied: { said: Schema.String }
})
export type LiveMessage = typeof LiveMessage.Type
