/**
 * Transforms blended in polar form: each map is taken apart into a turn, two scales and a shear (`R(θ)·S`, by a QR
 * decomposition), the turns unwrapped about an anchor's (the shortest way round unless asked otherwise), each part
 * averaged by weight, and the map put back together; the shift moves in a straight line. A half turn stays a turn of
 * the same area instead of collapsing through a point, as averaging the six entries would. A map that flips or
 * flattens has no such parts, so a blend with one averages the entries. Plain.
 */
import type * as Scene from "@effect-diagram/scene/Scene"
import { lerp } from "./curve.ts"

type Matrix = Scene.Matrix

/** The map that changes nothing. */
export const ID: Matrix = [1, 0, 0, 1, 0, 0]

/** How transforms blend: polar unless `"matrix"`, turns the shortest way round unless `"literal"`, about `anchor`. */
export interface TransformOptions {
  readonly transform?: "polar" | "matrix" | undefined
  readonly rotation?: "shortest" | "literal" | undefined
  readonly anchor?: number | undefined
}

interface Polar {
  readonly r: number
  readonly sx: number
  readonly sy: number
  readonly sh: number
}

/** A map turned, scaled and sheared apart (QR); none when it flips or flattens. */
const polar = (m: Matrix): Polar | undefined => {
  const [sx, det] = [Math.hypot(m[0], m[1]), m[0] * m[3] - m[1] * m[2]]
  return sx > 1e-9 && det > 1e-9
    ? { sx, sy: det / sx, sh: (m[0] * m[2] + m[1] * m[3]) / (sx * sx), r: Math.atan2(m[1], m[0]) }
    : undefined
}

/** A turn and its parts put back together, shifted by `tx`, `ty`. */
const compose = (p: Polar, tx: number, ty: number): Matrix => {
  const [c, s] = [Math.cos(p.r), Math.sin(p.r)]
  return [c * p.sx, s * p.sx, c * p.sx * p.sh - s * p.sy, s * p.sx * p.sh + c * p.sy, tx, ty]
}

/** `d` taken the shortest way round: in (−π, π]. */
const shortest = (d: number): number => (d > Math.PI ? d - 2 * Math.PI : d < -Math.PI ? d + 2 * Math.PI : d)

/** Each entry averaged by weight. */
const entries = (ms: ReadonlyArray<Matrix>, ws: ReadonlyArray<number>, sum: number): Matrix => {
  const at = (k: 0 | 1 | 2 | 3 | 4 | 5) => {
    let v = 0
    for (let i = 0; i < ms.length; i++) v += (ms[i]?.[k] ?? 0) * (ws[i] ?? 0)
    return v / sum
  }
  return [at(0), at(1), at(2), at(3), at(4), at(5)]
}

/**
 * Any number of transforms blended by weight (weights scaled to sum to one; the first transform when they sum to
 * none). Two blend exactly as `mix` blends them.
 */
export const blendMatrices = (
  ms: ReadonlyArray<Matrix>,
  ws: ReadonlyArray<number>,
  options?: TransformOptions
): Matrix => {
  let sum = 0
  for (let i = 0; i < ms.length; i++) sum += ws[i] ?? 0
  const first = ms[0] ?? ID
  if (!(sum > 0) || ms.length === 1) return first
  const one = sole(ws, ms.length)
  if (one !== undefined) return ms[one] ?? first
  const parts = options?.transform === "matrix" ? undefined : polars(ms)
  return parts === undefined ? entries(ms, ws, sum) : polarMean(parts, ms, ws, sum, options)
}

/** The one transform of nonzero weight, when only one has any: it is the blend, exactly. */
const sole = (ws: ReadonlyArray<number>, n: number): number | undefined => {
  let at: number | undefined
  for (let i = 0; i < n; i++) {
    if ((ws[i] ?? 0) === 0) continue
    if (at !== undefined) return undefined
    at = i
  }
  return at
}

/** Each transform in polar form; none when one flips or flattens. */
const polars = (ms: ReadonlyArray<Matrix>): ReadonlyArray<Polar> | undefined => {
  const parts: Array<Polar> = []
  for (const m of ms) {
    const p = polar(m)
    if (p === undefined) return undefined
    parts.push(p)
  }
  return parts
}

/** Polar parts averaged by weight, turns unwrapped about the anchor's; the shifts in a straight line. */
const polarMean = (
  parts: ReadonlyArray<Polar>,
  ms: ReadonlyArray<Matrix>,
  ws: ReadonlyArray<number>,
  sum: number,
  options: TransformOptions | undefined
): Matrix => {
  const anchor = parts[options?.anchor ?? 0] ?? parts[0]
  const base = anchor?.r ?? 0
  const literal = options?.rotation === "literal"
  let [r, sx, sy, sh, tx, ty] = [0, 0, 0, 0, 0, 0]
  for (let i = 0; i < parts.length; i++) {
    const [p, m, w] = [parts[i], ms[i], (ws[i] ?? 0) / sum]
    if (p === undefined || m === undefined) continue
    r += (literal ? p.r - base : shortest(p.r - base)) * w
    ;[sx, sy, sh, tx, ty] = [sx + p.sx * w, sy + p.sy * w, sh + p.sh * w, tx + m[4] * w, ty + m[5] * w]
  }
  return compose({ r: base + r, sx, sy, sh }, tx, ty)
}

/**
 * Two transforms mixed at `t`, past either end too (the parallax of a layer nearer than the world is over 1): turned,
 * scaled and sheared apart, so a half turn stays a turn, and moved in a straight line. Exact at both ends.
 */
export const mix = (x: Matrix, y: Matrix, t: number, options?: TransformOptions): Matrix => {
  if (t === 0) return x
  if (t === 1) return y
  const [a, b] = [polar(x), polar(y)]
  if (options?.transform === "matrix" || a === undefined || b === undefined) {
    // dprint-ignore: the six entries
    return [lerp(x[0], y[0], t), lerp(x[1], y[1], t), lerp(x[2], y[2], t), lerp(x[3], y[3], t), lerp(x[4], y[4], t), lerp(x[5], y[5], t)]
  }
  const dr = options?.rotation === "literal" ? b.r - a.r : shortest(b.r - a.r)
  return compose(
    { r: a.r + dr * t, sx: lerp(a.sx, b.sx, t), sy: lerp(a.sy, b.sy, t), sh: lerp(a.sh, b.sh, t) },
    lerp(x[4], y[4], t),
    lerp(x[5], y[5], t)
  )
}
