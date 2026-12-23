/**
 * The tail triggers: what freezes a flight recorder besides its host. Each is a condition on an event as the recorder
 * keeps it (a case, a lint that found something, a slice or frame past a length, a clock skew, a slow unit of work, or
 * a predicate of the host's), and gives the reason it froze for. `triggerOf` makes one check of those asked for, or
 * none: a recorder asked for none pays one comparison an event, and makes nothing.
 */
import * as Match from "effect/Match"
import * as Number from "effect/Number"
import * as Predicate from "effect/Predicate"
import { subsystemOf } from "./subsystem.ts"
import type { Entry, Event, SpanData, Tag } from "./types.ts"

/**
 * What freezes a recorder once it has kept the event: any one of these does, and the first in this order gives the
 * reason (`RecorderStats.triggerReason`). None unless given. An event of a category the recorder does not take is never
 * handed to it, so triggers nothing: a kernel slice needs `KERNEL`, a wide event `WIDE` (all in `FLIGHT`).
 */
export interface TailTriggers {
  /** The cases that freeze it. */
  readonly freezeOn?: ReadonlyArray<Tag> | undefined
  /** Freezes when a scene's lint (`scene/lint`, `scene/overlaps`, `scene/legible`) finds a problem. */
  readonly freezeOnLintError?: boolean | undefined
  /**
   * Freezes when a kernel slice (`KernelSlice.ms`), a motion frame (`MotionFrame.dtMs`) or a drag's renders, by their
   * moving average (`DragFrame.ewmaMs`), take longer than this, in ms.
   */
  readonly freezeOnJankMs?: number | undefined
  /** Freezes when an event log sync's clock skew (`EventLogSync.skewMs`), ahead or behind, is past this, in ms. */
  readonly freezeOnSkewMs?: number | undefined
  /**
   * Freezes when one thing timed takes longer than this, in ms: a wide event, a board commit or an event log sync
   * (`ms`), a span of the renderer's (a PNG, a stream of frames, a video), or its wait for a worker (`waitMs`). A wide
   * event of a whole session (`drag/session`, `motion/player`) counts too.
   */
  readonly freezeOnLatencyMs?: number | undefined
  /**
   * Freezes when a wide event, or a span of the renderer's, takes longer than its unit's 99th percentile so far: that
   * of the unit's last 1024, once it has timed 100, worked out anew every 32. A unit's times settle to about one in a
   * hundred past it, so this finds the first spike of a steady run; `freezeOnLatencyMs` holds to a fixed limit.
   */
  readonly freezeOnP99?: boolean | undefined
  /** Freezes when this holds of an entry kept. Called for each one; what it throws is dropped, and freezes nothing. */
  readonly freezeWhen?: ((entry: Entry) => boolean) | undefined
}

/** A recorder's triggers as one check: the reason an event it kept freezes it, or none. */
export interface Trigger {
  readonly reasonOf: (event: Event) => string | undefined
  /** The reason a span that ended freezes it: only the renderer's, which tells its work on its spans and in no event. */
  readonly reasonOfSpan: (span: SpanData) => string | undefined
  /** The host's predicate, for an entry no other trigger froze it for: the one check that copies an entry out. */
  readonly when: ((entry: Entry) => boolean) | undefined
  /** Forgets the times it has seen (`freezeOnP99`). */
  readonly reset: () => void
}

/** The units a scene's lint tells what it found under. */
const isLint = (unit: string): boolean => unit === "scene/lint" || unit === "scene/overlaps" || unit === "scene/legible"

/** A time as a reason prints it. */
const ms = (value: number): string => `${Number.round(value, 3)} ms`

/** The case of `Event` of a tag. */
type Case<T extends Tag> = Extract<Event, { readonly _tag: T }>

const lintReason = (e: Case<"WideEvent">): string | undefined => {
  if (!isLint(e.unit)) return undefined
  const findings = e.fields["findings"]
  const found = Predicate.isNumber(findings) ? findings : 0
  return e.ok && found <= 0 ? undefined : `lint: ${e.unit} found ${found} problems`
}

/** What took longer than `limit`, and how long; nothing when it did not, or no limit is asked for. */
const past = (what: string, took: number | undefined, limit: number | undefined): string | undefined =>
  limit !== undefined && took !== undefined && took > limit ? `${what} ${ms(took)} > ${ms(limit)}` : undefined

const skewReason = (e: Case<"EventLogSync">, limit: number | undefined): string | undefined =>
  limit !== undefined && e.skewMs !== undefined && Math.abs(e.skewMs) > limit
    ? `skew: eventlog ${e.op} ${ms(e.skewMs)}, past ${ms(limit)}`
    : undefined

// ── The 99th percentile, unit by unit ─────────────────────────────────────────────────────────────────────────────────

/** The times a unit's window holds, and how many it must have before it says which is past the 99th percentile. */
const WINDOW = 1024
const WARMUP = 100
/** How many times join a window before its percentile is worked out anew: sorting it for each would cost 100 µs. */
const EVERY = 32
/** The units told apart: each past these shares one window, so any names a host makes keep memory bounded. */
const UNITS = 64

/** A unit's last `WINDOW` times, how many it ever had, and their 99th percentile when last worked out. */
interface Times {
  readonly last: Array<number>
  count: number
  p99: number | undefined
}

/** The 99th percentile of the times a unit had before this one, which it then joins: none before it has `WARMUP`. */
const percentiles = (): (unit: string, took: number) => number | undefined => {
  const units = new Map<string, Times>()
  return (name, took) => {
    const unit = units.has(name) || units.size < UNITS ? name : ""
    const times = units.get(unit) ?? { last: [], count: 0, p99: undefined }
    units.set(unit, times)
    const { count, last } = times
    if (count >= WARMUP && (count - WARMUP) % EVERY === 0) {
      times.p99 = Float64Array.from(last).sort()[Math.ceil(last.length * 0.99) - 1]
    }
    last[times.count++ % WINDOW] = took
    return times.p99
  }
}

// ── All of them ───────────────────────────────────────────────────────────────────────────────────────────────────────

/** The triggers asked for as one check, or none when none is. */
export const triggerOf = (asked: TailTriggers | undefined): Trigger | undefined => {
  const tags: ReadonlySet<Tag> = new Set(asked?.freezeOn ?? [])
  const lint = asked?.freezeOnLintError === true
  const jank = asked?.freezeOnJankMs
  const skew = asked?.freezeOnSkewMs
  const latency = asked?.freezeOnLatencyMs
  let p99 = asked?.freezeOnP99 === true ? percentiles() : undefined
  const when = asked?.freezeWhen
  const measured = lint || p99 !== undefined || jank !== undefined || skew !== undefined || latency !== undefined
  if (tags.size === 0 && !measured && when === undefined) return undefined
  const slowReason = (unit: string, took: number): string | undefined => {
    const usual = p99?.(unit, took)
    return past(`latency: ${unit}`, took, latency) ?? past(`p99: ${unit}`, took, usual)
  }
  // The measured triggers' reason for each case, in their order (lint, jank, skew, latency, then the 99th percentile).
  const reasonByCase = Match.type<Event>().pipe(
    Match.tag("WideEvent", (e) => {
      // Read first, as it also counts the event's time: no other trigger may keep it from the window.
      const slow = e.ms === undefined ? undefined : slowReason(e.unit, e.ms)
      return (lint ? lintReason(e) : undefined) ?? slow
    }),
    Match.tag("KernelSlice", (e) => past(`jank: kernel ${e.run} slice`, e.ms, jank)),
    Match.tag("MotionFrame", (e) => past(`jank: motion ${e.source} frame`, e.dtMs, jank)),
    Match.tag("DragFrame", (e) => past(`jank: drag ${e.session} renders`, e.ewmaMs, jank)),
    Match.tag("EventLogSync", (e) => skewReason(e, skew) ?? past("latency: EventLogSync", e.ms, latency)),
    Match.tag("BoardCommit", (e) => past("latency: BoardCommit", e.ms, latency)),
    Match.orElse(() => undefined)
  )
  return {
    reasonOf: (event) => {
      const reason = measured ? reasonByCase(event) : undefined
      return tags.has(event._tag) ? event._tag : reason
    },
    reasonOfSpan: ({ attrs: { waitMs }, ms, name }) =>
      subsystemOf(name) !== "render" ? undefined : slowReason(name, ms) ??
        (Predicate.isNumber(waitMs) ? past(`latency: ${name} waited`, waitMs, latency) : undefined),
    when,
    reset: () => {
      if (p99 !== undefined) p99 = percentiles()
    }
  }
}
