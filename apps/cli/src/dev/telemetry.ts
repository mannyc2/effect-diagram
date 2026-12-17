/**
 * The dev runtimes' telemetry: what a bench script or a test run says of itself, off unless a knob asks. Dev-only: this
 * folder is not in the package's `files`, so the published command has none of it. The knobs are the bin's own two
 * (`../telemetry.ts`) and three of the repo's, read through `effect/Config`:
 *
 *   ED_OTLP_URL=http://127.0.0.1:14318   traces as OTLP JSON to a collector (gpu's Jaeger, which takes only traces)
 *   ED_DEVTOOLS_URL=ws://localhost:34437 traces to Effect DevTools
 *   ED_SPAN_LOG=<folder>|1               every span that ends, one JSON line each, for `effect-diagram dev` to query:
 *                                        in <folder>/<service>-<run>/<pid>.jsonl (`1`: .cache/telemetry), so each run
 *                                        has a folder of its own, a file for each of its processes
 *   ED_SPAN_LOG_MAX=<size>               the most one process's log holds (512MiB); the spans past it are counted
 *   ED_METRICS=<file>                    the metrics below as Prometheus text, written when the program ends
 *
 * With none set, `layer` is empty: no tracer is installed and nothing is imported at a cost a run can measure. With
 * any set, the tracer in context is wrapped (`tap`) so that each span that ends is also seen here, with the events it
 * was given (a log line made inside a span is one): written to the span log, and counted in Effect's own metrics,
 * which `ED_METRICS` writes:
 *
 *   effect_diagram_span_ms{span,type}       how long each span took (a draw and its stages: check, measure, layout,
 *                                           engine, paint), by diagram type
 *   effect_diagram_draws_total{type,law}    draws, by type and by the law that asked for them
 *   effect_diagram_law_models_total{type,law} models a law checked: draws_total over it is the draws one check makes
 *   effect_diagram_scene_marks{type}        marks in each scene drawn
 *
 * The metrics come from the spans the library already makes, so the library's own code counts nothing and costs
 * nothing more when this is off.
 */
import * as Array from "effect/Array"
import * as ByteSize from "effect/ByteSize"
import type * as Cause from "effect/Cause"
import * as Config from "effect/Config"
import * as Console from "effect/Console"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Metric from "effect/Metric"
import * as PrometheusMetrics from "effect/observability/PrometheusMetrics"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import * as Predicate from "effect/Predicate"
import * as Queue from "effect/Queue"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import * as Tracer from "effect/Tracer"
import * as Telemetry from "../telemetry.ts"
import type { SpanRecord } from "./spans.ts"

/** The dev knobs, as `knobs` reads them: each none when unset. */
export interface Knobs {
  readonly devtools: Option.Option<string>
  readonly otlp: Option.Option<string>
  /** `ED_SPAN_LOG`: the folder the span log is written in; `1` or `true` for `SPAN_LOGS`. */
  readonly spanLog: Option.Option<string>
  /** `ED_SPAN_LOG_MAX`: the most one process's span log holds. */
  readonly spanLogMax: ByteSize.ByteSize
  /** `ED_METRICS`: the file the metrics are written to, as Prometheus text, when the program ends. */
  readonly metrics: Option.Option<string>
}

/** Where span logs go when `ED_SPAN_LOG` names no folder, from the working directory. */
export const SPAN_LOGS = ".cache/telemetry"

/** The dev knobs, read from the `ConfigProvider` in context (the environment, by default). */
export const knobs: Config.Config<Knobs> = Config.all({
  devtools: Telemetry.devtools,
  otlp: Telemetry.otlp,
  spanLog: Config.option(Config.String("ED_SPAN_LOG")),
  spanLogMax: Config.withDefault(Config.ByteSize("ED_SPAN_LOG_MAX"), ByteSize.mebibytes(512)),
  metrics: Config.option(Config.String("ED_METRICS"))
})

/** Whether any knob asks for telemetry. */
export const asked = (read: Knobs): boolean =>
  Option.isSome(read.devtools) || Option.isSome(read.otlp) || Option.isSome(read.spanLog) || Option.isSome(read.metrics)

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

/** The time in nanoseconds since the epoch, where a tap keeps its own in place of the fiber's clock. */
export type Now = () => bigint

const NO_EVENTS: ReadonlyArray<SpanEvent> = []

/** A span of the tracer underneath that keeps its events and tells `onEnd` when it ends. */
class Tapped implements Tracer.Span {
  readonly _tag = "Span"
  readonly inner: Tracer.Span
  readonly onEnd: ReadonlyArray<OnEnd>
  readonly now: Now | undefined
  events: Array<SpanEvent> | undefined = undefined
  constructor(inner: Tracer.Span, onEnd: ReadonlyArray<OnEnd>, now: Now | undefined) {
    this.inner = inner
    this.onEnd = onEnd
    this.now = now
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
    const ended = this.inner.status._tag === "Ended"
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
    ;(this.events ??= []).push([name, at, attributes])
  }
  addLinks(links: ReadonlyArray<Tracer.SpanLink>): void {
    this.inner.addLinks(links)
  }
}

/**
 * `inner` with every span it makes also told to `onEnd` when it ends. How `inner` makes a span is taken now, so a
 * caller may then put the tapped tracer in `inner`'s own place (the tests' setup file, `../../test/dev/setup.ts`).
 * Given `now`, each span begins and ends by it and not by its fiber's clock: a test's clock (`TestClock`) stands
 * still.
 */
export const tap = (inner: Tracer.Tracer, onEnd: ReadonlyArray<OnEnd>, now?: Now): Tracer.Tracer => {
  const span = inner.span.bind(inner)
  return Tracer.make({
    span: (options) => new Tapped(span(now === undefined ? options : { ...options, startTime: now() }), onEnd, now),
    ...(inner.context !== undefined && { context: inner.context })
  })
}

/** An attribute as a log line and a metric label hold it: a string, a number or a boolean. */
const plain = (value: unknown): string | number | boolean =>
  Predicate.isString(value) || Predicate.isNumber(value) || Predicate.isBoolean(value)
    ? value
    : globalThis.String(value)

/** Attributes as a log line holds them. */
const plainAll = (attributes: Iterable<readonly [string, unknown]>): Record<string, string | number | boolean> => {
  const attrs: Record<string, string | number | boolean> = {}
  for (const [key, value] of attributes) attrs[key] = plain(value)
  return attrs
}

/** A span that ended, as the span log holds it. */
export const recordOf = ({ endTime, events, span }: Ended): SpanRecord => {
  const start = span.status.startTime
  return {
    name: span.name,
    trace: span.traceId,
    id: span.spanId,
    ...Option.match(span.parent, { onNone: () => ({}), onSome: (parent) => ({ parent: parent.spanId }) }),
    start: Number(start / 1000n) / 1000,
    ms: Number(endTime - start) / 1_000_000,
    ok: span.status._tag !== "Ended" || Exit.isSuccess(span.status.exit),
    attrs: plainAll(span.attributes),
    ...(events.length === 0 ? {} : {
      events: Array.map(events, ([name, time, attributes]) => ({
        name,
        ms: Number(time - start) / 1_000_000,
        attrs: plainAll(Record.toEntries(attributes ?? {}))
      }))
    })
  }
}

/** The most records written to the span log at once, and the longest one waits to be. */
const BATCH = 8192
const WAIT = "250 millis"

const encodeLine = Schema.encodeUnknownOption(Schema.fromJsonString(Schema.Unknown))

/**
 * The span log: each span that ends as one JSON line in `file`, until the file holds `max`. A span that ends is put
 * on a queue as it is, at no more cost to the span than that; a fiber of the layer's scope takes them off in batches
 * (`Stream.groupedWithin`), encodes them and runs them into the file (`FileSystem.sink`). Closing the scope ends the
 * queue, and waits for what is on it to be written. The writes themselves are not traced.
 */
const spanLog = Effect.fnUntraced(function*(file: string, max: ByteSize.ByteSize) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  // A log that cannot be written is a defect: the run was asked to keep one.
  yield* Effect.orDie(fs.makeDirectory(path.dirname(file), { recursive: true }))
  const queue = yield* Queue.unbounded<Ended, Cause.Done>()
  const most = ByteSize.toBigInt(max)
  const count = { kept: 0, dropped: 0, bytes: 0n }
  const lines = (batch: ReadonlyArray<Ended>): string =>
    Array.join(
      Array.map(batch, (ended) => {
        if (count.bytes >= most) {
          count.dropped += 1
          return ""
        }
        const line = `${Option.getOrElse(encodeLine(recordOf(ended)), () => "{}")}\n`
        count.kept += 1
        count.bytes += BigInt(line.length)
        return line
      }),
      ""
    )
  const writing = yield* Stream.fromQueue(queue).pipe(
    Stream.groupedWithin(BATCH, WAIT),
    Stream.map(lines),
    Stream.encodeText,
    Stream.run(fs.sink(file)),
    Effect.orDie,
    Effect.withTracerEnabled(false),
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
            : `, ${count.dropped} more not kept (ED_SPAN_LOG_MAX=${ByteSize.format(max)})`)
      )
    })
  )
  const onEnd: OnEnd = (ended) => {
    Queue.offerUnsafe(queue, ended)
  }
  return onEnd
})

/** Milliseconds from 10 µs to about 10 s, each bound twice the last: a draw's stages span that range. */
const MILLIS = Metric.exponentialBoundaries({ start: 0.01, factor: 2, count: 21 })

/** Marks from 1 to about 65 000, each bound twice the last. */
const MARKS = Metric.exponentialBoundaries({ start: 1, factor: 2, count: 17 })

const spanMs = Metric.histogram("effect_diagram_span_ms", {
  description: "How long each span took, in milliseconds, by span name and diagram type",
  boundaries: MILLIS
})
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
 * The metrics: each span's time by name and type, each draw and each law's model counted, and each scene's
 * marks. A metric with its labels is made once for each set of labels, of which there are as many as span names by
 * types by laws.
 */
const counted = (context: Context.Context<never>): OnEnd => {
  const labelled = new Map<string, Metric.Metric<number, unknown>>()
  const of = (
    metric: Metric.Metric<number, unknown>,
    labels: Record<string, string>
  ): Metric.Metric<number, unknown> => {
    const key = `${metric.id}|${Array.join(Record.values(labels), "|")}`
    const known = labelled.get(key)
    if (known !== undefined) return known
    const made = Metric.withAttributes(metric, labels)
    labelled.set(key, made)
    return made
  }
  const label = (span: Tracer.Span, key: string): string => globalThis.String(span.attributes.get(key) ?? "")
  return ({ endTime, span }) => {
    const type = label(span, "type")
    of(spanMs, { span: span.name, type }).updateUnsafe(Number(endTime - span.status.startTime) / 1_000_000, context)
    if (span.name === DRAW) {
      of(draws, { type, law: label(span, "law") }).updateUnsafe(1, context)
      const marks = span.attributes.get("marks")
      if (Predicate.isNumber(marks)) of(sceneMarks, { type }).updateUnsafe(marks, context)
    }
    if (span.name === LAW_MODEL) of(lawModels, { type, law: label(span, "law") }).updateUnsafe(1, context)
  }
}

/** The metrics as Prometheus text in `file`, written when the scope closes. */
const metricsFile = Effect.fnUntraced(function*(file: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  yield* Effect.addFinalizer(() =>
    Effect.gen(function*() {
      yield* fs.makeDirectory(path.dirname(path.resolve(file)), { recursive: true })
      yield* fs.writeFileString(file, yield* PrometheusMetrics.format())
      yield* Console.error(`metrics: ${file}`)
    }).pipe(Effect.withTracerEnabled(false), Effect.ignore)
  )
})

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
}

/** The most spans waiting to be sent to the collector: a law's draws end faster than a batch is posted. */
const QUEUE = 1 << 20

/** The folder `ED_SPAN_LOG` names. */
const folderOf = (given: string): string => (/^(1|true)$/i.test(given) ? SPAN_LOGS : given)

/** A name as a file's: letters, digits, dots and dashes. */
const slug = (name: string): string => String.replace(name, /[^A-Za-z0-9.-]+/g, "-")

/**
 * The telemetry `read` asks for, as `service`: the exporters (`Telemetry.layers`), and over them the tracer tapped for
 * the span log and the metrics. Empty when `read` asks for none.
 */
export const layerOf = (
  read: Knobs,
  service: Service
): Layer.Layer<never, never, FileSystem.FileSystem | Path.Path> => {
  if (!asked(read)) return Layer.empty
  const dropped = { count: 0 }
  const exporters = Layer.mergeAll(
    Layer.empty,
    ...Telemetry.layers({ devtools: read.devtools, otlp: read.otlp }, {
      serviceName: service.name,
      attributes: service.attributes,
      maxQueueSize: QUEUE,
      signals: "traces",
      onDrop: (count) => {
        dropped.count += count
      }
    })
  )
  const tapped = Layer.effect(
    Tracer.Tracer,
    Effect.gen(function*() {
      const inner = yield* Tracer.Tracer
      const path = yield* Path.Path
      const context = yield* Effect.context<never>()
      const logged = yield* Effect.transposeOption(Option.map(
        read.spanLog,
        (given) =>
          spanLog(
            path.join(folderOf(given), `${slug(service.name)}-${service.run ?? process.pid}`, `${process.pid}.jsonl`),
            read.spanLogMax
          )
      ))
      if (Option.isSome(read.metrics)) yield* metricsFile(read.metrics.value)
      yield* Effect.addFinalizer(() =>
        dropped.count === 0 ? Effect.void : Console.error(`otlp: ${dropped.count} spans dropped, not sent`)
      )
      return tap(inner, [...Option.toArray(logged), counted(context)], service.now)
    })
  )
  return Layer.provideMerge(tapped, exporters)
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
