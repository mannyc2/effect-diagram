/**
 * A signal's core: a value for every time, its length in ms, and how it reads before its start and after its end
 * (`Extrapolate`). Times come in as `Duration.Input` once, at the edge (`msOf`), and are plain ms inside; frame
 * times come from a rate's integers each time (`frameTime`), never by adding up frame lengths.
 */
import * as Units from "@effect-diagram/scene/Units"
import * as Duration from "effect/Duration"
import type * as Inspectable from "effect/Inspectable"
import * as Option from "effect/Option"
import type * as Pipeable from "effect/Pipeable"
import * as Predicate from "effect/Predicate"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import { protoOf } from "./step.ts"

export const TypeId = "~effect-diagram/motion/Signal" as const
export type TypeId = typeof TypeId

/**
 * How a signal reads outside `[0, durationMs]` (Remotion's four): `clamp` holds the edge's value, `extend` keeps
 * reading its formula past the edge, `wrap` reads it again from the other end, and `identity` gives the time itself
 * in ms (a number signal's; any other holds the edge, as `clamp`).
 */
export type Extrapolate = "extend" | "clamp" | "identity" | "wrap"

/** How a signal reads outside its range as it keeps it: a mode, or (a combinator's own) through what it is built over. */
export type Mode = Extrapolate | "through"

/** A signal that can't be read: a `computed` read again at a time it is being read at, or a time or rate that isn't. */
export class SignalError extends /*#__PURE__*/ Schema.TaggedError<
  SignalError,
  { readonly "~effect-diagram/motion/SignalError": unique symbol }
>()("SignalError", {
  reason: /*#__PURE__*/ Schema.Literals(["Cycle", "InvalidDuration", "InvalidFps"]),
  detail: /*#__PURE__*/ Schema.optionalKey(Schema.String)
}) {
  override get message(): string {
    return this.detail === undefined ? this.reason : `${this.reason}: ${this.detail}`
  }
}

/** A value over time: pure, seekable, `Pipeable` and `Inspectable`. */
export interface Signal<out A> extends Pipeable.Pipeable, Inspectable.Inspectable {
  readonly [TypeId]: TypeId
  /** Its length in ms. */
  readonly durationMs: number
  /** Its length. */
  readonly duration: Duration.Duration
  /** The value at a time (`Duration.Input`: a number is ms), parsed once here. */
  readonly at: (time: Duration.Input) => A
  /** The value at `ms`: the kernel `at` parses into, for hot loops. */
  readonly sample: (ms: number) => A
}

/** A signal with what it reads inside its range and how it reads outside. */
export interface Impl<A> extends Signal<A> {
  readonly raw: (ms: number) => A
  /** Its formula carried on past its range (`extend`): a combinator's reads what it is built over carried on too. */
  readonly extended: (ms: number) => A
  readonly left: Mode
  readonly right: Mode
}

/** A time in ms from a `Duration.Input`, checked for its kind, or a `SignalError("InvalidDuration")` thrown. */
export const msOf = (input: Duration.Input, kind: Units.DurationKind = "clip"): number =>
  Result.getOrThrowWith(
    Units.millis(input, kind),
    (e) => new SignalError({ reason: "InvalidDuration", detail: e.message })
  )

/** A rate as its integers, checked: a `SignalError("InvalidFps")` thrown for one that isn't a positive rate. */
export const rateOf = (fps: Units.Fps): Units.Fps => {
  if (Option.isSome(Units.fpsRatio(fps))) return fps
  const [num, den] = Predicate.isNumber(fps) ? [fps, 1] : fps
  throw new SignalError({ reason: "InvalidFps", detail: `${num}/${den}` })
}

/** `Units.frameTime` at a rate checked first (`rateOf`). */
export const frameTime = (i: number, fps: Units.Fps): number => Units.frameTime(i, rateOf(fps))

/** `Units.frameCount` at a rate checked first (`rateOf`). */
export const frameCount = (durationMs: number, fps: Units.Fps): number => Units.frameCount(durationMs, rateOf(fps))

/**
 * How near a pass's end, in ms, is its end: a nanosecond, as times are kept to (less for a pass that is itself so
 * short). A frame's time and a pass's length are each the nearest float to a share of a rate, so the frame a pass
 * starts on can come out a hair before it.
 */
export const slackOf = (d: number): number => Math.min(1e-6, d * 1e-6)

/** How far into a pass of `d` ms, played over and over, a time is: from 0 up to `d`, the next pass's start not its end. */
export const wrapped = (ms: number, d: number): number => {
  if (!(d > 0)) return 0
  const into = ms - Math.floor(ms / d) * d
  return into < 0 || d - into <= slackOf(d) ? 0 : into
}

const outside = <A>(self: Impl<A>, mode: Mode, ms: number, edge: number): A => {
  switch (mode) {
    case "through":
      return self.raw(ms)
    case "clamp":
      return self.raw(edge)
    case "extend":
      return self.extended(ms)
    case "wrap":
      return self.raw(wrapped(ms, self.durationMs))
    case "identity": {
      const held = self.raw(edge)
      // oxlint-disable-next-line typescript/consistent-type-assertions -- the edge is a number, so A is number
      return (Predicate.isNumber(held) ? ms : held) as A
    }
  }
}

const json = (self: Impl<unknown>) => ({
  _id: "Signal",
  durationMs: self.durationMs,
  left: self.left,
  right: self.right
})

const Proto = /*#__PURE__*/ protoOf(json, { [TypeId]: TypeId })

/**
 * A signal of `durationMs` reading `raw` inside its range, `left` before it and `right` after it; `extended` past it
 * when carried on (`raw` itself unless given).
 */
export const make = <A>(
  durationMs: number,
  raw: (ms: number) => A,
  left: Mode = "clamp",
  right: Mode = "clamp",
  extended: (ms: number) => A = raw
): Impl<A> => {
  const d = Number.isNaN(durationMs) ? 0 : Math.max(0, durationMs)
  const self: Impl<A> = Object.assign(Object.create(Proto), {
    durationMs: d,
    duration: Number.isFinite(d) ? Duration.millis(d) : Duration.infinity,
    raw,
    extended,
    left,
    right,
    sample: (ms: number): A =>
      Number.isNaN(ms) ? raw(0) : ms < 0 ? outside(self, left, ms, 0) : ms > d ? outside(self, right, ms, d) : raw(ms),
    at: (time: Duration.Input): A => self.sample(msOf(time, "offset"))
  })
  return self
}

/** Whether a value is a signal. Total: any value may be asked. */
export const isSignal = (u: unknown): u is Signal<unknown> => Predicate.hasProperty(u, TypeId) && u[TypeId] === TypeId

const isImpl = <A>(self: Signal<A>): self is Impl<A> =>
  Predicate.hasProperty(self, "raw") && Predicate.isFunction(self.raw)

/** A signal's own reading and extrapolation: a signal not made here reads through its `sample`. */
export const implOf = <A>(self: Signal<A>): Impl<A> =>
  isImpl(self) ? self : make(self.durationMs, self.sample, "through", "through")

/** A signal read past its range as carried on (`extend`): its formula, a combinator's through its sources'. */
export const extendedOf = <A>(self: Signal<A>): (ms: number) => A => implOf(self).extended
