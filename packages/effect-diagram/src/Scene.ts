/**
 * A scene is what every type draws to and the only input to SVG, PNG, the board, motion, hit-testing and drag. It
 * is a flat list of marks with ids, roles, part keys and data rows, so writers and gestures treat all 33 types
 * alike. It records everything that shaped it: the look, the engine, the form, the width, and what fitting
 * changed or gave up. Scenes are plain immutable data; queries are plain functions with lazy per-scene indexes.
 *
 * Hit-testing is code (`hit`, a grid index built once per scene), never invisible bands in the SVG.
 *
 * Geometry for whatever moves over a drawing: placements map a drawing into a page and back, a page the library
 * does not draw arrives as boxes and becomes a scene, outlines are measured by arc length and trimmed, and marks
 * deform after layout without a new layout.
 *
 * @since 1.0.0
 */
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import * as Plain from "./internal/scene.ts"
import * as Schemas from "./internal/schemas.ts"
import type * as Look from "./Look.ts"
import * as Problem from "./Problem.ts"
import type * as TextModule from "./Text.ts"

/** What a mark is for, shared across types so looks, motion and drag treat marks alike. */
// dprint-ignore: the declared grouping
export type Role =
  | "node" | "edge" | "label" | "group" | "lane" | "axis" | "grid" | "series" | "legend" | "title" | "note"
  | "decoration" | "handle"

/** Paint. Colours are token names resolved through the scene's palette, or CSS colours. */
export interface Paint {
  readonly fill?: string | undefined
  readonly stroke?: string | undefined
  readonly strokeWidth?: number | undefined
  readonly dash?: ReadonlyArray<number> | undefined
  readonly opacity?: number | undefined
  readonly head?: string | undefined
  readonly tail?: string | undefined
}

/** An outline as flat cubic Bezier segments: x0 y0 then (c1x c1y c2x c2y x y) per segment. */
export interface Outline {
  readonly points: ReadonlyArray<number>
  readonly closed: boolean
}

/** A 2D affine map in SVG order: x' = a x + c y + e, y' = b x + d y + f. */
export type Matrix = readonly [a: number, b: number, c: number, d: number, e: number, f: number]

interface Base {
  readonly id: string
  readonly role: Role
  /** The model part this mark draws (`nodes/review`), for hit-testing, drag, edits and morph matching. */
  readonly part?: string | undefined
  /** The other parts this mark shows (an activation bar shows its activate and deactivate steps). */
  readonly parts?: ReadonlyArray<string> | undefined
  /** The data row this mark draws (charts), for matching marks across types. */
  readonly row?: number | undefined
  /** A stable key a type gives for cross-type morphs (a bar and a slice of the same row). */
  readonly key?: string | undefined
  readonly class?: string | undefined
  readonly paint?: Paint | undefined
  /** A named layer; writers group each run of a layer so a page can move or hide it as one. */
  readonly layer?: string | undefined
  readonly label?: string | undefined
  /** An address the mark opens; `Svg.write` wraps the mark in `<a href>` (see `Svg`). */
  readonly link?: string | undefined
  /** Applied after layout (`deform`), never by it: writers emit it as `transform`, and hit-testing inverts it. */
  readonly transform?: Matrix | undefined
}

export interface Rect extends Base {
  readonly _tag: "Rect"
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
  readonly radius?: number | undefined
}

export interface Ellipse extends Base {
  readonly _tag: "Ellipse"
  readonly cx: number
  readonly cy: number
  readonly rx: number
  readonly ry: number
}

/** Lines, arrows, wedges and shapes. */
export interface Path extends Base {
  readonly _tag: "Path"
  readonly outline: Outline
}

/** Text, already broken into lines by the measured layout; `widths` become `textLength`. */
export interface Text extends Base {
  readonly _tag: "Text"
  readonly x: number
  readonly y: number
  readonly lines: ReadonlyArray<string>
  readonly widths: ReadonlyArray<number>
  readonly font: TextModule.Font
  readonly anchor: "start" | "middle" | "end"
}

export interface Icon extends Base {
  readonly _tag: "Icon"
  readonly x: number
  readonly y: number
  readonly size: number
  readonly name: string
}

export type Mark = Rect | Ellipse | Path | Text | Icon

/** How a drawing fit the width it was given. */
export interface Fit {
  /** The form drawn ("wide", "tall", "rail"); "as-is" for types with one form. */
  readonly form: string
  /** Every form tried, in order, with the width it needed: the record d2 keeps. */
  readonly tried: ReadonlyArray<{ readonly form: string; readonly needed: number; readonly smallestText: number }>
  /** The width given, if any, and the width this drawing needs. */
  readonly given: number | undefined
  readonly needed: number
  /** The scale applied to fit: 1 at natural size; never so small that text falls under the look's `minText`. */
  readonly scale: number
  /** The smallest text drawn, in CSS px at the given width. Never below the look's `minText`. */
  readonly smallestText: number
  /** What fitting decided, as a patch from the author's model and settings to what was drawn. */
  readonly changes: ReadonlyArray<{ readonly op: string; readonly path: string; readonly value?: unknown }>
  /** form-changed, wrapped, too-narrow, text-floor, scrolls, omitted, overflow, moved-label, thinned-ticks. */
  readonly problems: ReadonlyArray<Problem.Problem>
}

/** A colour token's value in each palette. */
export interface Swatch {
  readonly light: string
  readonly dark?: string | undefined
}

export interface Point {
  readonly x: number
  readonly y: number
}

/** A box in a drawing's or a page's coordinates. */
export interface Box {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

/**
 * Where a drawing sits in another space (R-CHAR-03): its origin at `x`, `y`, scaled, then turned `rotate` degrees
 * clockwise about that origin. A drawing inside a drawing composes placements; a view's pan and zoom is one more.
 */
export interface Placement {
  readonly x: number
  readonly y: number
  readonly scale: number
  readonly rotate: number
}

/**
 * A part of a page the library does not draw (R-CHAR-04): a heading, a code block, a button. The edge reads it (the
 * docs app, from the DOM) and passes it in as data; this shape is the contract.
 */
export interface PageBox {
  readonly id: string
  readonly viewport: Box
  readonly document: Box
  /** Its meaning, when known: an ARIA role, an accessible name, its text. */
  readonly role?: string | undefined
  readonly name?: string | undefined
  readonly text?: string | undefined
}

/**
 * Squash and stretch (R-CHAR-12): `scale` along the axis at `angle` degrees through `origin`, the cross axis by
 * `1 / scale` when `keep` is 1 (the area holds) and not at all when it is 0, then a `skew` in degrees.
 */
export interface Deform {
  readonly origin: Point
  readonly angle: number
  readonly scale: number
  readonly keep: number
  readonly skew?: number | undefined
}

/** A drawn diagram. */
export interface Scene {
  readonly type: string
  readonly width: number
  readonly height: number
  readonly marks: ReadonlyArray<Mark>
  readonly title: string
  /** Prose for screen readers and agents. */
  readonly description: string
  /** True while a sliced layout is still running. */
  readonly provisional: boolean
  readonly fit: Fit
  readonly look: string
  /** Every colour token the marks use: the look's, and the type's tints of authors' colours (`Look.tint`). */
  readonly palette: Readonly<Record<string, Swatch>>
  readonly engine: string
  /** Layout rules the engine did not honour or could not meet, and clashes: never dropped silently. */
  readonly layout: ReadonlyArray<Problem.Problem>
  /** Named points for notes, cameras and characters: "center", "nodes/review", "slices/2:outer". */
  readonly points: Readonly<Record<string, Point>>
}

/** The scene Schema, built on first use. Numbers may be non-finite (`lint` reports them); `given` may be absent. */
// dprint-ignore: the fields of each mark, a few per line
const codec = () => {
  const [num, str, opt, list] = [Schema.Number, Schema.String, Schema.optionalKey, Schema.Array]
  const base = {
    id: str,
    role: Schema.Literals([
      "node", "edge", "label", "group", "lane", "axis", "grid", "series", "legend", "title", "note", "decoration", "handle"
    ]),
    part: opt(str), parts: opt(list(str)), row: opt(num), key: opt(str), class: opt(str),
    paint: opt(Schema.Struct({
      fill: opt(str), stroke: opt(str), strokeWidth: opt(num), dash: opt(list(num)), opacity: opt(num), head: opt(str),
      tail: opt(str)
    })),
    layer: opt(str), label: opt(str), link: opt(str), transform: opt(Schema.Tuple([num, num, num, num, num, num]))
  }
  const mark = Schema.Union([
    Schema.TaggedStruct("Rect", { ...base, x: num, y: num, width: num, height: num, radius: opt(num) }),
    Schema.TaggedStruct("Ellipse", { ...base, cx: num, cy: num, rx: num, ry: num }),
    Schema.TaggedStruct("Path", { ...base, outline: Schema.Struct({ points: list(num), closed: Schema.Boolean }) }),
    Schema.TaggedStruct("Text", {
      ...base, x: num, y: num, lines: list(str), widths: list(num), font: Schemas.Font,
      anchor: Schema.Literals(["start", "middle", "end"])
    }),
    Schema.TaggedStruct("Icon", { ...base, x: num, y: num, size: num, name: str })
  ])
  const fit = Schema.Struct({
    form: str, tried: list(Schema.Struct({ form: str, needed: num, smallestText: num })),
    given: Schema.UndefinedOr(num).pipe(Schema.withDecodingDefaultKey(Effect.undefined)),
    needed: num, scale: num, smallestText: num,
    changes: list(Schema.Struct({ op: str, path: str, value: opt(Schema.Unknown) })), problems: list(Problem.Problem)
  })
  return Schema.Struct({
    type: str, width: num, height: num, marks: list(mark), title: str, description: str, provisional: Schema.Boolean, fit,
    look: str, palette: Schema.Record(str, Schema.Struct({ light: str, dark: opt(str) })), engine: str,
    layout: list(Problem.Problem), points: Schema.Record(str, Schema.Struct({ x: num, y: num }))
  }).annotate({ identifier: "Scene" })
}

/** Scenes cross RPC, hydration and the board's props through this. */
export const schema: Schema.Codec<Scene, unknown> = /*#__PURE__*/ codec()

/**
 * The topmost mark of a part under a point (decorations are skipped): a shape within `slop` px (default 4), a line
 * within `slop + 2` px of its drawn curve, never its control polygon (cubics cut into chords within half a pixel,
 * by Wang's bound). A grid index is built once per scene.
 */
export const hit: (scene: Scene, at: Point, slop?: number) => Mark | undefined = Plain.hit

/** The marks within `radius` of a point, nearest first, each with its `distance` from the point (R-CHAR-05). */
export const near: (
  scene: Scene,
  at: Point,
  radius: number
) => ReadonlyArray<{ readonly mark: Mark; readonly distance: number }> = Plain.near

/** The distance from a point to a mark's outline; 0 inside a closed shape (R-CHAR-05). */
export const distance: (mark: Mark, at: Point) => number = Plain.distance

export const find: (scene: Scene, id: string) => Mark | undefined = Plain.find

/** The marks that draw one part (`part`) or show it (`parts`). */
export const ofPart: (scene: Scene, part: string) => ReadonlyArray<Mark> = Plain.ofPart

/** Where a line attaches to a mark, on a side or toward a point. */
export const anchor: (mark: Mark, toward: Point | "top" | "right" | "bottom" | "left") => Point = Plain.anchor

/** Any mark as an outline with `segments` cubic segments, for morphing; rectangles keep their round corners. */
export const outline: (mark: Mark, segments?: number) => Outline = Plain.outline

/**
 * A point along an outline by arc length (R-CHAR-08): at a distance in px or a share of the length, with the unit
 * tangent and its angle in degrees, so equal steps move at even speed. "30% along the edge from A to B" (R-CHAR-02)
 * is `pointAt(outline(edge), { share: 0.3 })`. The arc-length table is built once per outline.
 */
export const pointAt: (
  outline: Outline,
  at: { readonly distance: number } | { readonly share: number }
) => { readonly point: Point; readonly tangent: Point; readonly angle: number } = Plain.pointAt

/** An outline's length in px, by arc length (R-CHAR-08). */
export const length: (outline: Outline) => number = Plain.length

/** The stretch of an outline between two shares of its length: an edge drawn 60%, a line unrolling (R-CHAR-08). */
export const trim: (outline: Outline, from: number, to: number) => Outline = Plain.trim

/** The placement of a drawing that sits at `inner` inside a drawing that sits at `outer` (R-CHAR-03). */
export const compose: (outer: Placement, inner: Placement) => Placement = Plain.compose

/** A drawing's point, or outline (R-CHAR-17), in the space a placement maps it into (R-CHAR-03). */
export const toSpace: {
  (placement: Placement, point: Point): Point
  (placement: Placement, outline: Outline): Outline
} = Plain.toSpace

/** A point of the placed space back in the drawing's coordinates: where the reader tapped (R-CHAR-03). */
export const fromSpace: (placement: Placement, point: Point) => Point = Plain.fromSpace

/**
 * A page's boxes as a scene (R-CHAR-04), in viewport or document coordinates: each box a `Rect` whose id and part
 * are the box's id, labelled by its name or text. `hit`, `near`, `anchor`, `surfaces`, `frame` and `parts` work on
 * it as on any drawing.
 */
export const fromPage: (boxes: ReadonlyArray<PageBox>, space: "viewport" | "document") => Scene = Plain.fromPage

/**
 * Every addressable part with its key, role, label and box, in reading order and the same for the same model
 * (R-CHAR-07): what a language model picks from instead of inventing coordinates, on a drawing or a page.
 */
export const parts: (
  scene: Scene
) => ReadonlyArray<{ readonly part: string; readonly role: Role; readonly label: string; readonly box: Box }> =
  Plain.parts

/** The box around some marks plus padding: what a camera frames or a note points at. */
export const frame: (
  scene: Scene,
  ids: ReadonlyArray<string>,
  padding?: number
) => { readonly x: number; readonly y: number; readonly width: number; readonly height: number } = Plain.frame

/** Top edges of boxes and shapes, left to right: surfaces a character can stand on. */
export const surfaces: (
  scene: Scene
) => ReadonlyArray<{ readonly id: string; readonly from: Point; readonly to: Point }> = Plain.surfaces

/** Marks deformed after layout (R-CHAR-12), by mark id or part key, labels included; nothing is laid out again. */
export const deform: (scene: Scene, ids: ReadonlyArray<string>, by: Deform) => Scene = Plain.deform

/**
 * The same scene in a look whose change only paints (`Look.affects` is "paint"). No layout runs. Swatches the look
 * does not name (a type's tints of authors' colours) are kept as they were.
 */
export const repaint: (scene: Scene, look: Look.Look) => Scene = Plain.repaint

/**
 * Checks any scene, whatever drew it: duplicate ids, non-finite numbers, marks outside the scene, text over text
 * or over lines, text under the floor, press targets under 24 px, and text contrast against what it sits on.
 */
export const lint: (scene: Scene) => ReadonlyArray<Problem.Problem> = Plain.lint

export const bounds: (
  marks: ReadonlyArray<Mark>
) => { readonly x: number; readonly y: number; readonly width: number; readonly height: number } = Plain.bounds

export const empty: (width: number, height: number) => Scene = Plain.empty
export const overlay: (scene: Scene, marks: ReadonlyArray<Mark>) => Scene = Plain.overlay
export const translate: (scene: Scene, by: Point) => Scene = Plain.translate
export const filter: (scene: Scene, keep: (mark: Mark) => boolean) => Scene = Plain.filter
