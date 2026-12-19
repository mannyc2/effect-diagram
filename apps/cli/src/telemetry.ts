/**
 * Where a host sends what its program says of itself, and what it keeps of it. The bin's host (`./host.ts`) reads the
 * knobs here beside its own, and the repo's dev runtimes (the bench scripts and the tests: `./dev/telemetry.ts`, which
 * the package does not ship) read the same ones, so one variable turns the same exporters on in each. Nothing is sent,
 * kept or written unless a flag or a knob asks.
 *
 *   ED_DEVTOOLS_URL=<url>         traces to Effect DevTools (`--devtools[=url]`)
 *   ED_OTLP_URL=<url>|config      traces, metrics and logs as OTLP to a collector (`--otlp[=url]`); `config` reads
 *                                 the standard OTEL_EXPORTER_OTLP_* variables (`Otlp.layerFromConfig`)
 *   ED_OTLP_FORMAT=json|protobuf  how OTLP is encoded (json)
 *   ED_OTLP_EXEMPLARS=0           leave out what goes to the collector at `ED_OTLP_URL` when the program ends: each
 *                                 span's time in a histogram whose buckets keep an exemplar (on unless set to 0; never
 *                                 sent to one named by `config`)
 *   ED_LOG_FORMAT=json|logfmt|pretty  each log line on stderr as one line, with the W3C trace context of the span it
 *                                 was written in (`Observe.correlatedLogger`)
 *   ED_RUNTIME_METRICS=1          the fiber runtime's own metrics (`Metric.enableRuntimeMetricsLayer`)
 *   ED_METRICS=<file>             every metric as OpenMetrics text when the program ends, each span's time in a
 *                                 histogram whose buckets keep an exemplar: the trace of a span that fell in it
 *
 * Knobs that freeze an observed run's recorder, so what led to the trigger is what it keeps (`freezeOn`). Each changes
 * nothing of a run no flag observes, and unset costs nothing:
 *
 *   ED_FREEZE_ON_LINT=1           a scene's lint that found a problem
 *   ED_FREEZE_ON_JANK_MS=<ms>     a kernel slice, a motion frame or a drag's renders longer than this
 *   ED_FREEZE_ON_SKEW_MS=<ms>     an event log sync whose clock skew is past this
 *   ED_FREEZE_ON_LATENCY_MS=<ms>  one unit of work (a draw, a commit, a sync, a pool's lease) longer than this
 *   ED_FREEZE_ON_P99=1            a unit of work longer than its own 99th percentile so far
 *
 * And the flags, which keep the run's trace in memory as it happens (`Observe.layerCapture`) and write it when the
 * program ends, a failure or an interrupt too:
 *
 *   --observe[=<categories>]      what to keep (`all`, or `pass,match,…`: `Observe.CATEGORIES`); a name it does not
 *                                 know is an error
 *   --perfetto=<file>             the trace in Chrome's trace format, for Perfetto (ui.perfetto.dev)
 *   --flight-recorder=<file>      the trace as a bundle (NDJSON lines, `Observe.BundleLine`), for `effect-diagram dev`
 *
 * A run observed (`--observe` or `--flight-recorder`) with no file named writes its bundle to
 * `effect-diagram.trace.ndjson`; `--perfetto` alone writes the Chrome trace alone. Each file is written whole or not at
 * all (beside it first, then moved over it), and no bundle line passes `MAX_LINE_BYTES`. A failure the runtime
 * reports freezes the recorder, so what led to it is what is written; the bundle's `meta.triggerReason` says what froze
 * it.
 *
 * The exporters stack, each over the one below, so none takes the place of another: the log format (`ED_LOG_FORMAT`)
 * at the bottom, OTLP over it (its logger added to the correlated one), DevTools over OTLP (its tracer wrapping
 * OTLP's), then the metrics file and the observed run, each wrapping the tracer under it. The exemplars' histogram sits
 * between OTLP and DevTools, and the metrics file prints that one rather than keep its own.
 *
 * The knobs are read through `effect/Config` from the `ConfigProvider` in context, the environment by default: the
 * library under `packages/` reads no environment and imports no exporter.
 */
import * as Observe from "@effect-diagram/doc/Observe"
import * as Array from "effect/Array"
import * as Cause from "effect/Cause"
import * as Clock from "effect/Clock"
import * as Config from "effect/Config"
import * as ConfigProvider from "effect/ConfigProvider"
import * as Console from "effect/Console"
import * as Context from "effect/Context"
import * as Data from "effect/Data"
import * as DevTools from "effect/devtools/DevTools"
import * as Effect from "effect/Effect"
import * as ErrorReporter from "effect/ErrorReporter"
import type * as Exit from "effect/Exit"
import * as FileSystem from "effect/FileSystem"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientRequest from "effect/http/HttpClientRequest"
import * as Layer from "effect/Layer"
import * as Logger from "effect/Logger"
import * as Match from "effect/Match"
import * as Metric from "effect/Metric"
import * as Otlp from "effect/observability/Otlp"
import type * as OtlpExporter from "effect/observability/OtlpExporter"
import * as OtlpSerialization from "effect/observability/OtlpSerialization"
import * as OtlpTracer from "effect/observability/OtlpTracer"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import type * as PlatformError from "effect/PlatformError"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as Runtime from "effect/Runtime"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as Tracer from "effect/Tracer"

/** Where an OpenTelemetry collector listens for OTLP over HTTP by default. */
export const OTLP_URL = "http://localhost:4318"

/** The collector `ED_OTLP_URL=config` names: the one the standard OTEL_EXPORTER_OTLP_* variables say. */
export const OTLP_FROM_CONFIG = "config"

/** The name a host's telemetry goes by unless it gives its own: the command's. */
const SERVICE = "effect-diagram"

/** `ED_DEVTOOLS_URL`: send traces to Effect DevTools at this URL. None when unset. */
export const devtools: Config.Config<Option.Option<string>> = /*#__PURE__*/ Config.option(
  /*#__PURE__*/ Config.String("ED_DEVTOOLS_URL")
)

/** `ED_OTLP_URL`: send traces, metrics and logs as OTLP to this collector. None when unset. */
export const otlp: Config.Config<Option.Option<string>> = /*#__PURE__*/ Config.option(
  /*#__PURE__*/ Config.String("ED_OTLP_URL")
)

/** How OTLP is encoded. */
export type OtlpFormat = "json" | "protobuf"

/** `ED_OTLP_FORMAT`: `json` (unless set) or `protobuf`. */
export const otlpFormat: Config.Config<OtlpFormat> = /*#__PURE__*/ Config.withDefault(
  /*#__PURE__*/ Config.Literals(["json", "protobuf"], "ED_OTLP_FORMAT"),
  "json"
)

/** `ED_OTLP_EXEMPLARS`: whether a collector is sent each span's time with exemplars (`layerExemplars`). It is, unless `0`. */
export const otlpExemplars: Config.Config<boolean> = /*#__PURE__*/ Config.withDefault(
  /*#__PURE__*/ Config.Boolean("ED_OTLP_EXEMPLARS"),
  true
)

/** How each log line is printed. */
export type LogFormat = "json" | "logfmt" | "pretty"

/** `ED_LOG_FORMAT`: log lines as one line each with their trace context. None (Effect's own) when unset. */
export const logFormat: Config.Config<Option.Option<LogFormat>> = /*#__PURE__*/ Config.option(
  /*#__PURE__*/ Config.Literals(["json", "logfmt", "pretty"], "ED_LOG_FORMAT")
)

/** `ED_RUNTIME_METRICS`: the fiber runtime's own metrics. Off unless set. */
export const runtimeMetrics: Config.Config<boolean> = /*#__PURE__*/ Config.withDefault(
  /*#__PURE__*/ Config.Boolean("ED_RUNTIME_METRICS"),
  false
)

/** `ED_METRICS`: the file every metric is written to, as OpenMetrics text, when the program ends. None when unset. */
export const metricsFile: Config.Config<Option.Option<string>> = /*#__PURE__*/ Config.option(
  /*#__PURE__*/ Config.String("ED_METRICS")
)

/** A length of time in milliseconds: a number, and none below 0. */
const Millis = /*#__PURE__*/ Schema.Finite.check(/*#__PURE__*/ Schema.isGreaterThanOrEqualTo(0))

/** A trigger's limit: `name` in milliseconds, none when unset. */
const limitMs = (name: string): Config.Config<Option.Option<number>> => Config.option(Config.schema(Millis, name))

/** A trigger that is on or off: `name`, off when unset. */
const flag = (name: string): Config.Config<boolean> => Config.withDefault(Config.Boolean(name), false)

/**
 * The `ED_FREEZE_ON_*` knobs: what freezes an observed run's recorder, beside a failure, which always does. With none
 * set the recorder has no trigger and checks nothing for them.
 */
export const freezeOn: Config.Config<Observe.TailTriggers> = /*#__PURE__*/ Config.map(
  /*#__PURE__*/ Config.all({
    lint: /*#__PURE__*/ flag("ED_FREEZE_ON_LINT"),
    jankMs: /*#__PURE__*/ limitMs("ED_FREEZE_ON_JANK_MS"),
    skewMs: /*#__PURE__*/ limitMs("ED_FREEZE_ON_SKEW_MS"),
    latencyMs: /*#__PURE__*/ limitMs("ED_FREEZE_ON_LATENCY_MS"),
    p99: /*#__PURE__*/ flag("ED_FREEZE_ON_P99")
  }),
  ({ jankMs, latencyMs, lint, p99, skewMs }) => ({
    freezeOnLintError: lint,
    freezeOnJankMs: Option.getOrUndefined(jankMs),
    freezeOnSkewMs: Option.getOrUndefined(skewMs),
    freezeOnLatencyMs: Option.getOrUndefined(latencyMs),
    freezeOnP99: p99
  })
)

/** How a host exports OTLP, where it differs from the command. */
export interface OtlpOptions {
  /** The service the telemetry is filed under; `SERVICE` unless given. */
  readonly serviceName?: string | undefined
  /** Attributes of the resource, beside its name: the script, the test file. */
  readonly attributes?: Record<string, unknown> | undefined
  /** The most spans or log lines waiting to be sent; past it they are dropped. The exporter's own (2048) unless given. */
  readonly maxQueueSize?: number | undefined
  /** Told how many were dropped, each time some are. */
  readonly onDrop?: ((count: number) => void) | undefined
  /** What is sent: traces, metrics and logs (`all`, unless given), or `traces` alone, for a collector that takes only those. */
  readonly signals?: "all" | "traces" | undefined
  /** How it is encoded: `json` unless given. */
  readonly format?: OtlpFormat | undefined
}

/** The serialization `format` names. */
const serializationOf = (format: OtlpFormat | undefined): Layer.Layer<OtlpSerialization.OtlpSerialization> =>
  format === "protobuf" ? OtlpSerialization.layerProtobuf : OtlpSerialization.layerJson

/**
 * The standard variables a collector named by config (`config`) reads its queue's length from, set to `most` where the
 * environment (the `ConfigProvider` in context) sets none: OTEL_BSP_MAX_QUEUE_SIZE for spans, OTEL_BLRP_MAX_QUEUE_SIZE
 * for log lines. Nothing when `most` is not given.
 */
const queueFromConfig = (most: number | undefined): Layer.Layer<never> =>
  most === undefined ? Layer.empty : ConfigProvider.layerAdd(ConfigProvider.fromEnv({
    env: { OTEL_BSP_MAX_QUEUE_SIZE: `${most}`, OTEL_BLRP_MAX_QUEUE_SIZE: `${most}` }
  }))

/** Where a collector at `url` takes a signal. */
const signalUrl = (url: string, signal: "traces" | "metrics"): string =>
  `${String.replace(url, /\/+$/, "")}/v1/${signal}`

/**
 * Traces, metrics and logs as OTLP to the collector at `url`, over fetch (`Otlp.layerJson`, `Otlp.layerProtobuf` for
 * `format: "protobuf"`), as the command `effect-diagram` unless `options` names another service; flushed when the
 * program ends, and by the `Flusher` it gives. For `url` `config`, the collector and its headers are the ones the
 * standard OTEL_EXPORTER_OTLP_* variables name (`Otlp.layerFromConfig`), its queue `options.maxQueueSize` long unless
 * they say otherwise. Traces alone (`OtlpTracer.layer`, to `<url>/v1/traces`, or `OtlpTracer.layerFromConfig`) when
 * `options.signals` says so.
 */
export const layerOtlp = (url: string, options?: OtlpOptions): Layer.Layer<OtlpExporter.Flusher> => {
  const resource = {
    serviceName: options?.serviceName ?? SERVICE,
    ...(options?.attributes !== undefined && { attributes: options.attributes })
  }
  const queue = { maxQueueSize: options?.maxQueueSize, onDrop: options?.onDrop }
  const format = options?.format
  if (url === OTLP_FROM_CONFIG) {
    const fromConfig = options?.signals === "traces"
      ? OtlpTracer.layerFromConfig({ resource, onDrop: options.onDrop })
      : Otlp.layerFromConfig({ resource, onDrop: options?.onDrop })
    return fromConfig.pipe(
      Layer.provide(serializationOf(format)),
      Layer.provide(FetchHttpClient.layer),
      Layer.provide(queueFromConfig(options?.maxQueueSize))
    )
  }
  const sent = options?.signals === "traces"
    ? OtlpTracer.layer({ url: signalUrl(url, "traces"), resource, ...queue }).pipe(
      Layer.provide(serializationOf(format))
    )
    : format === "protobuf"
    ? Otlp.layerProtobuf({ baseUrl: url, resource, ...queue })
    : Otlp.layerJson({ baseUrl: url, resource, ...queue })
  return Layer.provide(sent, FetchHttpClient.layer)
}

/** Where a host's telemetry goes, once its flags and knobs are read: each none when nothing asked. */
export interface Targets {
  /** The DevTools URL, `undefined` for the default one. */
  readonly devtools: Option.Option<string | undefined>
  /** The collector's URL. */
  readonly otlp: Option.Option<string>
}

/**
 * The exporters `targets` ask for, DevTools (at its default, ws://localhost:34437, for `undefined`) over OTLP: built
 * after it and with its tracer in effect, so DevTools' tracer wraps OTLP's and both see every span (merged side by
 * side, the one built last would take the other's place). OTLP's logger is added to the loggers in effect where it is
 * built, so a host builds its log format under this. A collector named by its URL and sent every signal is sent the
 * spans' times with exemplars too (`layerExemplars`), unless `ED_OTLP_EXEMPLARS` says not. Empty when they ask for none.
 */
export const layerExporters = (targets: Targets, options?: OtlpOptions): Layer.Layer<never> => {
  const otlp = Option.map(targets.otlp, (url): Layer.Layer<never> => {
    const sent = layerOtlp(url, options)
    return url === OTLP_FROM_CONFIG || options?.signals === "traces"
      ? sent
      : Layer.provideMerge(exemplarsAsked(url, options?.serviceName), sent)
  })
  const devtools = Option.map(targets.devtools, (url) => DevTools.layer(url))
  return Option.match(devtools, {
    onNone: () => Option.getOrElse(otlp, () => Layer.empty),
    onSome: (over) => Option.match(otlp, { onNone: () => over, onSome: (under) => Layer.provideMerge(over, under) })
  })
}

// ── Logs ──────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** The correlated logger that prints `format`. */
const loggerOf = (format: LogFormat): Logger.Logger<unknown, string> =>
  format === "json"
    ? Observe.correlatedJson
    : format === "logfmt"
    ? Observe.correlatedLogFmt
    : Observe.correlatedPretty

/**
 * Each log line on stderr as one line in `format`, with the trace id, span id and trace flags of the span it was
 * written in and its fiber's id: in place of the console's logger. Effect's `tracerLogger` stays, so each line is
 * still an event of its span, as a collector or a capture reads it.
 */
export const layerLogs = (format: LogFormat): Layer.Layer<never> =>
  Logger.layer([Logger.withConsoleError(loggerOf(format)), Logger.tracerLogger])

// ── Metrics ───────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Milliseconds from 10 µs to about 5 s, each bound twice the last: 20 of them, and `+Inf`. */
const MILLIS = /*#__PURE__*/ Metric.exponentialBoundaries({ start: 0.01, factor: 2, count: 21 })

/** Whether a span has ended. */
const isEnded = /*#__PURE__*/ Data.taggedEnum<Tracer.SpanStatus>().$is("Ended")

/** A span of the tracer underneath that tells `onEnd` when it ends. */
class Ending implements Tracer.Span {
  readonly _tag = "Span"
  readonly inner: Tracer.Span
  readonly onEnd: (span: Tracer.Span, endTime: bigint) => void
  constructor(inner: Tracer.Span, onEnd: (span: Tracer.Span, endTime: bigint) => void) {
    this.inner = inner
    this.onEnd = onEnd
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
    const was = isEnded(this.inner.status)
    this.inner.end(endTime, exit)
    if (!was) this.onEnd(this.inner, endTime)
  }
  attribute(key: string, value: unknown): void {
    this.inner.attribute(key, value)
  }
  event(name: string, startTime: bigint, attributes?: Record<string, unknown>): void {
    this.inner.event(name, startTime, attributes)
  }
  addLinks(links: ReadonlyArray<Tracer.SpanLink>): void {
    this.inner.addLinks(links)
  }
}

/** `inner`, with each span it makes told to `onEnd` when it ends. */
const ending = (inner: Tracer.Tracer, onEnd: (span: Tracer.Span, endTime: bigint) => void): Tracer.Tracer => {
  const span = inner.span.bind(inner)
  return Tracer.make({
    span: (options) => new Ending(span(options), onEnd),
    ...(inner.context === undefined ? {} : { context: inner.context })
  })
}

/** What stopped a write, in one line. */
const oneLine = (cause: Cause.Cause<unknown>): string => {
  const error = Cause.squash(cause)
  return String.replace(Predicate.isError(error) ? error.message : globalThis.String(error), /\s*\n\s*/g, " ")
}

/** How many files this process has begun writing: each one's partial file is its own. */
const begun = { writes: 0 }

/**
 * `text` in `file`, its folder made: written beside it first, under a name no other write has (the process's id and
 * the write's number), and moved over it once whole, so a reader never sees half of one. A write that fails or is
 * interrupted removes what it wrote.
 */
export const writeWhole = (
  file: string,
  text: string
): Effect.Effect<void, PlatformError.PlatformError, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function*() {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const partial = `${file}.${process.pid}-${++begun.writes}.partial`
    yield* fs.makeDirectory(path.dirname(path.resolve(file)), { recursive: true })
    yield* Effect.onError(
      Effect.andThen(fs.writeFileString(partial, text), fs.rename(partial, file)),
      () => Effect.ignore(fs.remove(partial, { force: true }))
    )
  })

/** Each span's time, as a histogram whose buckets keep exemplars, and its series as they stand. */
interface SpanTimes {
  readonly histogram: Observe.ExemplarHistogram
  readonly snapshot: () => ReadonlyArray<Metric.Metric.Snapshot>
}

/** The spans' times already being kept, where they are (`layerExemplars`): what is over it reads these. */
const CurrentSpanTimes = /*#__PURE__*/ Context.Reference<SpanTimes | undefined>("effect-diagram/cli/SpanTimes", {
  defaultValue: () => undefined
})

/**
 * Each span's time (`effect_diagram_span_ms`, by span name and diagram type, at most 256 label sets) kept in a histogram
 * whose buckets hold the trace of a span that fell in them, and the tracer in `context`, wrapped to record it. The
 * histogram is in a registry of its own, so no exporter of the program's metrics sends it a second time with the
 * exemplars left out.
 */
const timing = (context: Context.Context<never>) => {
  const own = Context.add(context, Metric.MetricRegistry, new Map())
  const histogram = Observe.exemplarHistogram("effect_diagram_span_ms", {
    description: "How long each span took, in milliseconds, by span name and diagram type",
    boundaries: MILLIS
  })
  const tracer = ending(Context.get(context, Tracer.Tracer), (span, endTime) => {
    const type = span.attributes.get("type")
    histogram.recordUnsafe(
      Number(endTime - span.status.startTime) / 1_000_000,
      Context.add(own, Tracer.ParentSpan, span),
      { labels: { span: span.name, type: Predicate.isString(type) ? type : "" } }
    )
  })
  const times: SpanTimes = { histogram, snapshot: () => Metric.snapshotUnsafe(own) }
  return { times, tracer }
}

/** The longest the program's end waits for a collector to take the exemplars. */
const EXEMPLARS_TIMEOUT = "3 seconds"

/**
 * Each span's time, sent when the program ends to the collector at `url` (`<url>/v1/metrics`) as OTLP/JSON, its
 * histogram's buckets with their exemplars (`Observe.otlpJson`), which Effect's own exporter leaves out. Nothing is sent
 * when no span was recorded. A collector that refuses it, or takes over `EXEMPLARS_TIMEOUT`, is said on stderr, and the
 * run's exit left as it was.
 */
export const layerExemplars = (
  url: string,
  service: string = SERVICE
): Layer.Layer<never, never, HttpClient.HttpClient> =>
  Layer.effectContext(
    Effect.gen(function*() {
      const { times, tracer } = timing(yield* Effect.context<never>())
      const client = HttpClient.filterStatusOk(yield* HttpClient.HttpClient)
      const clock = yield* Clock.Clock
      const started = clock.currentTimeNanosUnsafe()
      const to = signalUrl(url, "metrics")
      const post = Effect.suspend(() =>
        client.execute(
          HttpClientRequest.post(to).pipe(HttpClientRequest.bodyJsonUnsafe(
            Observe.otlpJson(times.snapshot(), {
              service,
              startTimeUnixNano: `${started}`,
              timeUnixNano: `${clock.currentTimeNanosUnsafe()}`,
              histograms: [times.histogram]
            })
          ))
        )
      )
      yield* Effect.addFinalizer(() =>
        times.histogram.exemplars().length === 0 ? Effect.void : post.pipe(
          // A finalizer cannot be interrupted, and the time limit has to be able to.
          Effect.interruptible,
          Effect.timeout(EXEMPLARS_TIMEOUT),
          Effect.catchCause((cause) => Console.error(`otlp: exemplars not sent to ${to}: ${oneLine(cause)}`)),
          Effect.withTracerEnabled(false),
          Observe.without
        )
      )
      return Context.make(Tracer.Tracer, tracer).pipe(Context.add(CurrentSpanTimes, times))
    })
  )

/** `layerExemplars` over fetch, unless `ED_OTLP_EXEMPLARS` says not, or does not read, which is said on stderr. */
const exemplarsAsked = (url: string, service: string | undefined): Layer.Layer<never> =>
  Layer.unwrap(
    otlpExemplars.pipe(
      Effect.catchCause((cause) => Effect.as(Console.error(`otlp: no exemplars: ${oneLine(cause)}`), false)),
      Effect.map((on) => on ? Layer.provide(layerExemplars(url, service), FetchHttpClient.layer) : Layer.empty)
    )
  )

/**
 * Every metric as OpenMetrics text in `file` when the program ends, with each span's time in a histogram whose buckets
 * keep the trace of a span that fell in them (`timing`; the exemplars' own where a collector is sent them). A file that
 * cannot be written is said on stderr.
 */
export const layerMetricsFile = (file: string): Layer.Layer<never, never, FileSystem.FileSystem | Path.Path> =>
  Layer.effect(
    Tracer.Tracer,
    Effect.gen(function*() {
      const context = yield* Effect.context<FileSystem.FileSystem | Path.Path>()
      const kept = yield* CurrentSpanTimes
      const { times, tracer } = kept === undefined
        ? timing(context)
        : { times: kept, tracer: yield* Effect.service(Tracer.Tracer) }
      const text = () =>
        Observe.openMetrics([...Metric.snapshotUnsafe(context), ...times.snapshot()], [times.histogram])
      yield* Effect.addFinalizer(() =>
        Effect.suspend(() => writeWhole(file, text())).pipe(
          Effect.andThen(Console.error(`metrics: ${file}`)),
          Effect.catchCause((cause) => Console.error(`metrics: not written to ${file}: ${oneLine(cause)}`)),
          Observe.without
        )
      )
      return tracer
    })
  )

// ── Observing a run ───────────────────────────────────────────────────────────────────────────────────────────────────

/** Where an observed run's bundle goes when no file is named. */
export const TRACE_FILE = "effect-diagram.trace.ndjson"

/** Where the Chrome trace goes when `--perfetto` names no file. */
export const PERFETTO_FILE = "effect-diagram.perfetto.json"

/** The most bytes one line of a bundle holds, as `effect-diagram dev` reads it (16 MiB). */
export const MAX_LINE_BYTES = 16 * 1024 * 1024

/** What `--observe`, `--perfetto` and `--flight-recorder` ask for. */
export interface Observing {
  /** The categories kept (`Observe.maskOf`). */
  readonly mask: number
  /** Where the Chrome trace goes; none, not written. */
  readonly perfetto: Option.Option<string>
  /** Where the bundle goes; none, not written. */
  readonly bundle: Option.Option<string>
  /** What the run was: the command and its arguments. */
  readonly meta?: Observe.Attrs | undefined
  /** The service the bundle is filed under; `SERVICE` unless given. */
  readonly service?: string | undefined
}

const encodePerfetto = /*#__PURE__*/ Schema.encodeEffect(/*#__PURE__*/ Schema.fromJsonString(Observe.PerfettoTrace))
const encodeLine = /*#__PURE__*/ Schema.encodeEffect(Observe.BundleLineJson)

const utf8 = /*#__PURE__*/ new TextEncoder()

/** Whether `text` holds at most `max` UTF-8 bytes, measured only when its length leaves it in doubt. */
const fits = (text: string, max: number): boolean => text.length * 3 <= max || utf8.encode(text).length <= max

/** Whether a bundle's line is of its body (a span, an entry, a breadcrumb, a reading), not its header or footer. */
const isBodyLine = /*#__PURE__*/ Match.type<Observe.BundleLine>().pipe(
  /*#__PURE__*/ Match.tag("Header", "Footer", () => false),
  /*#__PURE__*/ Match.orElse(() => true)
)

/**
 * A bundle as NDJSON text: its lines, one JSON value each, none longer than `maxLineBytes` (`MAX_LINE_BYTES`) in UTF-8.
 * A line longer (a span, an entry, a breadcrumb, a metric's reading) is left out and counted in the footer's drops; the
 * header leaves its `meta` out first, and a header or footer that cannot fit at all is left out, so what is written
 * reads back with that bound.
 */
export const ndjsonOf = (
  bundle: Observe.TraceBundle,
  maxLineBytes: number = MAX_LINE_BYTES
): Effect.Effect<string, Schema.SchemaError> =>
  Effect.gen(function*() {
    const bare = {
      _tag: "Header",
      version: 1,
      service: bundle.service,
      run: bundle.run,
      started: bundle.started
    } as const
    const header = bundle.meta === undefined ? "" : yield* encodeLine({ ...bare, meta: bundle.meta })
    const headers = Array.filter([header, yield* encodeLine(bare)], (line) => line !== "" && fits(line, maxLineBytes))
    const body = yield* Effect.forEach(
      Array.filter(Observe.linesOf(bundle), isBodyLine),
      (line) => encodeLine(line),
      { concurrency: 1 }
    )
    const kept = Array.filter(body, (line) => fits(line, maxLineBytes))
    const footer = yield* encodeLine({ _tag: "Footer", dropped: bundle.dropped + body.length - kept.length })
    const lines = [...Array.take(headers, 1), ...kept, ...(fits(footer, maxLineBytes) ? [footer] : [])]
    return Array.join(Array.map(lines, (line) => `${line}\n`), "")
  })

/**
 * The bundle meta that anchors the spans' clock to V8's monotonic one, read at one instant: `clock.wallMs`, the spans'
 * clock (ms since the epoch), and `clock.monotonicUs`, what a CPU profile counts in (µs), so `effect-diagram dev` can
 * put a profile's samples on the spans' time line (`Flame.clockOffsetMs`).
 */
export const clockAnchor = (spansNs: () => bigint): Observe.Attrs => {
  const wallNs = spansNs()
  const monotonicNs = process.hrtime.bigint()
  return { "clock.wallMs": Number(wallNs / 1000n) / 1000, "clock.monotonicUs": Number(monotonicNs / 1000n) }
}

/** What froze a recorder, as a bundle's `meta` says it (`triggerReason`): nothing when it is not frozen or was not told. */
export const triggerMeta = (recorder: Observe.FlightRecorder): Observe.Attrs =>
  recorder.triggerReason === undefined ? {} : { triggerReason: recorder.triggerReason }

/** Why a recorder is frozen, as the line on stderr ends: nothing when it is not, a failure, or the trigger's reason. */
export const frozenText = (recorder: Observe.FlightRecorder): string => {
  if (!recorder.frozen) return ""
  const reason = recorder.triggerReason
  return reason === undefined || String.startsWith(reason, "failure:")
    ? ", frozen at a failure"
    : `, frozen (${reason})`
}

/** What a capture kept, written where `observing` asks, said on stderr in one line. */
const written = (capture: Observe.Capture, observing: Observing, exit: Exit.Exit<unknown, unknown>) =>
  Effect.gen(function*() {
    const clock = yield* Clock.Clock
    const bundle = capture.bundle({
      ...observing.meta,
      ...clockAnchor(() => clock.currentTimeNanosUnsafe()),
      ...triggerMeta(capture.recorder),
      exit: exit._tag
    })
    const files: Array<string> = []
    if (Option.isSome(observing.perfetto)) {
      yield* writeWhole(observing.perfetto.value, yield* encodePerfetto(Observe.toPerfetto(bundle)))
      files.push(observing.perfetto.value)
    }
    if (Option.isSome(observing.bundle)) {
      yield* writeWhole(observing.bundle.value, yield* ndjsonOf(bundle))
      files.push(observing.bundle.value)
    }
    yield* Console.error(
      `observe: ${bundle.spans.length} spans, ${bundle.entries.length} events` +
        (bundle.dropped === 0 ? "" : ` (${bundle.dropped} lost)`) +
        frozenText(capture.recorder) +
        (files.length === 0 ? ", not written" : ` in ${Array.join(files, ", ")}`)
    )
  })

/** The triggers the knobs ask for, or none, said on stderr, when one does not read. */
const triggers: Effect.Effect<Observe.TailTriggers> = /*#__PURE__*/ Effect.catchCause(
  freezeOn,
  (cause) => Effect.as(Console.error(`observe: no freeze triggers: ${oneLine(cause)}`), {})
)

/**
 * The run kept as it happens (`Observe.layerCapture`): its recorder as the sink, the tracer in effect wrapped so each
 * span that ends is kept, each log line kept too, and a failure the runtime reports kept and the recorder frozen there
 * (a run wrapped in `Effect.withErrorReporting` reports its own). When the program ends, however it ends, the trace is
 * written where `observing` asks, its bundle's `meta` with the clock anchor (`clockAnchor`) and what froze the recorder.
 * The `ED_FREEZE_ON_*` knobs (`freezeOn`) freeze it at more than a failure; one that does not read is said on stderr, and
 * the run kept without any of them.
 */
export const layerObserve = (observing: Observing): Layer.Layer<never, never, FileSystem.FileSystem | Path.Path> =>
  Layer.unwrap(Effect.map(
    Effect.flatMap(triggers, (asked) =>
      Observe.makeCapture({
        service: observing.service ?? SERVICE,
        mask: observing.mask,
        meta: observing.meta,
        ...asked
      })),
    (capture) =>
      Layer.mergeAll(
        Layer.succeed(Observe.Current, capture.recorder),
        Layer.effect(Tracer.Tracer, Effect.map(Effect.service(Tracer.Tracer), (inner) => capture.tracer(inner))),
        Logger.layer([Observe.recordLogs], { mergeWithExisting: true }),
        ErrorReporter.layer([Observe.flightRecorderErrorReporter({ freeze: true })], { mergeWithExisting: true }),
        Layer.effectDiscard(Effect.addFinalizer((exit) =>
          written(capture, observing, exit).pipe(
            Observe.without,
            Effect.catchCause((cause) => Console.error(`observe: the trace was not written: ${oneLine(cause)}`))
          )
        ))
      )
  ))

/** The names in a list of categories: `pass, Match` is `pass` and `match`. */
export const categoryNames = (text: string): ReadonlyArray<string> =>
  Array.filter(Array.map(String.split(text, ","), (name) => String.toLowerCase(String.trim(name))), String.isNonEmpty)

/** The names in a list of categories that `Observe.CATEGORIES` does not know. */
export const unknownCategories = (text: string): ReadonlyArray<string> =>
  Array.filter(categoryNames(text), (name) => !Array.contains(Record.keys(Observe.CATEGORIES), name))

/** `--observe` named a category `Observe.CATEGORIES` does not know: said on stderr in one line, and the run not begun. */
export class ObserveFlagError extends /*#__PURE__*/ Schema.TaggedError<
  ObserveFlagError,
  { readonly "~effect-diagram/cli/ObserveFlagError": unique symbol }
>()("ObserveFlagError", { unknown: /*#__PURE__*/ Schema.Array(Schema.String) }) {
  /** The bin says it itself, before any service exists to say it. */
  override readonly [Runtime.errorReported] = false
  override get message(): string {
    return `--observe: unknown categories ${Array.join(this.unknown, ", ")}: name some of ` +
      Array.join(Record.keys(Observe.CATEGORIES), ", ")
  }
}

/**
 * What the observing flags say: none when none of them is given. `--observe` or `--flight-recorder` writes the bundle
 * (to `TRACE_FILE` unless named), `--perfetto` the Chrome trace (to `PERFETTO_FILE` unless named): `--perfetto` alone
 * writes that alone. A category `--observe` names that is not one of `Observe.CATEGORIES` fails.
 */
export const observing = (
  flags: {
    readonly observe: Option.Option<string | undefined>
    readonly perfetto: Option.Option<string | undefined>
    readonly flightRecorder: Option.Option<string | undefined>
  },
  meta?: Observe.Attrs
): Result.Result<Option.Option<Observing>, ObserveFlagError> => {
  const named = (o: Option.Option<string | undefined>) => Option.flatMap(o, Option.fromUndefinedOr)
  if (Option.isNone(flags.observe) && Option.isNone(flags.perfetto) && Option.isNone(flags.flightRecorder)) {
    return Result.succeed(Option.none())
  }
  const categories = Option.getOrElse(Option.filter(named(flags.observe), String.isNonEmpty), () => "all")
  const unknown = unknownCategories(categories)
  if (unknown.length > 0) return Result.fail(new ObserveFlagError({ unknown }))
  const bundled = Option.isSome(flags.observe) || Option.isSome(flags.flightRecorder)
  return Result.succeed(Option.some({
    mask: Observe.maskOf(categoryNames(categories)),
    perfetto: Option.map(flags.perfetto, (file) => file ?? PERFETTO_FILE),
    bundle: bundled ? Option.some(Option.getOrElse(named(flags.flightRecorder), () => TRACE_FILE)) : Option.none(),
    ...(meta === undefined ? {} : { meta })
  }))
}
