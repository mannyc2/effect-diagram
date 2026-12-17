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
 *   ED_LOG_FORMAT=json|logfmt|pretty  each log line on stderr as one line, with the W3C trace context of the span it
 *                                 was written in (`Observe.correlatedLogger`)
 *   ED_RUNTIME_METRICS=1          the fiber runtime's own metrics (`Metric.enableRuntimeMetricsLayer`)
 *   ED_METRICS=<file>             every metric as OpenMetrics text when the program ends, each span's time in a
 *                                 histogram whose buckets keep an exemplar: the trace of a span that fell in it
 *
 * And the flags, which keep the run's trace in memory as it happens (`Observe.layerCapture`) and write it when the
 * program ends, a failure or an interrupt too:
 *
 *   --observe[=<categories>]      what to keep (`all`, or `pass,match,…`: `Observe.CATEGORIES`)
 *   --perfetto=<file>             the trace in Chrome's trace format, for Perfetto (ui.perfetto.dev)
 *   --flight-recorder=<file>      the trace as a bundle (NDJSON lines, `Observe.BundleLine`), for `effect-diagram dev`
 *
 * A run observed with no file named writes its bundle to `effect-diagram.trace.ndjson`. A failure the runtime reports
 * freezes the recorder, so what led to it is what is written.
 *
 * The knobs are read through `effect/Config` from the `ConfigProvider` in context, the environment by default: the
 * library under `packages/` reads no environment and imports no exporter.
 */
import * as Observe from "@effect-diagram/doc/Observe"
import * as Array from "effect/Array"
import * as Cause from "effect/Cause"
import * as Config from "effect/Config"
import * as Console from "effect/Console"
import * as Context from "effect/Context"
import * as DevTools from "effect/devtools/DevTools"
import * as Effect from "effect/Effect"
import * as ErrorReporter from "effect/ErrorReporter"
import type * as Exit from "effect/Exit"
import * as FileSystem from "effect/FileSystem"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import * as Layer from "effect/Layer"
import * as Logger from "effect/Logger"
import * as Metric from "effect/Metric"
import * as Otlp from "effect/observability/Otlp"
import type * as OtlpExporter from "effect/observability/OtlpExporter"
import * as OtlpSerialization from "effect/observability/OtlpSerialization"
import * as OtlpTracer from "effect/observability/OtlpTracer"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import * as Predicate from "effect/Predicate"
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
 * Traces, metrics and logs as OTLP to the collector at `url`, over fetch (`Otlp.layerJson`, `Otlp.layerProtobuf` for
 * `format: "protobuf"`), as the command `effect-diagram` unless `options` names another service; flushed when the
 * program ends, and by the `Flusher` it gives. For `url` `config`, the collector and its headers are the ones the
 * standard OTEL_EXPORTER_OTLP_* variables name (`Otlp.layerFromConfig`). Traces alone (`OtlpTracer.layer`, to
 * `<url>/v1/traces`) when `options.signals` says so.
 */
export const layerOtlp = (url: string, options?: OtlpOptions): Layer.Layer<OtlpExporter.Flusher> => {
  const resource = {
    serviceName: options?.serviceName ?? SERVICE,
    ...(options?.attributes !== undefined && { attributes: options.attributes })
  }
  const queue = { maxQueueSize: options?.maxQueueSize, onDrop: options?.onDrop }
  const format = options?.format
  if (url === OTLP_FROM_CONFIG) {
    return Otlp.layerFromConfig({ resource, onDrop: options?.onDrop }).pipe(
      Layer.provide(serializationOf(format)),
      Layer.provide(FetchHttpClient.layer)
    )
  }
  const sent = options?.signals === "traces"
    ? OtlpTracer.layer({ url: `${String.replace(url, /\/+$/, "")}/v1/traces`, resource, ...queue }).pipe(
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
 * The exporters `targets` ask for, DevTools (at its default, ws://localhost:34437, for `undefined`) before OTLP: none
 * when they ask for none.
 */
export const layers = (targets: Targets, options?: OtlpOptions): ReadonlyArray<Layer.Layer<never>> => [
  ...Option.toArray(Option.map(targets.devtools, (url) => DevTools.layer(url))),
  ...Option.toArray(Option.map(targets.otlp, (url) => layerOtlp(url, options)))
]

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
 * written in and its fiber's id: in place of the logger in effect.
 */
export const layerLogs = (format: LogFormat): Layer.Layer<never> =>
  Logger.layer([Logger.withConsoleError(loggerOf(format))])

// ── Metrics ───────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Milliseconds from 10 µs to about 10 s, each bound twice the last. */
const MILLIS = /*#__PURE__*/ Metric.exponentialBoundaries({ start: 0.01, factor: 2, count: 21 })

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
    const was = this.inner.status._tag === "Ended"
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

/**
 * Every metric as OpenMetrics text in `file` when the program ends, with each span's time (`effect_diagram_span_ms`,
 * by span name and diagram type, at most 256 label sets) in a histogram whose buckets keep the trace of a span that
 * fell in them: the tracer in effect is wrapped to record it.
 */
export const layerMetricsFile = (file: string): Layer.Layer<never, never, FileSystem.FileSystem | Path.Path> =>
  Layer.effect(
    Tracer.Tracer,
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const inner = yield* Effect.service(Tracer.Tracer)
      const context = yield* Effect.context<never>()
      const spans = Observe.exemplarHistogram("effect_diagram_span_ms", {
        description: "How long each span took, in milliseconds, by span name and diagram type",
        boundaries: MILLIS
      })
      yield* Effect.addFinalizer(() =>
        Effect.gen(function*() {
          yield* fs.makeDirectory(path.dirname(path.resolve(file)), { recursive: true })
          yield* fs.writeFileString(file, Observe.openMetrics(yield* Metric.snapshot, [spans]))
          yield* Console.error(`metrics: ${file}`)
        }).pipe(Observe.without, Effect.ignore)
      )
      return ending(inner, (span, endTime) => {
        const type = span.attributes.get("type")
        spans.recordUnsafe(
          Number(endTime - span.status.startTime) / 1_000_000,
          Context.add(context, Tracer.ParentSpan, span),
          {
            labels: { span: span.name, type: Predicate.isString(type) ? type : "" }
          }
        )
      })
    })
  )

// ── Observing a run ───────────────────────────────────────────────────────────────────────────────────────────────────

/** Where an observed run's bundle goes when no file is named. */
export const TRACE_FILE = "effect-diagram.trace.ndjson"

/** What `--observe`, `--perfetto` and `--flight-recorder` ask for. */
export interface Observing {
  /** The categories kept (`Observe.maskOf`). */
  readonly mask: number
  /** Where the Chrome trace goes. */
  readonly perfetto: Option.Option<string>
  /** Where the bundle goes. */
  readonly bundle: Option.Option<string>
  /** What the run was: the command and its arguments. */
  readonly meta?: Observe.Attrs | undefined
  /** The service the bundle is filed under; `SERVICE` unless given. */
  readonly service?: string | undefined
}

const encodePerfetto = /*#__PURE__*/ Schema.encodeEffect(/*#__PURE__*/ Schema.fromJsonString(Observe.PerfettoTrace))
const encodeLine = /*#__PURE__*/ Schema.encodeEffect(Observe.BundleLineJson)

/** A bundle as NDJSON text: its lines, one JSON value each. */
export const ndjsonOf = (bundle: Observe.TraceBundle): Effect.Effect<string, Schema.SchemaError> =>
  Effect.map(
    Effect.forEach(Observe.linesOf(bundle), (line) => encodeLine(line), { concurrency: 1 }),
    (lines) => Array.join(lines, "\n") + "\n"
  )

/** What a capture kept, written where `observing` asks, said on stderr in one line. */
const written = (capture: Observe.Capture, observing: Observing, exit: Exit.Exit<unknown, unknown>) =>
  Effect.gen(function*() {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const bundle = capture.bundle({ ...observing.meta, exit: exit._tag })
    const write = (file: string, text: string) =>
      Effect.andThen(
        fs.makeDirectory(path.dirname(path.resolve(file)), { recursive: true }),
        fs.writeFileString(file, text)
      )
    const files: Array<string> = []
    if (Option.isSome(observing.perfetto)) {
      yield* write(observing.perfetto.value, yield* encodePerfetto(Observe.toPerfetto(bundle)))
      files.push(observing.perfetto.value)
    }
    const bundleFile = Option.isNone(observing.bundle) && Option.isSome(observing.perfetto)
      ? Option.none()
      : Option.some(Option.getOrElse(observing.bundle, () => TRACE_FILE))
    if (Option.isSome(bundleFile)) {
      yield* write(bundleFile.value, yield* ndjsonOf(bundle))
      files.push(bundleFile.value)
    }
    const stats = capture.recorder.stats()
    yield* Console.error(
      `observe: ${bundle.spans.length} spans, ${bundle.entries.length} events` +
        (bundle.dropped === 0 ? "" : ` (${bundle.dropped} lost)`) +
        (stats.frozen ? ", frozen at a failure" : "") +
        ` in ${Array.join(files, ", ")}`
    )
  })

/**
 * The run kept as it happens (`Observe.layerCapture`): its recorder as the sink, the tracer in effect wrapped so each
 * span that ends is kept, each log line kept too, and a failure the runtime reports kept and the recorder frozen there.
 * When the program ends, however it ends, the trace is written where `observing` asks.
 */
export const layerObserve = (observing: Observing): Layer.Layer<never, never, FileSystem.FileSystem | Path.Path> =>
  Layer.unwrap(Effect.map(
    Observe.makeCapture({ service: observing.service ?? SERVICE, mask: observing.mask, meta: observing.meta }),
    (capture) =>
      Layer.mergeAll(
        Layer.succeed(Observe.Current, capture.recorder),
        Layer.effect(Tracer.Tracer, Effect.map(Effect.service(Tracer.Tracer), (inner) => capture.tracer(inner))),
        Logger.layer([Observe.recordLogs], { mergeWithExisting: true }),
        ErrorReporter.layer([Observe.flightRecorderErrorReporter({ freeze: true })], { mergeWithExisting: true }),
        Layer.effectDiscard(Effect.addFinalizer((exit) =>
          written(capture, observing, exit).pipe(
            Observe.without,
            Effect.catchCause((cause) => Console.error(`observe: the trace was not written: ${Cause.pretty(cause)}`))
          )
        ))
      )
  ))

/** What the observing flags say: none when none of them is given. */
export const observing = (
  flags: {
    readonly observe: Option.Option<string | undefined>
    readonly perfetto: Option.Option<string | undefined>
    readonly flightRecorder: Option.Option<string | undefined>
  },
  meta?: Observe.Attrs
): Option.Option<Observing> => {
  const named = (o: Option.Option<string | undefined>) => Option.flatMap(o, Option.fromUndefinedOr)
  if (Option.isNone(flags.observe) && Option.isNone(flags.perfetto) && Option.isNone(flags.flightRecorder)) {
    return Option.none()
  }
  const categories = Option.getOrElse(named(flags.observe), () => "all")
  return Option.some({
    mask: Observe.maskOf(String.split(categories, ",")),
    perfetto: Option.isSome(flags.perfetto)
      ? Option.some(Option.getOrElse(named(flags.perfetto), () => "effect-diagram.perfetto.json"))
      : Option.none(),
    bundle: named(flags.flightRecorder),
    ...(meta === undefined ? {} : { meta })
  })
}
