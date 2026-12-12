/**
 * Frames on a rational rate: frame `i` is at `i / rate` seconds, worked out from the rate's integers each time,
 * never by adding up a frame's length, so frame 9000 at 30000/1001 is where it should be. Times are kept to the
 * nanosecond, as a `Duration` keeps them, so a frame's time read back from its `Duration` is the same number.
 */
import * as Duration from "effect/Duration"
import type * as Rational from "effect/Rational"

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

/** How many frames a film of `ms` has: every frame up to and including the one showing its end. */
export const frameCount = (rate: Rational.Rational, ms: number): number => frameAt(rate, Math.max(0, ms)) + 1
