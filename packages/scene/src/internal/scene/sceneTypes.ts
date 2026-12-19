/** The scene types `Scene` shares with its plain code (`./scene.ts`) and with `Look`; `Scene` re-exports them. */
import type * as Part from "@effect-diagram/doc/Part"
import type * as Patch from "@effect-diagram/doc/Patch"
import type * as Problem from "@effect-diagram/doc/Problem"
import type * as TextModule from "@effect-diagram/text/Text"
import * as Data from "effect/Data"
import * as Predicate from "effect/Predicate"

/**
 * A scene's brand: an own string key every scene carries, so a spread (`{ ...scene }`) keeps it, unlike a brand on a
 * prototype. Its Schema fills it in when decoding and leaves it out when encoding.
 */
export const TypeId = "~effect-diagram/scene/Scene" as const

/** A scene's brand, as a type. */
export type TypeId = typeof TypeId

/** What a mark is for, shared across types so looks, motion and drag treat marks alike. */
export type Role = (typeof Part.MARK_ROLES)[number]

/** Paint. Colours are token names resolved through the scene's palette, or CSS colours. */
export interface Paint {
  /** A colour, or the name of a gradient or pattern in the scene's `defs.fills`. */
  readonly fill?: string | undefined
  /** A colour for the line or the edge, or the name of a gradient in the scene's `defs.fills`. */
  readonly stroke?: string | undefined
  /** The line's width in px (1 unless given). */
  readonly strokeWidth?: number | undefined
  /**
   * Whether the line's width grows and shrinks with the maps the mark is drawn through ("scale", the default) or
   * stays `strokeWidth` screen px however it is zoomed ("fixed": `vector-effect` in SVG).
   */
  readonly strokeScaling?: "scale" | "fixed" | undefined
  /** Dash and gap lengths in px, repeated along the line. */
  readonly dash?: ReadonlyArray<number> | undefined
  /** How far into its dash the stroke starts, in px: a marching line moves it. */
  readonly dashOffset?: number | undefined
  /** How a stroke's open ends are drawn. */
  readonly cap?: "butt" | "round" | "square" | undefined
  /** How much of the mark shows, 0 to 1 (1 unless given). */
  readonly opacity?: number | undefined
  /** The marker at a line's end: an arrowhead's name in the look's markers. */
  readonly head?: string | undefined
  /** The marker at a line's start. */
  readonly tail?: string | undefined
  /** Effects by name in the scene's `defs.effects`, applied in order: shadows, a sticker's outline, glow, blur, grain. */
  readonly effect?: string | ReadonlyArray<string> | undefined
  /** How the mark mixes with what is drawn under it. */
  readonly blend?: BlendMode | undefined
}

/** One colour of a gradient: where along it (0 to 1), its colour (a token or a CSS colour), and how much shows. */
export interface Stop {
  /** Where along the gradient, 0 at its start to 1 at its end. */
  readonly offset: number
  /** A colour token or a CSS colour. */
  readonly color: string
  /** How much of the colour shows, 0 to 1 (1 unless given). */
  readonly opacity?: number | undefined
}

/** The tiles a pattern repeats: dots, a grid, lines one way (hatch) or both (cross), bands, or a path of its own. */
export type PatternKind = "dots" | "grid" | "hatch" | "cross" | "stripes" | "custom"

/**
 * A paint a fill names instead of a colour: a gradient across the box it fills, or a pattern tiled over the drawing.
 * Its colours are tokens or CSS colours, so a dark palette repaints it as it repaints every colour.
 */
export type FillDef =
  | {
    /** A gradient along a line across the box. */
    readonly _tag: "LinearGradient"
    /** Degrees clockwise from left to right, across the box as if it were square: 90 runs down, 45 corner to corner. */
    readonly angle: number
    /** Its colours, in order along it. */
    readonly stops: ReadonlyArray<Stop>
  }
  | {
    /** A gradient out from a centre. */
    readonly _tag: "RadialGradient"
    /** The centre's x as a share of the box: 0.5 unless given. */
    readonly cx?: number | undefined
    /** The centre's y as a share of the box: 0.5 unless given. */
    readonly cy?: number | undefined
    /** The radius as a share of the box: 0.5 unless given. */
    readonly r?: number | undefined
    /** Its colours, in order from the centre out. */
    readonly stops: ReadonlyArray<Stop>
  }
  | {
    /** A tile repeated over the drawing. */
    readonly _tag: "Pattern"
    /** What the tile draws. */
    readonly kind: PatternKind
    /** The tile's side in px. */
    readonly size: number
    /** The colour the tile draws in, a token or a CSS colour. */
    readonly color: string
    /** The tile's ground; none shows what is under it. */
    readonly background?: string | undefined
    /** The width of a grid's, a hatch's or a cross's lines (1 unless given). */
    readonly strokeWidth?: number | undefined
    /** Degrees the tiles turn: hatch, cross and stripes lean 45 unless given. */
    readonly angle?: number | undefined
    /** How much of the tile shows, 0 to 1 (1 unless given). */
    readonly opacity?: number | undefined
    /** A custom tile's shape: SVG path data in the tile's px, filled with `color`. */
    readonly path?: string | undefined
  }

/** A shadow cast by what is drawn: moved `dx`, `dy`, grown by `spread` and blurred by `blur` (px, the blur's sigma). */
export interface Shadow {
  /** A shadow. */
  readonly _tag: "Shadow"
  /** How far right the shadow falls, in px. */
  readonly dx: number
  /** How far down the shadow falls, in px. */
  readonly dy: number
  /** 0 for a crisp shadow. */
  readonly blur: number
  /** How far the shadow grows past what casts it, in px (0 unless given). */
  readonly spread?: number | undefined
  /** The shadow's colour, a token or a CSS colour. */
  readonly color: string
  /** How much of the shadow shows, 0 to 1 (1 unless given). */
  readonly opacity?: number | undefined
}

/** A die-cut outline `width` px around whatever is drawn, a picture's own shape or words included. */
export interface Sticker {
  /** A sticker's outline. */
  readonly _tag: "Sticker"
  /** How far the outline reaches past what is drawn, in px. */
  readonly width: number
  /** The outline's colour, a token or a CSS colour. */
  readonly color: string
  /** A shadow the outline casts. */
  readonly shadow?: Omit<Shadow, "_tag"> | undefined
}

/** Light around what is drawn, or inside its edge (`inner`). */
export interface Glow {
  /** A glow. */
  readonly _tag: "Glow"
  /** How far the light spreads, in px (the blur's sigma). */
  readonly blur: number
  /** The light's colour, a token or a CSS colour. */
  readonly color: string
  /** How much of the light shows, 0 to 1 (1 unless given). */
  readonly opacity?: number | undefined
  /** Whether the light is inside the edge rather than around it. */
  readonly inner?: boolean | undefined
}

/** What is drawn, blurred by `radius` px (the blur's sigma). */
export interface Blur {
  /** A blur. */
  readonly _tag: "Blur"
  /** How far the blur spreads, in px (its sigma). */
  readonly radius: number
}

/**
 * Grain over what is drawn, about `size` px (1 unless given) and the same per `seed`: specks of `color` as strong as
 * `amount` (0 to 1), paper's grain; or, with no colour, film's, lightening and darkening what is drawn by `amount`,
 * in grey when `monochrome`.
 */
export interface Grain {
  /** Grain. */
  readonly _tag: "Grain"
  /** How strong the grain is, 0 to 1. */
  readonly amount: number
  /** About how big a speck is, in px (1 unless given). */
  readonly size?: number | undefined
  /** The specks' colour, a token or a CSS colour. */
  readonly color?: string | undefined
  /** Whether film's grain is grey rather than coloured. */
  readonly monochrome?: boolean | undefined
  /** The grain's seed: the same seed, the same specks. */
  readonly seed?: number | undefined
}

/** What an effect does to what a mark or a group draws. */
export type EffectDef = Shadow | Sticker | Glow | Blur | Grain

/** A shape a mark or a group is cut to, in its own coordinates (those of its geometry, inside its transform). */
export type ClipShape =
  | {
    /** Cut to a box. */
    readonly _tag: "Rect"
    /** The box's left edge. */
    readonly x: number
    /** The box's top edge. */
    readonly y: number
    /** The box's width. */
    readonly width: number
    /** The box's height. */
    readonly height: number
    /** Its corners' radius (square unless given). */
    readonly radius?: number | undefined
  }
  | {
    /** Cut to an ellipse. */
    readonly _tag: "Ellipse"
    /** The centre's x. */
    readonly cx: number
    /** The centre's y. */
    readonly cy: number
    /** The radius across. */
    readonly rx: number
    /** The radius down. */
    readonly ry: number
  }
  | {
    /** Cut to an outline, every contour closed. */
    readonly _tag: "Outline"
    /** The outline cut to, by its fill rule. */
    readonly outline: Outline
  }

/** How what is drawn mixes with what is under it. */
export type BlendMode = "normal" | "multiply" | "screen" | "overlay" | "soft-light"

/** Paints and effects by name: a look's, and in a scene the ones its marks and groups name. */
export interface Defs {
  /** Gradients and patterns, by the name a paint's `fill` or `stroke` gives. */
  readonly fills?: Readonly<Record<string, FillDef>> | undefined
  /** Effects, by the name a paint's or a group's `effect` gives. */
  readonly effects?: Readonly<Record<string, EffectDef>> | undefined
}

/**
 * One run of an outline, as flat cubic Bezier segments: `x0 y0` then `c1x c1y c2x c2y x y` per segment. A straight
 * segment is the cubic it is, its handles at the thirds.
 */
export interface Contour {
  /** The start point, then six numbers per cubic segment: two handles and the segment's end. */
  readonly points: ReadonlyArray<number>
  /** Whether the run closes back to its start: a shape's edge rather than a line. */
  readonly closed: boolean
}

/**
 * A mark's outline: one contour for a line or a plain shape, more for a ring, a donut or a glyph with holes. Its
 * inside is where `fillRule` puts it: "nonzero" (SVG's default) by winding, "evenodd" by how many edges a ray from the
 * point crosses.
 */
export interface Outline {
  /** The runs, drawn in order as one path. */
  readonly contours: ReadonlyArray<Contour>
  /** How the contours' insides combine: by winding ("nonzero") or by parity ("evenodd"). */
  readonly fillRule: "nonzero" | "evenodd"
}

/** A 2D affine map in SVG order: x' = a x + c y + e, y' = b x + d y + f. */
export type Matrix = readonly [a: number, b: number, c: number, d: number, e: number, f: number]

/** The point a pose turns and scales about: a named spot of the box it poses, a share of that box, or a point. */
export type Origin =
  | "center"
  | "top-left"
  | "top"
  | "top-right"
  | "left"
  | "right"
  | "bottom-left"
  | "bottom"
  | "bottom-right"
  | readonly [u: number, v: number]
  | Point

/**
 * How a mark or a group is held, about `origin` (the centre of its box unless it names another): scaled, skewed
 * and turned (degrees clockwise, unwrapped, so a spin past a half turn stays a spin), then moved by `x`, `y`.
 */
export interface Pose {
  /** How far right it moves, in px (0 unless given). */
  readonly x?: number | undefined
  /** How far down it moves, in px (0 unless given). */
  readonly y?: number | undefined
  /** How much it scales, the same each way or across and down (1 unless given). */
  readonly scale?: number | readonly [sx: number, sy: number] | undefined
  /** Degrees it turns clockwise (0 unless given). */
  readonly rotate?: number | undefined
  /** Degrees it skews across and down (none unless given). */
  readonly skew?: readonly [kx: number, ky: number] | undefined
  /** The point it turns, scales and skews about: the centre of its box unless given. */
  readonly origin?: Origin | undefined
}

/**
 * Marks that move together: each names its group, a group may name its parent, and a writer draws each run of a
 * group's marks in one element, its opacity composited once. A root group sits in the camera's world (by
 * `parallax`, 1 unless given: less moves less) or, with `space: "viewport"`, stays where it is on the screen.
 */
export interface Group {
  /** Unique among the scene's groups: what a mark's `group` and a group's `parent` name. */
  readonly id: string
  /** The group this one sits in; a root group when none. */
  readonly parent?: string | undefined
  /** Where a root group sits: in the camera's world (the default) or still on the screen ("viewport"). */
  readonly space?: "world" | "viewport" | undefined
  /** How much of the camera's move a root group takes: 1 unless given, less for farther, more for nearer. */
  readonly parallax?: number | undefined
  /** How the group is held about the box of what it holds (after `transform`). */
  readonly pose?: Pose | undefined
  /** Applied before the pose, which turns about the box of what the group holds with this applied. */
  readonly transform?: Matrix | undefined
  /** How much of the group shows, 0 to 1 (1 unless given), composited once for all it draws. */
  readonly opacity?: number | undefined
  /** The shape the group's marks are cut to, in the group's own coordinates. */
  readonly clip?: ClipShape | undefined
  /** Effects by name in the scene's `defs.effects`, on all the group draws at once: one shadow for a polaroid. */
  readonly effect?: string | ReadonlyArray<string> | undefined
  /** How all the group draws mixes with what is under it. */
  readonly blend?: BlendMode | undefined
}

/** What every mark carries, whatever it draws: its id and role, the part it draws, its paint and how it is placed. */
export interface MarkBase {
  /** Unique in its scene: writers make it the element's id, and motion pairs marks by it. */
  readonly id: string
  /** What the mark is for, so looks, motion and drag treat marks alike across types. */
  readonly role: Role
  /** The model part this mark draws (`nodes/review`), for hit-testing, drag, edits and morph matching. */
  readonly part?: string | undefined
  /** The other parts this mark shows (an activation bar shows its activate and deactivate steps). */
  readonly parts?: ReadonlyArray<string> | undefined
  /** The data row this mark draws (charts), for matching marks across types. */
  readonly row?: number | undefined
  /** A stable key a type gives for cross-type morphs (a bar and a slice of the same row). */
  readonly key?: string | undefined
  /** A class name a writer adds to the element, for a page's own CSS. */
  readonly class?: string | undefined
  /** How the mark is painted. */
  readonly paint?: Paint | undefined
  /** A named layer; writers group each run of a layer so a page can move or hide it as one. `group` supersedes it. */
  readonly layer?: string | undefined
  /** The group the mark moves with (see `Group`). */
  readonly group?: string | undefined
  /** How the mark is held about its box (after `transform`), as a scene's writers and queries place it. */
  readonly pose?: Pose | undefined
  /** What the mark says to a screen reader, when its own text does not. */
  readonly label?: string | undefined
  /** An address the mark opens; `Svg.write` wraps the mark in `<a href>` (see `Svg`). */
  readonly link?: string | undefined
  /** Applied after layout (`deform`), never by it: writers emit it as `transform`, and hit-testing inverts it. */
  readonly transform?: Matrix | undefined
  /** The shape the mark is cut to, in the coordinates of its geometry: nothing outside it draws or takes a press. */
  readonly clip?: ClipShape | undefined
}

/** A box, its corners maybe round: a node, a bar, a panel. */
export interface Rect extends MarkBase {
  /** A box. */
  readonly _tag: "Rect"
  /** Its left edge. */
  readonly x: number
  /** Its top edge. */
  readonly y: number
  /** Its width. */
  readonly width: number
  /** Its height. */
  readonly height: number
  /** Its corners' radius (square unless given). */
  readonly radius?: number | undefined
}

/** An ellipse: a dot, a circle, an oval node. */
export interface Ellipse extends MarkBase {
  /** An ellipse. */
  readonly _tag: "Ellipse"
  /** Its centre's x. */
  readonly cx: number
  /** Its centre's y. */
  readonly cy: number
  /** Its radius across. */
  readonly rx: number
  /** Its radius down. */
  readonly ry: number
}

/** Lines, arrows, wedges and shapes. */
export interface Path extends MarkBase {
  /** A path. */
  readonly _tag: "Path"
  /** What it draws: one contour or more, and how their insides combine. */
  readonly outline: Outline
}

/** Text, already broken into lines by the measured layout; `widths` become `textLength`. */
export interface Text extends MarkBase {
  /** Words. */
  readonly _tag: "Text"
  /** Where the lines are anchored across: their start, middle or end by `anchor`. */
  readonly x: number
  /** The first line's baseline. */
  readonly y: number
  /** The lines, each as drawn. */
  readonly lines: ReadonlyArray<string>
  /** Each line's measured width in px, in the order of `lines`. */
  readonly widths: ReadonlyArray<number>
  /** The font the lines were measured in and are drawn in. */
  readonly font: TextModule.Font
  /** Which part of each line sits at `x`. */
  readonly anchor: "start" | "middle" | "end"
}

/** A glyph from the look's icons, in a square box. */
export interface Icon extends MarkBase {
  /** An icon. */
  readonly _tag: "Icon"
  /** Its box's left edge. */
  readonly x: number
  /** Its box's top edge. */
  readonly y: number
  /** Its box's side, in px. */
  readonly size: number
  /** Which icon it draws. */
  readonly name: string
}

/** How a picture fills its box: all of the box, cropped (`cover`); all of the picture, inside it (`contain`); stretched. */
export type ImageFit = "cover" | "contain" | "fill"

/**
 * A picture in a box. `href` is an http(s) address, a relative path, an `asset:<id>` an `Assets` service resolves,
 * or base64 PNG, JPEG, WebP, GIF or AVIF data; one `safeImageHref` refuses, or one a writer cannot load, draws as a
 * dashed placeholder, and `lint` reports the refused ones (`missing-image`).
 */
export interface Image extends MarkBase {
  /** A picture. */
  readonly _tag: "Image"
  /** Its box's left edge. */
  readonly x: number
  /** Its box's top edge. */
  readonly y: number
  /** Its box's width. */
  readonly width: number
  /** Its box's height. */
  readonly height: number
  /** Where the picture is: an address, an `asset:` id, or base64 data (see `safeImageHref`). */
  readonly href: string
  /** How the picture fills the box: `cover` unless given. */
  readonly fit?: ImageFit | undefined
  /**
   * Where a cropped or letterboxed picture sits, as shares of its width and height: its point at these shares meets
   * the box's at the same shares, so that point stays in view. The middle, [0.5, 0.5], unless given.
   */
  readonly focus?: readonly [u: number, v: number] | undefined
  /** Round corners: the picture is cut to them. */
  readonly radius?: number | undefined
  /** What the picture shows, for readers who cannot see it. */
  readonly alt?: string | undefined
  /** The picture's own size in pixels, when known: the crop and the focus are then exact, not to the nearest third. */
  readonly natural?: { readonly width: number; readonly height: number } | undefined
}

/** Anything a scene draws: a box, an ellipse, a path, words, an icon or a picture. */
export type Mark = Rect | Ellipse | Path | Text | Icon | Image

/** How a drawing fit the width it was given. */
export interface Fit {
  /** The form drawn ("wide", "tall", "rail"); "as-is" for types with one form. */
  readonly form: string
  /** Every form tried, in order, with the width it needed: the record d2 keeps. */
  readonly tried: ReadonlyArray<{ readonly form: string; readonly needed: number; readonly smallestText: number }>
  /** The width given, if any, and the width this drawing needs. */
  readonly given: number | undefined
  /** The width this drawing needs at its natural size. */
  readonly needed: number
  /** The scale applied to fit: 1 at natural size; never so small that text falls under the look's `minText`. */
  readonly scale: number
  /** The smallest text drawn, in CSS px at the given width. Never below the look's `minText`. */
  readonly smallestText: number
  /** What fitting decided, as a patch from the author's model and settings to what was drawn. */
  readonly changes: Patch.Patch
  /** form-changed, wrapped, too-narrow, text-floor, scrolls, omitted, overflow, moved-label, thinned-ticks. */
  readonly problems: ReadonlyArray<Problem.Problem>
}

/** A colour token's value in each palette. */
export interface Swatch {
  /** Its CSS colour in the light palette. */
  readonly light: string
  /** Its CSS colour in the dark palette; the light one unless given. */
  readonly dark?: string | undefined
}

/** A point in a drawing's or a page's coordinates. */
export interface Point {
  /** Across, right from the left. */
  readonly x: number
  /** Down, from the top. */
  readonly y: number
}

/** A box in a drawing's or a page's coordinates. */
export interface Box {
  /** Its left edge. */
  readonly x: number
  /** Its top edge. */
  readonly y: number
  /** Its width. */
  readonly width: number
  /** Its height. */
  readonly height: number
}

/**
 * Where a drawing sits in another space (R-CHAR-03): its origin at `x`, `y`, scaled, then turned `rotate` degrees
 * clockwise about that origin. A drawing inside a drawing composes placements; a view's pan and zoom is one more.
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
 * A part of a page the library does not draw (R-CHAR-04): a heading, a code block, a button. The edge reads it (the
 * docs app, from the DOM) and passes it in as data; this shape is the contract.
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
 * Squash and stretch (R-CHAR-12): `scale` along the axis at `angle` degrees through `origin`, the cross axis by
 * `1 / scale` when `keep` is 1 (the area holds) and not at all when it is 0, then a `skew` in degrees.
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

/** A drawn diagram. */
export interface Scene {
  /** The brand `isScene` checks: every scene has it, whatever made it. */
  readonly [TypeId]: TypeId
  /** The type that drew it ("flowchart", "pie"), or what made it ("page"). */
  readonly type: string
  /** Its width in px. */
  readonly width: number
  /** Its height in px. */
  readonly height: number
  /** What it draws, in drawing order: later marks over earlier ones. */
  readonly marks: ReadonlyArray<Mark>
  /** Its title, for screen readers and the page. */
  readonly title: string
  /** Prose for screen readers and agents. */
  readonly description: string
  /** True while a sliced layout is still running. */
  readonly provisional: boolean
  /** How the drawing fit the width it was given. */
  readonly fit: Fit
  /** The name of the look it was drawn in. */
  readonly look: string
  /** Every colour token the marks use: the look's, and the type's tints of authors' colours (`Look.tint`). */
  readonly palette: Readonly<Record<string, Swatch>>
  /** The name of the layout engine that placed it. */
  readonly engine: string
  /** Layout rules the engine did not honour or could not meet, and clashes: never dropped silently. */
  readonly layout: ReadonlyArray<Problem.Problem>
  /** Named points for notes, cameras and characters: "center", "nodes/review", "slices/2:outer". */
  readonly points: Readonly<Record<string, Point>>
  /** The groups marks name (see `Group`). */
  readonly groups?: ReadonlyArray<Group> | undefined
  /** Where the camera looks: the map from the drawing (the world) to the screen, for every group in the world. */
  readonly camera?: Matrix | undefined
  /** The gradients, patterns and effects the marks and groups name, as the look defines them. */
  readonly defs?: Defs | undefined
}

// Telling the unions apart --------------------------------------------------------------------------------------------
//
// A mark's kind, a fill's, an effect's and a clip's, through `Data.taggedEnum`. Each guard and matcher is taken from
// the proxy once, here, so a check in a per-mark loop is a plain call that allocates nothing; a guard narrows, a
// matcher is exhaustive.

const { $is: isMark, $match: markMatch } = /*#__PURE__*/ Data.taggedEnum<Mark>()

/** A mark's matcher: one case per kind. Hoisted with module-level cases, it is one call that allocates nothing. */
export const matchMark: Data.TaggedEnum.Constructor<Mark>["$match"] = markMatch

/** A rectangle mark. */
export const isRect = /*#__PURE__*/ isMark("Rect")
/** An ellipse mark. */
export const isEllipse = /*#__PURE__*/ isMark("Ellipse")
/** A path mark. */
export const isPath = /*#__PURE__*/ isMark("Path")
/** A text mark. */
export const isText = /*#__PURE__*/ isMark("Text")
/** An icon mark. */
export const isIcon = /*#__PURE__*/ isMark("Icon")
/** An image mark. */
export const isImage = /*#__PURE__*/ isMark("Image")

/** A mark drawn by its box, a rectangle's or a picture's, with its round corners. */
export const isBoxed = /*#__PURE__*/ Predicate.or(isRect, isImage)
/** Words or an icon: a mark drawn as glyphs in its box, with no outline of its own. */
export const isGlyph = /*#__PURE__*/ Predicate.or(isText, isIcon)

const { $is: isFill } = /*#__PURE__*/ Data.taggedEnum<FillDef>()

/** A pattern fill, not a gradient. */
export const isPattern = /*#__PURE__*/ isFill("Pattern")

const { $is: isEffect, $match: effectMatch } = /*#__PURE__*/ Data.taggedEnum<EffectDef>()

/** An effect's matcher: one case per kind. */
export const matchEffect: Data.TaggedEnum.Constructor<EffectDef>["$match"] = effectMatch

/** A sticker effect. */
export const isSticker = /*#__PURE__*/ isEffect("Sticker")
/** A grain effect. */
export const isGrain = /*#__PURE__*/ isEffect("Grain")
/** An effect of one colour of its own: a shadow, a glow or a sticker's outline. */
export const isTinted = /*#__PURE__*/ Predicate.or(
  /*#__PURE__*/ Predicate.or(/*#__PURE__*/ isEffect("Shadow"), /*#__PURE__*/ isEffect("Glow")),
  isSticker
)

const { $match: clipMatch } = /*#__PURE__*/ Data.taggedEnum<ClipShape>()

/** A clip's matcher: one case per shape. */
export const matchClip: Data.TaggedEnum.Constructor<ClipShape>["$match"] = clipMatch
