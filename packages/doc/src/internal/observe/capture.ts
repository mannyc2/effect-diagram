/**
 * A run's trace, kept in memory as it happens: the spans that end and the events a sink is handed, bounded, ready to
 * be read as one `TraceBundle` (for `toPerfetto`, `toSpeedscope`, the slicer and the dev tools' workbench).
 *
 * A `Capture` holds a flight recorder (the sink, `Current`) and a ring of the spans that ended. `tracer(inner)` wraps
 * the tracer in effect so each span that ends is also kept here, its events with it; and an event that code with no sink
 * records on its span (`ed.obs.<Tag>`, `toSpanEvent`) is decoded back (`fromSpanEvent`) and kept as the recorder's
 * own, filed under that span. `layerCapture` puts all three in effect: the capture, its recorder as
 * the sink, and the wrapped tracer. Nothing here reads a file or the environment: a host writes what `bundle` gives.
 */
import * as Array from "effect/Array"
import * as Cause from "effect/Cause"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as String from "effect/String"
import * as Tracer from "effect/Tracer"
import { Current } from "./current.ts"
import { FlightRecorder, liveNow, nowOf } from "./ring.ts"
import type { TailTriggers } from "./trigger.ts"
import {
  ALL,
  type Attrs,
  CATEGORY_OF,
  fromSpanEvent,
  SPAN_EVENT_PREFIX,
  type SpanData,
  type TraceBundle
} from "./types.ts"

/** The spans a capture keeps unless told: the last 65 536 that ended. */
export const SPANS = 65_536

/** The events a capture's recorder keeps unless told. */
export const ENTRIES = 262_144

/** How a run is captured, and what freezes its recorder (`TailTriggers`), so what led to it stays. */
export interface CaptureOptions extends TailTriggers {
  /** The service the bundle is filed under: `effect-diagram`, `effect-diagram-bench`. */
  readonly service: string
  /** What the run is called; its start time unless given. */
  readonly run?: string | undefined
  /** The categories the recorder takes (`ALL` unless given). */
  readonly mask?: number | undefined
  /** The events the recorder keeps (`ENTRIES` unless given). */
  readonly capacity?: number | undefined
  /** The spans kept (`SPANS` unless given). */
  readonly spans?: number | undefined
  /** What the run was: the command, its arguments, the seed. */
  readonly meta?: Attrs | undefined
}

/** A span event as a span holds it until it ends: its name, when (ns since the epoch), and its attributes. */
type Told = readonly [name: string, at: bigint, attributes: Record<string, unknown> | undefined]

/** An attribute as a bundle holds it: a string, a finite number or a boolean, else its printed form. */
const plain = (value: unknown): string | number | boolean =>
  Predicate.isString(value) || Predicate.isBoolean(value) || (Predicate.isNumber(value) && Number.isFinite(value))
    ? value
    : globalThis.String(value)

const attrsOf = (entries: Iterable<readonly [string, unknown]>): Attrs => {
  const out: Record<string, string | number | boolean> = {}
  for (const [key, value] of entries) out[key] = plain(value)
  return out
}

/** Nanoseconds since the epoch as milliseconds, to the microsecond. */
const msOf = (ns: bigint): number => Number(ns / 1000n) / 1000

/** Whether a span's end was an interruption and nothing else: a fiber stopped, as a scope's close stops its own. */
const interruptedOnly = (span: Tracer.Span): boolean =>
  span.status._tag === "Ended" && Exit.isFailure(span.status.exit) && Cause.hasInterruptsOnly(span.status.exit.cause)

/**
 * A span that ended, as a bundle holds it. A span that ended in an interruption alone is not a failure, as Effect's
 * OTLP exporter sets it: it is `ok`, with the attribute `effect.fiber.interrupted`. Its length is never negative: an
 * end before its start (a clock set back) is a span of none. Its events keep their times as told, before it or not.
 */
export const spanDataOf = (span: Tracer.Span, endTime: bigint, told: ReadonlyArray<Told>): SpanData => {
  const start = span.status.startTime
  const parent = Option.getOrUndefined(span.parent)
  const fiber = span.attributes.get("fiber")
  const interrupted = interruptedOnly(span)
  const attrs = attrsOf(span.attributes)
  return {
    name: span.name,
    trace: span.traceId,
    id: span.spanId,
    ...(parent === undefined ? {} : { parent: parent.spanId }),
    start: msOf(start),
    ms: Math.max(0, Number(endTime - start) / 1_000_000),
    ok: span.status._tag !== "Ended" || Exit.isSuccess(span.status.exit) || interrupted,
    attrs: interrupted ? { ...attrs, "effect.fiber.interrupted": true } : attrs,
    ...(told.length === 0 ? {} : {
      events: Array.map(told, ([name, at, attributes]) => ({
        name,
        ms: Number(at - start) / 1_000_000,
        attrs: attrsOf(Record.toEntries(attributes ?? {}))
      }))
    }),
    ...(span.links.length === 0
      ? {}
      : { links: Array.map(span.links, (link) => ({ trace: link.span.traceId, span: link.span.spanId })) }),
    ...(Predicate.isString(fiber) ? { fiber } : {})
  }
}

/** A run's spans and events, kept bounded as they happen. */
export class Capture {
  readonly service: string
  readonly run: string
  /** When the capture began, ms since the epoch. */
  readonly started: number
  readonly meta: Attrs | undefined
  /** The sink: what the run's events are kept in. */
  readonly recorder: FlightRecorder
  /** The spans it keeps. */
  readonly capacity: number
  private readonly kept: Array<SpanData | undefined>
  private head = 0
  private ended = 0
  private refused = 0
  /** The tracers `tracer` made, so one of them is never wrapped again. */
  private readonly wrapped = new WeakSet<Tracer.Tracer>()
  /** While its recorder is frozen, when the last event it kept was: what a span open at the freeze began by. */
  private frozenAt: number | undefined = undefined

  constructor(options: CaptureOptions, recorder: FlightRecorder, started: number) {
    this.service = options.service
    this.started = started
    this.run = options.run ?? `${Math.round(started)}`
    this.meta = options.meta
    this.recorder = recorder
    const asked = options.spans ?? SPANS
    this.capacity = Number.isFinite(asked) ? Math.max(1, Math.floor(asked)) : SPANS
    this.kept = Array.allocate<SpanData>(this.capacity)
  }

  /**
   * Keeps a span that ended, over the oldest once full. While its recorder is frozen, so what led to the trigger stays,
   * a span begun after the freeze is kept only into room the ring has, else counted as lost; a span open at the freeze
   * (the one that failed, and those holding it) is kept as ever.
   */
  keep(span: SpanData): void {
    if (this.recorder.frozen) {
      this.frozenAt ??= this.recorder.tail(1)[0]?.at ?? -Infinity
      if (this.ended >= this.capacity && span.start > this.frozenAt) {
        this.refused++
        return
      }
    } else {
      this.frozenAt = undefined
    }
    this.kept[this.head] = span
    this.head = this.head + 1 === this.capacity ? 0 : this.head + 1
    this.ended++
  }

  /** The spans it lost: overwritten once full, and begun after its recorder froze with no room left for them. */
  get spansDropped(): number {
    return Math.max(0, this.ended - this.capacity) + this.refused
  }

  /** The spans it keeps, the oldest first. */
  spans(): ReadonlyArray<SpanData> {
    const size = Math.min(this.ended, this.capacity)
    if (size === 0) return []
    const first = this.ended > this.capacity ? this.head : 0
    return Array.filterMap(
      Array.makeBy(size, (k) => this.kept[(first + k) % this.capacity]),
      (s) => (s === undefined ? Result.failVoid : Result.succeed(s))
    )
  }

  /**
   * `inner`, with each span it makes kept here when it ends, and its `ed.obs.*` events kept as the recorder's. `inner`
   * may be Effect's own (`isNativeTracer`), whose spans are then kept here alone; one this capture has wrapped already
   * is given back as it is, so no span is kept twice.
   */
  tracer(inner: Tracer.Tracer): Tracer.Tracer {
    if (this.wrapped.has(inner)) return inner
    const span = inner.span.bind(inner)
    const made = Tracer.make({
      span: (options) => new Captured(span(options), this),
      ...(inner.context === undefined ? {} : { context: inner.context })
    })
    this.wrapped.add(made)
    return made
  }

  /** What it holds, as one bundle: the spans and the recorder's events, oldest first, and how many it lost. */
  bundle(meta?: Attrs): TraceBundle {
    const all = this.meta === undefined && meta === undefined ? undefined : { ...this.meta, ...meta }
    return {
      version: 1,
      service: this.service,
      run: this.run,
      started: this.started,
      spans: this.spans(),
      entries: this.recorder.snapshot(),
      dropped: this.recorder.dropped + this.spansDropped,
      ...(all === undefined ? {} : { meta: all })
    }
  }

  /** Keeps nothing more of what it held. */
  clear(): void {
    this.kept.fill(undefined)
    this.head = 0
    this.ended = 0
    this.refused = 0
    this.frozenAt = undefined
    this.recorder.clear()
  }
}

/** The category of the case a span event's name says (`ed.obs.<Tag>`): 0 for a name that says none. */
const categoryOfName = (name: string): number => {
  const categories: Readonly<Record<string, number>> = CATEGORY_OF
  const tag = String.slice(name, SPAN_EVENT_PREFIX.length)
  return Record.has(categories, tag) ? categories[tag] ?? 0 : 0
}

/**
 * A span of the tracer underneath, kept by its capture when it ends, its events with it; a span not sampled is not
 * kept, as an exporter drops it. Once it ends it takes no more events and lets go of those it held.
 */
class Captured implements Tracer.Span {
  readonly _tag = "Span"
  readonly inner: Tracer.Span
  readonly capture: Capture
  told: Array<Told> | undefined = undefined
  constructor(inner: Tracer.Span, capture: Capture) {
    this.inner = inner
    this.capture = capture
  }
  get name() {
    return this.inner.name
  }
  get spanId() {
    return this.inner.spanId
  }
  get traceId() {
    return this.inner.traceId
  }
  get parent() {
    return this.inner.parent
  }
  get annotations() {
    return this.inner.annotations
  }
  get status() {
    return this.inner.status
  }
  get attributes() {
    return this.inner.attributes
  }
  get links() {
    return this.inner.links
  }
  get sampled() {
    return this.inner.sampled
  }
  get kind() {
    return this.inner.kind
  }
  end(endTime: bigint, exit: Exit.Exit<unknown, unknown>): void {
    const was = this.inner.status._tag === "Ended"
    this.inner.end(endTime, exit)
    if (was) return
    const told = this.told ?? []
    this.told = undefined
    if (this.inner.sampled) this.capture.keep(spanDataOf(this.inner, endTime, told))
  }
  attribute(key: string, value: unknown): void {
    this.inner.attribute(key, value)
  }
  /**
   * An event on the span: an `ed.obs.*` one decoded and kept as the recorder's, only when the recorder takes its case;
   * any other held for the span's data, when it is sampled. None once the span has ended.
   */
  event(name: string, startTime: bigint, attributes?: Record<string, unknown>): void {
    this.inner.event(name, startTime, attributes)
    if (this.inner.status._tag === "Ended") return
    if (String.startsWith(name, SPAN_EVENT_PREFIX)) {
      const recorder = this.capture.recorder
      if ((recorder.mask & categoryOfName(name)) === 0) return
      const event = fromSpanEvent(name, attributes ?? {})
      if (event !== undefined) recorder.emit(event, { trace: this.inner.traceId, span: this.inner.spanId })
      return
    }
    if (this.inner.sampled) (this.told ??= []).push([name, startTime, attributes])
  }
  addLinks(links: ReadonlyArray<Tracer.SpanLink>): void {
    this.inner.addLinks(links)
  }
}

/** A capture stamped by the fiber's clock (a `TestClock` too). */
export const makeCapture = (options: CaptureOptions): Effect.Effect<Capture> =>
  Effect.clockWith((clock) =>
    Effect.sync(() => {
      const now = nowOf(clock)
      const recorder = new FlightRecorder({
        ...options,
        capacity: options.capacity ?? ENTRIES,
        mask: options.mask ?? ALL,
        now
      })
      return new Capture(options, recorder, now())
    })
  )

/** The capture a host made (`layerCapture`), for reading what it kept. */
export class Captures extends /*#__PURE__*/ Context.Service<Captures, Capture>()("effect-diagram/Observe/Captures") {}

/**
 * A capture in effect: as `Captures`, its recorder as the sink (`Current`), and the tracer in effect wrapped so the
 * spans that end are kept too.
 */
export const layerCapture = (options: CaptureOptions): Layer.Layer<Captures> =>
  Layer.unwrap(Effect.map(makeCapture(options), (capture) =>
    Layer.mergeAll(
      Layer.succeed(Captures, capture),
      Layer.succeed(Current, capture.recorder),
      Layer.effect(Tracer.Tracer, Effect.map(Effect.service(Tracer.Tracer), (inner) => capture.tracer(inner)))
    )))

/** The clock a capture's spans would keep, for a caller timing plain code beside them. */
export const captureClock = (capture: Capture): () => number => capture.recorder.now ?? liveNow
