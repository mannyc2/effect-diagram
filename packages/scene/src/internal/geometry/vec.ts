/**
 * Plain 2D vectors: angles in degrees and radians, a blend of two numbers exact at both ends, distances, and a unit
 * direction that stays a direction when the vector is none. No Effect and no Schema: these run in hot loops.
 */

/** A point or a direction as a pair: the form flat point lists are read in. */
export type Vec = readonly [x: number, y: number]

/** Degrees as radians. */
export const rad = (deg: number): number => (deg * Math.PI) / 180

/** Radians as degrees. */
export const deg = (rad: number): number => (rad * 180) / Math.PI

/** `a` blended toward `b` by `t`: exact at both ends (`lerp(a, b, 1) === b` for every finite pair), past them too. */
export const lerp = (a: number, b: number, t: number): number => a * (1 - t) + b * t

/** How far apart two points are. */
export const dist = (ax: number, ay: number, bx: number, by: number): number => Math.hypot(bx - ax, by - ay)

/** The vector `(x, y)` scaled to length 1; `fallback` (along x) when it has no length or is not a number. */
export const unit = (x: number, y: number, fallback: Vec = [1, 0]): Vec => {
  const d = Math.hypot(x, y)
  return d > 0 && Number.isFinite(d) ? [x / d, y / d] : fallback
}
