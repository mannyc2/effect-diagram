/** Schemas more than one module's Schema holds: a font, as `Look` metrics and `Scene` text marks carry it. */
import * as Schema from "effect/Schema"

export const Font = /*#__PURE__*/ Schema.Struct({
  family: Schema.String,
  size: Schema.Finite,
  weight: /*#__PURE__*/ Schema.optionalKey(Schema.Finite),
  style: /*#__PURE__*/ Schema.optionalKey(/*#__PURE__*/ Schema.Literals(["normal", "italic"])),
  lineHeight: /*#__PURE__*/ Schema.optionalKey(Schema.Finite),
  src: /*#__PURE__*/ Schema.optionalKey(Schema.String)
})
