/**
 * Signals: values over time, pure and seekable. A signal has a length (`durationMs`, `duration`) and a value at every
 * time: `at` takes a `Duration.Input` (a number is ms) and parses it once; `sample` takes ms, for hot loops; `atFrame`
 * takes a whole frame and a rate (`Units.Fps`, exact as `[30000, 1001]`), its time worked out from the rate's integers so
 * nothing drifts. Outside its range a signal reads as its `Extrapolate` says: held (`clamp`, the default), carried on
 * (`extend`), wrapped (`wrap`) or the time itself (`identity`), Remotion's four.
 *
 * Numbers, points, colours (in OKLab), poses, keyframes, waves and a point along an outline; `computed` for one read
 * from others, lazily, a read of itself at a time it is being read at failing with `SignalError("Cycle")`. Signals
 * map, zip, delay, stretch, reverse, loop and slice; a combinator reads what it is built over, so its value outside
 * its range is that signal's, and carried on (`extend`) it reads that signal carried on. A curved signal carried on
 * goes on along its curve's end slope.
 *
 * @since 1.0.0
 * @stability unstable
 */
import * as Curve from "@effect-diagram/morph/Curve"
import * as Color from "@effect-diagram/scene/Color"
import type * as Look from "@effect-diagram/scene/Look"
import * as Scene from "@effect-diagram/scene/Scene"
import type * as Units from "@effect-diagram/scene/Units"
import * as Array from "effect/Array"
import type * as Duration from "effect/Duration"
import { dual } from "effect/Function"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import { type About, originAt } from "./internal/motion/curve.ts"
import * as S from "./internal/motion/signal.ts"

export { SignalError, TypeId } from "./internal/motion/signal.ts"
export type { Extrapolate, Signal } from "./internal/motion/signal.ts"

type Signal<A> = S.Signal<A>

/**
 * A curve by name or as data (`Look.CurveSpec`), or a curve itself (`@effect-diagram/morph/Curve`); `linear` unless
 * given, so a signal carried on (`extend`) is a line.
 */
export type CurveInput = Look.CurveSpec | Curve.Curve

/** Past either end a curve is carried on along its end's slope, so a signal extended (`extend`) goes on as it went. */
const CARRIED = { left: "extend", right: "extend" } as const

const ease = (curve: CurveInput | undefined, d: number): (x: number) => number => {
  if (curve === undefined || curve === "linear") return (x) => x
  const c = Curve.isCurve(curve) ? curve : Curve.fromSpec(curve)
  return (x) => c.sample(x, d, CARRIED)
}

/** The share of `d` that `ms` has reached; 1 for a signal with no length (0 before it). */
const shareOf = (ms: number, d: number): number => (d > 0 ? ms / d : ms < 0 ? 0 : 1)

const lerp = (a: number, b: number, t: number): number => a * (1 - t) + b * t

/** Whether a value is a signal. Total: any value may be asked. */
export const isSignal: (u: unknown) => u is Signal<unknown> = S.isSignal

/** The same value for `duration` (0 unless given). */
export const constant = <A>(value: A, duration?: Duration.Input): Signal<A> =>
  S.make(duration === undefined ? 0 : S.msOf(duration), () => value)

/** A number from `from` to `to` over `duration`, along `curve` (`linear` unless given). */
export const number = (
  from: number,
  to: number,
  options: { readonly duration: Duration.Input; readonly curve?: CurveInput | undefined }
): Signal<number> => {
  const d = S.msOf(options.duration)
  const c = ease(options.curve, d)
  return S.make(d, (ms) => lerp(from, to, c(shareOf(ms, d))))
}

/** A point from `from` to `to` over `duration`, along `curve`. */
export const point = (
  from: Scene.Point,
  to: Scene.Point,
  options: { readonly duration: Duration.Input; readonly curve?: CurveInput | undefined }
): Signal<Scene.Point> => {
  const d = S.msOf(options.duration)
  const c = ease(options.curve, d)
  return S.make(d, (ms) => {
    const t = c(shareOf(ms, d))
    return { x: lerp(from.x, to.x, t), y: lerp(from.y, to.y, t) }
  })
}

const mixed = (from: string, to: string, t: number, space: "oklab" | "oklch" | undefined): string =>
  Option.getOrElse(Color.mix(from, to, t, { space }), () => (t < 0.5 ? from : to))

/** A colour from `from` to `to` over `duration`, blended in OKLab (or OKLCH), along `curve`. */
export const color = (
  from: string,
  to: string,
  options: {
    readonly duration: Duration.Input
    readonly curve?: CurveInput | undefined
    readonly space?: "oklab" | "oklch" | undefined
  }
): Signal<string> => {
  const d = S.msOf(options.duration)
  const c = ease(options.curve, d)
  return S.make(d, (ms) => mixed(from, to, Number.clamp(c(shareOf(ms, d)), { minimum: 0, maximum: 1 }), options.space))
}

/** Colours at shares of `duration` (`at` from 0 to 1), blended in OKLab between them; the first and last held. */
export const colorRamp = (
  stops: ReadonlyArray<{ readonly at: number; readonly color: string }>,
  duration: Duration.Input
): Signal<string> => {
  const d = S.msOf(duration)
  const sorted = Array.sort(stops, Order.mapInput(Order.Number, (s: { readonly at: number }) => s.at))
  return S.make(d, (ms) => {
    const x = shareOf(ms, d)
    const first = sorted[0]
    if (first === undefined) return "transparent"
    if (x <= first.at) return first.color
    for (let i = 1; i < sorted.length; i++) {
      const a = sorted[i - 1] ?? first
      const b = sorted[i] ?? first
      if (x <= b.at) return mixed(a.color, b.color, b.at > a.at ? (x - a.at) / (b.at - a.at) : 1, "oklab")
    }
    return (sorted[sorted.length - 1] ?? first).color
  })
}

const scaleOf = (s: Scene.Pose["scale"]): readonly [number, number] =>
  s === undefined ? [1, 1] : typeof s === "number" ? [s, s] : s

/**
 * A pose from `from` to `to` over `duration`: moves, scales, turns and skews blended, and the point they are about,
 * along `curve`.
 */
export const pose = (
  from: Scene.Pose,
  to: Scene.Pose,
  options: { readonly duration: Duration.Input; readonly curve?: CurveInput | undefined }
): Signal<Scene.Pose> => {
  const d = S.msOf(options.duration)
  const c = ease(options.curve, d)
  const fs = scaleOf(from.scale)
  const ts = scaleOf(to.scale)
  const fk = from.skew ?? [0, 0]
  const tk = to.skew ?? [0, 0]
  const turns = (p: Scene.Pose, s: readonly [number, number], k: readonly [number, number]): About => ({
    origin: p.origin,
    turns: s[0] !== 1 || s[1] !== 1 || (p.rotate ?? 0) !== 0 || k[0] !== 0 || k[1] !== 0
  })
  const before = turns(from, fs, fk)
  const after = turns(to, ts, tk)
  return S.make(d, (ms) => {
    const t = c(shareOf(ms, d))
    const origin = originAt(before, after, t)
    const out: Scene.Pose = {
      x: lerp(from.x ?? 0, to.x ?? 0, t),
      y: lerp(from.y ?? 0, to.y ?? 0, t),
      scale: [lerp(fs[0], ts[0], t), lerp(fs[1], ts[1], t)],
      rotate: lerp(from.rotate ?? 0, to.rotate ?? 0, t),
      skew: [lerp(fk[0], tk[0], t), lerp(fk[1], tk[1], t)]
    }
    return origin === undefined ? out : { ...out, origin }
  })
}

/**
 * Values at shares of `duration` (`at` from 0 to 1), each reached along its own `curve` from the one before, blended
 * by `interpolate`; the first held before it and the last after.
 */
export const keyframes = <A>(
  frames: ReadonlyArray<{ readonly at: number; readonly value: A; readonly curve?: CurveInput | undefined }>,
  options: { readonly duration: Duration.Input; readonly interpolate: (a: A, b: A, t: number) => A }
): Signal<A> => {
  const d = S.msOf(options.duration)
  const sorted = Array.map(
    Array.sort(frames, Order.mapInput(Order.Number, (s: { readonly at: number }) => s.at)),
    (k) => ({ ...k, ease: ease(k.curve, d) })
  )
  return S.make(d, (ms) => {
    const x = shareOf(ms, d)
    const first = sorted[0]
    if (first === undefined) throw new S.SignalError({ reason: "InvalidDuration", detail: "keyframes need a frame" })
    if (x <= first.at) return first.value
    for (let i = 1; i < sorted.length; i++) {
      const a = sorted[i - 1] ?? first
      const b = sorted[i] ?? first
      if (x <= b.at) return options.interpolate(a.value, b.value, b.ease(b.at > a.at ? (x - a.at) / (b.at - a.at) : 1))
    }
    return (sorted[sorted.length - 1] ?? first).value
  })
}

/** A sine of `amplitude` (1) repeating every `period`, starting `phase` periods in; it lasts `duration` (a period). */
export const wave = (
  options: {
    readonly period: Duration.Input
    readonly amplitude?: number | undefined
    readonly phase?: number | undefined
    readonly duration?: Duration.Input | undefined
  }
): Signal<number> => {
  const period = S.msOf(options.period)
  const a = options.amplitude ?? 1
  const p = options.phase ?? 0
  const d = options.duration === undefined ? period : S.msOf(options.duration)
  return S.make(d, (ms) => (period > 0 ? a * Math.sin(2 * Math.PI * (ms / period + p)) : a * Math.sin(2 * Math.PI * p)))
}

/**
 * A point moving at even speed along an outline over `duration`, from share `from` (0) to share `to` (1) of its
 * length, along `curve`: where it is, its unit tangent and the tangent's angle in degrees.
 */
export const along = (
  outline: Scene.Outline,
  options: {
    readonly duration: Duration.Input
    readonly from?: number | undefined
    readonly to?: number | undefined
    readonly curve?: CurveInput | undefined
  }
): Signal<{ readonly point: Scene.Point; readonly tangent: Scene.Point; readonly angle: number }> => {
  const d = S.msOf(options.duration)
  const c = ease(options.curve, d)
  const from = options.from ?? 0
  const to = options.to ?? 1
  return S.make(d, (ms) => Scene.pointAt(outline, { share: lerp(from, to, c(shareOf(ms, d))) }))
}

/**
 * A signal read from others by `read`, lazily: nothing is read until it is. A read of itself at a time it is being
 * read at throws `SignalError("Cycle")`; a read of itself at another time (a recurrence) is fine.
 */
export const computed = <A>(duration: Duration.Input, read: (ms: number) => A): Signal<A> => {
  const reading = new Set<number>()
  return S.make(S.msOf(duration), (ms) => {
    if (reading.has(ms)) throw new S.SignalError({ reason: "Cycle", detail: `read again at ${ms} ms while reading it` })
    reading.add(ms)
    try {
      return read(ms)
    } finally {
      reading.delete(ms)
    }
  })
}

/** Each value mapped; the same length. `map(map(s, f), g)` reads as `map(s, (a) => g(f(a)))`. */
export const map: {
  <A, B>(f: (a: A) => B): (self: Signal<A>) => Signal<B>
  <A, B>(self: Signal<A>, f: (a: A) => B): Signal<B>
} = /*#__PURE__*/ dual(
  2,
  <A, B>(self: Signal<A>, f: (a: A) => B): Signal<B> => {
    const ext = S.extendedOf(self)
    return S.make(self.durationMs, (ms) => f(self.sample(ms)), "through", "through", (ms) => f(ext(ms)))
  }
)

/** Both values at each time, combined by `f`; as long as the longer. */
export const zipWith: {
  <A, B, C>(that: Signal<B>, f: (a: A, b: B) => C): (self: Signal<A>) => Signal<C>
  <A, B, C>(self: Signal<A>, that: Signal<B>, f: (a: A, b: B) => C): Signal<C>
} = /*#__PURE__*/ dual(
  3,
  <A, B, C>(self: Signal<A>, that: Signal<B>, f: (a: A, b: B) => C): Signal<C> => {
    const x = S.extendedOf(self)
    const y = S.extendedOf(that)
    return S.make(
      Math.max(self.durationMs, that.durationMs),
      (ms) => f(self.sample(ms), that.sample(ms)),
      "through",
      "through",
      (ms) => f(x(ms), y(ms))
    )
  }
)

/** Both values at each time, as a pair; as long as the longer. */
export const zip: {
  <B>(that: Signal<B>): <A>(self: Signal<A>) => Signal<readonly [A, B]>
  <A, B>(self: Signal<A>, that: Signal<B>): Signal<readonly [A, B]>
} = /*#__PURE__*/ dual(
  2,
  <A, B>(self: Signal<A>, that: Signal<B>): Signal<readonly [A, B]> => zipWith(self, that, (a, b) => [a, b] as const)
)

/** The same signal starting `by` later (earlier, when negative); longer (shorter) by as much. */
export const delay: {
  (by: Duration.Input): <A>(self: Signal<A>) => Signal<A>
  <A>(self: Signal<A>, by: Duration.Input): Signal<A>
} = /*#__PURE__*/ dual(2, <A>(self: Signal<A>, by: Duration.Input): Signal<A> => {
  const ms0 = S.msOf(by, "offset")
  const ext = S.extendedOf(self)
  return S.make(
    Math.max(0, self.durationMs + ms0),
    (ms) => self.sample(ms - ms0),
    "through",
    "through",
    (ms) => ext(ms - ms0)
  )
})

/** The same signal played `factor` times as long (a factor that isn't a positive number keeps it as it is). */
export const stretch: {
  (factor: number): <A>(self: Signal<A>) => Signal<A>
  <A>(self: Signal<A>, factor: number): Signal<A>
} = /*#__PURE__*/ dual(2, <A>(self: Signal<A>, factor: number): Signal<A> => {
  const k = globalThis.Number.isFinite(factor) && factor > 0 ? factor : 1
  const ext = S.extendedOf(self)
  return S.make(self.durationMs * k, (ms) => self.sample(ms / k), "through", "through", (ms) => ext(ms / k))
})

/** The same signal backward: its value at `t` is the original's at `durationMs − t`. */
export const reverse = <A>(self: Signal<A>): Signal<A> => {
  const d = self.durationMs
  const ext = S.extendedOf(self)
  return S.make(d, (ms) => self.sample(d - ms), "through", "through", (ms) => ext(d - ms))
}

/**
 * The signal played `count` times (forever unless given), each time from its start; after the last, its end held, or
 * carried on (`extend`), played on. A signal with no length holds its start. A loop of a loop is one of the product.
 */
export const loop: {
  (count?: number | "infinite"): <A>(self: Signal<A>) => Signal<A>
  <A>(self: Signal<A>, count?: number | "infinite"): Signal<A>
} = /*#__PURE__*/ dual(
  (args) => S.isSignal(args[0]),
  <A>(self: Signal<A>, count?: number | "infinite"): Signal<A> => {
    const d = self.durationMs
    // A signal with no end plays once forever already: looped, it is itself (`ms mod ∞` is NaN, read as 0).
    if (!globalThis.Number.isFinite(d)) return self
    const n = count === undefined || count === "infinite" ? Infinity : Math.max(0, Math.floor(count))
    if (d <= 0) return S.make(0, () => self.sample(0))
    const total = d * n
    const last = total - S.slackOf(d)
    const playing = (ms: number): A => self.sample(S.wrapped(ms, d))
    return S.make(total, (ms) => (ms >= last ? self.sample(d) : playing(ms)), "clamp", "clamp", playing)
  }
)

/** The part of a signal from `from` to `to`, starting at 0; its ends held outside it. */
export const slice: {
  (from: Duration.Input, to: Duration.Input): <A>(self: Signal<A>) => Signal<A>
  <A>(self: Signal<A>, from: Duration.Input, to: Duration.Input): Signal<A>
} = /*#__PURE__*/ dual(3, <A>(self: Signal<A>, from: Duration.Input, to: Duration.Input): Signal<A> => {
  const f = S.msOf(from, "offset")
  const t = S.msOf(to, "offset")
  const ext = S.extendedOf(self)
  return S.make(Math.max(0, t - f), (ms) => self.sample(f + ms), "clamp", "clamp", (ms) => ext(f + ms))
})

/**
 * The signal read differently outside its range: before its start as `left` says and after its end as `right`
 * says, each kept as it was unless given. A combinator's value outside reads through what it is built over.
 */
export const extrapolate: {
  (
    options: { readonly left?: S.Extrapolate | undefined; readonly right?: S.Extrapolate | undefined }
  ): <A>(self: Signal<A>) => Signal<A>
  <A>(
    self: Signal<A>,
    options: { readonly left?: S.Extrapolate | undefined; readonly right?: S.Extrapolate | undefined }
  ): Signal<A>
} = /*#__PURE__*/ dual(
  2,
  <A>(
    self: Signal<A>,
    options: { readonly left?: S.Extrapolate | undefined; readonly right?: S.Extrapolate | undefined }
  ): Signal<A> => {
    const impl = S.implOf(self)
    return S.make(impl.durationMs, impl.raw, options.left ?? impl.left, options.right ?? impl.right, impl.extended)
  }
)

/**
 * The value on frame `frame` (a whole number; rounded) at `fps`: at `frame × 1000 × den / num` ms, one division
 * of the rate's integers, so frame boundaries fall the same on every platform and nothing adds up to drift.
 */
export const atFrame: {
  (frame: number, fps: Units.Fps): <A>(self: Signal<A>) => A
  <A>(self: Signal<A>, frame: number, fps: Units.Fps): A
} = /*#__PURE__*/ dual(
  3,
  <A>(self: Signal<A>, frame: number, fps: Units.Fps): A => self.sample(S.frameTime(frame, fps))
)
