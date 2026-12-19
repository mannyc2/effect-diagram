/**
 * The dev runtimes' telemetry: what a bench script or a test run says of itself, off unless a knob asks. Dev-only: this
 * folder is not in the package's `files`, so the published command has none of it. The knobs are the bin's own two
 * (`../telemetry.ts`) and the repo's, read through `effect/Config`:
 *
 *   ED_OTLP_URL=http://127.0.0.1:14318   traces as OTLP JSON to a collector (gpu's Jaeger, which takes only traces),
 *                                        through a circuit breaker: a dead or failing collector (no answer, a refused
 *                                        connection, HTTP 5xx or 429) costs a run a few posts
 *   ED_DEVTOOLS_URL=ws://localhost:34437 traces to Effect DevTools (over OTLP's tracer when both are set)
 *   ED_SPAN_LOG=<folder>|1               every span that ends, one JSON line each, for `effect-diagram dev` to query:
 *                                        in <folder>/<service>-<run>/<pid>.jsonl (`1`: .cache/telemetry), so each run
 *                                        has a folder of its own, a file for each of its processes
 *   ED_SPAN_LOG_MAX=<size>               the most UTF-8 bytes one process's log holds (512MiB); the spans past it, and
 *                                        those that end faster than they are written, are counted, not kept
 *   ED_METRICS=<file>                    the metrics below as OpenMetrics text, written when the program ends, each
 *                                        span's time with an exemplar: the trace of a span in each bucket
 *   ED_OBSERVE=<categories>|1            the run's trace kept as it happens (`Observe.makeCapture`): the spans that end
 *                                        and the events of these categories (`pass,match,…`, `all`; `1`: `flight`)
 *   ED_BUNDLE=<file|folder>|1            that trace written as a bundle (NDJSON lines, `./bundle.ts`) when the program
 *                                        ends; a folder (`1`: .cache/telemetry) gets <service>-<run>-<pid>.ndjson. A
 *                                        process with several parts (a test worker's files) writes one a part, the
 *                                        part's name before the extension
 *   ED_FIBERS=1                          each fiber's start, waits and end as `FiberEvent`s (`FiberTimelineSupervisor`)
 *   ED_WATCHDOG_MS=<ms>                  when no fiber starts, waits, wakes or ends for that long, every fiber and its
 *                                        stack on stderr and in <bundle folder>/hang-<pid>.txt (`watchdog`, which sees
 *                                        fibers that wait forever, not a thread stuck in synchronous code)
 *   ED_FREEZE_ON_LINT, _JANK_MS, _SKEW_MS, _LATENCY_MS, _P99   what freezes the capture beside a failure, as the bin
 *                                        reads them (`Telemetry.freezeOn`); each changes nothing of a run not captured
 *   ED_SCHEMA_JIT=1                      the dev tools' decoders compiled ahead (`SchemaJITCompiler`)
 *
 * With none set, `layer` is empty: no tracer is installed and nothing is imported at a cost a run can measure. With
 * any that traces set, the tracer in context is wrapped once (`tap`), so that each span that ends is also seen here,
 * with the events it was given (a log line made inside a span is one): written to the span log, counted in Effect's own
 * metrics (which `ED_METRICS` writes), and kept by the run's capture, whose recorder is then the sink in effect
 * (`Observe.Current`), so the library's events are kept too, and an `ed.obs.<Tag>` span event becomes one. A capture
 * also keeps the run's log lines and failures, and a defect the runtime reports freezes it there and writes
 * `repro-<pid>.zip` (`Bundle.repro`) beside the bundle: the tail reproducer. A bundle's `meta.triggerReason` says what
 * froze the capture that made it, when something did. Its `meta` also anchors the spans'
 * clock to V8's monotonic one (`clock.wallMs`, `clock.monotonicUs`), for a CPU profile's samples (`Flame.stitchCpu`).
 *
 *   effect_diagram_span_ms{span,type}       how long each span took (a draw and its stages: check, measure, layout,
 *                                           engine, paint), by diagram type
 *   effect_diagram_draws_total{type,law}    draws, by type and by the law that asked for them
 *   effect_diagram_law_models_total{type,law} models a law checked: draws_total over it is the draws one check makes
 *   effect_diagram_scene_marks{type}        marks in each scene drawn
 *
 * Each metric keeps at most 256 label sets (`Observe.cardinalityGuard`); the rest are counted under `__other__`. The
 * metrics come from the spans the library already makes, so the library's own code counts nothing and costs nothing
 * more when this is off.
 *
 * A test run puts the same telemetry around each test (`aroundTest`, from `../../test/dev/setup.ts`).
 */
import * as Observe from "@effect-diagram/doc/Observe"
import * as Array from "effect/Array"
import * as ByteSize from "effect/ByteSize"
import * as Cause from "effect/Cause"
import * as Clock from "effect/Clock"
import * as Config from "effect/Config"
import * as Console from "effect/Console"
import * as Context from "effect/Context"
import * as Data from "effect/Data"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as ErrorReporter from "effect/ErrorReporter"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import * as FiberDiagnostics from "effect/FiberDiagnostics"
import * as FiberSet from "effect/FiberSet"
import * as FileSystem from "effect/FileSystem"
import * as Formatter from "effect/Formatter"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import * as Headers from "effect/http/Headers"
import * as Layer from "effect/Layer"
import * as Logger from "effect/Logger"
import * as Metric from "effect/Metric"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import * as CircuitBreaker from "effect/persistence/CircuitBreaker"
import * as Predicate from "effect/Predicate"
import * as Queue from "effect/Queue"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as Schedule from "effect/Schedule"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import * as Supervisor from "effect/Supervisor"
import * as Tracer from "effect/Tracer"
import * as Telemetry from "../telemetry.ts"
import * as Bundle from "./bundle.ts"
import type { SpanRecord } from "./spans.ts"
import { defectOf, FiberTimelineSupervisor, hangDumper, type Run, watchdog, writeOut } from "./watchdog.ts"

export {
  FiberTimelineSupervisor,
  HANG_DUMPS,
  hangDumper,
  linkOf,
  slidingWindow,
  watchdog,
  type WatchdogOptions
} from "./watchdog.ts"

// ── Knobs ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** The dev knobs, as `knobs` reads them: each none (or off) when unset. */
export interface Knobs {
  readonly devtools: Option.Option<string>
  readonly otlp: Option.Option<string>
  /** `ED_SPAN_LOG`: the folder the span log is written in; `1` or `true` for `SPAN_LOGS`. */
  readonly spanLog: Option.Option<string>
  /** `ED_SPAN_LOG_MAX`: the most one process's span log holds. */
  readonly spanLogMax: ByteSize.ByteSize
  /** `ED_METRICS`: the file the metrics are written to, as OpenMetrics text, when the program ends. */
  readonly metrics: Option.Option<string>
  /** `ED_OBSERVE`: the categories the run's capture keeps, as a mask (`Observe.maskOf`). */
  readonly observe: Option.Option<number>
  /** `ED_BUNDLE`: the file or folder the run's bundle is written to when it ends; `1` or `true` for `SPAN_LOGS`. */
  readonly bundle: Option.Option<string>
  /** `ED_FIBERS`: each fiber's start, waits and end kept as `FiberEvent`s. */
  readonly fibers: boolean
  /** `ED_WATCHDOG_MS`: how long the fibers may go quiet before every fiber is dumped. */
  readonly watchdogMs: Option.Option<number>
  /** `ED_SCHEMA_JIT`: the dev tools' decoders compiled ahead. */
  readonly schemaJit: boolean
  /** The `ED_FREEZE_ON_*` knobs: what freezes the run's capture, beside a failure; none unless given. */
  readonly freezeOn?: Observe.TailTriggers | undefined
}

/** Where span logs, bundles, reproducers and hang dumps go when a knob names no folder, from the working directory. */
export const SPAN_LOGS = ".cache/telemetry"

/** Whether a knob's value says only "on": `1`, `true`, `yes`, `on`. */
const isFlag = (given: string): boolean => /^(1|true|yes|on)$/i.test(given)

/** `ED_OBSERVE`'s categories, each one `Observe.CATEGORIES` names (or `1` for `flight`). */
const Categories = Schema.String.check(Schema.makeFilter((text: string) => {
  const unknown = isFlag(text) ? [] : Telemetry.unknownCategories(text)
  return unknown.length === 0 ||
    `unknown categories ${Array.join(unknown, ", ")}: name some of ${Array.join(Record.keys(Observe.CATEGORIES), ", ")}`
}))

/** The mask a list of categories asks for; `1` (or `true`) asks for the flight recorder's (`Observe.FLIGHT`). */
export const maskOfCategories = (text: string): number =>
  isFlag(text) ? Observe.FLIGHT : Observe.maskOf(Telemetry.categoryNames(text))

/** The dev knobs, read from the `ConfigProvider` in context (the environment, by default). */
export const knobs: Config.Config<Knobs> = Config.all({
  devtools: Telemetry.devtools,
  otlp: Telemetry.otlp,
  spanLog: Config.option(Config.String("ED_SPAN_LOG")),
  spanLogMax: Config.withDefault(Config.ByteSize("ED_SPAN_LOG_MAX"), ByteSize.mebibytes(512)),
  metrics: Config.option(Config.String("ED_METRICS")),
  observe: Config.option(Config.map(Config.schema(Categories, "ED_OBSERVE"), maskOfCategories)),
  bundle: Config.option(Config.String("ED_BUNDLE")),
  fibers: Config.withDefault(Config.Boolean("ED_FIBERS"), false),
  watchdogMs: Config.option(Config.schema(Schema.Int.check(Schema.isGreaterThan(0)), "ED_WATCHDOG_MS")),
  schemaJit: Config.withDefault(Config.Boolean("ED_SCHEMA_JIT"), false),
  freezeOn: Telemetry.freezeOn
})

/** Whether the knobs ask for the run's trace to be kept: its categories, its bundle, or its fibers. */
const observing = (read: Knobs): boolean => Option.isSome(read.observe) || Option.isSome(read.bundle) || read.fibers

/** Whether the knobs ask for the tracer to be wrapped. */
const traced = (read: Knobs): boolean =>
  Option.isSome(read.devtools) || Option.isSome(read.otlp) || Option.isSome(read.spanLog) ||
  Option.isSome(read.metrics) || observing(read)

/** Whether any knob asks for telemetry. */
export const asked = (read: Knobs): boolean => traced(read) || Option.isSome(read.watchdogMs) || read.schemaJit

// ── The tap ───────────────────────────────────────────────────────────────────────────────────────────────────────────

/** An event a span was given: its name, when in nanoseconds, and its attributes. A log line inside a span is one. */
export type SpanEvent = readonly [name: string, time: bigint, attributes: Readonly<Record<string, unknown>> | undefined]

/** A span that ended: the span, its end in nanoseconds, and the events it was given. */
export interface Ended {
  readonly span: Tracer.Span
  readonly endTime: bigint
  readonly events: ReadonlyArray<SpanEvent>
}

/** What a tap tells of each span that ends. */
export type OnEnd = (ended: Ended) => void

/** What a tap tells of each event a span is given, as it is given: the span, the event's name and its attributes. */
export type OnEvent = (
  span: Tracer.Span,
  name: string,
  attributes: Readonly<Record<string, unknown>> | undefined
) => void

/** The time in nanoseconds since the epoch, where a tap keeps its own in place of the fiber's clock. */
export type Now = () => bigint

const NO_EVENTS: ReadonlyArray<SpanEvent> = []

/** Whether a span has ended. */
const isEnded = Data.taggedEnum<Tracer.SpanStatus>().$is("Ended")

/** A span of the tracer underneath that keeps its events, tells `onEvent` of each, and tells `onEnd` when it ends. */
class Tapped implements Tracer.Span {
  readonly _tag = "Span"
  readonly inner: Tracer.Span
  readonly onEnd: ReadonlyArray<OnEnd>
  readonly onEvent: OnEvent | undefined
  readonly now: Now | undefined
  events: Array<SpanEvent> | undefined = undefined
  constructor(inner: Tracer.Span, onEnd: ReadonlyArray<OnEnd>, now: Now | undefined, onEvent: OnEvent | undefined) {
    this.inner = inner
    this.onEnd = onEnd
    this.now = now
    this.onEvent = onEvent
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
    const ended = isEnded(this.inner.status)
    const at = this.now === undefined ? endTime : this.now()
    this.inner.end(at, exit)
    if (ended || !this.inner.sampled) return
    const told: Ended = { span: this.inner, endTime: at, events: this.events ?? NO_EVENTS }
    for (const tell of this.onEnd) tell(told)
  }
  attribute(key: string, value: unknown): void {
    this.inner.attribute(key, value)
  }
  event(name: string, startTime: bigint, attributes?: Record<string, unknown>): void {
    const at = this.now === undefined ? startTime : this.now()
    this.inner.event(name, at, attributes)
    // Held for `onEnd`, which a span not sampled never reaches.
    if (this.inner.sampled) (this.events ??= []).push([name, at, attributes])
    this.onEvent?.(this.inner, name, attributes)
  }
  addLinks(links: ReadonlyArray<Tracer.SpanLink>): void {
    this.inner.addLinks(links)
  }
}

/**
 * `inner` with every span it makes also told to `onEnd` when it ends, and each event it is given told to `onEvent`. How
 * `inner` makes a span is taken now, so a caller may then put the tapped tracer in `inner`'s own place (the tests'
 * setup file, `../../test/dev/setup.ts`). Given `now`, each span begins and ends by it and not by its fiber's clock: a
 * test's clock (`TestClock`) stands still.
 */
export const tap = (inner: Tracer.Tracer, onEnd: ReadonlyArray<OnEnd>, now?: Now, onEvent?: OnEvent): Tracer.Tracer => {
  const span = inner.span.bind(inner)
  return Tracer.make({
    span: (options) =>
      new Tapped(span(now === undefined ? options : { ...options, startTime: now() }), onEnd, now, onEvent),
    ...(inner.context !== undefined && { context: inner.context })
  })
}

/** A span that ended, as the span log and a bundle hold it (`Observe.spanDataOf`): its links and its fiber too. */
export const recordOf = ({ endTime, events, span }: Ended): SpanRecord => Observe.spanDataOf(span, endTime, events)

// ── The span log ──────────────────────────────────────────────────────────────────────────────────────────────────────

/** The most records written to the span log at once, and the longest one waits to be. */
const BATCH = 8192
const WAIT = "250 millis"

/** The most spans waiting to be written to the span log: past it, a span that ends is counted and not kept. */
const PENDING = 65_536

const encodeLine = Schema.encodeUnknownOption(Schema.fromJsonString(Schema.Unknown))

const utf8 = new TextEncoder()

/**
 * The span log: each span that ends as one JSON line in `file`, until the file holds `max` UTF-8 bytes. A span that
 * ends is put on a queue as it is, at no more cost to the span than that; a fiber of the layer's scope takes them off
 * in batches (`Stream.groupedWithin`), encodes them and runs them into the file (`FileSystem.sink`). The queue holds
 * at most `PENDING`: a span that ends while it is full, or once the file holds `max`, is counted and not kept. Closing
 * the scope ends the queue, and waits for what is on it to be written. The writes themselves are not traced.
 */
const spanLog = Effect.fnUntraced(function*(file: string, max: ByteSize.ByteSize) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  // A log that cannot be written is a defect: the run was asked to keep one.
  yield* Effect.orDie(fs.makeDirectory(path.dirname(file), { recursive: true }))
  const queue = yield* Queue.dropping<Ended, Cause.Done>(PENDING)
  const most = ByteSize.toBigInt(max)
  const count = { kept: 0, dropped: 0, lost: 0, bytes: 0n }
  // Each line encoded once, its bytes counted and written as they are.
  const bytesOf = (batch: ReadonlyArray<Ended>): Uint8Array => {
    const kept: Array<Uint8Array> = []
    for (const ended of batch) {
      if (count.bytes >= most) {
        count.dropped += 1
        continue
      }
      const line = utf8.encode(`${Option.getOrElse(encodeLine(recordOf(ended)), () => "{}")}\n`)
      count.kept += 1
      count.bytes += BigInt(line.length)
      kept.push(line)
    }
    const out = new Uint8Array(Array.reduce(kept, 0, (n, line) => n + line.length))
    Array.reduce(kept, 0, (at, line) => {
      out.set(line, at)
      return at + line.length
    })
    return out
  }
  const writing = yield* Stream.fromQueue(queue).pipe(
    Stream.groupedWithin(BATCH, WAIT),
    Stream.map(bytesOf),
    Stream.run(fs.sink(file)),
    Effect.orDie,
    Observe.without,
    Effect.forkScoped
  )
  yield* Effect.addFinalizer(() =>
    Effect.gen(function*() {
      yield* Queue.end(queue)
      yield* Fiber.await(writing)
      yield* Console.error(
        `span log: ${count.kept} spans (${ByteSize.format(ByteSize.bytes(count.bytes))}) in ${file}` +
          (count.dropped === 0
            ? ""
            : `, ${count.dropped} more not kept (ED_SPAN_LOG_MAX=${ByteSize.format(max)})`) +
          (count.lost === 0 ? "" : `, ${count.lost} lost: they ended faster than they were written`)
      )
    })
  )
  const onEnd: OnEnd = (ended) => {
    if (count.bytes >= most) count.dropped += 1
    else if (!Queue.offerUnsafe(queue, ended)) count.lost += 1
  }
  return onEnd
})

// ── Metrics ───────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Milliseconds from 10 µs to about 10 s, each bound twice the last: a draw's stages span that range. */
const MILLIS = Metric.exponentialBoundaries({ start: 0.01, factor: 2, count: 21 })

/** Marks from 1 to about 65 000, each bound twice the last. */
const MARKS = Metric.exponentialBoundaries({ start: 1, factor: 2, count: 17 })

const draws = Metric.counter("effect_diagram_draws_total", {
  description: "Draws, by diagram type and by the law that asked for them",
  incremental: true
})
const lawModels = Metric.counter("effect_diagram_law_models_total", {
  description: "Models a law checked, by diagram type and law",
  incremental: true
})
const sceneMarks = Metric.histogram("effect_diagram_scene_marks", {
  description: "Marks in each scene drawn, by diagram type",
  boundaries: MARKS
})

/** The library's spans the metrics count by name. */
const DRAW = "effect-diagram/draw"
const LAW_MODEL = "effect-diagram/law/model"

/**
 * The metrics: each span's time by name and type (`spans`, whose buckets keep the trace of a span that fell in them,
 * at most 256 label sets), each draw and each law's model counted, and each scene's marks. A counter with its labels is
 * made once for each set of labels its guard admits (`Observe.cardinalityGuard`: at most 256 a metric, as types by
 * laws, the rest counted under `__other__`), so a run of many types cannot grow its series, or this, without bound.
 */
const counted = (context: Context.Context<never>, spans: Observe.ExemplarHistogram): OnEnd => {
  const guard = Observe.cardinalityGuard()
  const labelled = new Map<string, Metric.Metric<number, unknown>>()
  const of = (
    metric: Metric.Metric<number, unknown>,
    asked: Record<string, string>
  ): Metric.Metric<number, unknown> => {
    const labels = guard.admit(metric.id, asked)
    const key = `${metric.id}\u0000${Observe.labelKey(labels)}`
    const known = labelled.get(key)
    if (known !== undefined) return known
    const made = Metric.withAttributes(metric, labels)
    labelled.set(key, made)
    return made
  }
  const label = (span: Tracer.Span, key: string): string => globalThis.String(span.attributes.get(key) ?? "")
  return ({ endTime, span }) => {
    const type = label(span, "type")
    spans.recordUnsafe(
      Number(endTime - span.status.startTime) / 1_000_000,
      Context.add(context, Tracer.ParentSpan, span),
      { labels: { span: span.name, type } }
    )
    if (span.name === DRAW) {
      of(draws, { type, law: label(span, "law") }).updateUnsafe(1, context)
      const marks = span.attributes.get("marks")
      if (Predicate.isNumber(marks)) of(sceneMarks, { type }).updateUnsafe(marks, context)
    }
    if (span.name === LAW_MODEL) of(lawModels, { type, law: label(span, "law") }).updateUnsafe(1, context)
  }
}

/**
 * The metrics of `context`'s registry as OpenMetrics text in `file`, each span time's bucket with its exemplar,
 * written whole when the scope closes; a file that cannot be written is said on stderr.
 */
const metricsFile = (file: string, spans: Observe.ExemplarHistogram, context: Context.Context<never>) =>
  Effect.addFinalizer(() =>
    Effect.suspend(() => Telemetry.writeWhole(file, Observe.openMetrics(Metric.snapshotUnsafe(context), [spans]))).pipe(
      Effect.andThen(Console.error(`metrics: ${file}`)),
      Effect.catchCause((cause) => Console.error(`metrics: not written to ${file}: ${Cause.pretty(cause)}`)),
      Observe.without
    )
  )

// ── The run's trace ───────────────────────────────────────────────────────────────────────────────────────────────────

/** What a runtime is, for its telemetry: the service its spans are filed under, and what else to say of it. */
export interface Service {
  /** The service's name: `effect-diagram-bench`, `effect-diagram-vitest`. */
  readonly name: string
  /** Attributes of the OTLP resource: the script. */
  readonly attributes?: Record<string, unknown> | undefined
  /** What the processes of one run share, where it has several (a test run's workers): this process's id unless given. */
  readonly run?: string | undefined
  /** The time spans are kept by, where the fibers' clock is not the wall's (`tap`). */
  readonly now?: Now | undefined
  /**
   * Which part of the run this runtime is, where one process runs several in turn, each with a runtime of its own (a
   * test worker's files): its bundle and its reproducer are its own, the part's name before the file's extension.
   */
  readonly part?: string | undefined
}

/** A name as a file's: letters, digits, dots and dashes. */
const slug = (name: string): string => String.replace(name, /[^A-Za-z0-9.-]+/g, "-")

/** The run a service's processes share. */
const runOf = (service: Service): string => service.run ?? `${process.pid}`

/** Whether an event a span was given carries a library event (`ed.obs.<Tag>`), which the recorder keeps instead. */
const isObserved = (event: SpanEvent): boolean => String.startsWith(event[0], Observe.SPAN_EVENT_PREFIX)

/** The category of each event case, by its tag. */
const CATEGORY_OF: Readonly<Record<string, number>> = Observe.CATEGORY_OF

/**
 * What the tap tells a capture: each span that ends, kept with its own events (the tap tells only of a span that is
 * sampled); and each `ed.obs.<Tag>` span event, as it is given, of a case the recorder takes, decoded
 * (`Observe.fromSpanEvent`) and kept by the recorder under that span. The case is read from the event's name and its
 * category checked first, so an event the recorder does not take costs no decoding.
 */
const captured = (capture: Observe.Capture): { readonly onEnd: OnEnd; readonly onEvent: OnEvent } => {
  const recorder = capture.recorder
  return {
    onEnd: ({ endTime, events, span }) =>
      capture.keep(
        Observe.spanDataOf(
          span,
          endTime,
          Array.some(events, isObserved)
            ? Array.filter(events, (e) => !isObserved(e))
            : events
        )
      ),
    onEvent: (span, name, attributes) => {
      if (!String.startsWith(name, Observe.SPAN_EVENT_PREFIX)) return
      const tag = String.slice(name, Observe.SPAN_EVENT_PREFIX.length)
      if (!Record.has(CATEGORY_OF, tag) || (recorder.mask & (CATEGORY_OF[tag] ?? 0)) === 0) return
      const event = Observe.fromSpanEvent(name, attributes ?? {})
      if (event !== undefined) recorder.emit(event, { trace: span.traceId, span: span.spanId })
    }
  }
}

/** What a run was, as its bundle says: the process, and the service's attributes (the script). */
const metaOf = (service: Service): Observe.Attrs => ({
  pid: process.pid,
  ...Record.map(
    service.attributes ?? {},
    (value): string | number | boolean =>
      Predicate.isString(value) || Predicate.isBoolean(value) || (Predicate.isNumber(value) && Number.isFinite(value))
        ? value
        : Formatter.format(value)
  )
})

/** The folder `ED_BUNDLE` names: its own, a file's, or `SPAN_LOGS` for `1` (or unset). Reproducers and dumps go there. */
const folderOf = (read: Knobs, path: Path.Path): string =>
  Option.match(read.bundle, {
    onNone: () => SPAN_LOGS,
    onSome: (given) => isFlag(given) ? SPAN_LOGS : Bundle.formatOf(given) === undefined ? given : path.dirname(given)
  })

/** A service's part as the end of a file's name: `.<part>`, or nothing. */
const partOf = (service: Service): string => service.part === undefined ? "" : `.${slug(service.part)}`

/**
 * The file the run's bundle is written to: the one `ED_BUNDLE` names (its part's own beside it), or one of the
 * process's in its folder.
 */
const bundleFileOf = (given: string, folder: string, service: Service, path: Path.Path): string => {
  if (isFlag(given) || Bundle.formatOf(given) === undefined) {
    return path.join(folder, `${slug(service.name)}-${slug(runOf(service))}-${process.pid}${partOf(service)}.ndjson`)
  }
  const extension = path.extname(given)
  return `${String.slice(given, 0, given.length - extension.length)}${partOf(service)}${extension}`
}

/** The clock anchor (`Telemetry.clockAnchor`) of the spans a service keeps: by its own clock, else by `clock`. */
const anchorAt = (service: Service, clock: Clock.Clock): Observe.Attrs =>
  Telemetry.clockAnchor(service.now ?? (() => clock.currentTimeNanosUnsafe()))

/** The clock anchor of the spans a service keeps, now (`anchorAt`, by the fiber's clock). */
const anchorOf = (service: Service): Effect.Effect<Observe.Attrs> =>
  Effect.clockWith((clock: Clock.Clock) => Effect.sync(() => anchorAt(service, clock)))

/**
 * The run's bundle written to `file` when the scope closes, however it closes, its `meta` with the clock anchor, said
 * on stderr in one line.
 */
const bundleAtClose = (capture: Observe.Capture, file: string, service: Service) =>
  Effect.addFinalizer((exit) =>
    Effect.gen(function*() {
      const bundle = capture.bundle({
        ...(yield* anchorOf(service)),
        ...Telemetry.triggerMeta(capture.recorder),
        exit: exit._tag
      })
      yield* Bundle.writeBundle(file, bundle)
      yield* Console.error(
        `bundle: ${bundle.spans.length} spans, ${bundle.entries.length} events` +
          (bundle.dropped === 0 ? "" : ` (${bundle.dropped} lost)`) +
          Telemetry.frozenText(capture.recorder) + ` in ${file}`
      )
    }).pipe(
      Observe.without,
      Effect.catchCause((cause) => Console.error(`bundle: not written to ${file}: ${Cause.pretty(cause)}`))
    )
  )

/**
 * The tail reproducer: an error reporter that, at the first defect the runtime reports, freezes the recorder (what led
 * up to the defect is what it keeps) and writes the run's reproducer (`Bundle.repro`) to `file`, its bundle's `meta`
 * with the defect, what froze the recorder (a trigger may have before it) and the clock anchor.
 */
const tailReproducer = (
  capture: Observe.Capture,
  file: string,
  run: Run,
  service: Service
): ErrorReporter.ErrorReporter => {
  const state = { written: false }
  return ErrorReporter.make(({ cause, fiber }) => {
    if (state.written || !Cause.hasDies(cause)) return
    state.written = true
    const defect = defectOf(cause)
    capture.recorder.freeze(`failure: ${defect}`)
    const bundle = capture.bundle({
      ...anchorAt(service, fiber.getRef(Clock.Clock)),
      ...Telemetry.triggerMeta(capture.recorder),
      defect
    })
    run(
      Effect.flatMap(Bundle.repro(bundle), (zip) => writeOut(file, zip)).pipe(
        Effect.andThen(Console.error(`repro: ${defect}: ${file}`)),
        Observe.without,
        Effect.catchCause((cause) => Console.error(`repro: not written to ${file}: ${Cause.pretty(cause)}`))
      )
    )
  })
}

/**
 * What a capture puts in effect: its recorder as the sink, the run's log lines and reported failures kept by it (the
 * recorder frozen at a failure), and the tail reproducer.
 */
const layerCaptured = (capture: Observe.Capture, repro: string, run: Run, service: Service): Layer.Layer<never> =>
  Layer.mergeAll(
    Layer.succeed(Observe.Current, capture.recorder),
    capture.recorder.takes(Observe.LOG) ? Logger.layer([Observe.recordLogs], { mergeWithExisting: true }) : Layer.empty,
    ErrorReporter.layer([
      Observe.flightRecorderErrorReporter({ sink: capture.recorder, freeze: true }),
      tailReproducer(capture, repro, run, service)
    ], { mergeWithExisting: true })
  )

// ── The collector ─────────────────────────────────────────────────────────────────────────────────────────────────────

/** The longest one export to the collector may take before it counts as failed. */
const EXPORT_TIMEOUT = "10 seconds"

/** A circuit's change, in one line. */
const transitionText = (transition: CircuitBreaker.Transition): string =>
  transition.to === "Open"
    ? `otlp: the collector failed; exports refused for ${Duration.format(transition.retryAfter)} ` +
      `(opening ${transition.consecutiveOpenings})`
    : transition.to === "HalfOpen"
    ? "otlp: trying the collector again"
    : "otlp: the collector answers again"

/** How long a `Retry-After` header asks the circuit to stay open, read at `now` (ms); none, or one that does not parse. */
const retryAfterOf = (value: string | null, now: number): Duration.Duration | undefined => {
  if (value === null) return undefined
  const parsed = Headers.parseRetryAfter(value)
  return Result.isSuccess(parsed) ? Headers.retryAfterDelay(parsed.success, now) : undefined
}

/**
 * How a post counts for the collector's circuit: an error, a refused connection or no answer, and an answer of HTTP
 * 5xx or 429 (the collector failing or shedding load, its `Retry-After` the circuit's hint), fail; any other answer
 * succeeds. The answer itself goes back to the exporter as it came, which retries or drops as it does.
 */
const outcomeOf = (exit: Exit.Exit<Response, unknown>): Effect.Effect<CircuitBreaker.Outcome> => {
  if (Exit.isFailure(exit)) return Effect.succeed(CircuitBreaker.failure())
  const answer = exit.value
  if (answer.status < 500 && answer.status !== 429) return Effect.succeed(CircuitBreaker.success)
  return Effect.clockWith((clock) =>
    Effect.succeed(CircuitBreaker.failure({
      retryAfter: retryAfterOf(answer.headers.get("retry-after"), clock.currentTimeMillisUnsafe())
    }))
  )
}

/**
 * The fetch the OTLP exporter posts with (over the `Fetch` in context), through a circuit breaker: three failed posts
 * in a row (`outcomeOf`: an error, a refused connection, no answer in `EXPORT_TIMEOUT`, HTTP 5xx or 429) open the
 * circuit, and a post is then refused at once, without waiting on the collector, until a probe gets through (after
 * 1 s, doubling to at most a minute, or as long as the collector's `Retry-After` asks). Each change is said on stderr.
 */
export const layerGuardedFetch: Layer.Layer<never> = Layer.effect(
  FetchHttpClient.Fetch,
  Effect.gen(function*() {
    const breaker = yield* CircuitBreaker.make({
      tripPolicy: CircuitBreaker.consecutive(3),
      openDuration: Schedule.exponential("1 second"),
      maxOpenDuration: "1 minute"
    })
    yield* Effect.forkScoped(Stream.runForEach(breaker.transitions, (t) => Console.error(transitionText(t))))
    const base = yield* FetchHttpClient.Fetch
    const run = Effect.runPromiseWith(yield* Effect.context<never>())
    const guarded = (input: string | URL | Request, init?: RequestInit): Promise<Response> =>
      run(
        Effect.tryPromise({
          try: (signal) =>
            base(input, { ...init, signal: init?.signal ? AbortSignal.any([init.signal, signal]) : signal }),
          catch: (cause) => new Cause.UnknownError(cause, "the post to the collector failed")
        }).pipe(
          Effect.timeout(EXPORT_TIMEOUT),
          breaker.execute({ key: "collector", classify: outcomeOf }),
          Effect.withTracerEnabled(false)
        )
      )
    return Object.assign(guarded, { preconnect: base.preconnect })
  })
).pipe(Layer.provide(CircuitBreaker.layerStoreMemory()))

// ── The layer ─────────────────────────────────────────────────────────────────────────────────────────────────────────

/** The most spans waiting to be sent to the collector: a law's draws end faster than a batch is posted. */
const QUEUE = 1 << 20

/** The folder `ED_SPAN_LOG` names. */
const spanLogFolder = (given: string): string => (isFlag(given) ? SPAN_LOGS : given)

/**
 * The tracer in context, wrapped once (`tap`) for the span log, the metrics and the capture, with what each needs
 * kept open in the layer's scope.
 */
const tapped = Effect.fnUntraced(function*(read: Knobs, service: Service, capture: Observe.Capture | undefined) {
  const inner = yield* Tracer.Tracer
  const path = yield* Path.Path
  const context = yield* Effect.context<never>()
  const logged = yield* Effect.transposeOption(Option.map(
    read.spanLog,
    (given) =>
      spanLog(
        path.join(spanLogFolder(given), `${slug(service.name)}-${runOf(service)}`, `${process.pid}.jsonl`),
        read.spanLogMax
      )
  ))
  const spans = Observe.exemplarHistogram("effect_diagram_span_ms", {
    description: "How long each span took, in milliseconds, by span name and diagram type",
    boundaries: MILLIS
  })
  if (Option.isSome(read.metrics)) yield* metricsFile(read.metrics.value, spans, context)
  const kept = capture === undefined ? undefined : captured(capture)
  return tap(
    inner,
    [...Option.toArray(logged), counted(context, spans), ...(kept === undefined ? [] : [kept.onEnd])],
    service.now,
    kept?.onEvent
  )
})

/**
 * What the knobs ask for besides the exporters, built in the layer's scope: the decoders compiled, the capture, the
 * tapped tracer, the capture's sink, logs, failures and bundle, and the fibers' supervisor and watchdog.
 */
const observed = (read: Knobs, service: Service) =>
  Effect.gen(function*() {
    const path = yield* Path.Path
    if (read.schemaJit) Bundle.enableJit()
    const writes = yield* FiberSet.make<void, never>()
    // Registered after the set, so run before it closes: the writes in flight finish.
    yield* Effect.addFinalizer(() => FiberSet.awaitEmpty(writes))
    const run: Run = yield* FiberSet.runtime(writes)<FileSystem.FileSystem | Path.Path>()
    // The hang dumper holds nothing to release: what it writes, `run` writes, and the set waits for.
    const folder = folderOf(read, path)
    const mask = Option.getOrElse(read.observe, () => Observe.FLIGHT) | (read.fibers ? Observe.FIBER : 0)
    const capture = observing(read)
      ? yield* Observe.makeCapture({
        service: service.name,
        run: runOf(service),
        mask,
        meta: metaOf(service),
        ...read.freezeOn
      })
      : undefined
    const layers: Array<Layer.Layer<never>> = []
    if (traced(read)) layers.push(Layer.succeed(Tracer.Tracer, yield* tapped(read, service, capture)))
    if (capture !== undefined) {
      layers.push(layerCaptured(capture, path.join(folder, `repro-${process.pid}${partOf(service)}.zip`), run, service))
      if (Option.isSome(read.bundle)) {
        yield* bundleAtClose(capture, bundleFileOf(read.bundle.value, folder, service, path), service)
      }
    }
    const timeline = read.fibers ? new FiberTimelineSupervisor(capture?.recorder) : undefined
    const watched = timeline ?? (Option.isSome(read.watchdogMs) ? FiberDiagnostics.makeUnsafe() : undefined)
    if (watched !== undefined) {
      layers.push(Supervisor.layer(watched))
    }
    if (watched !== undefined && Option.isSome(read.watchdogMs)) {
      yield* watchdog(watched, {
        quietFor: Duration.millis(read.watchdogMs.value),
        sink: capture?.recorder,
        onDump: hangDumper(path.join(folder, `hang-${process.pid}.txt`), run)
      })
    }
    return Layer.mergeAll(Layer.empty, ...layers)
  })

/**
 * The telemetry `read` asks for, as `service`: the exporters (`Telemetry.layerExporters`, DevTools over OTLP, the
 * collector's posts through a circuit breaker), and over them the tracer tapped for the span log, the metrics and the
 * capture, with the capture's sink, the fibers' supervisor and the watchdog. Empty when `read` asks for none.
 */
export const layerOf = (
  read: Knobs,
  service: Service
): Layer.Layer<never, never, FileSystem.FileSystem | Path.Path> => {
  if (!asked(read)) return Layer.empty
  const dropped = { count: 0 }
  const exporters = Telemetry.layerExporters({ devtools: read.devtools, otlp: read.otlp }, {
    serviceName: service.name,
    attributes: service.attributes,
    maxQueueSize: QUEUE,
    signals: "traces",
    onDrop: (count) => {
      dropped.count += count
    }
  }).pipe(Layer.provide(Option.isSome(read.otlp) ? layerGuardedFetch : Layer.empty))
  const said = Layer.effectDiscard(
    Effect.addFinalizer(() =>
      dropped.count === 0 ? Effect.void : Console.error(`otlp: ${dropped.count} spans dropped, not sent`)
    )
  )
  return Layer.provideMerge(Layer.merge(Layer.unwrap(observed(read, service)), said), exporters)
}

/** The knobs, a malformed one said on stderr in one line. */
const readKnobs = Effect.tapError(
  knobs,
  (error) => Console.error(`telemetry: ${String.replace(error.message, /\s*\n\s*/g, " ")}`)
)

/** The telemetry the knobs ask for, as `service`; empty, and nothing installed, when they ask for none. */
export const layer = (
  service: Service
): Layer.Layer<never, Config.ConfigError, FileSystem.FileSystem | Path.Path> =>
  Layer.unwrap(Effect.map(readKnobs, (read) => layerOf(read, service)))

// ── Around a test ─────────────────────────────────────────────────────────────────────────────────────────────────────

/** A test, as its root span names it: its describes and its name, and its file. */
export interface TestName {
  readonly name: string
  readonly file: string
}

/**
 * What a test runs with, of the telemetry a runtime of `layer` holds (`context`): its tracer, the capture's sink
 * (`Observe.Current`), loggers and error reporters, each where the test's own context has none (a test that gives its
 * own keeps it); the fibers' supervisor over the test's fiber and all it forks (`Effect.withSupervisor`); a failure the
 * test ends in reported (`Effect.withErrorReporting`: kept by the capture, which freezes there); all of it in a root
 * span of its own, named for the test, so tests run at once (`it.concurrent`) each keep their own trace.
 */
export const aroundTest = (context: Context.Context<never>) => {
  const given = Context.pick(
    Tracer.Tracer,
    Observe.Current,
    Logger.CurrentLoggers,
    ErrorReporter.CurrentErrorReporters
  )(context)
  const supervisor = Context.getOrUndefined(context, Supervisor.Supervisor)
  return <A, E, R>(self: Effect.Effect<A, E, R>, test: TestName): Effect.Effect<A, E, R> =>
    (supervisor === undefined ? self : Effect.withSupervisor(self, supervisor)).pipe(
      Effect.withErrorReporting,
      Effect.withSpan(test.name, { root: true, attributes: { test: true, file: test.file } }),
      Effect.updateContext((current: Context.Context<R>) => Context.merge(given, current))
    )
}
