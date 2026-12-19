/**
 * Motion's numbers: a value moves as `a·(1 − t) + b·t`, which lands on `b` exactly; and a curve, from
 * `@effect-diagram/morph/Curve`, as the function from a share of the time to a share of the way that motion's
 * timelines call per frame. Pure, as every part of motion is but `Motion.ts`'s clock.
 */
import * as Curve from "@effect-diagram/morph/Curve"
import type * as Look from "@effect-diagram/scene/Look"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as String from "effect/String"

/** Exact at both ends: `lerp(a, b, 1) === b` for every finite pair (today's `a + (b − a)·t` misses on 16.43%). */
export const lerp = (a: number, b: number, t: number): number => a * (1 - t) + b * t
export const clamp01 = (x: number): number => (x <= 0 ? 0 : x >= 1 ? 1 : x)
/** A time or rate an option gave: at least 0 when finite, else `fallback`. */
export const nonNeg = (x: number | undefined, fallback: number): number =>
  x !== undefined && Number.isFinite(x) ? Math.max(0, x) : fallback

/**
 * The function a curve is, or names as data (`ease-in-out` unless given), held to its ends outside 0 to 1; a spring
 * given in Hz or as physics runs over `duration` ms.
 */
export const curveOf = (c: Curve.Curve | Look.CurveSpec | undefined, duration: number): (x: number) => number => {
  const curve = c === undefined ? Curve.easeInOut : Curve.isCurve(c) ? c : Curve.fromSpec(c)
  const ms = nonNeg(duration, 0)
  return (x) => curve.sample(x, ms)
}

const isPoint = (o: Scene.Origin): o is Scene.Point => typeof o === "object" && "x" in o

/** A named spot of a box, or a share of it, as its share. */
const shareOf = (o: Exclude<Scene.Origin, Scene.Point>): readonly [number, number] => {
  if (typeof o !== "string") return o
  const at = (low: string, high: string) => (String.includes(low)(o) ? 0 : String.includes(high)(o) ? 1 : 0.5)
  return [at("left", "right"), at("top", "bottom")]
}

/** An origin, and whether the pose it is of turns, scales or skews, so that where the origin is matters. */
export interface About {
  readonly origin: Scene.Origin | undefined
  readonly turns: boolean
}

/**
 * The origin `t` of the way from one pose to the next, so what they hold never jumps where the one gives way to the
 * other: the other's throughout where one only moves, being the same about any; two shares of the box, or two points,
 * a share of the way between; a share and a point, which have no middle without the box, the next's.
 */
export const originAt = (from: About, to: About, t: number): Scene.Origin | undefined => {
  if (from.turns !== to.turns) return from.turns ? from.origin : to.origin
  if (!from.turns || from.origin === to.origin) return to.origin ?? from.origin
  const a = from.origin ?? "center"
  const b = to.origin ?? "center"
  if (isPoint(a) || isPoint(b)) return isPoint(a) && isPoint(b) ? { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t) } : b
  const [u, v] = shareOf(a)
  const [x, y] = shareOf(b)
  return u === x && v === y ? b : [lerp(u, x, t), lerp(v, y, t)]
}
