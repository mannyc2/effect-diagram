/**
 * The tail triggers: what freezes a flight recorder besides its host. Each is a condition on an event as the recorder
 * keeps it (a case, a lint that found something, a slice or frame past a length, a clock skew, a slow unit of work, or
 * a predicate of the host's), and gives the reason it froze for. `triggerOf` makes one check of those asked for, or
 * none: a recorder asked for none pays one comparison an event, and makes nothing.
 */
import * as Number from "effect/Number"
import * as Predicate from "effect/Predicate"
import type { Entry, Event, Tag } from "./types.ts"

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
   * (`ms`), or the wait for a pool's lease (`PoolSample.waitMs`). A wide event of a whole session (`drag/session`,
   * `motion/player`) counts too.
   */
  readonly freezeOnLatencyMs?: number | undefined
  /**
   * Freezes when a wide event takes longer than its unit's 99th percentile so far: that of the unit's last 1024, read
   * to within a tenth, once it has timed 100. A unit's times settle to about one in a hundred past it, so this finds
   * the first spike of a steady run; `freezeOnLatencyMs` holds to a fixed limit.
   */
  readonly freezeOnP99?: boolean | undefined
  /** Freezes when this holds of an entry kept. Called for each one; what it throws is dropped, and freezes nothing. */
  readonly freezeWhen?: ((entry: Entry) => boolean) | undefined
}

/** A recorder's triggers as one check: the reason an event it kept freezes it, or none. */
export interface Trigger {
  readonly reasonOf: (event: Event) => string | undefined
  /** The host's predicate, for an entry no other trigger froze it for: the one check that copies an entry out. */
  readonly when: ((entry: Entry) => boolean) | undefined
  /** Forgets the times it has seen (`freezeOnP99`). */
  readonly reset: () => void
}

/** The units a scene's lint tells what it found under. */
const isLint = (unit: string): boolean => unit === "scene/lint" || unit === "scene/overlaps" || unit === "scene/legible"

/** A time as a reason prints it. */
const ms = (value: number): string => `${Number.round(value, 3)} ms`

const lintReason = (e: Event): string | undefined => {
  if (e._tag !== "WideEvent" || !isLint(e.unit)) return undefined
  const findings = e.fields["findings"]
  const found = Predicate.isNumber(findings) ? findings : 0
  return e.ok && found <= 0 ? undefined : `lint: ${e.unit} found ${found} problems`
}

const jankReason = (e: Event, limit: number): string | undefined => {
  switch (e._tag) {
    case "KernelSlice":
      return e.ms > limit ? `jank: kernel ${e.run} slice ${ms(e.ms)} > ${ms(limit)}` : undefined
    case "MotionFrame":
      return e.dtMs > limit ? `jank: motion ${e.source} frame ${ms(e.dtMs)} > ${ms(limit)}` : undefined
    case "DragFrame":
      return e.ewmaMs !== undefined && e.ewmaMs > limit
        ? `jank: drag ${e.session} renders ${ms(e.ewmaMs)} > ${ms(limit)}`
        : undefined
    default:
      return undefined
  }
}

const skewReason = (e: Event, limit: number): string | undefined =>
  e._tag === "EventLogSync" && e.skewMs !== undefined && Math.abs(e.skewMs) > limit
    ? `skew: eventlog ${e.op} ${ms(e.skewMs)}, past ${ms(limit)}`
    : undefined

/** How long the one thing an event times took, or none: what `freezeOnLatencyMs` holds to its limit. */
const latencyOf = (e: Event): number | undefined => {
  switch (e._tag) {
    case "WideEvent":
    case "BoardCommit":
    case "EventLogSync":
      return e.ms
    case "PoolSample":
      return e.waitMs
    default:
      return undefined
  }
}

const latencyReason = (e: Event, limit: number): string | undefined => {
  const took = latencyOf(e)
  if (took === undefined || !(took > limit)) return undefined
  return `latency: ${e._tag === "WideEvent" ? e.unit : e._tag} ${ms(took)} > ${ms(limit)}`
}

// ── The 99th percentile, unit by unit ─────────────────────────────────────────────────────────────────────────────────

/** The times a unit's window holds, and how many it must have before it says which is past the 99th percentile. */
const WINDOW = 1024
const WARMUP = 100
/** The units told apart: each past these shares one window, so any names a host makes keep memory bounded. */
const UNITS = 64

/** Buckets by size, eight a doubling, from `LEAST` ms up: each is within a tenth of its neighbour. */
const PER_DOUBLING = 8
const LEAST = 1 / 1024
const BUCKETS = 256

const bucketOf = (took: number): number =>
  took <= LEAST ? 0 : Math.min(BUCKETS - 1, 1 + Math.floor(Math.log2(took / LEAST) * PER_DOUBLING))

/** The most a bucket's times can be. */
const ceilingOf = (bucket: number): number => bucket === BUCKETS - 1 ? Infinity : LEAST * 2 ** (bucket / PER_DOUBLING)

/** The last `WINDOW` times of a unit, counted by bucket: a time is added, and the percentile read, in constant work. */
class Times {
  private readonly counts = new Uint16Array(BUCKETS)
  private readonly window = new Uint8Array(WINDOW)
  private taken = 0

  /** The 99th percentile of what it holds, or none before it has `WARMUP`: the most its bucket's times can be. */
  p99(): number | undefined {
    if (this.taken < WARMUP) return undefined
    const above = Math.floor(Math.min(this.taken, WINDOW) / 100)
    let seen = 0
    for (let bucket = BUCKETS - 1; bucket > 0; bucket--) {
      seen += this.counts[bucket] ?? 0
      if (seen > above) return ceilingOf(bucket)
    }
    return ceilingOf(0)
  }

  add(took: number): void {
    const slot = this.taken % WINDOW
    if (this.taken >= WINDOW) this.move(this.window[slot] ?? 0, -1)
    const bucket = bucketOf(took)
    this.window[slot] = bucket
    this.move(bucket, 1)
    this.taken++
  }

  private move(bucket: number, by: number): void {
    this.counts[bucket] = (this.counts[bucket] ?? 0) + by
  }
}

/** The reason a wide event is past its unit's 99th percentile, by the times before it, which it then joins. */
const p99Reason = (units: Map<string, Times>, e: Event): string | undefined => {
  if (e._tag !== "WideEvent" || e.ms === undefined) return undefined
  const key = units.has(e.unit) || units.size < UNITS ? e.unit : ""
  const times = units.get(key) ?? new Times()
  units.set(key, times)
  const p99 = times.p99()
  times.add(e.ms)
  return p99 !== undefined && e.ms > p99 ? `p99: ${e.unit} ${ms(e.ms)} > ${ms(p99)}` : undefined
}

// ── All of them ───────────────────────────────────────────────────────────────────────────────────────────────────────

/** The triggers asked for as one check, or none when none is. */
export const triggerOf = (asked: TailTriggers | undefined): Trigger | undefined => {
  const tags: ReadonlySet<Tag> = new Set(asked?.freezeOn ?? [])
  const lint = asked?.freezeOnLintError === true
  const jank = asked?.freezeOnJankMs
  const skew = asked?.freezeOnSkewMs
  const latency = asked?.freezeOnLatencyMs
  const units = asked?.freezeOnP99 === true ? new Map<string, Times>() : undefined
  const when = asked?.freezeWhen
  const measured = lint || units !== undefined || jank !== undefined || skew !== undefined || latency !== undefined
  if (tags.size === 0 && !measured && when === undefined) return undefined
  return {
    reasonOf: (event) => {
      // Read first, as it also counts the event's time: no other trigger may keep it from the window.
      const past = units === undefined ? undefined : p99Reason(units, event)
      if (tags.has(event._tag)) return event._tag
      return (lint ? lintReason(event) : undefined) ??
        (jank === undefined ? undefined : jankReason(event, jank)) ??
        (skew === undefined ? undefined : skewReason(event, skew)) ??
        (latency === undefined ? undefined : latencyReason(event, latency)) ??
        past
    },
    when,
    reset: () => units?.clear()
  }
}
