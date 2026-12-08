/**
 * Motion's numbers: a value moves as `a·(1 − t) + b·t`, which lands on `b` exactly, and an easing curve turns a share
 * of a motion's time into a share of its way. Pure, as every part of motion is but `Motion.ts`'s clock.
 */
import type * as Motion from "./motionTypes.ts"

/** Exact at both ends: `lerp(a, b, 1) === b` for every finite pair (today's `a + (b − a)·t` misses on 16.43%). */
export const lerp = (a: number, b: number, t: number): number => a * (1 - t) + b * t
export const clamp01 = (x: number): number => (x <= 0 ? 0 : x >= 1 ? 1 : x)
/** A time or rate an option gave: at least 0 when finite, else `fallback`. */
export const nonNeg = (x: number | undefined, fallback: number): number =>
  x !== undefined && Number.isFinite(x) ? Math.max(0, x) : fallback

/** CSS cubic-bezier timing: x(s) solved by bisection, monotone for control points in [0, 1]. */
const bezier = ([x1, y1, x2, y2]: readonly [number, number, number, number]) => (x: number): number => {
  const at = (a: number, b: number, s: number) => 3 * a * s * (1 - s) ** 2 + 3 * b * s * s * (1 - s) + s ** 3
  let [lo, hi] = [0, 1]
  for (let i = 0; i < 30; i++) [lo, hi] = at(x1, x2, (lo + hi) / 2) < x ? [(lo + hi) / 2, hi] : [lo, (lo + hi) / 2]
  return x <= 0 ? 0 : x >= 1 ? 1 : at(y1, y2, (lo + hi) / 2)
}
const settle = (x: number) => (1 - (1 + 9 * clamp01(x)) * Math.exp(-9 * clamp01(x))) / (1 - 10 * Math.exp(-9))
const CURVES = { ease: [0.25, 0.1, 0.25, 1], "ease-in-out": [0.42, 0, 0.58, 1] } as const

/** The curve a transition's `easing` names (default `ease-in-out`); `spring` settles critically damped. */
export const easing = (name: Motion.TransitionOptions["easing"] = "ease-in-out"): (x: number) => number =>
  name === "linear" ? clamp01 : name === "spring" ? settle : bezier(CURVES[name])
