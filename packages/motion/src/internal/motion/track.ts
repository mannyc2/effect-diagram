/**
 * A planned track: holds and joins on their times, found by a binary search and evaluated under a seed made from the
 * line's and the segment's start, so any time gives the same state however it is reached. Nothing steps.
 */
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Hash from "effect/Hash"
import * as Number from "effect/Number"
import * as Random from "effect/Random"
import type { Join } from "./mixTypes.ts"

/** A state held from `start` to `end`; `rest` is when the hold began, for idle, and none in a hit-stop. */
export interface Hold<S> {
  readonly _tag: "Hold"
  readonly start: number
  readonly end: number
  readonly state: S
  readonly rest: number | undefined
}

/** A join from one key to the next, with the velocity carried into it. */
export interface Joined<S, R> {
  readonly _tag: "Join"
  readonly start: number
  readonly end: number
  readonly from: S
  readonly to: S
  readonly join: Join<S, R>
  readonly velocity: S
}

export type Segment<S, R> = Hold<S> | Joined<S, R>

/** The index of the segment `t` falls in: the last that starts at or before it (the first before any); -1 if none. */
export const findIndex = <S, R>(segments: ReadonlyArray<Segment<S, R>>, t: number): number => {
  let [lo, hi] = [0, segments.length - 1]
  if (hi < 0) return -1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if ((segments[mid]?.start ?? Infinity) <= t) lo = mid
    else hi = mid - 1
  }
  return lo
}

/** The segment `t` falls in: the last that starts at or before it (the first before any). */
export const find = <S, R>(segments: ReadonlyArray<Segment<S, R>>, t: number): Segment<S, R> | undefined =>
  segments[findIndex(segments, t)]

/** The seed a segment draws its randomness from: the line's, with the segment's start. */
export const seedOf = (line: number, start: number): number => Hash.combine(line, Hash.number(Math.round(start * 1000)))

/** What moves while a state holds, as an actor gives it. */
export type Idle<S, R> = ((state: S, time: Duration.Duration) => Effect.Effect<S, never, R>) | undefined

/** A segment's state at `t`. */
export const evaluate = <S, R>(
  segment: Segment<S, R>,
  t: number,
  idle: Idle<S, R>,
  line: number
): Effect.Effect<S, never, R> => {
  if (segment._tag === "Join") {
    const length = segment.end - segment.start
    const share = length <= 0 ? 1 : Number.clamp((t - segment.start) / length, { minimum: 0, maximum: 1 })
    return segment.join.at(segment.from, segment.to, {
      share,
      length: Duration.millis(Math.max(0, length)),
      velocity: segment.velocity
    }).pipe(Random.withSeed(seedOf(line, segment.start)))
  }
  if (idle === undefined || segment.rest === undefined) return Effect.succeed(segment.state)
  return idle(segment.state, Duration.millis(Math.max(0, t - segment.rest))).pipe(
    Random.withSeed(seedOf(line, segment.rest))
  )
}

/** A track's state at `t`, or `fallback` on a track with nothing on it. */
export const at = <S, R>(
  segments: ReadonlyArray<Segment<S, R>>,
  t: number,
  idle: Idle<S, R>,
  line: number,
  fallback: S
): Effect.Effect<S, never, R> => {
  const segment = find(segments, t)
  return segment === undefined ? Effect.succeed(fallback) : evaluate(segment, t, idle, line)
}
