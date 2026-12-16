/**
 * Motion's numbers: a value moves as `a·(1 − t) + b·t`, which lands on `b` exactly; and a curve, from
 * `@effect-diagram/morph/Curve`, as the function from a share of the time to a share of the way that motion's
 * timelines call per frame. Pure, as every part of motion is but `Motion.ts`'s clock.
 */
import * as Curve from "@effect-diagram/morph/Curve"
import type * as Look from "@effect-diagram/scene/Look"

/** Exact at both ends: `lerp(a, b, 1) === b` for every finite pair (today's `a + (b − a)·t` misses on 16.43%). */
export const lerp = (a: number, b: number, t: number): number => a * (1 - t) + b * t
export const clamp01 = (x: number): number => (x <= 0 ? 0 : x >= 1 ? 1 : x)
/** A time or rate an option gave: at least 0 when finite, else `fallback`. */
export const nonNeg = (x: number | undefined, fallback: number): number =>
  x !== undefined && Number.isFinite(x) ? Math.max(0, x) : fallback

/** Whether a curve is a spring (a live timeline carries a spring's velocity through an interruption). */
export const isSpring = (curve: Curve.Curve | Look.CurveSpec | undefined): boolean => {
  const c = Curve.isCurve(curve)
    ? (typeof curve.spec === "object" && curve.spec._tag === "Custom" ? undefined : curve.spec)
    : curve
  return c === "spring" || c === "snappy" || c === "bouncy" || c === "gentle" ||
    (typeof c === "object" && (c._tag === "Spring" || c._tag === "SpringPhysics"))
}

/**
 * The function a curve is, or names as data (`ease-in-out` unless given), held to its ends outside 0 to 1; a spring
 * given in Hz or as physics runs over `duration` ms.
 */
export const curveOf = (c: Curve.Curve | Look.CurveSpec | undefined, duration: number): (x: number) => number => {
  const curve = c === undefined ? Curve.easeInOut : Curve.isCurve(c) ? c : Curve.fromSpec(c)
  const ms = nonNeg(duration, 0)
  return (x) => curve.sample(x, ms)
}
