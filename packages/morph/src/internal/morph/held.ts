/**
 * How marks and groups are held, blended: their transforms and their poses, each read once and averaged by weight.
 *
 * A transform is taken apart into a turn, two scales and a shear (`R(θ)·S`, by a QR decomposition), the turns
 * unwrapped about an anchor's (the shortest way round unless asked otherwise), and put back together at the mean; the
 * shift moves in a straight line. A half turn stays a turn of the same area instead of collapsing through a point, as
 * averaging the six entries would. A map that flips or flattens has no such parts, so a blend with one averages the
 * entries.
 *
 * A pose's turn is taken as it is written, never the short way round, so a spin past a half turn stays a spin; a field
 * left out stands for none. The point it turns about moves too, across the poses that turn, scale or skew: a pose that
 * only moves is the same about any. Plain.
 */
import * as Geometry from "@effect-diagram/scene/Geometry"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as String from "effect/String"
import { meanAt, meansOf, type Numbers, sameList } from "./mean.ts"

type Matrix = Scene.Matrix

/** How transforms blend: polar unless `"matrix"`, turns the shortest way round unless `"literal"`, about `anchor`. */
export interface TransformOptions extends Geometry.MixOptions {
  readonly anchor?: number | undefined
}

const matrixOf = ([a = 1, b = 0, c = 0, d = 1, e = 0, f = 0]: Numbers): Matrix => [a, b, c, d, e, f]

/** A transform in its parts (`Geometry.polar`), its shift last; none when it flips or flattens. */
const partsOf = (m: Matrix): Option.Option<Numbers> =>
  Option.map(Option.fromUndefinedOr(Geometry.polar(m)), ({ r, sh, sx, sy }) => [r, sx, sy, sh, m[4], m[5]])

/** The transform of the parts `partsOf` gives, turned by `r`. */
const assembled = (r: number, [, sx = 1, sy = 1, sh = 0, tx = 0, ty = 0]: Numbers): Matrix =>
  Geometry.fromPolar({ r, sx, sy, sh }, tx, ty)

/**
 * Transforms read once, to be blended by weight (the first of them when the weights sum to none, the only one that
 * weighs exactly), their turns unwrapped about the one at `anchor`.
 */
export const transformsOf = (
  ms: ReadonlyArray<Matrix>
): (weights: Numbers, options?: TransformOptions, anchor?: number) => Matrix => {
  const entries = meansOf(ms)
  const parts = Option.getOrUndefined(Option.map(Option.all(Array.map(ms, partsOf)), (rows) => meansOf(rows)))
  return (weights, options, anchor = options?.anchor ?? 0) => {
    let sum = 0
    let weighing = 0
    let one = ms[0] ?? Geometry.ID
    for (const [i, m] of ms.entries()) {
      const w = weights[i] ?? 0
      if (w !== 0 && weighing++ === 0) one = m
      sum += w
    }
    if (!(sum > 0)) return ms[0] ?? Geometry.ID
    if (weighing === 1) return one
    if (parts === undefined || options?.transform === "matrix") return matrixOf(meanAt(entries, weights))
    const mean = meanAt(parts, weights)
    if (options?.rotation === "literal") return assembled(mean[0] ?? 0, mean)
    const base = (parts.rows[anchor] ?? parts.own)[0] ?? 0
    const unwrapped = (all: number, [r = 0]: Numbers, i: number) =>
      all + Geometry.shortestTurn(r - base) * ((weights[i] ?? 0) / sum)
    return assembled(Array.reduce(parts.rows, base, unwrapped), mean)
  }
}

const isPoint = (o: Scene.Origin): o is Scene.Point => typeof o === "object" && "x" in o

/** An origin as numbers: a point, or its share of the box. */
const spotOf = (origin: Scene.Origin): Numbers => {
  if (typeof origin !== "string") return isPoint(origin) ? [origin.x, origin.y] : origin
  const at = (low: string, high: string) => String.includes(low)(origin) ? 0 : String.includes(high)(origin) ? 1 : 0.5
  return [at("left", "right"), at("top", "bottom")]
}

const FIELDS = ["x", "y", "scale", "rotate", "skew"] as const

const NONE: Scene.Pose = {}

/** What holds a pose. */
interface Posed {
  readonly pose?: Scene.Pose | undefined
}

/**
 * Poses read once, `base`'s among them, to be blended by weight in the fields some give; none when all are alike. What
 * no blend makes (an origin between a point and a share of the box) is the base's.
 */
export const posesOf = (list: ReadonlyArray<Posed>, base: Posed): ((weights: Numbers) => Scene.Pose) | undefined => {
  if (Array.every(list, (o) => o.pose === base.pose)) return undefined
  const poses = Array.map(list, (o) => o.pose ?? NONE)
  const means = meansOf(Array.map(poses, ({ rotate = 0, scale = 1, skew = [0, 0], x = 0, y = 0 }): Numbers => [
    x,
    y,
    ...(typeof scale === "number" ? [scale, scale] : scale),
    rotate,
    ...skew
  ]))
  const gives = new Set(Array.filter(FIELDS, (k) => Array.some(poses, (p) => p[k] !== undefined)))
  const even = Array.every(means.rows, (r) => r[2] === r[3])
  // Where a pose turns about matters only when it turns, scales or skews.
  const turning = Array.filter(Array.makeBy(poses.length, (j) => j), (j) => {
    const [, , sx, sy, ...turns] = means.rows[j] ?? []
    return sx !== 1 || sy !== 1 || Array.some(turns, (v) => v !== 0)
  })
  const origins = Array.map(turning, (j): Scene.Origin => poses[j]?.origin ?? "center")
  const points = Array.every(origins, isPoint)
  const blends = turning.length > 0 && (points || !Array.some(origins, isPoint))
  const spots = meansOf(Array.map(origins, spotOf), undefined, turning)
  const still = blends ? poses[turning[0] ?? 0]?.origin : base.pose?.origin
  const moves = blends && !spots.still
  if (!moves && means.still && still === base.pose?.origin) return undefined
  const originAt = (weights: Numbers): Scene.Origin => {
    const [x = 0.5, y = 0.5] = meanAt(spots, weights)
    return points ? { x, y } : [x, y]
  }
  return (weights) => {
    const [x = 0, y = 0, sx = 1, sy = 1, rotate = 0, kx = 0, ky = 0] = meanAt(means, weights)
    const origin = moves ? originAt(weights) : still
    return {
      ...(gives.has("x") && { x }),
      ...(gives.has("y") && { y }),
      ...(gives.has("scale") && { scale: even ? sx : [sx, sy] as const }),
      ...(gives.has("rotate") && { rotate }),
      ...(gives.has("skew") && { skew: [kx, ky] as const }),
      ...(origin !== undefined && { origin })
    }
  }
}

/** What holds marks or groups at any weights: only what they differ in. */
export type Holding = (weights: Numbers, options: TransformOptions) => Pick<Scene.Mark, "transform" | "pose">

/** How marks or groups are held, one with no transform standing still; none where all are held as `base` is. */
export const holdingOf = (
  list: ReadonlyArray<Posed & { readonly transform?: Matrix | undefined }>,
  base: Posed,
  anchor: number
): Holding | undefined => {
  const transform = Array.every(list, (o) => sameList(o.transform, list[0]?.transform))
    ? undefined
    : transformsOf(Array.map(list, (o) => o.transform ?? Geometry.ID))
  const pose = posesOf(list, base)
  return transform === undefined && pose === undefined ? undefined : (weights, options) => ({
    ...(transform !== undefined && { transform: transform(weights, options, anchor) }),
    ...(pose !== undefined && { pose: pose(weights) })
  })
}
