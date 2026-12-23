/**
 * A run's trace, kept in memory as it happens: the spans that end and the events a sink is handed, bounded, ready to
 * be read as one `TraceBundle` (for `toPerfetto`, `toSpeedscope`, the slicer and the dev tools' workbench).
 *
 * A `Capture` holds a flight recorder (the sink, `Current`) and a ring of the spans that ended. `tracer(inner)` wraps
 * the tracer in effect so each span that ends is also kept here, its events with it; and an event that code with no sink
 * records on its span (`ed.obs.<Tag>`, `toSpanEvent`) is decoded back (`fromSpanEvent`) and kept as the recorder's
 * own, filed under that span. The spans begun and not ended are kept too (`breadcrumbs`), so a run that hangs says
 * where, and a host's metric readings (`recordMetric`). `layerCapture` puts all three in effect: the capture, its
 * recorder as the sink, and the wrapped tracer. Nothing here reads a file or the environment: a host writes what
 * `bundle` gives.
 */
import * as Array from "effect/Array"
import * as Cause from "effect/Cause"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as String from "effect/String"
import * as Tracer from "effect/Tracer"
import { Current, fiberIdOf, isEnded } from "./current.ts"
import { FlightRecorder, limitOf, nowOf, Ring } from "./ring.ts"
import type { TailTriggers } from "./trigger.ts"
import {
  ALL,
  type Attrs,
  CATEGORY_OF,
  fromSpanEvent,
  type MetricRecord,
  SPAN_EVENT_PREFIX,
  type SpanData,
  type TraceBundle
} from "./types.ts"

/** The spans a capture keeps unless told: the last 65 536 that ended. */
export const SPANS = 65_536

/** The events a capture's recorder keeps unless told. */
export const ENTRIES = 262_144

/** The open spans a capture keeps as breadcrumbs, and the metric readings it keeps, unless told: the last 4096 of each. */
export const BREADCRUMBS = 4096
export const METRICS = 4096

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
  /** The most open spans kept as breadcrumbs (`BREADCRUMBS` unless given). */
  readonly breadcrumbs?: number | undefined
  /** The most metric readings kept (`METRICS` unless given). */
  readonly metrics?: number | undefined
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
  isEnded(span.status) && Exit.isFailure(span.status.exit) && Cause.hasInterruptsOnly(span.status.exit.cause)

/**
 * A span as a bundle holds it: ended at `endTime`, or still open without one (of no length, and `ok`), its attributes as
 * they are now. A span that ended in an interruption alone is not a failure, as Effect's OTLP exporter sets it: it is
 * `ok`, with the attribute `effect.fiber.interrupted`. Its length is never negative: an end before its start (a clock
 * set back) is a span of none. Its events keep their times as told, before it or not. Its fiber is its `fiber`
 * attribute, when it has one, else `ranOn`: the fiber that began it (`#12`), when the caller knows.
 */
export const spanDataOf = (
  span: Tracer.Span,
  endTime: bigint | undefined,
  told: ReadonlyArray<Told>,
  ranOn?: string
): SpanData => {
  const start = span.status.startTime
  const parent = Option.getOrUndefined(span.parent)
  const said = span.attributes.get("fiber")
  const fiber = Predicate.isString(said) ? said : ranOn
  const interrupted = interruptedOnly(span)
  const attrs = attrsOf(span.attributes)
  return {
    name: span.name,
    trace: span.traceId,
    id: span.spanId,
    ...(parent === undefined ? {} : { parent: parent.spanId }),
    start: msOf(start),
    ms: endTime === undefined ? 0 : Math.max(0, Number(endTime - start) / 1_000_000),
    ok: !isEnded(span.status) || Exit.isSuccess(span.status.exit) || interrupted,
    attrs: interrupted ? { ...attrs, "effect.fiber.interrupted": true } : attrs,
    ...(told.length === 0 ? {} : {
      events: Array.map(told, ([name, at, attributes]) => ({
        name,
        ms: Number(at - start) / 1_000_000,
        attrs: attrsOf(Record.toEntries(attributes ?? {}))
      }))
    }),
    ...(span.links.length === 0 ? {} : { links: Array.map(span.links, linkDataOf) }),
    ...(fiber === undefined ? {} : { fiber })
  }
}

/** A link as a bundle holds it: the span it is to, and what it was given, when anything. */
const linkDataOf = ({ attributes, span }: Tracer.SpanLink): NonNullable<SpanData["links"]>[number] => {
  const entries = Record.toEntries(attributes)
  const to = { trace: span.traceId, span: span.spanId }
  return entries.length === 0 ? to : { ...to, attrs: attrsOf(entries) }
}

/** A run's spans, events and metric readings, kept bounded as they happen. */
export class Capture {
  readonly service: string
  readonly run: string
  /** When the capture began, ms since the epoch. */
  readonly started: number
  readonly meta: Attrs | undefined
  /** The sink: what the run's events are kept in. */
  readonly recorder: FlightRecorder
  private readonly ended: Ring<SpanData>
  private readonly readings: Ring<MetricRecord>
  /** The sampled spans begun and not ended, the first begun first, each with what reads it as it is now. */
  private readonly open = new Map<Tracer.Span, () => SpanData>()
  private readonly openMost: number
  private refused = 0
  /** The tracers `tracer` made, so one of them is never wrapped again. */
  private readonly wrapped = new WeakSet<Tracer.Tracer>()

  constructor(options: CaptureOptions, recorder: FlightRecorder, started: number) {
    this.service = options.service
    this.started = started
    this.run = options.run ?? `${Math.round(started)}`
    this.meta = options.meta
    this.recorder = recorder
    this.ended = new Ring(options.spans, SPANS)
    this.readings = new Ring(options.metrics, METRICS)
    this.openMost = limitOf(options.breadcrumbs, BREADCRUMBS)
  }

  /** The most spans it keeps. */
  get capacity(): number {
    return this.ended.capacity
  }

  /**
   * Keeps a span that ended, over the oldest once full. While its recorder is frozen, so what led to the trigger stays,
   * a span begun after the freeze is kept only into room the ring has, else counted as lost; a span open at the freeze
   * (the one that failed, and those holding it) is kept as ever.
   */
  keep(span: SpanData): void {
    const { frozen, last } = this.recorder
    const full = this.ended.size === this.ended.capacity
    if (frozen && full && span.start > (last?.at ?? -Infinity)) this.refused++
    else this.ended.push(span)
    this.recorder.spanEnded(span)
  }

  /** The spans it lost: overwritten once full, and begun after its recorder froze with no room left for them. */
  get spansDropped(): number {
    return this.ended.lost + this.refused
  }

  /** The spans that ended, the oldest first. */
  spans(): ReadonlyArray<SpanData> {
    return this.ended.all()
  }

  /** The sampled spans begun and not ended, the first begun first: where a run is now, or where it hung. */
  breadcrumbs(): ReadonlyArray<SpanData> {
    return Array.map(Array.fromIterable(this.open.values()), (read) => read())
  }

  /**
   * Keeps a metric's reading for the bundle, over the oldest past the most it keeps; frozen or not, as a host may read
   * its metrics once something froze the recorder.
   */
  recordMetric(record: MetricRecord): void {
    this.readings.push(record)
  }

  /** The metric readings it keeps, the oldest first. */
  metrics(): ReadonlyArray<MetricRecord> {
    return this.readings.all()
  }

  /**
   * `inner`, with each sampled span it makes kept here, open until it ends and ended then, and its `ed.obs.*` events
   * kept as the recorder's. `inner` may be Effect's own (`isNativeTracer`), whose spans are then kept here alone; one
   * this capture has wrapped already is given back as it is, so no span is kept twice.
   */
  tracer(inner: Tracer.Tracer): Tracer.Tracer {
    if (this.wrapped.has(inner)) return inner
    const made = Tracer.make({
      span: (options) => this.watch(inner.span(options)),
      ...(inner.context === undefined ? {} : { context: inner.context })
    })
    this.wrapped.add(made)
    return made
  }

  /** `span`, its end and its events told here too; a span not sampled is not kept, as an exporter drops it. */
  private watch(span: Tracer.Span): Tracer.Span {
    const { sampled } = span
    const end = span.end.bind(span)
    const event = span.event.bind(span)
    const fiber = Fiber.getCurrent()
    const ranOn = fiber === undefined ? undefined : fiberIdOf(fiber.id)
    const told: Array<Told> = []
    span.end = (endTime, exit) => {
      const was = isEnded(span.status)
      end(endTime, exit)
      if (was || !sampled) return
      this.open.delete(span)
      this.keep(spanDataOf(span, endTime, told, ranOn))
      told.length = 0
    }
    span.event = (name, at, attributes) => {
      event(name, at, attributes)
      if (isEnded(span.status)) return
      if (String.startsWith(name, SPAN_EVENT_PREFIX)) this.takes(span, name, attributes)
      else if (sampled) told.push([name, at, attributes])
    }
    if (sampled) this.begins(span, () => spanDataOf(span, undefined, told, ranOn))
    return span
  }

  /** Keeps an `ed.obs.*` event of a span as the recorder's, decoded only when the recorder takes its case. */
  private takes(span: Tracer.Span, name: string, attributes: Record<string, unknown> | undefined): void {
    if (!this.recorder.takes(categoryOfName(name))) return
    const event = fromSpanEvent(name, attributes ?? {})
    if (event !== undefined) this.recorder.emit(event, { trace: span.traceId, span: span.spanId })
  }

  /**
   * Notes a span that began, until it ends: past the most it keeps, the one begun first is let go, or, while its
   * recorder is frozen, this one, so what was open at the freeze stays.
   */
  private begins(span: Tracer.Span, read: () => SpanData): void {
    if (this.open.size >= this.openMost) {
      if (this.recorder.frozen) return
      const first = this.open.keys().next()
      if (first.done !== true) this.open.delete(first.value)
    }
    this.open.set(span, read)
  }

  /**
   * What it holds, as one bundle: the spans, the recorder's events and the metric readings, oldest first, the spans
   * still open, and how many spans and events it lost.
   */
  bundle(meta?: Attrs): TraceBundle {
    const all = this.meta === undefined && meta === undefined ? undefined : { ...this.meta, ...meta }
    const breadcrumbs = this.breadcrumbs()
    const metrics = this.metrics()
    return {
      version: 1,
      service: this.service,
      run: this.run,
      started: this.started,
      spans: this.spans(),
      entries: this.recorder.snapshot(),
      dropped: this.recorder.dropped + this.spansDropped,
      ...(all === undefined ? {} : { meta: all }),
      ...(breadcrumbs.length === 0 ? {} : { breadcrumbs }),
      ...(metrics.length === 0 ? {} : { metrics })
    }
  }

  /** Keeps nothing more of what it held: a span open now is kept when it ends, and is no breadcrumb until then. */
  clear(): void {
    this.open.clear()
    this.readings.clear()
    this.ended.clear()
    this.refused = 0
    this.recorder.clear()
  }
}

/** The category of the case a span event's name says (`ed.obs.<Tag>`): 0 for a name that says none. */
const categoryOfName = (name: string): number => {
  const categories: Readonly<Record<string, number>> = CATEGORY_OF
  const tag = String.slice(name, SPAN_EVENT_PREFIX.length)
  return Record.has(categories, tag) ? categories[tag] ?? 0 : 0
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
export const captureClock = (capture: Capture): () => number => capture.recorder.now
