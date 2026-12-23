/**
 * The scene's Schemas. The named paints and effects (`Defs`): one reading for a look's and a scene's, so what a look
 * defines a scene keeps as it is. Numbers keep the ranges a real look keeps: shares 0 to 1, offsets to 256 px, blurs to
 * 128 px. Each Schema is one marked call, so a page that reads only some of them ships only those. Then the scene's
 * own (`codec`, which `Scene.Schema` is), built on first use.
 */
import * as Part from "@effect-diagram/doc/Part"
import * as Patch from "@effect-diagram/doc/Patch"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Text from "@effect-diagram/text/Text"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Predicate from "effect/Predicate"
import * as Schema from "effect/Schema"
import * as SchemaGetter from "effect/SchemaGetter"
import type * as Scene from "./sceneTypes.ts"
import { TypeId } from "./sceneTypes.ts"

/** SVG path data: commands and numbers only, so a tile's path is written into an attribute as it is. */
const PATH = /^[MmLlHhVvCcSsQqTtAaZz\d\s,.eE+-]*$/

/** A finite number from `min` to `max`. */
const within = (min: number, max: number) =>
  Schema.Finite.check(Schema.makeFilter((n: number) => Number.between(n, { minimum: min, maximum: max }), {
    expected: `from ${min} to ${max}`,
    toJsonSchema: () => ({ minimum: min, maximum: max }),
    arbitraryConstraint: { minimum: min, maximum: max, order: Order.Number }
  }))

/**
 * A field that may be missing or `undefined`, as the types allow. Written, `undefined` is a missing key: JSON has no
 * `undefined`, and a `null` in its place would grow every scene and the JSON Schema a model reads.
 */
const opt = <S extends Schema.Constraint>(schema: S) =>
  Schema.optionalKey(schema).pipe(Schema.decodeTo(Schema.optional(Schema.toType(schema)), {
    decode: SchemaGetter.passthrough(),
    encode: SchemaGetter.transformOptional(Option.filter(Predicate.isNotUndefined))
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
    fills: opt(Schema.Record(Schema.String, FillDef)),
    effects: opt(Schema.Record(Schema.String, EffectDef))
  }))()

/** The effects a mark, a group or a look's rule names: one, or several in order. */
export const EffectNames: Schema.Codec<string | ReadonlyArray<string>> =
  /*#__PURE__*/ (() => Schema.Union([Schema.String, Schema.Array(Schema.String)]))()

/** The scene Schema, built on first use. Numbers may be non-finite (`lint` reports them); `given` may be absent. */
// dprint-ignore: the fields of each mark, a few per line
export const codec = (): Schema.Codec<Scene.Scene, unknown> => {
  // A scene keeps what it was drawn with, non-finite numbers too, for `lint` to report.
  /* oxlint-disable effecttsgo/schema-number */
  const num = Schema.Number
  const str = Schema.String
  const list = Schema.Array
  const matrix = Schema.Tuple([num, num, num, num, num, num])
  const origin = Schema.Union([
    Schema.Literals(["center", "top-left", "top", "top-right", "left", "right", "bottom-left", "bottom", "bottom-right"]),
    Schema.Tuple([num, num]), Schema.Struct({ x: num, y: num })
  ])
  const pose = Schema.Struct({
    x: opt(num), y: opt(num), scale: opt(Schema.Union([num, Schema.Tuple([num, num])])), rotate: opt(num),
    skew: opt(Schema.Tuple([num, num])), origin: opt(origin)
  })
  const outline = Schema.Struct({
    contours: list(Schema.Struct({ points: list(num), closed: Schema.Boolean })), fillRule: Schema.Literals(["nonzero", "evenodd"])
  })
  const clip = Schema.Union([
    Schema.TaggedStruct("Rect", { x: num, y: num, width: num, height: num, radius: opt(num) }),
    Schema.TaggedStruct("Ellipse", { cx: num, cy: num, rx: num, ry: num }),
    Schema.TaggedStruct("Outline", { outline })
  ])
  const group = Schema.Struct({
    id: str, parent: opt(str), space: opt(Schema.Literals(["world", "viewport"])), parallax: opt(num), pose: opt(pose),
    transform: opt(matrix), opacity: opt(num), clip: opt(clip), effect: opt(EffectNames), blend: opt(BlendMode)
  })
  const base = {
    id: str,
    role: Schema.Literals(Part.MARK_ROLES),
    part: opt(str), parts: opt(list(str)), row: opt(num), key: opt(str), class: opt(str),
    paint: opt(Schema.Struct({
      fill: opt(str), stroke: opt(str), strokeWidth: opt(num), strokeScaling: opt(Schema.Literals(["scale", "fixed"])),
      dash: opt(list(num)), dashOffset: opt(num),
      cap: opt(Schema.Literals(["butt", "round", "square"])), opacity: opt(num), head: opt(str), tail: opt(str),
      effect: opt(EffectNames), blend: opt(BlendMode)
    })),
    layer: opt(str), group: opt(str), pose: opt(pose), label: opt(str), link: opt(str), transform: opt(matrix),
    clip: opt(clip)
  }
  const mark = Schema.Union([
    Schema.TaggedStruct("Rect", { ...base, x: num, y: num, width: num, height: num, radius: opt(num) }),
    Schema.TaggedStruct("Ellipse", { ...base, cx: num, cy: num, rx: num, ry: num }),
    Schema.TaggedStruct("Path", { ...base, outline }),
    Schema.TaggedStruct("Text", {
      ...base, x: num, y: num, lines: list(str), widths: list(num), font: Text.Font,
      anchor: Schema.Literals(["start", "middle", "end"])
    }).check(Schema.makeFilter((t) => (t.lines.length === t.widths.length ? undefined : "lines and widths must match"))),
    Schema.TaggedStruct("Icon", { ...base, x: num, y: num, size: num, name: str }),
    Schema.TaggedStruct("Image", {
      ...base, x: num, y: num, width: num, height: num, href: str, fit: opt(Schema.Literals(["cover", "contain", "fill"])),
      focus: opt(Schema.Tuple([num, num])), radius: opt(num), alt: opt(str),
      natural: opt(Schema.Struct({ width: num, height: num }))
    })
  ])
  const fit = Schema.Struct({
    form: str, tried: list(Schema.Struct({ form: str, needed: num, smallestText: num })),
    given: Schema.UndefinedOr(num).pipe(Schema.withDecodingDefaultKey(Effect.undefined)),
    needed: num, scale: num, smallestText: num,
    changes: Patch.Patch, problems: list(Problem.Problem)
  })
  return Schema.Struct({
    [TypeId]: Schema.tagDefaultOmit(TypeId), type: str, width: num, height: num, marks: list(mark), title: str, description: str, provisional: Schema.Boolean, fit,
    look: str, palette: Schema.Record(str, Schema.Struct({ light: str, dark: opt(str) })), engine: str,
    layout: list(Problem.Problem), points: Schema.Record(str, Schema.Struct({ x: num, y: num })),
    groups: opt(list(group)), camera: opt(matrix), defs: opt(Defs)
  }).annotate({ identifier: "Scene" })
  /* oxlint-enable effecttsgo/schema-number */
}
