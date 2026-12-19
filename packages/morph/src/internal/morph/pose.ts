/**
 * Poses blended: each read once into the numbers it holds a mark or a group by (a move, two scales, a turn, two
 * skews), one left out standing for none, and averaged by weight. A turn is taken as it is written, never the short
 * way round, so a spin past a half turn stays a spin. The point it turns about moves too, across the poses that turn,
 * scale or skew: a pose that only moves is the same about any. Plain.
 */
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as String from "effect/String"
import { meanOf, sameNumbers } from "./marks.ts"

type Numbers = ReadonlyArray<number>

/** Poses read to be blended at any weights. */
export interface Posed {
  /** Each pose's numbers: x, y, its two scales, its turn and its two skews. */
  readonly rows: ReadonlyArray<Numbers>
  /** Each row's place among the weights. */
  readonly places: ReadonlyArray<number>
  /** The fields some pose gives, so a blend writes no other. */
  readonly gives: ReadonlySet<keyof Scene.Pose>
  /** Whether every pose scales alike both ways, so a blend gives one scale. */
  readonly even: boolean
  /** The points they turn about, of the poses that turn, and how a blend of them is written. */
  readonly origins: Origins
}

/** The origins of the poses that turn: their numbers, all shares of the box or all points; or one origin for all. */
type Origins =
  | { readonly _tag: "One"; readonly origin: Scene.Origin | undefined }
  | { readonly _tag: "Share"; readonly rows: ReadonlyArray<Numbers>; readonly places: ReadonlyArray<number> }
  | { readonly _tag: "Point"; readonly rows: ReadonlyArray<Numbers>; readonly places: ReadonlyArray<number> }

/** Where poses turn about, told apart by tag. */
const { $is: isOrigins } = /*#__PURE__*/ Data.taggedEnum<Origins>()

/** One origin, every pose's. */
const isOne = /*#__PURE__*/ isOrigins("One")

/** Shares of a box, blended. */
const isShare = /*#__PURE__*/ isOrigins("Share")

const FIELDS = ["x", "y", "scale", "rotate", "skew"] as const

const NONE: Scene.Pose = {}

const numbersOf = (p: Scene.Pose): Numbers => {
  const [sx, sy] = p.scale === undefined ? [1, 1] : typeof p.scale === "number" ? [p.scale, p.scale] : p.scale
  return [p.x ?? 0, p.y ?? 0, sx, sy, p.rotate ?? 0, p.skew?.[0] ?? 0, p.skew?.[1] ?? 0]
}

/** Whether a pose turns, scales or skews, so that where its origin is matters. */
const turns = ([, , sx, sy, rotate, kx, ky]: Numbers): boolean =>
  sx !== 1 || sy !== 1 || rotate !== 0 || kx !== 0 || ky !== 0

/** An origin as numbers: a named spot as its share of the box. */
const spotOf = (origin: Exclude<Scene.Origin, Scene.Point>): Numbers => {
  if (typeof origin !== "string") return origin
  const at = (low: string, high: string) => String.includes(low)(origin) ? 0 : String.includes(high)(origin) ? 1 : 0.5
  return [at("left", "right"), at("top", "bottom")]
}

const isPoint = (o: Scene.Origin): o is Scene.Point => typeof o === "object" && "x" in o

/** The origins of the poses at `places`; `own`, the base's, where they are one, or no blend is between them. */
const originsOf = (
  poses: ReadonlyArray<Scene.Pose>,
  places: ReadonlyArray<number>,
  own: Scene.Origin | undefined
): Origins => {
  const all = Array.map(places, (j): Scene.Origin => poses[j]?.origin ?? "center")
  const points = Array.filter(all, isPoint)
  const shares = Array.flatMap(all, (o) => (isPoint(o) ? [] : [spotOf(o)]))
  const rows = points.length === 0 ? shares : Array.map(points, (p): Numbers => [p.x, p.y])
  const [first] = rows
  if (first === undefined) return { _tag: "One", origin: own }
  // A point and a share of a box have no blend without the box: the base's own.
  if (rows.length < all.length) return { _tag: "One", origin: own }
  return Array.every(rows, (r) => sameNumbers(r, first))
    ? { _tag: "One", origin: poses[places[0] ?? 0]?.origin }
    : { _tag: points.length === 0 ? "Share" : "Point", rows, places }
}

/** The poses of marks or groups read once, `base`'s the one that keeps what no blend makes; none when all are alike. */
export const posedOf = (
  list: ReadonlyArray<{ readonly pose?: Scene.Pose | undefined }>,
  base: { readonly pose?: Scene.Pose | undefined }
): Posed | undefined => {
  if (Array.every(list, (o) => o.pose === base.pose)) return undefined
  const poses = Array.map(list, (o) => o.pose ?? NONE)
  const rows = Array.map(poses, numbersOf)
  const places = Array.makeBy(rows.length, (j) => j)
  const origins = originsOf(poses, Array.filter(places, (j) => turns(rows[j] ?? [])), base.pose?.origin)
  const own = numbersOf(base.pose ?? NONE)
  if (isOne(origins) && origins.origin === base.pose?.origin && Array.every(rows, (r) => sameNumbers(r, own))) {
    return undefined
  }
  return {
    rows,
    places,
    gives: new Set(Array.filter(FIELDS, (k) => Array.some(poses, (p) => p[k] !== undefined))),
    even: Array.every(rows, (r) => r[2] === r[3]),
    origins
  }
}

const originAt = (origins: Origins, weights: Numbers): Scene.Origin | undefined => {
  if (isOne(origins)) return origins.origin
  const [u = 0.5, v = 0.5] = meanOf(origins.rows, origins.places, weights, origins.rows[0] ?? [])
  return isShare(origins) ? [u, v] : { x: u, y: v }
}

/** The poses' mean at `weights`, in the fields some of them give. */
export const poseAt = ({ even, gives, origins, places, rows }: Posed, weights: Numbers): Scene.Pose => {
  const [x = 0, y = 0, sx = 1, sy = 1, rotate = 0, kx = 0, ky = 0] = meanOf(rows, places, weights, rows[0] ?? [])
  const origin = originAt(origins, weights)
  return {
    ...(gives.has("x") && { x }),
    ...(gives.has("y") && { y }),
    ...(gives.has("scale") && { scale: even ? sx : [sx, sy] as const }),
    ...(gives.has("rotate") && { rotate }),
    ...(gives.has("skew") && { skew: [kx, ky] as const }),
    ...(origin !== undefined && { origin })
  }
}
