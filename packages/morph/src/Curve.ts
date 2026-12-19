/**
 * Curves: how a share of a motion's time becomes a share of its way. A `Curve` is executable: `sample(x)` gives the
 * share of the way at `x` of the time, and outside 0 to 1 it follows `Extrapolate` as Remotion's `interpolate` does
 * (`clamp` unless asked). A curve is made from its data (`fromSpec`, the `Look.CurveSpec` a look keeps) or written
 * here: a CSS Bezier, CSS `steps()`, a spring, or any function (`custom`).
 *
 * A spring curve is the spring itself from 0 to 1 over the motion's time, with what is left of it at the end taken out
 * along a smoothstep, flat at both ends: it lands on 1 exactly and starts at the spring's own velocity, with no kink.
 * A spring is written by its natural frequency (Hz) and damping ratio, or as physics writes it (stiffness, damping,
 * mass); `normalizeSpring` turns the one into the other exactly.
 *
 * @since 1.0.0
 */
import * as Look from "@effect-diagram/scene/Look"
import * as Inspectable from "effect/Inspectable"
import type * as Pipeable from "effect/Pipeable"
import { pipeArguments } from "effect/Pipeable"
import * as Predicate from "effect/Predicate"
import type * as Schema from "effect/Schema"
import * as Curves from "./internal/morph/curve.ts"

/** A curve's brand: an own string key every curve carries. `isCurve` checks it. */
export const TypeId = "~effect-diagram/morph/Curve" as const

/** The type of a curve's brand. */
export type TypeId = typeof TypeId

/**
 * What a curve gives outside 0 to 1, as Remotion's `interpolate` takes it: `clamp` holds the end's value, `extend`
 * carries on along the end's slope, `identity` gives `x` itself, and `wrap` starts the curve over.
 */
export type Extrapolate = "extend" | "clamp" | "identity" | "wrap"

/** A spring by its natural frequency (Hz) and damping ratio, or as physics writes it: stiffness, damping and mass. */
export type SpringConfig =
  | {
    /** Its natural frequency, in Hz. */
    readonly frequency: number
    /** Its damping ratio: under 1 it overshoots, 1 lands without passing, over 1 creeps in. */
    readonly damping: number
    /** Its speed at the start, in shares of the way per second. */
    readonly velocity?: number | undefined
  }
  | {
    /** How hard it pulls toward its end, per unit of mass (k). */
    readonly stiffness: number
    /** How much it is held back (c); its damping ratio is c / (2 √(k m)). */
    readonly damping: number
    /** The mass it moves (1 unless given). */
    readonly mass?: number | undefined
    /** Its speed at the start, in shares of the way per second. */
    readonly velocity?: number | undefined
  }

/** A curve as data: `Look.CurveSpec`, the form a look keeps. */
export type CurveSpec = Look.CurveSpec

/** A spring as its natural frequency (Hz), damping ratio and start velocity, from either form of `SpringConfig`. */
export interface NormalizedSpring {
  /** Its natural frequency, in Hz. */
  readonly frequency: number
  /** Its damping ratio. */
  readonly damping: number
  /** Its speed at the start. */
  readonly velocity: number
}

/** How `sample` extrapolates before 0 (`left`) and after 1 (`right`): `clamp` for each unless given. */
export interface ExtrapolateOptions {
  /** Before 0. */
  readonly left?: Extrapolate | undefined
  /** After 1. */
  readonly right?: Extrapolate | undefined
}

/** An executable curve. Pipeable and inspectable. */
export interface Curve extends Pipeable.Pipeable, Inspectable.Inspectable {
  /** The curve's brand. */
  readonly [TypeId]: TypeId
  /** The data it was made from, or `Custom` when it was written as a function. */
  readonly spec: CurveSpec | { readonly _tag: "Custom" }
  /**
   * The share of the way at `x` of the time. A spring given in Hz or as physics runs over `durationMs` (1000 unless
   * given); outside 0 to 1 the curve follows `extrapolate`.
   */
  readonly sample: (x: number, durationMs?: number, extrapolate?: ExtrapolateOptions) => number
}

/** Whether a value is a curve. Total: any value may be asked. */
export const isCurve = (u: unknown): u is Curve => Predicate.hasProperty(u, TypeId) && u[TypeId] === TypeId

/** A curve's data as a Schema: `Look.CurveSpecSchema`. */
export const SpecSchema: Schema.Codec<CurveSpec> = Look.CurveSpecSchema

const json = (c: Curve) => ({ _id: "Curve", spec: c.spec })

const Proto = {
  pipe() {
    // oxlint-disable-next-line prefer-rest-params -- Effect's pipeArguments reads the arguments object
    return pipeArguments(this, arguments)
  },
  toJSON(this: Curve) {
    return json(this)
  },
  toString(this: Curve) {
    return Inspectable.toStringUnknown(json(this))
  },
  [Inspectable.NodeInspectSymbol](this: Curve) {
    return json(this)
  }
}

/**
 * The slopes of `f` at 0 and 1, worked out from inside alone, so a jump at an end itself (a step's) is no slope: three
 * points a step of 1e-4 apart, exact for any curve no more bent than a parabola there.
 */
const measured = (f: (x: number) => number): Curves.Slopes => {
  const h = 1e-4
  const rise = (at: (k: number) => number) => (5 * at(1) - 8 * at(2) + 3 * at(3)) / (2 * h)
  return [-rise((k) => f(k * h)), rise((k) => f(1 - k * h))]
}

/** `f` outside 0 to 1, by the mode asked, `slopes` its own at its ends. */
const outside = (
  f: (x: number) => number,
  x: number,
  mode: Extrapolate,
  slopes: () => Curves.Slopes
): number => {
  const end = x < 0 ? 0 : 1
  switch (mode) {
    case "clamp":
      return f(end)
    case "identity":
      return x
    case "extend":
      return f(end) + slopes()[end] * (x - end)
    case "wrap":
      return f(x - Math.floor(x))
  }
}

/**
 * A curve of a function of the duration, asked for at each sample: a curve keeps nothing between samples. Its end
 * slopes are the ones given, where its data says them, else measured.
 */
const make = (
  spec: Curve["spec"],
  of: (durationMs: number) => (x: number) => number,
  slopes?: (durationMs: number) => Curves.Slopes
): Curve => {
  const sample = (x: number, durationMs = 1000, extrapolate?: ExtrapolateOptions): number => {
    const f = of(durationMs)
    const own = () => slopes === undefined ? measured(f) : slopes(durationMs)
    if (x < 0) return outside(f, x, extrapolate?.left ?? "clamp", own)
    if (x > 1) return outside(f, x, extrapolate?.right ?? "clamp", own)
    return f(x)
  }
  return Object.assign(Object.create(Proto), { [TypeId]: TypeId, spec, sample })
}

/** The curve a curve's data names: its one function made here, or a timed spring's made for each duration asked. */
export const fromSpec = (spec: CurveSpec): Curve => {
  if (Curves.isTimed(spec)) return make(spec, (ms) => Curves.curveOf(spec, ms))
  const f = Curves.curveOf(spec, 0)
  const slopes = Curves.slopesOf(spec)
  return make(spec, () => f, slopes === undefined ? undefined : () => slopes)
}

/** The curve that moves evenly. */
export const linear: Curve = /*#__PURE__*/ fromSpec("linear")
/** CSS's `ease`. */
export const ease: Curve = /*#__PURE__*/ fromSpec("ease")
/** CSS's `ease-in`. */
export const easeIn: Curve = /*#__PURE__*/ fromSpec("ease-in")
/** CSS's `ease-out`. */
export const easeOut: Curve = /*#__PURE__*/ fromSpec("ease-out")
/** CSS's `ease-in-out`, the curve a transition takes unless given one. */
export const easeInOut: Curve = /*#__PURE__*/ fromSpec("ease-in-out")

/** CSS's `cubic-bezier(x1, y1, x2, y2)`: each x from 0 to 1. */
export const bezier = (x1: number, y1: number, x2: number, y2: number): Curve =>
  fromSpec({ _tag: "Bezier", points: [x1, y1, x2, y2] })

/**
 * A spring from 0 to 1 over the motion's time: `y(x) = 1 + s(x·T) − rest·(3x² − 2x³)`, so it starts at the spring's
 * own velocity (`y'(0) = T·v0`) and lands on 1 exactly.
 */
export const spring = (config: SpringConfig): Curve =>
  fromSpec(
    "stiffness" in config
      ? {
        _tag: "SpringPhysics",
        stiffness: config.stiffness,
        damping: config.damping,
        mass: config.mass,
        velocity: config.velocity
      }
      : { _tag: "Spring", frequency: config.frequency, damping: config.damping, velocity: config.velocity }
  )

/** CSS's `steps(count, jump)` (`"end"` unless given). */
export const steps = (count: number, jump?: "start" | "end" | "none" | "both"): Curve =>
  fromSpec({ _tag: "Steps", count, jump })

/** A curve of any function from a share of the time to a share of the way. */
export const custom = (sample: (x: number) => number): Curve => make({ _tag: "Custom" }, () => sample)

/**
 * A spring in either form as its natural frequency (Hz), damping ratio and velocity: physics' `{ stiffness: k,
 * damping: c, mass: m }` (m is 1 unless given) is `√(k/m) / 2π` Hz and `c / (2 √(k m))` exactly.
 */
export const normalizeSpring = (config: SpringConfig): NormalizedSpring => {
  const { v, w, z } = Curves.physical(config, config.velocity)
  return { frequency: w / (2 * Math.PI), damping: z, velocity: v }
}

/** A curve's end slopes, as it is carried on past each by 1. */
const slopesOf = (self: Curve, ms: number): Curves.Slopes => [
  self.sample(0, ms) - self.sample(-1, ms, { left: "extend" }),
  self.sample(2, ms, { right: "extend" }) - self.sample(1, ms)
]

/** A curve reversed: `1 − c(1 − x)`, so an ease-in becomes an ease-out. */
export const reverse = (self: Curve): Curve =>
  make({ _tag: "Custom" }, (ms) => (x) => 1 - self.sample(1 - x, ms), (ms) => {
    const [start, end] = slopesOf(self, ms)
    return [end, start]
  })

/** A curve out and back over 0 to 1: `c(1 − |2x − 1|)`, at its end halfway and back at its start at 1. */
export const mirror = (self: Curve): Curve =>
  make({ _tag: "Custom" }, (ms) => (x) => self.sample(1 - Math.abs(2 * x - 1), ms), (ms) => {
    const [start] = slopesOf(self, ms)
    return [2 * start, -2 * start]
  })
