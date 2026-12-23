/**
 * Frames on a rational rate: frame `i` is at `i / rate` seconds, worked out from the rate's integers each time,
 * never by adding up a frame's length, so frame 9000 at 30000/1001 is where it should be. Times are kept to the
 * nanosecond, as a `Duration` keeps them, so a frame's time read back from its `Duration` is the same number.
 */
import type * as Units from "@effect-diagram/scene/Units"
import * as Clock from "effect/Clock"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Rational from "effect/Rational"
import * as Stream from "effect/Stream"

/** Sixty frames a second: what plays that names no rate of its own. */
export const SIXTY = /*#__PURE__*/ Rational.makeUnsafe(60n, 1n)

/** A rate as given, at least one frame a second: exact, a pair of whole numbers as their ratio; none for no rate. */
export const rateOf = (fps: Units.Fps | undefined): Option.Option<Rational.Rational> => {
  const [num, den] = Predicate.isNumber(fps) ? [fps, 1] : fps ?? [0, 1]
  if (!(num > 0 && den > 0)) return Option.none()
  return Option.zipWith(
    Rational.fromNumber(Predicate.isNumber(fps) ? Math.max(1, num) : num),
    Rational.fromNumber(den),
    (n, d) => Rational.makeUnsafe(n.numerator * d.denominator, n.denominator * d.numerator)
  )
}

/** The time of frame `i`, in ns: `i × 10⁹ × denominator / numerator`, rounded once. */
export const frameNanos = (rate: Rational.Rational, i: number): bigint => {
  const scaled = BigInt(Math.max(0, Math.round(i))) * 1_000_000_000n * rate.denominator
  return (2n * scaled + rate.numerator) / (2n * rate.numerator)
}

/** The time of frame `i`, in ms, to the nanosecond: `i × 10⁹ × denominator / numerator` ns, rounded once. */
export const frameMillis = (rate: Rational.Rational, i: number): number => Number(frameNanos(rate, i)) / 1_000_000

/** A time in ms on the nanosecond a `Duration` keeps: what the time reads as once it has been one. */
export const onNanos = (ms: number): number => Number.isFinite(ms) ? Duration.toMillis(Duration.millis(ms)) : ms

/** One frame's length, in ms. */
export const frameLength = (rate: Rational.Rational): number =>
  Number(1000n * rate.denominator) / Number(rate.numerator)

/** The first frame at or after `ms`: the frame that first shows what happens then. */
export const frameAtOrAfter = (rate: Rational.Rational, ms: number): number => {
  if (!Number.isFinite(ms) || ms <= 0) return 0
  let i = Math.ceil((ms * Number(rate.numerator)) / (1000 * Number(rate.denominator)))
  while (i > 0 && frameMillis(rate, i - 1) >= ms) i--
  while (frameMillis(rate, i) < ms) i++
  return i
}

/** The frame showing `ms`: the last frame at or before it. */
export const frameAt = (rate: Rational.Rational, ms: number): number => {
  if (!Number.isFinite(ms) || ms <= 0) return 0
  const i = frameAtOrAfter(rate, ms)
  return frameMillis(rate, i) > ms ? i - 1 : i
}

/** `ms` moved to the first frame at or after it. */
export const snap = (rate: Rational.Rational, ms: number): number => frameMillis(rate, frameAtOrAfter(rate, ms))

/** Frames as each comes due on the `Clock`, to the whole ms (a clock's grain), from when the stream is read. */
export const paced = (rate: Rational.Rational, frames: Stream.Stream<number>): Stream.Stream<number> =>
  Stream.unwrap(
    Effect.map(Clock.currentTimeMillis, (start) =>
      Stream.tap(frames, (i) =>
        Effect.flatMap(Clock.currentTimeMillis, (now) =>
          Effect.sleep(Duration.millis(Math.max(0, start + Math.round(frameMillis(rate, i)) - now))))))
  )
