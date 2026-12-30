/**
 * The scene's types and their Schemas, each written once: a Schema holds the fields, their ranges and their docs, and
 * the type is taken from it, as `../look/lookTypes.ts` does. `Scene` re-exports the types. Each Schema is one marked call,
 * so a page ships only those it reads; one that only draws imports this file for its types.
 * The guards and matchers, which need no Schema, are in `./guards.ts`.
 */
import * as Part from "@effect-diagram/doc/Part"
import * as Patch from "@effect-diagram/doc/Patch"
import * as Problem from "@effect-diagram/doc/Problem"
import * as TextModule from "@effect-diagram/text/Text"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Predicate from "effect/Predicate"
import * as Schema from "effect/Schema"
import * as SchemaGetter from "effect/SchemaGetter"
import * as Struct from "effect/Struct"

/** A width and a height, in world px. */
export interface Size {
  /** How wide. */
  readonly width: number
  /** How high. */
  readonly height: number
}

/** The decoded type of a Schema, for `export interface X extends Of<typeof _x> {}`. */
export type Of<S extends Schema.Top> = S["Type"]

/**
 * A scene's brand: an own string key every scene carries, so a spread (`{ ...scene }`) keeps it, unlike a brand on a
 * prototype. Its Schema fills it in when decoding and leaves it out when encoding.
 */
export const TypeId = "~effect-diagram/scene/Scene" as const

/** A scene's brand, as a type. */
export type TypeId = typeof TypeId

/** A finite number from `min` to `max`; `Testing.arbitrary` draws only from `lo` to `hi` within it. */
export const within = (min: number, max: number, lo = min, hi = max) =>
  Schema.Finite.check(Schema.makeFilter((n: number) => Number.between(n, { minimum: min, maximum: max }), {
    expected: `from ${min} to ${max}`,
    toJsonSchema: () => ({ minimum: min, maximum: max }),
    arbitraryConstraint: { minimum: lo, maximum: hi, order: Order.Number }
  }))

/**
 * A field that may be missing or `undefined`, as the types allow. Written, `undefined` is a missing key: JSON has no
 * `undefined`, and a `null` in its place would grow every scene and the JSON Schema a model reads.
 */
export const opt = <S extends Schema.Constraint>(schema: S) =>
  Schema.optionalKey(schema).pipe(Schema.decodeTo(Schema.optional(Schema.toType(schema)), {
    decode: SchemaGetter.passthrough(),
    encode: SchemaGetter.transformOptional(Option.filter(Predicate.isNotUndefined))
  }))

// A scene keeps what it was drawn with, non-finite numbers too, for `lint` to report.
/* oxlint-disable effecttsgo/schema-number */
const num = Schema.Number
const str = Schema.String
const list = Schema.Array

// ── Named paints and effects ─────────────────────────────────────────────────
//
// One reading for a look's and a scene's, so what a look defines a scene keeps as it is. Numbers keep the ranges a real
// look keeps: shares 0 to 1, offsets to 256 px, blurs to 128 px.

/** SVG path data: commands and numbers only, so a tile's path is written into an attribute as it is. */
const PATH = /^[MmLlHhVvCcSsQqTtAaZz\d\s,.eE+-]*$/

const share = /*#__PURE__*/ (() => within(0, 1))()
const turn = /*#__PURE__*/ (() => within(-360, 360))()
const pathData = /*#__PURE__*/ (() =>
  str.check(
    Schema.makeFilter((s: string) =>
      s.length <= 4096 && PATH.test(s) ? undefined : "expected SVG path data: commands and numbers"
    )
  ))()

const _stop = /*#__PURE__*/ (() =>
  Schema.Struct({
    /** Where along the gradient, 0 at its start to 1 at its end. */
    offset: share,
    /** A colour token or a CSS colour. */
    color: str,
    /** How much of the colour shows, 0 to 1 (1 unless given). */
    opacity: opt(share)
  }))()

/** One colour of a gradient: where along it (0 to 1), its colour (a token or a CSS colour), and how much shows. */
export interface Stop extends Of<typeof _stop> {}

const stop: Schema.Codec<Stop> = _stop
const stops = /*#__PURE__*/ (() => list(stop).check(Schema.isMinLength(1), Schema.isMaxLength(16)))()

const patternKind = /*#__PURE__*/ (() => Schema.Literals(["dots", "grid", "hatch", "cross", "stripes", "custom"]))()

/** The tiles a pattern repeats: dots, a grid, lines one way (hatch) or both (cross), bands, or a path of its own. */
export type PatternKind = Of<typeof patternKind>

const _fillDef = /*#__PURE__*/ (() =>
  Schema.Union([
    /** A gradient along a line across the box. */
    Schema.TaggedStruct("LinearGradient", {
      /** Degrees clockwise from left to right, across the box as if it were square: 90 runs down, 45 corner to corner. */
      angle: turn,
      /** Its colours, in order along it. */
      stops
    }),
    /** A gradient out from a centre. */
    Schema.TaggedStruct("RadialGradient", {
      /** The centre's x as a share of the box: 0.5 unless given. */
      cx: opt(within(-1, 2)),
      /** The centre's y as a share of the box: 0.5 unless given. */
      cy: opt(within(-1, 2)),
      /** The radius as a share of the box: 0.5 unless given. */
      r: opt(within(0, 2)),
      /** Its colours, in order from the centre out. */
      stops
    }),
    /** A tile repeated over the drawing. */
    Schema.TaggedStruct("Pattern", {
      /** What the tile draws. */
      kind: patternKind,
      /** The tile's side in px. */
      size: within(1, 256),
      /** The colour the tile draws in, a token or a CSS colour. */
      color: str,
      /** The tile's ground; none shows what is under it. */
      background: opt(str),
      /** The width of a grid's, a hatch's or a cross's lines (1 unless given). */
      strokeWidth: opt(within(0, 64)),
      /** Degrees the tiles turn: hatch, cross and stripes lean 45 unless given. */
      angle: opt(turn),
      /** How much of the tile shows, 0 to 1 (1 unless given). */
      opacity: opt(share),
      /** A custom tile's shape: SVG path data in the tile's px, filled with `color`. */
      path: opt(pathData)
    })
  ]))()

/**
 * A paint a fill names instead of a colour: a gradient across the box it fills, or a pattern tiled over the drawing.
 * Its colours are tokens or CSS colours, so a dark palette repaints it as it repaints every colour.
 */
export type FillDef = Of<typeof _fillDef>

const fillDef: Schema.Codec<FillDef> = _fillDef

const cast = /*#__PURE__*/ (() => ({
  /** How far right the shadow falls, in px. */
  dx: within(-256, 256),
  /** How far down the shadow falls, in px. */
  dy: within(-256, 256),
  /** 0 for a crisp shadow. */
  blur: within(0, 128),
  /** How far the shadow grows past what casts it, in px (0 unless given). */
  spread: opt(within(0, 64)),
  /** The shadow's colour, a token or a CSS colour. */
  color: str,
  /** How much of the shadow shows, 0 to 1 (1 unless given). */
  opacity: opt(share)
}))()

const shadow = /*#__PURE__*/ (() => Schema.TaggedStruct("Shadow", cast))()

/** A shadow cast by what is drawn: moved `dx`, `dy`, grown by `spread` and blurred by `blur` (px, the blur's sigma). */
export interface Shadow extends Of<typeof shadow> {}

const sticker = /*#__PURE__*/ (() =>
  Schema.TaggedStruct("Sticker", {
    /** How far the outline reaches past what is drawn, in px. */
    width: within(0, 64),
    /** The outline's colour, a token or a CSS colour. */
    color: str,
    /** A shadow the outline casts. */
    shadow: opt(Schema.Struct(cast))
  }))()

/** A die-cut outline `width` px around whatever is drawn, a picture's own shape or words included. */
export interface Sticker extends Of<typeof sticker> {}

const glow = /*#__PURE__*/ (() =>
  Schema.TaggedStruct("Glow", {
    /** How far the light spreads, in px (the blur's sigma). */
    blur: within(0, 128),
    /** The light's colour, a token or a CSS colour. */
    color: str,
    /** How much of the light shows, 0 to 1 (1 unless given). */
    opacity: opt(share),
    /** Whether the light is inside the edge rather than around it. */
    inner: opt(Schema.Boolean)
  }))()

/** Light around what is drawn, or inside its edge (`inner`). */
export interface Glow extends Of<typeof glow> {}

const blur = /*#__PURE__*/ (() =>
  Schema.TaggedStruct("Blur", {
    /** How far the blur spreads, in px (its sigma). */
    radius: within(0, 128)
  }))()

/** What is drawn, blurred by `radius` px (the blur's sigma). */
export interface Blur extends Of<typeof blur> {}

const grain = /*#__PURE__*/ (() =>
  Schema.TaggedStruct("Grain", {
    /** How strong the grain is, 0 to 1. */
    amount: share,
    /** About how big a speck is, in px (1 unless given). */
    size: opt(within(0.25, 64)),
    /** The specks' colour, a token or a CSS colour. */
    color: opt(str),
    /** Whether film's grain is grey rather than coloured. */
    monochrome: opt(Schema.Boolean),
    /** The grain's seed: the same seed, the same specks. */
    seed: opt(within(0, 2_147_483_647).check(Schema.isInt()))
  }))()

/**
 * Grain over what is drawn, about `size` px (1 unless given) and the same per `seed`: specks of `color` as strong as
 * `amount` (0 to 1), paper's grain; or, with no colour, film's, lightening and darkening what is drawn by `amount`,
 * in grey when `monochrome`.
 */
export interface Grain extends Of<typeof grain> {}

/** What an effect does to what a mark or a group draws. */
export type EffectDef = Shadow | Sticker | Glow | Blur | Grain

const effectDef: Schema.Codec<EffectDef> = /*#__PURE__*/ (() => Schema.Union([shadow, sticker, glow, blur, grain]))()

const _blendMode = /*#__PURE__*/ (() => Schema.Literals(["normal", "multiply", "screen", "overlay", "soft-light"]))()

/** How what is drawn mixes with what is under it. */
export type BlendMode = Of<typeof _blendMode>

export const blendMode: Schema.Codec<BlendMode> = _blendMode

/** The effects a mark, a group or a look's rule names: one, or several in order. */
export const effectNames: Schema.Codec<string | ReadonlyArray<string>> =
  /*#__PURE__*/ (() => Schema.Union([str, list(str)]))()

const _defs = /*#__PURE__*/ (() =>
  Schema.Struct({
    /** Gradients and patterns, by the name a paint's `fill` or `stroke` gives. */
    fills: opt(Schema.Record(str, fillDef)),
    /** Effects, by the name a paint's or a group's `effect` gives. */
    effects: opt(Schema.Record(str, effectDef))
  }))()

/** Paints and effects by name: a look's, and in a scene the ones its marks and groups name. */
export interface Defs extends Of<typeof _defs> {}

export const defs: Schema.Codec<Defs> = _defs

// ── Geometry ─────────────────────────────────────────────────────────────────

const pair = /*#__PURE__*/ (() => Schema.Tuple([num, num]))()

/** A 2D affine map in SVG order: x' = a x + c y + e, y' = b x + d y + f. */
export type Matrix = readonly [a: number, b: number, c: number, d: number, e: number, f: number]

const matrix: Schema.Codec<Matrix> = /*#__PURE__*/ (() => Schema.Tuple([num, num, num, num, num, num]))()

const _point = /*#__PURE__*/ (() =>
  Schema.Struct({
    /** Across, right from the left. */
    x: num,
    /** Down, from the top. */
    y: num
  }))()

/** A point in a drawing's or a page's coordinates. */
export interface Point extends Of<typeof _point> {}

const point: Schema.Codec<Point> = _point

const edges = {
  /** Its left edge. */
  x: num,
  /** Its top edge. */
  y: num,
  /** Its width. */
  width: num,
  /** Its height. */
  height: num
}

const box = /*#__PURE__*/ (() => Schema.Struct(edges))()

/** A box in a drawing's or a page's coordinates. */
export interface Box extends Of<typeof box> {}

const radii = {
  /** Its centre's x. */
  cx: num,
  /** Its centre's y. */
  cy: num,
  /** Its radius across. */
  rx: num,
  /** Its radius down. */
  ry: num
}

const _origin = /*#__PURE__*/ (() =>
  Schema.Union([
    Schema.Literals([
      "center",
      "top-left",
      "top",
      "top-right",
      "left",
      "right",
      "bottom-left",
      "bottom",
      "bottom-right"
    ]),
    pair,
    point
  ]))()

/** The point a pose turns and scales about: a named spot of the box it poses, a share of that box, or a point. */
export type Origin = Of<typeof _origin>

const origin: Schema.Codec<Origin> = _origin

const _pose = /*#__PURE__*/ (() =>
  Schema.Struct({
    /** How far right it moves, in px (0 unless given). */
    x: opt(num),
    /** How far down it moves, in px (0 unless given). */
    y: opt(num),
    /** How much it scales, the same each way or across and down (1 unless given). */
    scale: opt(Schema.Union([num, pair])),
    /** Degrees it turns clockwise (0 unless given). */
    rotate: opt(num),
    /** Degrees it skews across and down (none unless given). */
    skew: opt(pair),
    /** The point it turns, scales and skews about: the centre of its box unless given. */
    origin: opt(origin)
  }))()

/**
 * How a mark or a group is held, about `origin` (the centre of its box unless it names another): scaled, skewed
 * and turned (degrees clockwise, unwrapped, so a spin past a half turn stays a spin), then moved by `x`, `y`.
 */
export interface Pose extends Of<typeof _pose> {}

const pose: Schema.Codec<Pose> = _pose

const _contour = /*#__PURE__*/ (() =>
  Schema.Struct({
    /** The start point, then six numbers per cubic segment: two handles and the segment's end. */
    points: list(num),
    /** Whether the run closes back to its start: a shape's edge rather than a line. */
    closed: Schema.Boolean
  }))()

/**
 * One run of an outline, as flat cubic Bezier segments: `x0 y0` then `c1x c1y c2x c2y x y` per segment. A straight
 * segment is the cubic it is, its handles at the thirds.
 */
export interface Contour extends Of<typeof _contour> {}

const contour: Schema.Codec<Contour> = _contour

const _outline = /*#__PURE__*/ (() =>
  Schema.Struct({
    /** The runs, drawn in order as one path. */
    contours: list(contour),
    /** How the contours' insides combine: by winding ("nonzero") or by parity ("evenodd"). */
    fillRule: Schema.Literals(["nonzero", "evenodd"])
  }))()

/**
 * A mark's outline: one contour for a line or a plain shape, more for a ring, a donut or a glyph with holes. Its
 * inside is where `fillRule` puts it: "nonzero" (SVG's default) by winding, "evenodd" by how many edges a ray from the
 * point crosses.
 */
export interface Outline extends Of<typeof _outline> {}

const outline: Schema.Codec<Outline> = _outline

const _clipShape = /*#__PURE__*/ (() =>
  Schema.Union([
    /** Cut to a box. */
    Schema.TaggedStruct("Rect", {
      ...edges,
      /** Its corners' radius (square unless given). */
      radius: opt(num)
    }),
    /** Cut to an ellipse. */
    Schema.TaggedStruct("Ellipse", radii),
    /** Cut to an outline, every contour closed. */
    Schema.TaggedStruct("Outline", {
      /** The outline cut to, by its fill rule. */
      outline: outline
    })
  ]))()

/** A shape a mark or a group is cut to, in its own coordinates (those of its geometry, inside its transform). */
export type ClipShape = Of<typeof _clipShape>

const clipShape: Schema.Codec<ClipShape> = _clipShape

// ── Marks and groups ─────────────────────────────────────────────────────────

const _group = /*#__PURE__*/ (() =>
  Schema.Struct({
    /** Unique among the scene's groups: what a mark's `group` and a group's `parent` name. */
    id: str,
    /** The group this one sits in; a root group when none. */
    parent: opt(str),
    /** Where a root group sits: in the camera's world (the default) or still on the screen ("viewport"). */
    space: opt(Schema.Literals(["world", "viewport"])),
    /** How much of the camera's move a root group takes: 1 unless given, less for farther, more for nearer. */
    parallax: opt(num),
    /** How the group is held about the box of what it holds (after `transform`). */
    pose: opt(pose),
    /** Applied before the pose, which turns about the box of what the group holds with this applied. */
    transform: opt(matrix),
    /** How much of the group shows, 0 to 1 (1 unless given), composited once for all it draws. */
    opacity: opt(num),
    /** The shape the group's marks are cut to, in the group's own coordinates. */
    clip: opt(clipShape),
    /** Effects by name in the scene's `defs.effects`, on all the group draws at once: one shadow for a polaroid. */
    effect: opt(effectNames),
    /** How all the group draws mixes with what is under it. */
    blend: opt(blendMode)
  }))()

/**
 * Marks that move together: each names its group, a group may name its parent, and a writer draws each run of a
 * group's marks in one element, its opacity composited once. A root group sits in the camera's world (by
 * `parallax`, 1 unless given: less moves less) or, with `space: "viewport"`, stays where it is on the screen.
 */
export interface Group extends Of<typeof _group> {}

const group: Schema.Codec<Group> = _group

const _paint = /*#__PURE__*/ (() =>
  Schema.Struct({
    /** A colour, or the name of a gradient or pattern in the scene's `defs.fills`. */
    fill: opt(str),
    /** A colour for the line or the edge, or the name of a gradient in the scene's `defs.fills`. */
    stroke: opt(str),
    /** The line's width in px (1 unless given). */
    strokeWidth: opt(num),
    /**
     * Whether the line's width grows and shrinks with the maps the mark is drawn through ("scale", the default) or
     * stays `strokeWidth` screen px however it is zoomed ("fixed": `vector-effect` in SVG).
     */
    strokeScaling: opt(Schema.Literals(["scale", "fixed"])),
    /** Dash and gap lengths in px, repeated along the line. */
    dash: opt(list(num)),
    /** How far into its dash the stroke starts, in px: a marching line moves it. */
    dashOffset: opt(num),
    /** How a stroke's open ends are drawn. */
    cap: opt(Schema.Literals(["butt", "round", "square"])),
    /** How much of the mark shows, 0 to 1 (1 unless given). */
    opacity: opt(num),
    /** The marker at a line's end: an arrowhead's name in the look's markers. */
    head: opt(str),
    /** The marker at a line's start. */
    tail: opt(str),
    /** Effects by name in the scene's `defs.effects`, applied in order: shadows, a sticker's outline, glow, blur, grain. */
    effect: opt(effectNames),
    /** How the mark mixes with what is drawn under it. */
    blend: opt(blendMode)
  }))()

/** Paint. Colours are token names resolved through the scene's palette, or CSS colours. */
export interface Paint extends Of<typeof _paint> {}

const paint: Schema.Codec<Paint> = _paint

const role = /*#__PURE__*/ (() => Schema.Literals(Part.MARK_ROLES))()

/** What a mark is for, shared across types so looks, motion and drag treat marks alike. */
export type Role = Of<typeof role>

const _made = /*#__PURE__*/ (() =>
  Schema.Struct({
    /** What the surface is made of: an app's own word (`kraft`), a colour's name, or `none` for what no finish draws. */
    of: opt(str),
    /** How it stands to the light; neither, unless given. */
    light: opt(Schema.Literals(["lit", "shade"])),
    /** A number the surface tells, 0 to 1. */
    tone: opt(num),
    /** In a mark's `on`: the library found it by where the words lie, and finds it again each time a look is put on. */
    found: opt(Schema.Boolean)
  }))()

/**
 * What a surface is, apart from how it is painted: what it is made of, how it is lit, and the number it tells. A look's
 * finish says what that looks like (`Finish`); a mark that says nothing is made of its colour's name.
 */
export interface Made extends Of<typeof _made> {}

const base = /*#__PURE__*/ (() => ({
  /** Unique in its scene: writers make it the element's id, and motion pairs marks by it. */
  id: str,
  /** What the mark is for, so looks, motion and drag treat marks alike across types. */
  role: role,
  /** The model part this mark draws (`nodes/review`), for hit-testing, drag, edits and morph matching. */
  part: opt(str),
  /** The other parts this mark shows (an activation bar shows its activate and deactivate steps). */
  parts: opt(list(str)),
  /** The data row this mark draws (charts), for matching marks across types. */
  row: opt(num),
  /** A stable key a type gives for cross-type morphs (a bar and a slice of the same row). */
  key: opt(str),
  /** A class name a writer adds to the element, for a page's own CSS. */
  class: opt(str),
  /** How the mark is painted. */
  paint: opt(paint),
  /** What the surface is made of, for a look's finish to paint; its colour's name says so unless given. */
  made: opt(_made),
  /** What words stand on, as `made` says it: found as a look is put on (`Scene.repaint`) unless given. */
  on: opt(Schema.Union([str, _made])),
  /** How much of the mark is drawn so far, 0 to 1, while a reveal draws it: a finish draws its lines so far. */
  drawn: opt(num),
  /** How much of what is not its line shows while it is drawn, 0 to 1: as `drawn` unless given. */
  shown: opt(num),
  /** A named layer; writers group each run of a layer so a page can move or hide it as one. `group` supersedes it. */
  layer: opt(str),
  /** The group the mark moves with (see `Group`). */
  group: opt(str),
  /** How the mark is held about its box (after `transform`), as a scene's writers and queries place it. */
  pose: opt(pose),
  /** What the mark says to a screen reader, when its own text does not. */
  label: opt(str),
  /** An address the mark opens; `Svg.write` wraps the mark in `<a href>` (see `Svg`). */
  link: opt(str),
  /** Applied after layout (`deform`), never by it: writers emit it as `transform`, and hit-testing inverts it. */
  transform: opt(matrix),
  /** The shape the mark is cut to, in the coordinates of its geometry: nothing outside it draws or takes a press. */
  clip: opt(clipShape)
}))()

const markBase = /*#__PURE__*/ (() => Schema.Struct(base))()

/** What every mark carries, whatever it draws: its id and role, the part it draws, its paint and how it is placed. */
export interface MarkBase extends Of<typeof markBase> {}

const rect = /*#__PURE__*/ (() =>
  Schema.TaggedStruct("Rect", {
    ...base,
    ...edges,
    /** Its corners' radius (square unless given). */
    radius: opt(num)
  }))()

/** A box, its corners maybe round: a node, a bar, a panel. */
export interface Rect extends Of<typeof rect> {}

const ellipse = /*#__PURE__*/ (() => Schema.TaggedStruct("Ellipse", { ...base, ...radii }))()

/** An ellipse: a dot, a circle, an oval node. */
export interface Ellipse extends Of<typeof ellipse> {}

const path = /*#__PURE__*/ (() =>
  Schema.TaggedStruct("Path", {
    ...base,
    /** What it draws: one contour or more, and how their insides combine. */
    outline: outline
  }))()

/** Lines, arrows, wedges and shapes. */
export interface Path extends Of<typeof path> {}

/** `Text.Font`, whose fields may be `undefined` too, as the type `Text.Font` allows. */
const _font = /*#__PURE__*/ (() =>
  TextModule.Font.mapFields((f) => ({
    ...f,
    weight: opt(f.weight.schema),
    style: opt(f.style.schema),
    lineHeight: opt(f.lineHeight.schema),
    src: opt(f.src.schema),
    fallback: opt(f.fallback.schema)
  })))()
const font: Schema.Codec<TextModule.Font> = _font

const piece: Schema.Codec<TextModule.Piece> = /*#__PURE__*/ (() =>
  Schema.Struct({
    text: str,
    width: num,
    font: opt(_font.mapFields((f) => ({
      ...f,
      family: Schema.optionalKey(f.family),
      size: Schema.optionalKey(f.size)
    }))),
    fill: opt(str),
    pad: opt(pair),
    span: num
  }))()

const text = /*#__PURE__*/ (() =>
  Schema.TaggedStruct("Text", {
    ...base,
    /** Where the lines are anchored across: their start, middle or end by `anchor`. */
    x: num,
    /** The first line's baseline. */
    y: num,
    /** The lines, each as drawn. */
    lines: list(str),
    /** Each line's measured width in px, in the order of `lines`. */
    widths: list(num),
    /** Each line's stretches, for words that are not all set one way (`Text.Span`). */
    pieces: opt(list(list(piece))),
    /** The font the lines were measured in and are drawn in. */
    font,
    /** Which part of each line sits at `x`. */
    anchor: Schema.Literals(["start", "middle", "end"])
  }).check(
    Schema.makeFilter((t) => (t.lines.length === t.widths.length ? undefined : "lines and widths must match"))
  ))()

/** Text, already broken into lines by the measured layout; `widths` become `textLength`. */
export interface Text extends Of<typeof text> {}

const icon = /*#__PURE__*/ (() =>
  Schema.TaggedStruct("Icon", {
    ...base,
    /** Its box's left edge. */
    x: num,
    /** Its box's top edge. */
    y: num,
    /** Its box's side, in px. */
    size: num,
    /** Which icon it draws. */
    name: str
  }))()

/** A glyph from the look's icons, in a square box. */
export interface Icon extends Of<typeof icon> {}

const imageFit = /*#__PURE__*/ (() => Schema.Literals(["cover", "contain", "fill"]))()

/** How a picture fills its box: all of the box, cropped (`cover`); all of the picture, inside it (`contain`); stretched. */
export type ImageFit = Of<typeof imageFit>

const image = /*#__PURE__*/ (() =>
  Schema.TaggedStruct("Image", {
    ...base,
    ...edges,
    /** Where the picture is: an address, an `asset:` id, or base64 data (see `safeImageHref`). */
    href: str,
    /** How the picture fills the box: `cover` unless given. */
    fit: opt(imageFit),
    /**
     * Where a cropped or letterboxed picture sits, as shares of its width and height: its point at these shares meets
     * the box's at the same shares, so that point stays in view. The middle, [0.5, 0.5], unless given.
     */
    focus: opt(pair),
    /** Round corners: the picture is cut to them. */
    radius: opt(num),
    /** What the picture shows, for readers who cannot see it. */
    alt: opt(str),
    /** The picture's own size in pixels, when known: the crop and the focus are then exact, not to the nearest third. */
    natural: opt(Schema.Struct({ width: num, height: num }))
  }))()

/**
 * A picture in a box. `href` is an http(s) address, a relative path, an `asset:<id>` an `Assets` service resolves,
 * or base64 PNG, JPEG, WebP, GIF or AVIF data; one `safeImageHref` refuses, or one a writer cannot load, draws as a
 * dashed placeholder, and `lint` reports the refused ones (`missing-image`).
 */
export interface Image extends Of<typeof image> {}

/** Anything a scene draws: a box, an ellipse, a path, words, an icon or a picture. */
export type Mark = Rect | Ellipse | Path | Text | Icon | Image

const mark: Schema.Codec<Mark> = /*#__PURE__*/ (() => Schema.Union([rect, ellipse, path, text, icon, image]))()

// ── The scene ────────────────────────────────────────────────────────────────

const _fit = /*#__PURE__*/ (() =>
  Schema.Struct({
    /** The form drawn ("wide", "tall", "rail"); "as-is" for types with one form. */
    form: str,
    /** Every form tried, in order, with the width it needed. */
    tried: list(Schema.Struct({ form: str, needed: num, smallestText: num })),
    /** The width given, if any, and the width this drawing needs. */
    given: Schema.UndefinedOr(num).pipe(Schema.withDecodingDefaultKey(Effect.undefined)),
    /** The width this drawing needs at its natural size. */
    needed: num,
    /** The scale applied to fit: 1 at natural size; never so small that text falls under the look's `minText`. */
    scale: num,
    /** The smallest text drawn, in CSS px at the given width. Never below the look's `minText`. */
    smallestText: num,
    /** What fitting decided, as a patch from the author's model and settings to what was drawn. */
    changes: Patch.Patch,
    /** form-changed, wrapped, too-narrow, text-floor, scrolls, omitted, overflow, moved-label, thinned-ticks. */
    problems: list(Problem.Problem)
  }))()

/** How a drawing fit the width it was given. */
export interface Fit extends Of<typeof _fit> {}

const fit: Schema.Codec<Fit, unknown> = _fit

const _swatch = /*#__PURE__*/ (() =>
  Schema.Struct({
    /** Its CSS colour in the light palette. */
    light: str,
    /** Its CSS colour in the dark palette; the light one unless given. */
    dark: opt(str)
  }))()

/** A colour token's value in each palette. */
export interface Swatch extends Of<typeof _swatch> {}

const swatch: Schema.Codec<Swatch> = _swatch

// A finish is in a look, which is stored and sent as JSON: its numbers are finite, where a scene's own may be anything.
const finite = Schema.Finite
const coatOutline: Schema.Codec<Outline> = /*#__PURE__*/ (() =>
  Schema.Struct({
    contours: list(Schema.Struct({ points: list(finite), closed: Schema.Boolean })),
    fillRule: Schema.Literals(["nonzero", "evenodd"])
  }))()

const _coat = /*#__PURE__*/ (() =>
  Schema.Struct({
    /** What its mark is called after the surface's own (`edge`: `cab#edge`); its place, where it has none. */
    name: opt(str),
    /** Its colour: a name of the finish's colours or defs, one of the look's, or a CSS colour. */
    fill: opt(str),
    /** The colour of its line. */
    stroke: opt(str),
    /** Its line's width, in px (1 unless given). */
    strokeWidth: opt(finite),
    /** Its line's dashes and gaps, in px. */
    dash: opt(list(finite)),
    /** How its line's open ends are drawn. */
    cap: opt(Schema.Literals(["butt", "round", "square"])),
    /** How much of it shows, 0 to 1 (1 unless given). */
    opacity: opt(finite),
    /** How it mixes with what is under it. */
    blend: opt(blendMode),
    /** Effects by name, of the finish's defs or the look's. */
    effect: opt(effectNames),
    /** How far it lands from the surface, in px across and down: a second ink out of register. */
    shift: opt(Schema.Tuple([finite, finite])),
    /** Laid along the surface's edge as a line, which a reveal that draws draws from its start. */
    open: opt(Schema.Boolean),
    /** What a sheet's or a frame's coat covers, in the drawing's px: all of the drawing unless given. */
    outline: opt(coatOutline)
  }))()

/** One coat of a surface: a mark of the surface's own outline, painted so. */
export interface Coat extends Of<typeof _coat> {}

const coats = /*#__PURE__*/ (() => Schema.Union([str, list(_coat)]))()

/** What is laid on a surface, the first at the bottom; a string is one flat coat of that colour. */
export type Coats = string | ReadonlyArray<Coat>

const surface = /*#__PURE__*/ (() =>
  Schema.Union([
    coats,
    Schema.Struct({
      /** Where the light falls on it; as `plain` unless given. */
      lit: opt(coats),
      /** What it is. */
      plain: coats,
      /** Away from the light; as `plain` unless given. */
      shade: opt(coats)
    })
  ]))()

/** What a surface becomes: its coats, the same in any light or one set each. */
export type Surface = Coats | {
  readonly lit?: Coats | undefined
  readonly plain: Coats
  readonly shade?: Coats | undefined
}

const colours = /*#__PURE__*/ (() => Schema.Union([str, list(str)]))()

/** How a finish draws the lines of one thing: their colour, and a dash and a width where these are not as other lines'. */
const _stroke =
  /*#__PURE__*/ (() => Schema.Struct({ stroke: str, dash: opt(list(finite)), strokeWidth: opt(finite) }))()

const _finish = /*#__PURE__*/ (() =>
  Schema.Struct({
    /** Colours by name, light and dark: what its paints name, so that a dark drawing takes the dark ones. */
    colors: opt(Schema.Record(str, swatch)),
    /** Gradients, patterns and effects by name, for its paints. */
    defs: opt(defs),
    /** How big its lines, dots and hatching are drawn: 1 unless given. */
    scale: opt(finite),
    /**
     * What each surface becomes, by what it is made of: an app's words, or the look's colour names (`accent`,
     * `subtle`). `surface` is every surface that has no row of its own.
     */
    surfaces: Schema.Record(str, surface),
    /** What the look's categories become (`categorical.0` the first), going round. */
    series: opt(list(surface)),
    /** From 0 to 1 in even steps: a number a surface tells, or how far a colour with no row is from canvas to text. */
    tones: opt(list(surface)),
    /** Lines, arrowheads and small solid marks. */
    line: Schema.Struct({
      /** Their colour. */
      stroke: str,
      /** How wide a fine, a plain and a bold one is drawn, in px; as drawn unless given. */
      widths: opt(Schema.Tuple([finite, finite, finite])),
      /** How their open ends are drawn. */
      cap: opt(Schema.Literals(["butt", "round", "square"])),
      /** As they are where they are made of something, or of a colour of the look's (`accent`, `grid`): borders, too. */
      of: opt(Schema.Record(str, Schema.Union([str, _stroke]))),
      /** The look's categories as lines (`categorical.0` the first), going round: a line chart's, or a border's. */
      series: opt(list(_stroke))
    }),
    /** Words: the first colour that reads on what is behind them, else a plate under them. As lines are unless given. */
    words: opt(Schema.Struct({
      /** Their colours, the first to try first. */
      fill: colours,
      /** The same for quiet words (the look's `text2`); as `fill` unless given. */
      soft: opt(colours),
      /** What is laid under words that would be lost: on dots, on hatching, or where no colour reads. */
      plate: opt(str),
      /** Said outright, by what they stand on. */
      on: opt(Schema.Record(str, Schema.Struct({ fill: str, soft: opt(str), plate: opt(str) })))
    })),
    /** Under the whole drawing, still while the camera moves. */
    sheet: opt(coats),
    /** Over the whole drawing, still while the camera moves. */
    frame: opt(coats)
  }).annotate({ identifier: "Finish" }))()

/**
 * How a finished drawing is painted, after everything else: what each surface becomes by what it is made of, and lines,
 * words, the sheet and the frame. Plain data, held by a look (`Look.finish`) and carried by the scenes in it; what
 * writes a scene lays it on (`Scene.finished`).
 */
export interface Finish extends Of<typeof _finish> {}

/** The Schema of a finish, for a look's. */
export const FinishSchema: Schema.Codec<Finish> = _finish

/** The Schema of part of a finish, for an override's. */
export const FinishOverrideSchema: Schema.Codec<Partial<Finish>> =
  /*#__PURE__*/ (() => _finish.mapFields(Struct.map(Schema.optionalKey)).annotate({ identifier: "FinishOverride" }))()

const _scene = /*#__PURE__*/ (() =>
  Schema.Struct({
    /** The brand `isScene` checks: every scene has it, whatever made it. */
    [TypeId]: Schema.tagDefaultOmit(TypeId),
    /** The type that drew it ("flowchart", "pie"), or what made it ("page"). */
    type: str,
    /** Its width in px. */
    width: num,
    /** Its height in px. */
    height: num,
    /** What it draws, in drawing order: later marks over earlier ones. */
    marks: list(mark),
    /** Its title, for screen readers and the page. */
    title: str,
    /** Prose for screen readers and agents. */
    description: str,
    /** True while a sliced layout is still running. */
    provisional: Schema.Boolean,
    /** How the drawing fit the width it was given. */
    fit: fit,
    /** The name of the look it was drawn in. */
    look: str,
    /** Every colour token the marks use: the look's, and the type's tints of authors' colours (`Look.tint`). */
    palette: Schema.Record(str, swatch),
    /** The name of the layout engine that placed it. */
    engine: str,
    /** Layout rules the engine did not honour or could not meet, and clashes: never dropped silently. */
    layout: list(Problem.Problem),
    /** Named points for notes, cameras and characters: "center", "nodes/review", "slices/2:outer". */
    points: Schema.Record(str, point),
    /** The groups marks name (see `Group`). */
    groups: opt(list(group)),
    /** Where the camera looks: the map from the drawing (the world) to the screen, for every group in the world. */
    camera: opt(matrix),
    /** The gradients, patterns and effects the marks and groups name, as the look defines them. */
    defs: opt(defs),
    /** How the look finishes it: laid on by what writes the scene, so its marks stay as they were drawn. */
    finish: opt(_finish)
  }).annotate({ identifier: "Scene" }))()

/** A drawn diagram. */
export interface Scene extends Of<typeof _scene> {}

/** The scene's Schema (`Scene.Schema`). Numbers may be non-finite (`lint` reports them); `given` may be absent. */
export const SceneSchema: Schema.Codec<Scene, unknown> = _scene

/* oxlint-enable effecttsgo/schema-number */

// ── Shapes no Schema reads ───────────────────────────────────────────────────

/**
 * Where a drawing sits in another space: its origin at `x`, `y`, scaled, then turned `rotate` degrees clockwise about
 * that origin. A drawing inside a drawing composes placements; a view's pan and zoom is one more.
 */
export interface Placement {
  /** Where the drawing's origin lands, across. */
  readonly x: number
  /** Where the drawing's origin lands, down. */
  readonly y: number
  /** How much bigger it is drawn there (1 as it is). */
  readonly scale: number
  /** Its clockwise turn about its origin, in degrees. */
  readonly rotate: number
}

/**
 * A part of a page the library does not draw: a heading, a code block, a button. The edge reads it (the docs app, from
 * the DOM) and passes it in as data; this shape is the contract.
 */
export interface PageBox {
  /** Its id: the part the scene made of it names it. */
  readonly id: string
  /** Where it is on the screen. */
  readonly viewport: Box
  /** Where it is in the page, scrolled or not. */
  readonly document: Box
  /** Its meaning, when known: an ARIA role, an accessible name, its text. */
  readonly role?: string | undefined
  /** Its accessible name, when known. */
  readonly name?: string | undefined
  /** Its text, when known. */
  readonly text?: string | undefined
}

/**
 * Squash and stretch: `scale` along the axis at `angle` degrees through `origin`, the cross axis by `1 / scale` when
 * `keep` is 1 (the area holds) and not at all when it is 0, then a `skew` in degrees.
 */
export interface Deform {
  /** The point the axis runs through, which stays put. */
  readonly origin: Point
  /** The axis' angle in degrees. */
  readonly angle: number
  /** How much the marks stretch along the axis (under 1 squashes). */
  readonly scale: number
  /** How much of the area holds, 0 to 1: the cross axis goes by `1 / scale` to the power `keep`. */
  readonly keep: number
  /** A skew after, in degrees (none unless given). */
  readonly skew?: number | undefined
}
