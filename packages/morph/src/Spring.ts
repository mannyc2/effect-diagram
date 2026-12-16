/**
 * Springs, a channel at a time: a `Channel` is one value of any number of dimensions (a point, an angle, an opacity,
 * a colour in OKLab) with its velocity and the target it pulls toward. `step` moves it `dt` ms on in closed form and
 * never snaps, so two steps are one (`step(step(s, a), b)` is `step(s, a + b)`) and a dropped frame never changes its
 * path. Whether it has settled is asked apart (`isSettled`), by thresholds of the channel's own unit, never one
 * unit-blind 0.01; a caller that sees it settled commits the target with `snap`. `retarget` moves the target and keeps
 * the value and velocity exactly, so a redirected spring is C¹.
 *
 * @since 1.0.0
 */
import * as Array from "effect/Array"
import * as Equal from "effect/Equal"
import { dual } from "effect/Function"
import * as Hash from "effect/Hash"
import * as Predicate from "effect/Predicate"
import type * as Curve from "./Curve.ts"
import { normalizeSpring } from "./Curve.ts"
import { nonNeg, springStep } from "./internal/morph/curve.ts"

/** The physical unit of a channel, which sets when it has settled. */
export type Unit = "px" | "rad" | "opacity" | "scale" | "oklab"

/** When a channel has settled: within `value` of its target and slower than `velocity` per second. */
export interface Rest extends Equal.Equal {
  /** The most a settled value is from its target, in the channel's unit. */
  readonly value: number
  /** The most a settled velocity is, in the channel's unit per second. */
  readonly velocity: number
}

const RestProto = {
  [Equal.symbol](this: Rest, that: Equal.Equal): boolean {
    return Predicate.hasProperty(that, "value") && Predicate.hasProperty(that, "velocity") &&
      that.value === this.value && that.velocity === this.velocity
  },
  [Hash.symbol](this: Rest): number {
    return Hash.combine(Hash.number(this.value))(Hash.number(this.velocity))
  }
}

/** A rest threshold. */
const restOf = (value: number, velocity: number): Rest => Object.assign(Object.create(RestProto), { value, velocity })

/**
 * Each unit's rest: px 0.05 and 5 px/s, rad 0.001 and 0.01 rad/s, opacity 1/512 and 0.01 per second, scale 0.0001 and
 * 0.001 per second, OKLab 0.001 and 0.01 per second.
 */
export const rest: Readonly<Record<Unit, Rest>> = /*#__PURE__*/ (() => ({
  px: restOf(0.05, 5),
  rad: restOf(1e-3, 1e-2),
  opacity: restOf(1 / 512, 1e-2),
  scale: restOf(1e-4, 1e-3),
  oklab: restOf(1e-3, 1e-2)
}))()

/** One spring of any number of dimensions: `value`, `velocity` (per second) and `target` are as long as each other. */
export interface Channel {
  /** What it moves. */
  readonly key: string
  /** Its unit. */
  readonly unit: Unit
  /** Its spring. */
  readonly config: Curve.NormalizedSpring
  /** Where it is. */
  readonly value: ReadonlyArray<number>
  /** How fast it moves, per second. */
  readonly velocity: ReadonlyArray<number>
  /** Where it pulls toward. */
  readonly target: ReadonlyArray<number>
}

/** A channel at `value` pulling toward `target`, still unless `velocity` is given. */
export const channel = (options: {
  readonly key: string
  readonly unit: Unit
  readonly config: Curve.SpringConfig
  readonly value: ReadonlyArray<number>
  readonly target: ReadonlyArray<number>
  readonly velocity?: ReadonlyArray<number> | undefined
}): Channel => ({
  key: options.key,
  unit: options.unit,
  config: normalizeSpring(options.config),
  value: options.value,
  velocity: options.velocity ?? Array.map(options.value, () => 0),
  target: options.target
})

/** One dimension `t` s on; a value or velocity that is not finite lands on the target, still. */
const stepOne = (x: number, v: number, target: number, w: number, z: number, t: number): readonly [number, number] => {
  if (!Number.isFinite(x) || !Number.isFinite(v) || !Number.isFinite(target)) {
    return [Number.isFinite(target) ? target : 0, 0]
  }
  const [dx, dv] = springStep(x - target, v, w, z, t)
  return Number.isFinite(dx) && Number.isFinite(dv) ? [target + dx, dv] : [target, 0]
}

/**
 * The channel `dtMs` ms on, in closed form (`dtMs` under 0 is 0). It never snaps: `step(step(s, a), b)` is
 * `step(s, a + b)` within rounding.
 */
export const step: {
  (dtMs: number): (self: Channel) => Channel
  (self: Channel, dtMs: number): Channel
} = /*#__PURE__*/ dual(2, (self: Channel, dtMs: number): Channel => {
  const w = 2 * Math.PI * nonNeg(self.config.frequency, 0)
  const z = nonNeg(self.config.damping, 0)
  const t = nonNeg(dtMs, 0)
  const value: Array<number> = []
  const velocity: Array<number> = []
  for (let i = 0; i < self.value.length; i++) {
    const [x, v] = stepOne(self.value[i] ?? 0, self.velocity[i] ?? 0, self.target[i] ?? 0, w, z, t / 1000)
    value.push(x)
    velocity.push(v)
  }
  return { ...self, value, velocity }
})

/** The channel pulling toward a new target, its value and velocity kept exactly: C¹ by construction. */
export const retarget: {
  (target: ReadonlyArray<number>): (self: Channel) => Channel
  (self: Channel, target: ReadonlyArray<number>): Channel
} = /*#__PURE__*/ dual(2, (self: Channel, target: ReadonlyArray<number>): Channel => ({ ...self, target }))

/** Whether the channel has settled: every dimension within `threshold` (its unit's `rest` unless given). */
export const isSettled: {
  (threshold?: Rest): (self: Channel) => boolean
  (self: Channel, threshold?: Rest): boolean
} = /*#__PURE__*/ dual(
  (args) => isChannel(args[0]),
  (self: Channel, threshold?: Rest): boolean => {
    const r = threshold ?? rest[self.unit]
    for (let i = 0; i < self.value.length; i++) {
      const off = Math.abs((self.value[i] ?? 0) - (self.target[i] ?? 0))
      if (!(off <= r.value) || !(Math.abs(self.velocity[i] ?? 0) <= r.velocity)) return false
    }
    return true
  }
)

/** The channel on its target, still: what a caller commits once it has settled. */
export const snap = (self: Channel): Channel => ({
  ...self,
  value: self.target,
  velocity: Array.map(self.target, () => 0)
})

/** Whether a value is a channel (the fields it must have). */
const isChannel = (u: unknown): u is Channel =>
  Predicate.hasProperty(u, "unit") && Predicate.hasProperty(u, "value") && Predicate.hasProperty(u, "target") &&
  Predicate.hasProperty(u, "config")
