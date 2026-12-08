/** Schemas shared across modules (`Text`, `Look`, `Motion`, `Scene`). */
import * as Schema from "effect/Schema"

export const Font = /*#__PURE__*/ Schema.Struct({
  family: Schema.String,
  size: Schema.Finite,
  weight: /*#__PURE__*/ Schema.optionalKey(Schema.Finite),
  style: /*#__PURE__*/ Schema.optionalKey(/*#__PURE__*/ Schema.Literals(["normal", "italic"])),
  lineHeight: /*#__PURE__*/ Schema.optionalKey(Schema.Finite),
  src: /*#__PURE__*/ Schema.optionalKey(Schema.String)
})
export const Easing = /*#__PURE__*/ Schema.Literals(["linear", "ease", "ease-in-out", "spring"])
export const Curve = /*#__PURE__*/ Schema.Literals(["curved", "orthogonal", "straight"])
// dprint-ignore
export const Role = /*#__PURE__*/ Schema.Literals([
  "node", "edge", "label", "group", "lane", "axis", "grid", "series", "legend", "title", "note", "decoration", "handle"
])
