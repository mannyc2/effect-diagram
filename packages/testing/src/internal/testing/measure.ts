/**
 * How the laws measure what they compare: two numbers equal to a share of their size, how far two points are apart,
 * and the middle of a box.
 */
import type * as Scene from "@effect-diagram/scene/Scene"

/** Equal to `eps` of their size (a millionth unless given): what rounding leaves. */
export const approx = (a: number, b: number, eps = 1e-6): boolean =>
  Math.abs(a - b) <= eps * (1 + Math.abs(a) + Math.abs(b))

/** How far two points are apart. */
export const dist = (p: Scene.Point, q: Scene.Point): number => Math.hypot(p.x - q.x, p.y - q.y)

/** The middle of a box. */
export const centreOf = (b: Scene.Box): Scene.Point => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 })
