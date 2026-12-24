/**
 * The flight recorder: a sink that keeps the last `capacity` events in a ring, in constant memory however long the
 * run: once the ring is full, each event takes the oldest's place, which is counted. A tail trigger (`TailTriggers`:
 * a failure, a lint error, jank, a clock skew, a slow unit of work) freezes it and says why (`triggerReason`), so what
 * led up to the trigger stays to be read: past that, events are counted and not kept, until it is thawed.
 */
import * as Array from "effect/Array"
import * as Clock from "effect/Clock"
import * as Inspectable from "effect/Inspectable"
import * as Option from "effect/Option"
import { categoryOf } from "./cases.ts"
import { type TailTriggers, type Trigger, triggerOf } from "./trigger.ts"
import { type Entry, type Event, FLIGHT, type Link, type Sink, type SpanData } from "./types.ts"

/** A limit as given, when it is a number: at least one, whole; else `fallback`. */
export const limitOf = (asked: number | undefined, fallback: number): number =>
  asked !== undefined && Number.isFinite(asked) ? Math.max(1, Math.floor(asked)) : fallback

/** The last so many things put in, and how many ever were: each past the most it keeps takes the oldest's place. */
export class Ring<A> {
  readonly capacity: number
  taken = 0
  private readonly slots: Array<A> = []

  constructor(asked: number | undefined, fallback: number) {
    this.capacity = limitOf(asked, fallback)
  }

  push(a: A): void {
    this.slots[this.taken++ % this.capacity] = a
  }

  /** How many it holds. */
  get size(): number {
    return this.slots.length
  }

  /** How many it let go for a later one. */
  get lost(): number {
    return this.taken - this.slots.length
  }

  get last(): A | undefined {
    return this.slots[(this.taken - 1) % this.capacity]
  }

  /** What it holds, the oldest first. */
  all(): ReadonlyArray<A> {
    const first = this.taken % this.slots.length
    return this.lost === 0 ? [...this.slots] : [...this.slots.slice(first), ...this.slots.slice(0, first)]
  }

  clear(): void {
    this.slots.length = 0
    this.taken = 0
  }
}

/** How a flight recorder is made: what it keeps, and what freezes it (`TailTriggers`). */
export interface RingOptions extends TailTriggers {
  /** The most events it keeps: 4096 unless given, at least 1. */
  readonly capacity?: number | undefined
  /** The categories it takes: `FLIGHT` unless given. */
  readonly mask?: number | undefined
  /** Now, in ms since the epoch: the live clock's unless given (`Observe.make` gives the fiber's). */
  readonly now?: (() => number) | undefined
  /**
   * Told when a trigger freezes it, with the entry that did, or none when the end of a span did, and the reason
   * (`RecorderStats.triggerReason`).
   */
  readonly onFreeze?: ((recorder: FlightRecorder, entry: Entry | undefined, reason: string) => void) | undefined
}

/** The events a flight recorder keeps unless told. */
export const CAPACITY = 4096

/** The live `Clock`: its wall clock in ms, and its class to tell it apart from another (a `TestClock`). */
const live = /*#__PURE__*/ Clock.Clock.defaultValue()

/** Whether `clock` is the live clock (Effect's own), not one a test or a host made. */
const isLive = (clock: Clock.Clock): boolean => Object.getPrototypeOf(clock) === Object.getPrototypeOf(live)

/**
 * The live monotonic clock, in ms from an arbitrary origin, finer than a millisecond: `performance.now()` (the source
 * Effect's live `Clock` reads its monotonic nanoseconds from, as hrtime under Bun and Node), else the wall clock where
 * there is none. What plain code times its work by: no `BigInt`, and no step of the wall clock in a duration.
 */
export const monotonicNow: () => number = typeof performance !== "undefined" && typeof performance.now === "function"
  ? () => performance.now()
  : () => live.currentTimeMillisUnsafe()

/**
 * Where the monotonic clock starts on the wall clock, in ms since the epoch (`origin`), and the monotonic time the
 * wall clock was last read at (`checked`). The wall clock is read again only once the monotonic clock has moved a
 * second past `checked`, and the origin moved only when the wall clock is more than a second from it (a suspend, an
 * NTP step), as Effect's live `Clock` anchors its nanoseconds. Times stay monotonic within a second's drift.
 */
const anchor = { origin: Number.NaN, checked: Number.NEGATIVE_INFINITY }

/**
 * The live clock's time in ms since the epoch, finer than a millisecond: Effect's live `Clock` in doubles, with no
 * `BigInt` and no clock made a call, as every event a recorder takes is stamped with it. One monotonic read a call;
 * the wall clock at most once a second of it.
 */
export const liveNow = (): number => {
  const mono = monotonicNow()
  if (mono - anchor.checked >= 1000 || mono < anchor.checked) {
    anchor.checked = mono
    const wall = live.currentTimeMillisUnsafe()
    if (!(Math.abs(wall - (anchor.origin + mono)) <= 1000)) anchor.origin = wall - mono
  }
  return anchor.origin + mono
}

/**
 * Nanoseconds as ms, exact to the double: the whole ms and the rest converted apart, as a `BigInt` of nanoseconds
 * since the epoch is past 2^53 and `Number` of it alone rounds it to 256 ns before the division rounds again.
 */
const millisOf = (nanos: bigint): number => Number(nanos / 1_000_000n) + Number(nanos % 1_000_000n) / 1_000_000

/**
 * `clock`'s time in ms since the epoch, as a recorder stamps its events: the live clock's is `liveNow`; another's (a
 * `TestClock`) is read from it, so what a test records is deterministic.
 */
export const nowOf = (clock: Clock.Clock): () => number =>
  isLive(clock) ? liveNow : () => millisOf(clock.currentTimeNanosUnsafe())

/**
 * `clock`'s monotonic time in ms from an arbitrary origin, to time work by (only a difference of two readings means
 * anything): the live clock's is `monotonicNow`; another's (a `TestClock`) is its monotonic nanoseconds since this
 * was called, taken apart as `BigInt`s before they are made a number, so none past 2^53 loses its nanoseconds.
 */
export const monotonicOf = (clock: Clock.Clock): () => number => {
  if (isLive(clock)) return monotonicNow
  const start = clock.monotonicTimeNanosUnsafe()
  return () => Number(clock.monotonicTimeNanosUnsafe() - start) / 1_000_000
}

/** What a flight recorder says of itself: what it holds and has lost. */
export interface RecorderStats {
  readonly capacity: number
  /** Events it holds now. */
  readonly size: number
  /** Events it was handed and took, in all. */
  readonly written: number
  /** Events it lost: overwritten once full, and handed while frozen. */
  readonly dropped: number
  readonly overwritten: number
  readonly rejected: number
  readonly frozen: boolean
  readonly mask: number
  /**
   * Why it is frozen: the case that froze it (`Failure`), the limit passed and by what (`jank: motion player frame 48 ms
   * > 32 ms`), or what `freeze` was told. Absent while it is not frozen, and when `freeze` was told nothing.
   */
  readonly triggerReason?: string
}

/**
 * A bounded ring of events: a `Sink` (its `emit` may be handed anywhere, it needs no `this`) that keeps the last
 * `capacity` it is handed, stamped with its clock and the span they came from.
 */
export class FlightRecorder extends Inspectable.Class implements Sink {
  readonly mask: number
  readonly now: () => number
  private readonly kept: Ring<Entry>
  private readonly trigger: Trigger | undefined
  private readonly onFreeze: RingOptions["onFreeze"]
  private refused = 0
  private stopped = false
  private reason: string | undefined = undefined

  constructor(options?: RingOptions) {
    super()
    this.mask = options?.mask ?? FLIGHT
    this.now = options?.now ?? liveNow
    this.kept = new Ring(options?.capacity, CAPACITY)
    this.trigger = triggerOf(options)
    this.onFreeze = options?.onFreeze
  }

  /** Takes an event: kept as the last, over the oldest once full; counted and not kept while frozen. */
  readonly emit = (event: Event, link?: Link): void => {
    if (this.stopped) {
      this.refused++
      return
    }
    const seq = this.kept.taken
    const at = this.now()
    const entry: Entry = link === undefined
      ? { seq, at, event }
      : { seq, at, trace: link.trace, span: link.span, event }
    this.kept.push(entry)
    if (this.trigger !== undefined) this.check(this.trigger, entry)
  }

  /** Freezes it when a trigger holds of the entry just kept. */
  private check(trigger: Trigger, entry: Entry): void {
    const reason = trigger.reasonOf(entry.event) ??
      (quietly(() => trigger.when?.(entry)) === true ? "freezeWhen" : undefined)
    if (reason !== undefined) this.trip(reason, entry)
  }

  /** Freezes it for a trigger's `reason`, and tells `onFreeze`. */
  private trip(reason: string, entry?: Entry): void {
    this.freeze(reason)
    quietly(() => this.onFreeze?.(this, entry, reason))
  }

  /** Freezes it when a trigger holds of a span that ended, which it does not keep (`Capture` does). */
  spanEnded(span: SpanData): void {
    const reason = this.stopped ? undefined : this.trigger?.reasonOfSpan(span)
    if (reason !== undefined) this.trip(reason)
  }

  /** The most events it keeps. */
  get capacity(): number {
    return this.kept.capacity
  }

  /** Whether it takes events of `category` (one of `Observe`'s categories). */
  takes(category: number): boolean {
    return (this.mask & category) !== 0
  }

  /** Whether it takes `event`'s case. */
  wants(event: Event): boolean {
    return this.takes(categoryOf(event))
  }

  /**
   * Stops keeping events: what it holds stays as it is, and `reason`, when given, says why (`triggerReason`); one frozen
   * already keeps its first reason. Needs no `this`, as `emit`: a wrapping sink hands it on.
   */
  readonly freeze = (reason?: string): void => {
    if (this.stopped) return
    this.stopped = true
    this.reason = reason
  }

  /** Keeps events again. */
  thaw(): void {
    this.stopped = false
    this.reason = undefined
  }

  /** Why it is frozen (`RecorderStats.triggerReason`): none while it is not, or when it was not told. */
  get triggerReason(): string | undefined {
    return this.reason
  }

  get frozen(): boolean {
    return this.stopped
  }

  /** Events it holds now. */
  get size(): number {
    return this.kept.size
  }

  /** Events it took, in all. */
  get written(): number {
    return this.kept.taken
  }

  /** Events lost: overwritten once it was full, and handed while it was frozen. */
  get dropped(): number {
    return this.kept.lost + this.refused
  }

  /** The event it kept last. */
  get last(): Entry | undefined {
    return this.kept.last
  }

  /** Its counts, as one value. */
  stats(): RecorderStats {
    return {
      capacity: this.capacity,
      size: this.size,
      written: this.written,
      dropped: this.dropped,
      overwritten: this.kept.lost,
      rejected: this.refused,
      frozen: this.stopped,
      mask: this.mask,
      ...(this.reason === undefined ? {} : { triggerReason: this.reason })
    }
  }

  /** What it holds, the oldest first: a list later events do not change. */
  snapshot(): ReadonlyArray<Entry> {
    return this.kept.all()
  }

  /** The last `n` events it holds (all of them, `n` past its size), the oldest first. */
  tail(n: number): ReadonlyArray<Entry> {
    return Array.takeRight(this.snapshot(), n)
  }

  /** Forgets every event and count, and thaws. */
  clear(): void {
    this.kept.clear()
    this.refused = 0
    this.thaw()
    this.trigger?.reset()
  }

  toJSON(): unknown {
    return { _id: "FlightRecorder", ...this.stats() }
  }
}

/** What a host's own function gives, or nothing when it throws: `emit` never throws into the work that made the event. */
const quietly = <A>(told: () => A): A | undefined => {
  try {
    return told()
  } catch {
    return undefined
  }
}

/** A flight recorder (`FlightRecorder`): the last `capacity` events (4096), stamped by `now` (the live clock). */
export const ringBuffer = (options?: RingOptions): FlightRecorder => new FlightRecorder(options)

/**
 * `sink` where it takes events of `category`, else none, so an event is made only for a sink that takes it:
 * `taking(sink, PASS)?.emit({ … })`.
 */
export const taking = (sink: Sink | undefined, category: number): Sink | undefined =>
  sink !== undefined && (sink.mask & category) !== 0 ? sink : undefined

/** Whether `sink` takes events of `category`: false for none. */
export const enabled = (sink: Sink | undefined, category: number): sink is Sink => taking(sink, category) !== undefined

/**
 * `sink` bound to a span: each event it is handed without a span of its own is given `link`'s. Made once at a
 * boundary (a draw, a slice loop), so plain code below hands events on with no span to find.
 */
export const bind = (sink: Sink, link: Link): Sink => ({
  mask: sink.mask,
  emit: (event, own) => sink.emit(event, own ?? link),
  now: sink.now,
  freeze: sink.freeze
})

/** `sink` taking only the categories both it and `mask` take: its clock and its `freeze` its own. */
export const narrow = (sink: Sink, mask: number): Sink => ({
  mask: sink.mask & mask,
  emit: sink.emit,
  now: sink.now,
  freeze: sink.freeze
})

/**
 * The clock plain code times its work by under `sink`, in ms from an arbitrary origin (only a difference of two
 * readings means anything): the live monotonic clock (`monotonicNow`) when the sink keeps the live clock (`liveNow`)
 * or none, so a step of the wall clock is in no duration; else the sink's own (`Sink.now`: a `TestClock`'s in tests,
 * so a duration there is deterministic).
 */
export const clockOf = (sink: Sink): () => number => {
  const now = sink.now
  return now === undefined || now === liveNow ? monotonicNow : now
}

/**
 * Several sinks as one: it takes every category one of them takes, and hands each event only to the sinks that take
 * its case; `freeze` freezes each that can be. None, `undefined`; one, itself.
 */
export const tee = (sinks: ReadonlyArray<Sink>): Sink | undefined => {
  if (sinks.length <= 1) return sinks[0]
  const mask = Array.reduce(sinks, 0, (m, s) => m | s.mask)
  return {
    mask,
    now: Array.findFirst(sinks, (s) => s.now !== undefined).pipe(Option.map((s) => s.now), Option.getOrUndefined),
    emit: (event, link) => {
      const category = categoryOf(event)
      for (const sink of sinks) if ((sink.mask & category) !== 0) sink.emit(event, link)
    },
    freeze: (reason) => {
      for (const sink of sinks) sink.freeze?.(reason)
    }
  }
}
