/**
 * The flight recorder: a sink that keeps the last `capacity` events in a ring, in constant memory however long the
 * run. Taking an event writes four slots and moves one index: no list grows, nothing is copied, and the oldest event
 * is overwritten (and counted) once the ring is full. A tail trigger (`freezeOn`: a failure, a lint error, a refused
 * commit) freezes it, so what led up to the trigger stays to be read: past that, events are counted and not kept, until
 * it is thawed. `snapshot` copies what it holds out, oldest first.
 */
import * as Array from "effect/Array"
import * as Clock from "effect/Clock"
import * as Inspectable from "effect/Inspectable"
import * as Option from "effect/Option"
import { CATEGORY_OF, type Entry, type Event, FLIGHT, type Link, type Sink, type Tag } from "./types.ts"

/** How a flight recorder is made. */
export interface RingOptions {
  /** The most events it keeps: 4096 unless given, at least 1. */
  readonly capacity?: number | undefined
  /** The categories it takes: `FLIGHT` unless given. */
  readonly mask?: number | undefined
  /** Now, in ms since the epoch: the live clock's unless given (`Observe.make` gives the fiber's). */
  readonly now?: (() => number) | undefined
  /** The cases that freeze it once kept: the tail triggers. None unless given. */
  readonly freezeOn?: ReadonlyArray<Tag> | undefined
  /** Told when a trigger freezes it, with the entry that did. */
  readonly onFreeze?: ((recorder: FlightRecorder, entry: Entry) => void) | undefined
}

/** The events a flight recorder keeps unless told. */
export const CAPACITY = 4096

/** The live `Clock`: its wall clock in ms, and its class to tell it apart from another (a `TestClock`). */
const live = /*#__PURE__*/ Clock.Clock.defaultValue()

/**
 * Where the monotonic clock (`performance.now()`) starts on the wall clock, in ms since the epoch: set on the first
 * read, and again only when the wall clock has moved more than a second from it (a suspend, an NTP step), as Effect's
 * live `Clock` anchors its nanoseconds. Times stay monotonic within a second's drift.
 */
const origin = { ms: Number.NaN }

/**
 * The live clock's time in ms since the epoch, finer than a millisecond: Effect's live `Clock` in doubles, with no
 * `BigInt` and no clock made a call, as every event a recorder takes is stamped with it.
 */
export const liveNow = (): number => {
  const mono = performance.now()
  const wall = live.currentTimeMillisUnsafe()
  if (!(Math.abs(wall - (origin.ms + mono)) <= 1000)) origin.ms = wall - mono
  return origin.ms + mono
}

/**
 * `clock`'s time in ms since the epoch, as a recorder stamps its events: the live clock's is `liveNow`; another's (a
 * `TestClock`) is read from it, so what a test records is deterministic.
 */
export const nowOf = (clock: Clock.Clock): () => number =>
  Object.getPrototypeOf(clock) === Object.getPrototypeOf(live)
    ? liveNow
    : () => Number(clock.currentTimeNanosUnsafe()) / 1_000_000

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
}

/**
 * A bounded ring of events: a `Sink` (its `emit` may be handed anywhere, it needs no `this`) that keeps the last
 * `capacity` it is handed, stamped with its clock and the span they came from.
 */
export class FlightRecorder extends Inspectable.Class implements Sink {
  readonly capacity: number
  readonly mask: number
  readonly now: () => number
  private readonly events: Array<Event | undefined>
  private readonly times: Float64Array
  private readonly seqs: Float64Array
  private readonly traces: Array<string | undefined>
  private readonly spans: Array<string | undefined>
  private readonly triggers: ReadonlySet<Tag>
  private readonly onFreeze: ((recorder: FlightRecorder, entry: Entry) => void) | undefined
  private head = 0
  private taken = 0
  private refused = 0
  private stopped = false

  constructor(options?: RingOptions) {
    super()
    const asked = options?.capacity ?? CAPACITY
    this.capacity = Number.isFinite(asked) ? Math.max(1, Math.floor(asked)) : CAPACITY
    this.mask = options?.mask ?? FLIGHT
    this.now = options?.now ?? liveNow
    this.events = Array.allocate<Event>(this.capacity)
    this.times = new Float64Array(this.capacity)
    this.seqs = new Float64Array(this.capacity)
    this.traces = Array.allocate<string>(this.capacity)
    this.spans = Array.allocate<string>(this.capacity)
    this.triggers = new Set(options?.freezeOn ?? [])
    this.onFreeze = options?.onFreeze
  }

  /** Takes an event: kept in the next slot, over the oldest once full; counted and not kept while frozen. */
  readonly emit = (event: Event, link?: Link): void => {
    if (this.stopped) {
      this.refused++
      return
    }
    const i = this.head
    this.events[i] = event
    this.times[i] = this.now()
    this.seqs[i] = this.taken
    this.traces[i] = link?.trace
    this.spans[i] = link?.span
    this.head = i + 1 === this.capacity ? 0 : i + 1
    this.taken++
    if (this.triggers.size > 0 && this.triggers.has(event._tag)) {
      this.stopped = true
      this.onFreeze?.(this, this.entryAt(i))
    }
  }

  /** Whether it takes events of `category` (one of `Observe`'s categories). */
  takes(category: number): boolean {
    return (this.mask & category) !== 0
  }

  /** Whether it takes `event`'s case. */
  wants(event: Event): boolean {
    return (this.mask & CATEGORY_OF[event._tag]) !== 0
  }

  /** Stops keeping events: what it holds stays as it is. */
  freeze(): void {
    this.stopped = true
  }

  /** Keeps events again. */
  thaw(): void {
    this.stopped = false
  }

  get frozen(): boolean {
    return this.stopped
  }

  /** Events it holds now. */
  get size(): number {
    return Math.min(this.taken, this.capacity)
  }

  /** Events it took, in all. */
  get written(): number {
    return this.taken
  }

  /** Events lost: overwritten once it was full, and handed while it was frozen. */
  get dropped(): number {
    return Math.max(0, this.taken - this.capacity) + this.refused
  }

  /** Its counts, as one value. */
  stats(): RecorderStats {
    return {
      capacity: this.capacity,
      size: this.size,
      written: this.taken,
      dropped: this.dropped,
      overwritten: Math.max(0, this.taken - this.capacity),
      rejected: this.refused,
      frozen: this.stopped,
      mask: this.mask
    }
  }

  private entryAt(i: number): Entry {
    const event = this.events[i]
    const trace = this.traces[i]
    const span = this.spans[i]
    const base = { seq: this.seqs[i] ?? 0, at: this.times[i] ?? 0 }
    // A slot is written before it is read: `snapshot` reads only the `size` slots written.
    const kept = event ?? { _tag: "WideEvent", unit: "empty", ok: true, fields: {} }
    return trace === undefined || span === undefined ? { ...base, event: kept } : { ...base, trace, span, event: kept }
  }

  /** What it holds, the oldest first: copies, which later events do not change. */
  snapshot(): ReadonlyArray<Entry> {
    const size = this.size
    // `Array.makeBy` makes at least one.
    if (size === 0) return []
    const first = this.taken > this.capacity ? this.head : 0
    return Array.makeBy(size, (k) => this.entryAt((first + k) % this.capacity))
  }

  /** The last `n` events it holds, the oldest first. */
  tail(n: number): ReadonlyArray<Entry> {
    return Array.takeRight(this.snapshot(), Math.max(0, n))
  }

  /** Forgets every event and count, and thaws. */
  clear(): void {
    this.events.fill(undefined)
    this.traces.fill(undefined)
    this.spans.fill(undefined)
    this.head = 0
    this.taken = 0
    this.refused = 0
    this.stopped = false
  }

  toJSON(): unknown {
    return { _id: "FlightRecorder", ...this.stats() }
  }
}

/** A flight recorder (`FlightRecorder`): the last `capacity` events (4096), stamped by `now` (the live clock). */
export const ringBuffer = (options?: RingOptions): FlightRecorder => new FlightRecorder(options)

/** Whether `sink` takes events of `category`: false for none. The inline check, as a function. */
export const enabled = (sink: Sink | undefined, category: number): sink is Sink =>
  sink !== undefined && (sink.mask & category) !== 0

/**
 * `sink` bound to a span: each event it is handed without a span of its own is given `link`'s. Made once at a
 * boundary (a draw, a slice loop), so plain code below hands events on with no span to find.
 */
export const bind = (sink: Sink, link: Link): Sink => ({
  mask: sink.mask,
  emit: (event, own) => sink.emit(event, own ?? link),
  now: sink.now
})

/** `sink` taking only the categories both it and `mask` take. */
export const narrow = (sink: Sink, mask: number): Sink => ({ mask: sink.mask & mask, emit: sink.emit, now: sink.now })

/** The clock plain code times its work by under `sink`: the sink's own (`Sink.now`), else the live clock. */
export const clockOf = (sink: Sink): () => number => sink.now ?? liveNow

/**
 * Several sinks as one: it takes every category one of them takes, and hands each event only to the sinks that take
 * its case. None, `undefined`; one, itself.
 */
export const tee = (sinks: ReadonlyArray<Sink>): Sink | undefined => {
  if (sinks.length <= 1) return sinks[0]
  const mask = Array.reduce(sinks, 0, (m, s) => m | s.mask)
  return {
    mask,
    now: Array.findFirst(sinks, (s) => s.now !== undefined).pipe(Option.map((s) => s.now), Option.getOrUndefined),
    emit: (event, link) => {
      const category = CATEGORY_OF[event._tag]
      for (const sink of sinks) if ((sink.mask & category) !== 0) sink.emit(event, link)
    }
  }
}
