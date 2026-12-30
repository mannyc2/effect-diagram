/**
 * Plain 2D geometry, the primitives every package that draws shares: vectors, affine maps (composed, undone, applied,
 * blended in polar form), cubic Bézier chains in the flat form outlines keep (a start point, then six numbers a
 * segment), SVG path data read into them, boxes, rays against polylines, and line-end markers.
 *
 * No Effect, no Schema and no `dual`: these run in hot loops, so they take numbers and flat arrays and return plain
 * values, `undefined` for none. A matrix is in SVG order (`x' = a x + c y + e`, `y' = b x + d y + f`).
 *
 * @since 1.0.0
 */
export {
  apply,
  applyXY,
  det,
  fromPolar,
  ID,
  invert,
  mapFlat,
  mix,
  polar,
  shortestTurn,
  similarity,
  times,
  translation
} from "./internal/geometry/affine.ts"
export type { MixOptions, Polar } from "./internal/geometry/affine.ts"
export { boxOfFlat, center, contains, inflate, isFiniteBox, overlaps, spot, union } from "./internal/geometry/box.ts"
export {
  arc,
  bernstein,
  boxOutline,
  closeExplicitly,
  endTangent,
  evalAt,
  flatten,
  KAPPA,
  lineTo,
  reversed,
  segmentsOf,
  shortenEnd,
  signedArea,
  split
} from "./internal/geometry/cubic.ts"
export type { Corners } from "./internal/geometry/cubic.ts"
export { markerLength, placeMarker } from "./internal/geometry/marker.ts"
export { parsePath } from "./internal/geometry/path.ts"
export type { SubPath } from "./internal/geometry/path.ts"
export { rayRings } from "./internal/geometry/ray.ts"
export { deg, dist, farthest, lerp, rad, unit } from "./internal/geometry/vec.ts"
export type { Vec } from "./internal/geometry/vec.ts"
