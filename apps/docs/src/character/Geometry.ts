/**
 * The page as the character knows it (R-CHAR-04, R-CHAR-50): the library's `Page.Snapshot`, each anchor (r10 §5) a
 * part with a box in document px and, for a drawn part, its outline (an edge's line, a node's shape, as Scene's flat
 * cubic points), read when the page loads, resizes, stops scrolling or changes, never per frame. The browser reads it
 * from the DOM (`Dom.ts`); tests and the frame bench lay a page out from its scenes (`pages.ts`). This module is the
 * geometry the character's facts read off it.
 */
import * as Page from "effect-diagram/Page"
import * as Scene from "effect-diagram/Scene"
import * as Script from "effect-diagram/Script"
import * as Effect from "effect/Effect"
import * as HashMap from "effect/HashMap"
import * as Number from "effect/Number"

type Box = Page.Box
type Point = Page.Point

/** A page read: what the character knows of it, and the page's own size, which the overlay covers. */
export interface Reading {
  readonly snapshot: Page.Snapshot
  readonly width: number
  readonly height: number
}

/** The body's radius at rest, in px. */
export const R = 18

/** A box as a rectangle's outline, clockwise from its top-left corner. */
export const boxOutline = (b: Box): Scene.Outline =>
  Scene.outline({ _tag: "Rect", id: "box", role: "decoration", x: b.x, y: b.y, width: b.width, height: b.height }, 4)

export const centre = (b: Box): Point => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 })

/** Past this width a box is a block, not a part: the character sits at its left end, as on a heading's edge. */
const WIDE = 160

/** Where the body sits on a part: on its top edge, at the left end of a wide box, else in the middle. */
export const seat = (b: Box): Point => ({ x: b.width > WIDE ? b.x + R + 4 : b.x + b.width / 2, y: b.y - R })

/** How far under the body's centre it grips what it holds: just inside the top edge of a part it sits on. */
export const HOLD = R + 4

/** Where the body grips a part it sits on. */
export const grip = (b: Box): Point => ({ x: seat(b).x, y: seat(b).y + HOLD })

/**
 * The part the host sets on the page for a held part dropped into another: its box where the drop puts it
 * (`Drag.targetOf`).
 */
export const dropKey = (part: string, into: string): string => `${part} into ${into}`

/** The point of a box nearest to a point: where an arrow's tip touches it. */
export const nearest = (b: Box, p: Point): Point => ({
  x: Number.clamp(p.x, { minimum: b.x, maximum: b.x + b.width }),
  y: Number.clamp(p.y, { minimum: b.y, maximum: b.y + b.height })
})

/** How far a point is from a box: 0 inside. */
export const gap = (b: Box, p: Point): number => {
  const q = nearest(b, p)
  return Math.hypot(q.x - p.x, q.y - p.y)
}

export const dist = (a: Point, b: Point): number => Math.hypot(b.x - a.x, b.y - a.y)

/** Whether flat points are an outline's: a start and whole cubic segments. */
export const isOutline = (points: ReadonlyArray<number>): boolean => points.length >= 8 && (points.length - 2) % 6 === 0

/** A part's outline: its own when it has one, else its box's. */
export const outlineOf = (shape: Page.Shape): Scene.Outline =>
  shape.outline !== undefined && isOutline(shape.outline)
    ? Scene.cubicOutline([{ points: shape.outline, closed: shape.closed ?? false }])
    : boxOutline(shape.box)

/** An open line (an edge): what a trace runs along and a build rolls out. */
export const isLine = (shape: Page.Shape): boolean =>
  shape.closed === false && shape.outline !== undefined && isOutline(shape.outline) &&
  Scene.length(outlineOf(shape)) > 1

/** The centre of an outline's bounds. */
export const outlineCentre = (o: Scene.Outline): Point =>
  centre(Scene.bounds([{ _tag: "Path", id: "o", role: "decoration", outline: o }]))

/** Where the character comes out of the dock and goes back to: near the view's bottom right. */
export const home = (view: Box): Point => ({ x: view.x + view.width - 56, y: view.y + view.height - 64 })

/** A part of the snapshot, or the Problem of its absence. */
export const part = (snapshot: Page.Snapshot, name: string): Effect.Effect<Page.Shape, Script.UnknownPart> =>
  Effect.fromOption(HashMap.get(snapshot.parts, name), () => new Script.UnknownPart({ part: name }))

/** The snapshot the page holds now. */
export const now: Effect.Effect<Page.Snapshot, never, Page.Page> = Effect.gen(function*() {
  return yield* (yield* Page.Page).now
})
