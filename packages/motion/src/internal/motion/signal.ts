/**
 * A signal's core: a value for every time, its length in ms, and how it reads before its start and after its end
 * (`Extrapolate`). Times come in as `Duration.Input` once, at the edge (`msOf`), and are plain ms inside; frame
 * times come from a rate's integers each time (`frameTime`), never by adding up frame lengths.
 */
import * as Units from "@effect-diagram/scene/Units"
import * as Duration from "effect/Duration"
import * as Inspectable from "effect/Inspectable"
import type * as Pipeable from "effect/Pipeable"
import { pipeArguments } from "effect/Pipeable"
import * as Predicate from "effect/Predicate"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"

export const TypeId = "~effect-diagram/motion/Signal" as const
export type TypeId = typeof TypeId

/** Frames a second: a number (`60`, `29.97`) or an exact ratio of integers (`[30000, 1001]` for NTSC's 29.97). */
export type Fps = number | readonly [num: number, den: number]

/**
 * How a signal reads outside `[0, durationMs]` (Remotion's four): `clamp` holds the edge's value, `extend` keeps
 * reading its formula past the edge, `wrap` reads it again from the other end, and `identity` gives the time itself
 * in ms (a number signal's; any other holds the edge, as `clamp`).
 */
export type Extrapolate = "extend" | "clamp" | "identity" | "wrap"

/** A signal that can't be read: a `computed` read again at a time it is being read at, or a time or rate that isn't. */
// @effect-diagnostics-next-line schemaClassMissingBrand:off
export class SignalError extends /*#__PURE__*/ Schema.TaggedError<SignalError>()("SignalError", {
  reason: /*#__PURE__*/ Schema.Literals(["Cycle", "InvalidDuration", "InvalidFps"]),
  detail: /*#__PURE__*/ Schema.optionalKey(Schema.String)
}) {}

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
  readonly left: Extrapolate
  readonly right: Extrapolate
}

/** A time in ms from a `Duration.Input`, checked for its kind, or a `SignalError("InvalidDuration")` thrown. */
export const msOf = (input: Duration.Input, kind: Units.DurationKind = "clip"): number =>
  Result.getOrThrowWith(
    Units.millis(input, kind),
    (e) => new SignalError({ reason: "InvalidDuration", detail: e.message })
  )

/** A rate as its integers, checked: a `SignalError("InvalidFps")` thrown for one that isn't a positive rate. */
export const rateOf = (fps: Fps): { readonly num: number; readonly den: number } => {
  const [num, den] = Predicate.isNumber(fps) ? [fps, 1] : fps
  if (!Number.isFinite(num) || !Number.isFinite(den) || num <= 0 || den <= 0) {
    throw new SignalError({ reason: "InvalidFps", detail: `${num}/${den}` })
  }
  return { num, den }
}

/**
 * The time of frame `i` in ms: `i × 1000 × den / num`, one division, so frame 9000 at `[30000, 1001]` is 300300 ms
 * exactly and a number rate gives what `i × 1000 / fps` gives.
 */
export const frameTime = (i: number, fps: Fps): number => {
  const { num, den } = rateOf(fps)
  return (Math.round(i) * 1000 * den) / num
}

/**
 * The frames that show `[0, durationMs]`: frame 0 to the first at or past the end (which shows the end). A length
 * that is a frame's own time (`frameTime`), off by the division's rounding, ends on that frame, not the next.
 */
export const frameCount = (durationMs: number, fps: Fps): number => {
  const { num, den } = rateOf(fps)
  const d = Number.isFinite(durationMs) && durationMs > 0 ? durationMs : 0
  const k = (d * num) / (1000 * den)
  const nearest = Math.round(k)
  return (Math.abs(k - nearest) <= 1e-12 * Math.max(1, k) ? nearest : Math.ceil(k)) + 1
}

const wrapped = (ms: number, d: number): number => (d > 0 ? ms - Math.floor(ms / d) * d : 0)

const outside = <A>(self: Impl<A>, mode: Extrapolate, ms: number, edge: number): A => {
  switch (mode) {
    case "clamp":
      return self.raw(edge)
    case "extend":
      return self.raw(ms)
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

const Proto = {
  [TypeId]: TypeId,
  pipe() {
    // oxlint-disable-next-line prefer-rest-params -- Effect's pipeArguments reads the arguments object
    return pipeArguments(this, arguments)
  },
  toJSON(this: Impl<unknown>) {
    return json(this)
  },
  toString(this: Impl<unknown>) {
    return Inspectable.toStringUnknown(json(this))
  },
  [Inspectable.NodeInspectSymbol](this: Impl<unknown>) {
    return json(this)
  }
}

/** A signal of `durationMs` reading `raw` inside its range, `left` before it and `right` after it. */
export const make = <A>(
  durationMs: number,
  raw: (ms: number) => A,
  left: Extrapolate = "clamp",
  right: Extrapolate = "clamp"
): Impl<A> => {
  const d = Number.isNaN(durationMs) ? 0 : Math.max(0, durationMs)
  const self: Impl<A> = Object.assign(Object.create(Proto), {
    durationMs: d,
    duration: Number.isFinite(d) ? Duration.millis(d) : Duration.infinity,
    raw,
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
  isImpl(self) ? self : make(self.durationMs, self.sample, "extend", "extend")
