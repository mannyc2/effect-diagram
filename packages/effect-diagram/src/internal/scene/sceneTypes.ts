/** The scene types `Scene` shares with its plain code (`./scene.ts`) and with `Look`; `Scene` re-exports them. */
import type * as Part from "../../Part.ts"
import type * as Patch from "../../Patch.ts"
import type * as Problem from "../../Problem.ts"
import type * as TextModule from "../../Text.ts"

/** What a mark is for, shared across types so looks, motion and drag treat marks alike. */
export type Role = (typeof Part.MARK_ROLES)[number]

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
  readonly x?: number | undefined
  readonly y?: number | undefined
  readonly scale?: number | readonly [sx: number, sy: number] | undefined
  readonly rotate?: number | undefined
  readonly skew?: readonly [kx: number, ky: number] | undefined
  readonly origin?: Origin | undefined
}

/**
 * Marks that move together: each names its group, a group may name its parent, and a writer draws each run of a
 * group's marks in one element, its opacity composited once. A root group sits in the camera's world (by
 * `parallax`, 1 unless given: less moves less) or, with `space: "viewport"`, stays where it is on the screen.
 */
export interface Group {
  readonly id: string
  readonly parent?: string | undefined
  readonly space?: "world" | "viewport" | undefined
  readonly parallax?: number | undefined
  readonly pose?: Pose | undefined
  /** Applied before the pose, which turns about the box of what the group holds with this applied. */
  readonly transform?: Matrix | undefined
  readonly opacity?: number | undefined
}

export interface Base {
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
  /** A named layer; writers group each run of a layer so a page can move or hide it as one. `group` supersedes it. */
  readonly layer?: string | undefined
  /** The group the mark moves with (see `Group`). */
  readonly group?: string | undefined
  /** How the mark is held about its box (after `transform`), as a scene's writers and queries place it. */
  readonly pose?: Pose | undefined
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

/** How a picture fills its box: all of the box, cropped (`cover`); all of the picture, inside it (`contain`); stretched. */
export type ImageFit = "cover" | "contain" | "fill"

/**
 * A picture in a box. `href` is an http(s) address, a relative path, an `asset:<id>` an `Assets` service resolves,
 * or base64 PNG, JPEG, WebP, GIF or AVIF data; one `safeImageHref` refuses, or one a writer cannot load, draws as a
 * dashed placeholder, and `lint` reports the refused ones (`missing-image`).
 */
export interface Image extends Base {
  readonly _tag: "Image"
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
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

export type Mark = Rect | Ellipse | Path | Text | Icon | Image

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
  readonly changes: Patch.Patch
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
  /** The groups marks name (see `Group`). */
  readonly groups?: ReadonlyArray<Group> | undefined
  /** Where the camera looks: the map from the drawing (the world) to the screen, for every group in the world. */
  readonly camera?: Matrix | undefined
}
