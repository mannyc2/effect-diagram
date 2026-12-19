/**
 * Transforms blended in polar form: each map is taken apart into a turn, two scales and a shear (`R(θ)·S`, by a QR
 * decomposition), the turns unwrapped about an anchor's (the shortest way round unless asked otherwise), each part
 * averaged by weight, and the map put back together; the shift moves in a straight line. A half turn stays a turn of
 * the same area instead of collapsing through a point, as averaging the six entries would. A map that flips or
 * flattens has no such parts, so a blend with one averages the entries. Plain.
 */
import * as Geometry from "@effect-diagram/scene/Geometry"
import type * as Scene from "@effect-diagram/scene/Scene"

type Matrix = Scene.Matrix
type Polar = Geometry.Polar

/** The map that changes nothing. */
export const ID: Matrix = Geometry.ID

/** How transforms blend: polar unless `"matrix"`, turns the shortest way round unless `"literal"`, about `anchor`. */
export interface TransformOptions extends Geometry.MixOptions {
  readonly anchor?: number | undefined
}

/** Each entry averaged by weight. */
const entries = (ms: ReadonlyArray<Matrix>, ws: ReadonlyArray<number>, sum: number): Matrix => {
  const at = (k: 0 | 1 | 2 | 3 | 4 | 5) => {
    let v = 0
    for (let i = 0; i < ms.length; i++) v += (ms[i]?.[k] ?? 0) * (ws[i] ?? 0)
    return v / sum
  }
  return [at(0), at(1), at(2), at(3), at(4), at(5)]
}

/** Transforms taken apart once, to be blended at any weights: none in polar form when one flips or flattens. */
export interface Apart {
  readonly ms: ReadonlyArray<Matrix>
  readonly parts: ReadonlyArray<Polar> | undefined
}

/** Transforms taken apart, for `blendApart`. */
export const apart = (ms: ReadonlyArray<Matrix>): Apart => ({ ms, parts: polars(ms) })

/** Transforms blended by weight, their polar parts asked for only where two or more weigh. */
const blended = (
  ms: ReadonlyArray<Matrix>,
  ws: ReadonlyArray<number>,
  options: TransformOptions | undefined,
  at: number | undefined,
  read: () => ReadonlyArray<Polar> | undefined
): Matrix => {
  let sum = 0
  for (let i = 0; i < ms.length; i++) sum += ws[i] ?? 0
  const first = ms[0] ?? ID
  if (!(sum > 0) || ms.length === 1) return first
  const one = sole(ws, ms.length)
  if (one !== undefined) return ms[one] ?? first
  const parts = options?.transform === "matrix" ? undefined : read()
  return parts === undefined ? entries(ms, ws, sum) : polarMean(parts, ms, ws, sum, options, at)
}

/**
 * Any number of transforms blended by weight (weights scaled to sum to one; the first transform when they sum to
 * none). Two blend exactly as `mix` blends them.
 */
export const blendMatrices = (
  ms: ReadonlyArray<Matrix>,
  ws: ReadonlyArray<number>,
  options?: TransformOptions
): Matrix => blended(ms, ws, options, options?.anchor, () => polars(ms))

/**
 * `blendMatrices` of transforms already taken apart (`apart`): the same blend, with nothing decomposed, its turns
 * unwrapped about the transform at `anchor` (the options' unless given).
 */
export const blendApart = (
  all: Apart,
  ws: ReadonlyArray<number>,
  options?: TransformOptions,
  anchor: number | undefined = options?.anchor
): Matrix => blended(all.ms, ws, options, anchor, () => all.parts)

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
    const p = Geometry.polar(m)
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
  options: TransformOptions | undefined,
  at: number | undefined
): Matrix => {
  const anchor = parts[at ?? 0] ?? parts[0]
  const base = anchor?.r ?? 0
  const literal = options?.rotation === "literal"
  let r = 0
  let sx = 0
  let sy = 0
  let sh = 0
  let tx = 0
  let ty = 0
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i]
    const m = ms[i]
    const w = (ws[i] ?? 0) / sum
    if (p === undefined || m === undefined) continue
    r += (literal ? p.r - base : Geometry.shortestTurn(p.r - base)) * w
    sx = sx + p.sx * w
    sy = sy + p.sy * w
    sh = sh + p.sh * w
    tx = tx + m[4] * w
    ty = ty + m[5] * w
  }
  return Geometry.fromPolar({ r: base + r, sx, sy, sh }, tx, ty)
}

/**
 * Two transforms mixed at `t`, past either end too (the parallax of a layer nearer than the world is over 1): turned,
 * scaled and sheared apart, so a half turn stays a turn, and moved in a straight line. Exact at both ends.
 */
export const mix: (x: Matrix, y: Matrix, t: number, options?: TransformOptions) => Matrix = Geometry.mix
