/**
 * The numbers under every curve: a value moves as `a·(1 − t) + b·t`, which lands on `b` exactly; a damped spring in
 * closed form; CSS's cubic Bezier and `steps()`; and the sprung curve, a spring from 0 to 1 that lands on 1 with what
 * is left of it taken out along a smoothstep, so its start keeps the spring's own velocity. Plain.
 */
import type * as Look from "@effect-diagram/scene/Look"
import * as Data from "effect/Data"
import * as Num from "effect/Number"
import * as Option from "effect/Option"

/** Exact at both ends: `lerp(a, b, 1) === b` for every finite pair. */
export const lerp = (a: number, b: number, t: number): number => a * (1 - t) + b * t
/** A share held to 0 to 1. */
export const clamp01 = (x: number): number => (x <= 0 ? 0 : x >= 1 ? 1 : x)
/** A time or rate an option gave: at least 0 when finite, else `fallback`. */
export const nonNeg = (x: number | undefined, fallback: number): number =>
  x !== undefined && Number.isFinite(x) ? Math.max(0, x) : fallback

/**
 * Just over critical damping (1 < z < 1.5), in hyperbolic form: `e^(−zwt) (x0 cosh γt + (v0 + zw x0) sinh(γt)/γ)`
 * with `γ = w √(z² − 1)`. The two-exponential form cancels there (its weights grow as 1/γ, of opposite signs).
 */
const nearCritical = (x0: number, v0: number, w: number, z: number, t: number): readonly [number, number] => {
  const g = w * Math.sqrt(z * z - 1)
  const zw = z * w
  const slow = Math.exp((-(w * w) / (zw + g)) * t)
  const fast = Math.exp(-(zw + g) * t)
  // e^(−zwt) cosh(γt), and e^(−zwt) sinh(γt) / γ: through Math.sinh while γt is small, so nothing cancels.
  const ec = (slow + fast) / 2
  const es = g * t < 1
    ? Math.exp(-zw * t) * Option.getOrElse(Num.divide(Math.sinh(g * t), g), () => t)
    : (slow - fast) / (2 * g)
  const b = v0 + zw * x0
  return [x0 * ec + b * es, v0 * ec + (g * g * x0 - zw * b) * es]
}

/** The offset from the target and the velocity `t` s later, for natural frequency `w` (rad/s) and damping ratio `z`. */
export const springStep = (x0: number, v0: number, w: number, z: number, t: number): readonly [number, number] => {
  if (w <= 0) return [x0 + v0 * t, v0]
  if (z < 1) {
    const wd = w * Math.sqrt(1 - z * z)
    const e = Math.exp(-z * w * t)
    const c = Math.cos(wd * t)
    const sn = Math.sin(wd * t)
    const b = (v0 + z * w * x0) / wd
    return [e * (x0 * c + b * sn), e * ((b * wd - z * w * x0) * c - (x0 * wd + z * w * b) * sn)]
  }
  if (z === 1) {
    const e = Math.exp(-w * t)
    const b = v0 + w * x0
    return [(x0 + b * t) * e, (v0 - w * b * t) * e]
  }
  if (z < 1.5) return nearCritical(x0, v0, w, z, t)
  const r2 = -w * (z + (z > 1e150 ? z : Math.sqrt(z * z - 1)))
  const finite = Number.isFinite(r2)
  const r1 = finite ? (w * w) / r2 : 0
  const c1 = !finite || r1 === r2 ? x0 : (v0 - r2 * x0) / (r1 - r2)
  const e1 = Math.exp(r1 * t)
  const e2 = finite ? Math.exp(r2 * t) : 0
  return [c1 * e1 + (x0 - c1) * e2, r1 * c1 * e1 + (e2 === 0 ? 0 : r2 * (x0 - c1) * e2)]
}

/** A cubic Bezier's coordinate at `s`, its ends at 0 and 1 and its control points at `a` and `b`. */
const cubicAt = (a: number, b: number, s: number): number => 3 * a * s * (1 - s) ** 2 + 3 * b * s * s * (1 - s) + s ** 3

/** How fast that coordinate changes at `s`. */
const cubicSlope = (a: number, b: number, s: number): number =>
  3 * a * (1 - s) ** 2 + 6 * (b - a) * s * (1 - s) + 3 * (1 - b) * s * s

/** A step under this ends the solve: Newton squares its error, so what is left is under a float's own. */
const SOLVED = 1e-12

/**
 * The `s` at which the Bezier's x (control points `a` and `b`, each 0 to 1, so it never turns back) is `x`: Newton's
 * steps, four to six of them for a curve as CSS writes one, held to the bracket the root lies in. A step that leaves
 * the bracket, or is over half the one before it (a slope near none), is a bisection instead, so it always lands.
 */
const solveX = (a: number, b: number, x: number): number => {
  let lo = 0
  let hi = 1
  let s = x
  let step = 1
  for (let i = 0; i < 100 && step >= SOLVED; i++) {
    const off = cubicAt(a, b, s) - x
    if (off === 0) break
    if (off < 0) lo = s
    else hi = s
    const newton = s - off / cubicSlope(a, b, s)
    // pattern-exception: PAT-04 — every step of every eased sample (bench: ease-in-out 169 ns a sample through Number.between, 31 ns native)
    // oxlint-disable-next-line effecttsgo/prefer-effect-number
    const next = newton >= lo && newton <= hi && Math.abs(newton - s) <= step / 2 ? newton : (lo + hi) / 2
    step = Math.abs(next - s)
    s = next
  }
  return s
}

/** CSS cubic-bezier timing: the y where its x is the time's share (`solveX`), monotone for control points in [0, 1]. */
export const bezier = ([x1, y1, x2, y2]: readonly [number, number, number, number]) => {
  const a = clamp01(x1)
  const b = clamp01(x2)
  return (x: number): number => (!(x > 0) ? 0 : x >= 1 ? 1 : cubicAt(y1, y2, solveX(a, b, x)))
}

/** A curve's slopes at its start and its end. */
export type Slopes = readonly [start: number, end: number]

/**
 * A cubic Bezier's slopes at its two ends, as CSS takes them: along the line from each end to the control point next to
 * it, the far one where that sits on the end; flat where the line stands upright.
 */
export const bezierSlopes = ([x1, y1, x2, y2]: readonly [number, number, number, number]): Slopes => {
  const a = clamp01(x1)
  const b = clamp01(x2)
  const from = a > 0 ? y1 / a : y1 !== 0 ? 0 : b > 0 ? y2 / b : y2 === 0 ? 1 : 0
  const to = b < 1 ? (1 - y2) / (1 - b) : y2 !== 1 ? 0 : a < 1 ? (1 - y1) / (1 - a) : y1 === 1 ? 1 : 0
  return [from, to]
}

/** The `"spring"` curve: a critically damped settle from 0 to 1 that lands on 1. */
export const settle = (x: number): number =>
  (1 - (1 + 9 * clamp01(x)) * Math.exp(-9 * clamp01(x))) / (1 - 10 * Math.exp(-9))

/** The smoothstep `3x² − 2x³`: 0 and flat at 0, 1 and flat at 1. */
const smoothstep = (x: number): number => x * x * (3 - 2 * x)

/**
 * A spring from 0 to 1 over `span` (its time in its own unit), starting at `v0` per unit: `1 + s(x·T) − rest·h(x)`,
 * what is left of it at the end (`rest`) taken out along the smoothstep `h`, flat at both ends. So `y(1)` is 1
 * exactly and `y'(0)` is the spring's own `T·v0`: no kink at the start.
 */
export const sprung = (z: number, w: number, v0: number, span: number) => {
  const end = springStep(-1, v0, w, z, span)[0]
  const rest = Number.isFinite(end) ? end : 0
  return (x: number): number => {
    if (x <= 0) return 0
    if (x >= 1) return 1
    const y = 1 + springStep(-1, v0, w, z, x * span)[0] - rest * smoothstep(x)
    return Number.isFinite(y) ? y : x
  }
}

/** CSS's `steps(count, jump)`: a jump at the start is taken at 0 itself. */
export const stepped = (count: number, jump: "start" | "end" | "none" | "both" = "end") => {
  const n = Math.max(1, Math.floor(Number.isFinite(count) ? count : 1))
  const intervals = jump === "none" ? n - 1 : jump === "both" ? n + 1 : n
  const [lift, over] = intervals > 0 ? [jump === "start" || jump === "both" ? 1 : 0, intervals] : [0, n]
  return (x: number): number => (x < 0 ? 0 : x >= 1 ? 1 : Math.min(1, (Math.floor(x * n) + lift) / over))
}

/** The named Beziers, as CSS writes them. */
export const BEZIERS = {
  ease: [0.25, 0.1, 0.25, 1],
  "ease-in": [0.42, 0, 1, 1],
  "ease-out": [0, 0, 0.58, 1],
  "ease-in-out": [0.42, 0, 0.58, 1],
  overshoot: [0.34, 1.56, 0.64, 1],
  anticipate: [0.6, -0.5, 0.25, 1]
} as const

/** The named springs, in their own time (the whole motion is 1): damping ratio and natural frequency. */
export const SPRINGS = { snappy: [0.82, 16], bouncy: [0.35, 18], gentle: [1, 6.5] } as const

/** A curve given as data, not by name. */
type CurveData = Exclude<Look.CurveSpec, string>

/** A curve given as data, told apart by tag. */
const { $is: isCurve } = /*#__PURE__*/ Data.taggedEnum<CurveData>()

/** A Bezier by its handles. */
const isBezier = /*#__PURE__*/ isCurve("Bezier")

/** Steps. */
const isSteps = /*#__PURE__*/ isCurve("Steps")

/** A spring in Hz. */
const isSpringHz = /*#__PURE__*/ isCurve("Spring")

/** A spring as physics. */
const isSpringPhysics = /*#__PURE__*/ isCurve("SpringPhysics")

/** Whether a curve is a spring (a live timeline carries a spring's velocity through an interruption). */
export const isSpring = (c: Look.CurveSpec | undefined): boolean =>
  c === "spring" || c === "snappy" || c === "bouncy" || c === "gentle" ||
  (typeof c === "object" && (isSpringHz(c) || isSpringPhysics(c)))

/** Whether a curve runs over its duration: a spring in Hz or as physics. Every other is one function of the share. */
export const isTimed = (c: Look.CurveSpec): boolean => typeof c === "object" && (isSpringHz(c) || isSpringPhysics(c))

/** The end slopes of a curve whose data gives them: a Bezier's, a line's, and none for steps, flat on every one. */
export const slopesOf = (c: Look.CurveSpec): Slopes | undefined => {
  if (typeof c === "object") {
    return isBezier(c)
      ? bezierSlopes(c.points)
      : isSteps(c)
      ? [0, 0]
      : undefined
  }
  if (c === "linear") return [1, 1]
  return c === "spring" || c === "snappy" || c === "bouncy" || c === "gentle" ? undefined : bezierSlopes(BEZIERS[c])
}

/** A spring given in either form as natural frequency (rad/s), damping ratio and start velocity. */
export const physical = (
  c: { readonly stiffness: number; readonly damping: number; readonly mass?: number | undefined } | {
    readonly frequency: number
    readonly damping: number
  },
  velocity: number | undefined
): { readonly w: number; readonly z: number; readonly v: number } => {
  const v = velocity !== undefined && Number.isFinite(velocity) ? velocity : 0
  if ("stiffness" in c) {
    // k, c and m as physics writes them: natural frequency √(k / m) rad/s, damping ratio c / (2 √(k m)).
    const k = nonNeg(c.stiffness, 0)
    const m = c.mass !== undefined && c.mass > 0 ? c.mass : 1
    return { w: Math.sqrt(k / m), z: k > 0 ? nonNeg(c.damping, 0) / (2 * Math.sqrt(k * m)) : 0, v }
  }
  return { w: 2 * Math.PI * nonNeg(c.frequency, 0), z: nonNeg(c.damping, 0), v }
}

/**
 * The function a curve names, from a share of the time to a share of the way (`ease-in-out` unless given); a spring
 * given in Hz or as physics runs over `duration` ms.
 */
export const curveOf = (c: Look.CurveSpec | undefined, duration: number): (x: number) => number => {
  if (c === undefined) return bezier(BEZIERS["ease-in-out"])
  if (typeof c === "object") {
    if (isBezier(c)) return bezier(c.points)
    if (isSteps(c)) return stepped(c.count, c.jump)
    const { v, w, z } = physical(c, c.velocity)
    return sprung(z, w, v, nonNeg(duration, 0) / 1000)
  }
  if (c === "linear") return clamp01
  if (c === "spring") return settle
  if (c === "snappy" || c === "bouncy" || c === "gentle") return sprung(SPRINGS[c][0], SPRINGS[c][1], 0, 1)
  return bezier(BEZIERS[c] ?? BEZIERS["ease-in-out"])
}
