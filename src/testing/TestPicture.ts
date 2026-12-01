/**
 * Checks on a picture's boxes and curves, with no image: where a box ends, its middle, whether a point is inside it,
 * two boxes meet or one holds another, the box around several, and the points along one of a line's cubic curves, as
 * a path's `C` draws it. A picture's marks and a flowchart's scene give their boxes and curves as plain data, so a
 * test states its facts with these. They are the arithmetic the layout itself works by, from the one module it has.
 *
 * @since 0.1.0
 */
import * as Geometry from "../internal/model/Geometry.ts"

/**
 * A point, in pixels.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Point = Geometry.Point

/**
 * A box, in pixels: its top left corner, its width and its height.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Box = Geometry.Box

/**
 * One of a line's cubic curves, from `start` to `end`, pulled toward its two handles.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Curve = Geometry.Curve

/**
 * No box: what a test falls back to where a box it looked for isn't there, so the statement after it fails.
 *
 * @stability unstable
 * @category constants
 * @since 0.1.0
 */
export const NONE: Box = { x: 0, y: 0, width: 0, height: 0 }

/**
 * Where the box ends across.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const right: (box: Box) => number = Geometry.right

/**
 * Where the box ends down.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const bottom: (box: Box) => number = Geometry.bottom

/**
 * The box's middle.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const center: (box: Box) => Point = Geometry.center

/**
 * Whether the point is inside the box, on its edge not counted.
 *
 * @stability unstable
 * @category predicates
 * @since 0.1.0
 */
export const inside: (box: Box, point: Point) => boolean = Geometry.inside

/**
 * Whether two boxes share any room, a touch along an edge not counted.
 *
 * @stability unstable
 * @category predicates
 * @since 0.1.0
 */
export const overlaps: (a: Box, b: Box) => boolean = Geometry.overlaps

/**
 * Whether the outer box holds the whole of the other, edges shared allowed.
 *
 * @stability unstable
 * @category predicates
 * @since 0.1.0
 */
export const within: (outer: Box, box: Box) => boolean = Geometry.within

/**
 * The least box around every box given, or `NONE` around none.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const union: (boxes: ReadonlyArray<Box>) => Box = Geometry.union

/**
 * The box with `by` taken off each side, never less than nothing across or down.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const shrink: (box: Box, by: number) => Box = Geometry.shrink

/**
 * A straight line from one point to the other, as a cubic curve: its handles a third and two thirds of the way.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const straight: (start: Point, end: Point) => Curve = Geometry.straight

/**
 * A curve that leaves its start across and comes into its end across, turning halfway between.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const across: (start: Point, end: Point) => Curve = Geometry.across

/**
 * The point a share `t` of the way along the curve, from 0 at its start to 1 at its end.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const pointAt: (curve: Curve, t: number) => Point = Geometry.pointAt

/**
 * The curve's points at `steps` even shares of it, 32 where it isn't given, both ends among them.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const sample: (curve: Curve, steps?: number) => ReadonlyArray<Point> = Geometry.sample
