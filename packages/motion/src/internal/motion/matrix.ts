/**
 * Two maps mixed at any `t`, for a transform or a camera that moves between two: motion's own, kept here until Phase
 * 2's morph takes it over (the scene no longer exports one). No Schema and no Effect.
 */
import type * as Scene from "@effect-diagram/scene/Scene"

type Matrix = Scene.Matrix

/** A map turned, scaled and sheared apart (QR); none when it flips or flattens. */
const QR = (m: Matrix) => {
  const [sx, det] = [Math.hypot(m[0], m[1]), m[0] * m[3] - m[1] * m[2]]
  return sx > 1e-9 && det > 1e-9
    ? { sx, sy: det / sx, sh: (m[0] * m[2] + m[1] * m[3]) / (sx * sx), r: Math.atan2(m[1], m[0]) }
    : undefined
}
const lerp = (a: number, b: number, t: number): number => a * (1 - t) + b * t

/** Two transforms mixed at any `t`, past either end too: the parallax of a layer nearer than the world is over 1. */
const blend = (x: Matrix, y: Matrix, t: number): Matrix => {
  const [a, b] = [QR(x), QR(y)]
  if (a !== undefined && b !== undefined) {
    let dr = b.r - a.r
    if (dr > Math.PI) dr -= 2 * Math.PI
    else if (dr < -Math.PI) dr += 2 * Math.PI
    const [r, sx, sy, sh] = [a.r + dr * t, lerp(a.sx, b.sx, t), lerp(a.sy, b.sy, t), lerp(a.sh, b.sh, t)]
    const [ca, sa] = [Math.cos(r), Math.sin(r)]
    return [ca * sx, sa * sx, ca * sx * sh - sa * sy, sa * sx * sh + ca * sy, lerp(x[4], y[4], t), lerp(x[5], y[5], t)]
  }
  // dprint-ignore: the six entries
  return [lerp(x[0], y[0], t), lerp(x[1], y[1], t), lerp(x[2], y[2], t), lerp(x[3], y[3], t), lerp(x[4], y[4], t), lerp(x[5], y[5], t)]
}

/**
 * Two transforms mixed at `t`: turned, scaled and sheared apart by a QR decomposition, so that a half turn stays a turn
 * rather than collapsing through a point, and moved in a straight line. Exact at both ends; past them it carries on,
 * so a curve that overshoots turns and scales past its end too.
 */
export const mixMatrix = (x: Matrix, y: Matrix, t: number): Matrix => (t === 0 ? x : t === 1 ? y : blend(x, y, t))
