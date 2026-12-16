/**
 * The Schemas of named paints and effects (`Defs`): one reading for a look's and a scene's, so what a look defines a
 * scene keeps as it is. Numbers keep the ranges a real look keeps: shares 0 to 1, offsets to 256 px, blurs to 128 px.
 * Each Schema is one marked call, so a page that reads only some of them ships only those.
 */
import * as Number from "effect/Number"
import * as Order from "effect/Order"
import * as Schema from "effect/Schema"
import type * as Scene from "./sceneTypes.ts"

/** SVG path data: commands and numbers only, so a tile's path is written into an attribute as it is. */
const PATH = /^[MmLlHhVvCcSsQqTtAaZz\d\s,.eE+-]*$/

/** A finite number from `min` to `max`. */
const within = (min: number, max: number) =>
  Schema.Finite.check(Schema.makeFilter((n: number) => Number.between(n, { minimum: min, maximum: max }), {
    expected: `from ${min} to ${max}`,
    toJsonSchema: () => ({ minimum: min, maximum: max }),
    arbitraryConstraint: { minimum: min, maximum: max, order: Order.Number }
  }))

const share = /*#__PURE__*/ within(0, 1)
const turn = /*#__PURE__*/ within(-360, 360)

/** How what is drawn mixes with what is under it. */
export const BlendMode: Schema.Codec<Scene.BlendMode> = /*#__PURE__*/ Schema.Literals([
  "normal",
  "multiply",
  "screen",
  "overlay",
  "soft-light"
])

/** A gradient or a pattern a fill names. */
// dprint-ignore: the fields of each def, a few per line
export const FillDef: Schema.Codec<Scene.FillDef> = /*#__PURE__*/ (() => {
  const str = Schema.String
  const opt = Schema.optionalKey
  const path = str.check(Schema.makeFilter((s: string) =>
    s.length <= 4096 && PATH.test(s) ? undefined : "expected SVG path data: commands and numbers"
  ))
  const stops = Schema.Array(Schema.Struct({ offset: share, color: str, opacity: opt(share) }))
    .check(Schema.isMinLength(1), Schema.isMaxLength(16))
  return Schema.Union([
    Schema.TaggedStruct("LinearGradient", { angle: turn, stops }),
    Schema.TaggedStruct("RadialGradient", { cx: opt(within(-1, 2)), cy: opt(within(-1, 2)), r: opt(within(0, 2)), stops }),
    Schema.TaggedStruct("Pattern", {
      kind: Schema.Literals(["dots", "grid", "hatch", "cross", "stripes", "custom"]), size: within(1, 256), color: str,
      background: opt(str), strokeWidth: opt(within(0, 64)), angle: opt(turn), opacity: opt(share), path: opt(path)
    })
  ])
})()

/** A shadow, a sticker's outline, a glow, a blur or grain. */
// dprint-ignore: the fields of each def, a few per line
export const EffectDef: Schema.Codec<Scene.EffectDef> = /*#__PURE__*/ (() => {
  const str = Schema.String
  const opt = Schema.optionalKey
  const shadow = {
    dx: within(-256, 256), dy: within(-256, 256), blur: within(0, 128), spread: opt(within(0, 64)), color: str,
    opacity: opt(share)
  }
  return Schema.Union([
    Schema.TaggedStruct("Shadow", shadow),
    Schema.TaggedStruct("Sticker", { width: within(0, 64), color: str, shadow: opt(Schema.Struct(shadow)) }),
    Schema.TaggedStruct("Glow", { blur: within(0, 128), color: str, opacity: opt(share), inner: opt(Schema.Boolean) }),
    Schema.TaggedStruct("Blur", { radius: within(0, 128) }),
    Schema.TaggedStruct("Grain", {
      amount: share, size: opt(within(0.25, 64)), color: opt(str), monochrome: opt(Schema.Boolean),
      seed: opt(within(0, 2_147_483_647).check(Schema.isInt()))
    })
  ])
})()

/** Paints and effects by name. */
export const Defs: Schema.Codec<Scene.Defs> = /*#__PURE__*/ (() =>
  Schema.Struct({
    fills: Schema.optionalKey(Schema.Record(Schema.String, FillDef)),
    effects: Schema.optionalKey(Schema.Record(Schema.String, EffectDef))
  }))()

/** The effects a mark, a group or a look's rule names: one, or several in order. */
export const EffectNames: Schema.Codec<string | ReadonlyArray<string>> =
  /*#__PURE__*/ (() => Schema.Union([Schema.String, Schema.Array(Schema.String)]))()
