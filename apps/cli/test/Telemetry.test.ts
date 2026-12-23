/**
 * The bin's telemetry: the observing flags taken out of the arguments, the knobs read through Config, a run observed
 * and written when it ends (its bundle and its Chrome trace), every metric as OpenMetrics text with each span's
 * exemplar, and log lines that carry their trace context.
 */
import * as Observe from "@effect-diagram/doc/Observe"
import * as BunFileSystem from "@effect/platform-bun/BunFileSystem"
import * as BunPath from "@effect/platform-bun/BunPath"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as ConfigProvider from "effect/ConfigProvider"
import * as Console from "effect/Console"
import * as Data from "effect/Data"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import * as FileSystem from "effect/FileSystem"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import type * as HttpBody from "effect/http/HttpBody"
import * as HttpClient from "effect/http/HttpClient"
import type * as HttpClientRequest from "effect/http/HttpClientRequest"
import * as HttpClientResponse from "effect/http/HttpClientResponse"
import * as Layer from "effect/Layer"
import * as Metric from "effect/Metric"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as TestClock from "effect/testing/TestClock"
import * as TestConsole from "effect/testing/TestConsole"
import * as Tracer from "effect/Tracer"
import * as Flame from "../src/dev/flamegraph.ts"
import * as Host from "../src/host.ts"
import * as Telemetry from "../src/telemetry.ts"

const platform = Layer.merge(BunFileSystem.layer, BunPath.layer)
const decodeLine = Schema.decodeUnknownEffect(Observe.BundleLineJson)
const decodePerfetto = Schema.decodeUnknownEffect(Schema.fromJsonString(Observe.PerfettoTrace))
const decodeJson = Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Unknown))
/** A cache's hit, miss or store. */
const isCacheOp = /*#__PURE__*/ Observe.Event.isAnyOf(["CacheOp"])
const { $is: bodyIs } = /*#__PURE__*/ Data.taggedEnum<HttpBody.HttpBody>()
/** A request's body held as bytes. */
const isBytes = /*#__PURE__*/ bodyIs("Uint8Array")

/** A file's bundle, read line by line as `effect-diagram dev` reads it. */
const bundleIn = (file: string) =>
  Effect.gen(function*() {
    const text = yield* (yield* FileSystem.FileSystem).readFileString(file)
    const lines = Array.filter(String.split(text, "\n"), (l) => l !== "")
    return Observe.bundleOfLines(yield* Effect.forEach(lines, (l) => decodeLine(l), { concurrency: 1 }))
  })

/** What a collector was sent: each post's URL and body. */
interface Post {
  readonly url: string
  readonly body: string
}

/** A collector in the process: a `fetch` that keeps each post and answers 200, and the posts it kept. */
const collector = () => {
  const posts: Array<Post> = []
  const fetch = (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const request = new Request(input, init)
    return request.text().then((body) => {
      posts.push({ url: request.url, body })
      return new Response("{}", { status: 200, headers: { "content-type": "application/json" } })
    })
  }
  return { posts, fetch: Object.assign(fetch, { preconnect: globalThis.fetch.preconnect }) }
}

/** Where the collector `http://collector.test` was posted to, each post's path in order. */
const pathsOf = (posts: ReadonlyArray<Post>) =>
  Array.map(posts, (post) => String.replace(post.url, /^http:\/\/collector\.test/, ""))

/** The host as the bin builds it, its knobs read from `env`. */
const hostUnder = (env: Record<string, string>) =>
  Layer.provide(Host.layerWith(Option.none()), ConfigProvider.layer(ConfigProvider.fromEnv({ env })))

describe("observing flags", () => {
  it("takes --observe, --perfetto and --flight-recorder out of the arguments, before any --", () => {
    expect(Host.observeFlags(["--observe=pass,match", "draw", "--perfetto=t.json", "a.mmd", "--", "--observe"]))
      .toEqual({
        args: ["draw", "a.mmd", "--", "--observe"],
        observe: Option.some("pass,match"),
        perfetto: Option.some("t.json"),
        flightRecorder: Option.none()
      })
    expect(Host.observeFlags(["draw", "--flight-recorder"]).flightRecorder).toEqual(Option.some(undefined))
  })

  it("says what to keep and where to write it: nothing unless a flag asks", () => {
    const none = {
      observe: Option.none<string | undefined>(),
      perfetto: Option.none<string | undefined>(),
      flightRecorder: Option.none<string | undefined>()
    }
    expect(Telemetry.observing(none)).toEqual(Result.succeed(Option.none()))
    expect(Telemetry.observing({ ...none, observe: Option.some("pass, Match") })).toEqual(Result.succeed(
      Option.some({
        mask: Observe.PASS | Observe.MATCH,
        perfetto: Option.none(),
        bundle: Option.some(Telemetry.TRACE_FILE)
      })
    ))
    // `--perfetto` alone writes the Chrome trace alone.
    expect(Telemetry.observing({ ...none, perfetto: Option.some(undefined) }, { argv: "draw" })).toEqual(
      Result.succeed(Option.some({
        mask: Observe.ALL,
        perfetto: Option.some(Telemetry.PERFETTO_FILE),
        bundle: Option.none(),
        meta: { argv: "draw" }
      }))
    )
    const bundleOf = (flags: typeof none) =>
      Result.map(Telemetry.observing(flags), (o) => Option.map(o, (observing) => observing.bundle))
    expect(bundleOf({ ...none, flightRecorder: Option.some("b.ndjson") })).toEqual(
      Result.succeed(Option.some(Option.some("b.ndjson")))
    )
  })

  it("--observe with --perfetto keeps the bundle beside the Chrome trace", () => {
    const flags = { observe: Option.some(undefined), perfetto: Option.some("t.json"), flightRecorder: Option.none() }
    expect(Result.map(Telemetry.observing(flags), Option.map((o) => [o.bundle, o.perfetto]))).toEqual(
      Result.succeed(Option.some([Option.some(Telemetry.TRACE_FILE), Option.some("t.json")]))
    )
  })

  it("--observe naming a category it does not know is an error, not a capture that keeps nothing", () => {
    const flags = { observe: Option.some("pass,bogus"), perfetto: Option.none(), flightRecorder: Option.none() }
    const failed = Telemetry.observing(flags)
    expect(Result.isFailure(failed)).toBe(true)
    const error = Result.isFailure(failed) ? failed.failure : undefined
    expect(error?.unknown).toEqual(["bogus"])
    expect(error?.message).toMatch(/^--observe: unknown categories bogus: name some of pass, match, /)
  })
})

describe("knobs", () => {
  it.effect("reads ED_OTLP_FORMAT, ED_LOG_FORMAT, ED_RUNTIME_METRICS and ED_METRICS, and refuses a format it does not know", () =>
    Effect.gen(function*() {
      const read = (env: Record<string, string>) => Host.knobs.parse(ConfigProvider.fromEnv({ env }))
      const set = yield* read({
        ED_OTLP_FORMAT: "protobuf",
        ED_LOG_FORMAT: "logfmt",
        ED_RUNTIME_METRICS: "true",
        ED_METRICS: "m.txt",
        ED_OTLP_URL: "config"
      })
      expect([set.otlpFormat, set.logFormat, set.runtimeMetrics, set.metrics, set.otlp]).toEqual([
        "protobuf",
        Option.some("logfmt"),
        true,
        Option.some("m.txt"),
        Option.some(Telemetry.OTLP_FROM_CONFIG)
      ])
      expect(Exit.isFailure(yield* Effect.exit(read({ ED_LOG_FORMAT: "xml" })))).toBe(true)
      expect(Exit.isFailure(yield* Effect.exit(read({ ED_OTLP_FORMAT: "thrift" })))).toBe(true)
    }))
})

describe("what freezes an observed run", () => {
  it.effect("reads the ED_FREEZE_ON_* knobs: no trigger when unset, and a limit below 0 refused", () =>
    Effect.gen(function*() {
      const read = (env: Record<string, string>) => Telemetry.freezeOn.parse(ConfigProvider.fromEnv({ env }))
      expect(yield* read({})).toEqual({ freezeOnLintError: false, freezeOnP99: false })
      expect(
        yield* read({
          ED_FREEZE_ON_LINT: "1",
          ED_FREEZE_ON_JANK_MS: "32",
          ED_FREEZE_ON_SKEW_MS: "1500",
          ED_FREEZE_ON_LATENCY_MS: "12.5",
          ED_FREEZE_ON_P99: "true"
        })
      ).toEqual({
        freezeOnLintError: true,
        freezeOnJankMs: 32,
        freezeOnSkewMs: 1500,
        freezeOnLatencyMs: 12.5,
        freezeOnP99: true
      })
      expect(Exit.isFailure(yield* Effect.exit(read({ ED_FREEZE_ON_JANK_MS: "-1" })))).toBe(true)
    }))

  /** A run that says a scene's lint found two problems and then draws on, under `env`: its bundle, and stderr. */
  const linted = (env: Record<string, string>) =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const file = `${yield* fs.makeTempDirectoryScoped({ prefix: "observe-" })}/run.ndjson`
      const told = yield* Effect.gen(function*() {
        yield* Effect.gen(function*() {
          yield* Observe.emit({ _tag: "WideEvent", unit: "scene/lint", ms: 1, ok: false, fields: { findings: 2 } })
          yield* Observe.emit({ _tag: "CacheOp", cache: "visual", op: "hit" })
        }).pipe(Effect.provide(Telemetry.layerObserve({
          mask: Observe.ALL,
          perfetto: Option.none(),
          bundle: Option.some(file)
        })))
        return Array.join(Array.map(yield* TestConsole.errorLines, (line) => globalThis.String(line)), "\n")
      }).pipe(
        Effect.provide(Layer.merge(TestConsole.layer, ConfigProvider.layer(ConfigProvider.fromEnv({ env }))))
      )
      return { bundle: yield* bundleIn(file), told }
    })
  const tagsOf = (bundle: Observe.TraceBundle) => Array.map(bundle.entries, (e) => e.event._tag)

  it.effect("a trigger keeps what led to it, and the bundle's meta and stderr say which", () =>
    Effect.gen(function*() {
      const { bundle, told } = yield* linted({ ED_FREEZE_ON_LINT: "1" })
      expect(tagsOf(bundle)).toEqual(["WideEvent"])
      expect(bundle.meta).toMatchObject({ triggerReason: "lint: scene/lint found 2 problems" })
      expect(told).toContain(", frozen (lint: scene/lint found 2 problems) in ")
    }).pipe(Effect.scoped, Effect.provide(platform)))

  it.effect("with none asked for nothing freezes, and one that does not read is said and the run still kept", () =>
    Effect.gen(function*() {
      const free = yield* linted({})
      expect(tagsOf(free.bundle)).toEqual(["WideEvent", "CacheOp"])
      expect(Record.has(free.bundle.meta ?? {}, "triggerReason")).toBe(false)
      const wrong = yield* linted({ ED_FREEZE_ON_LINT: "1", ED_FREEZE_ON_JANK_MS: "soon" })
      expect(tagsOf(wrong.bundle)).toEqual(["WideEvent", "CacheOp"])
      expect(wrong.told).toContain("observe: no freeze triggers: ")
    }).pipe(Effect.scoped, Effect.provide(platform)))

  it.effect("a bundle's lines keep its breadcrumbs and metrics' readings, each line bounded", () =>
    Effect.gen(function*() {
      const bundle: Observe.TraceBundle = {
        version: 1,
        service: "effect-diagram",
        run: "r",
        started: 1,
        spans: [],
        entries: [],
        dropped: 0,
        breadcrumbs: [{ trace: "t", id: "s", name: "effect-diagram/draw", start: 1, ms: 0, ok: true, attrs: {} }],
        metrics: [{ name: "m", kind: "gauge", value: 2, tags: { long: String.repeat(400)("x") }, timestampMs: 2 }]
      }
      const read = (max?: number) =>
        Effect.gen(function*() {
          const text = yield* Telemetry.ndjsonOf(bundle, max)
          const lines = Array.filter(String.split(text, "\n"), String.isNonEmpty)
          return Observe.bundleOfLines(yield* Effect.forEach(lines, (l) => decodeLine(l), { concurrency: 1 }))
        })
      expect(yield* read()).toEqual(bundle)
      const bounded = yield* read(200)
      expect([bounded.breadcrumbs?.length, bounded.metrics, bounded.dropped]).toEqual([1, undefined, 1])
    }))
})

describe("an observed run", () => {
  it.effect("is written when it ends: its bundle and its Chrome trace, with its spans, events and log lines", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const dir = yield* fs.makeTempDirectoryScoped({ prefix: "observe-" })
      const bundleFile = path.join(dir, "run.ndjson")
      const perfettoFile = path.join(dir, "run.perfetto.json")
      const observing: Telemetry.Observing = {
        mask: Observe.ALL,
        perfetto: Option.some(perfettoFile),
        bundle: Option.some(bundleFile),
        meta: { argv: "draw a.mmd" }
      }
      yield* Effect.gen(function*() {
        yield* Observe.emit({ _tag: "CacheOp", cache: "visual", op: "hit", key: "a" })
        yield* Effect.logInfo("drawn")
      }).pipe(
        Effect.withSpan("effect-diagram/draw"),
        Effect.provide(Layer.merge(Telemetry.layerObserve(observing), TestConsole.layer))
      )
      const bundle = yield* bundleIn(bundleFile)
      expect(Array.map(bundle.spans, (s) => s.name)).toEqual(["effect-diagram/draw"])
      expect(Array.map(bundle.entries, (e) => e.event._tag)).toEqual(["CacheOp", "LogLine"])
      expect(Array.map(bundle.entries, (e) => e.span)).toEqual([bundle.spans[0]?.id, bundle.spans[0]?.id])
      expect(bundle.meta).toMatchObject({ argv: "draw a.mmd", exit: "Success" })
      // The clock anchor a CPU profile is stitched by, under the names `effect-diagram dev` reads.
      expect(Record.keys(bundle.meta ?? {})).toEqual(
        expect.arrayContaining([Flame.CLOCK_WALL_MS, Flame.CLOCK_MONOTONIC_US])
      )
      expect(Number.isFinite(Flame.clockOffsetMs(bundle.meta))).toBe(true)
      const trace = yield* decodePerfetto(yield* fs.readFileString(perfettoFile))
      expect(Array.map(Array.filter(trace.traceEvents, (e) => e.ph === "X"), (e) => e.name)).toEqual([
        "effect-diagram/draw"
      ])
    }).pipe(Effect.scoped, Effect.provide(platform)))

  it.effect("is written when it fails, as it was when it failed", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const dir = yield* fs.makeTempDirectoryScoped({ prefix: "observe-" })
      const bundleFile = path.join(dir, "failed.ndjson")
      const exit = yield* Effect.exit(
        Effect.fail("boom").pipe(
          Effect.withSpan("effect-diagram/draw"),
          Effect.provide(Layer.merge(
            Telemetry.layerObserve({ mask: Observe.FLIGHT, perfetto: Option.none(), bundle: Option.some(bundleFile) }),
            TestConsole.layer
          ))
        )
      )
      expect(Exit.isFailure(exit)).toBe(true)
      const bundle = yield* bundleIn(bundleFile)
      expect(bundle.meta).toMatchObject({ exit: "Failure" })
      expect(Array.map(bundle.spans, (s) => [s.name, s.ok])).toEqual([["effect-diagram/draw", false]])
    }).pipe(Effect.scoped, Effect.provide(platform)))
})

describe("metrics and logs", () => {
  it.effect("ED_METRICS writes every metric as OpenMetrics text, each span's bucket with its trace as exemplar", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const dir = yield* fs.makeTempDirectoryScoped({ prefix: "metrics-" })
      const file = path.join(dir, "metrics.txt")
      const span = yield* Effect.currentSpan.pipe(
        Effect.withSpan("effect-diagram/draw", { attributes: { type: "flowchart" } }),
        Effect.provide(Layer.merge(Telemetry.layerMetricsFile(file), TestConsole.layer))
      )
      const text = yield* fs.readFileString(file)
      expect(text).toContain("# TYPE effect_diagram_span_ms histogram")
      expect(text).toContain(
        `{span="effect-diagram/draw",type="flowchart",le="0.01"} 1 # {trace_id="${span.traceId}",span_id="${span.spanId}"}`
      )
      expect(String.endsWith(text, "# EOF\n")).toBe(true)
    }).pipe(Effect.scoped, Effect.provide(platform)))

  it.effect("ED_LOG_FORMAT=json prints each line on stderr with the trace context of its span", () =>
    Effect.gen(function*() {
      const span = yield* Effect.logInfo("hello").pipe(
        Effect.andThen(Effect.currentSpan),
        Effect.withSpan("work"),
        Effect.provide(Telemetry.layerLogs("json"))
      )
      const lines = yield* TestConsole.errorLines
      expect(yield* decodeJson(lines[0])).toMatchObject({
        level: "INFO",
        message: "hello",
        trace_id: span.traceId,
        span_id: span.spanId,
        trace_flags: "01"
      })
    }).pipe(Effect.provide(TestConsole.layer)))

  it.effect("ED_LOG_FORMAT keeps each log line an event of its span, as Effect's own loggers do", () =>
    Effect.gen(function*() {
      // The format takes the console's place only: a span sent to a collector still carries its log lines.
      const span = yield* Effect.logInfo("hello").pipe(
        Effect.andThen(Effect.currentSpan),
        Effect.withSpan("work"),
        Effect.provide(Telemetry.layerLogs("logfmt"))
      )
      expect(span instanceof Tracer.NativeSpan ? Array.map(span.events, ([name]) => name) : []).toEqual(["hello"])
    }).pipe(Effect.provide(TestConsole.layer)))
})

describe("a bundle's lines", () => {
  const bundleWith = (meta: Observe.Attrs, entries: ReadonlyArray<string>): Observe.TraceBundle => ({
    version: 1,
    service: "effect-diagram",
    run: "r",
    started: 0,
    meta,
    spans: [],
    entries: Array.map(entries, (key, seq) => ({
      seq,
      at: seq,
      event: { _tag: "CacheOp", cache: "visual", op: "hit", key }
    })),
    dropped: 1
  })

  it.effect("are never longer than MAX_LINE_BYTES in UTF-8: a longer one is left out and counted as dropped", () =>
    Effect.gen(function*() {
      // 'é' is one UTF-16 unit and two UTF-8 bytes: a 120-unit line here is longer than 160 bytes.
      const wide = String.repeat("é", 120)
      const text = yield* Telemetry.ndjsonOf(bundleWith({ argv: wide }, ["a", wide, "b"]), 160)
      const lines = Array.filter(String.split(text, "\n"), (l) => l !== "")
      const encoder = new TextEncoder()
      expect(Array.every(lines, (line) => encoder.encode(line).length <= 160)).toBe(true)
      const bundle = Observe.bundleOfLines(yield* Effect.forEach(lines, (l) => decodeLine(l), { concurrency: 1 }))
      // The header kept without the meta that did not fit, the wide entry left out and counted beside the one lost.
      expect([bundle.meta, Array.map(bundle.entries, (e) => isCacheOp(e.event) && e.event.key)]).toEqual([
        undefined,
        ["a", "b"]
      ])
      expect(bundle.dropped).toBe(2)
      expect(String.endsWith(text, "\n")).toBe(true)
    }))

  it.effect("are written whole: the file is there in full or not at all, with nothing left beside it", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const dir = yield* fs.makeTempDirectoryScoped({ prefix: "whole-" })
      const file = path.join(dir, "deep", "run.ndjson")
      yield* Telemetry.writeWhole(file, "one\n")
      yield* Telemetry.writeWhole(file, "two\n")
      expect(yield* fs.readFileString(file)).toBe("two\n")
      expect(yield* fs.readDirectory(path.join(dir, "deep"))).toEqual(["run.ndjson"])
      // A folder in the file's place: the write fails, and leaves no partial file.
      yield* fs.makeDirectory(path.join(dir, "taken"))
      expect(Exit.isFailure(yield* Effect.exit(Telemetry.writeWhole(path.join(dir, "taken"), "x")))).toBe(true)
      expect(yield* fs.readDirectory(dir)).toEqual(expect.arrayContaining(["deep", "taken"]))
      expect((yield* fs.readDirectory(dir)).length).toBe(2)
    }).pipe(Effect.scoped, Effect.provide(platform)))
})

describe("exporters together", () => {
  it.effect("ED_LOG_FORMAT with ED_OTLP_URL: each log line on stderr in the format, and at the collector too", () =>
    Effect.gen(function*() {
      const sent = collector()
      yield* Effect.logInfo("seen twice").pipe(
        Effect.provide(hostUnder({ ED_LOG_FORMAT: "json", ED_OTLP_URL: "http://collector.test" })),
        Effect.provideService(FetchHttpClient.Fetch, sent.fetch)
      )
      const stderr = Array.map(yield* TestConsole.errorLines, (line) => globalThis.String(line))
      expect(Array.some(stderr, (line) => String.includes("\"message\":\"seen twice\"")(line))).toBe(true)
      const logs = Array.filter(sent.posts, (post) => post.url === "http://collector.test/v1/logs")
      expect(Array.some(logs, (post) => String.includes("seen twice")(post.body))).toBe(true)
    }).pipe(Effect.provide(TestConsole.layer)))

  it.live("DevTools with OTLP: each span reaches the collector and DevTools both", () =>
    Effect.gen(function*() {
      const sent = collector()
      // No DevTools listens on port 9: its client goes on without one, its tracer still in effect.
      const exporters = Telemetry.layerExporters({
        devtools: Option.some("ws://127.0.0.1:9"),
        otlp: Option.some("http://collector.test")
      })
      const span = yield* Effect.currentSpan.pipe(
        Effect.withSpan("effect-diagram/both"),
        Effect.provide(exporters),
        Effect.provideService(FetchHttpClient.Fetch, sent.fetch)
      )
      // DevTools' tracer wraps the span it is given, its `end` and `event` its own: the one under it, OTLP's.
      expect(Object.getOwnPropertyDescriptor(span, "end")).toBeDefined()
      const traces = Array.filter(sent.posts, (post) => post.url === "http://collector.test/v1/traces")
      expect(Array.some(traces, (post) => String.includes("effect-diagram/both")(post.body))).toBe(true)
    }).pipe(Effect.provide(TestConsole.layer)), 10_000)

  it.effect("a collector named by config sends traces alone when asked, its queue as long as asked", () =>
    Effect.gen(function*() {
      const sent = collector()
      let dropped = 0
      const env = {
        OTEL_EXPORTER_OTLP_ENDPOINT: "http://collector.test",
        OTEL_TRACES_EXPORTER: "otlp",
        OTEL_LOGS_EXPORTER: "otlp",
        OTEL_METRICS_EXPORTER: "otlp"
      }
      const otlp = Telemetry.layerOtlp(Telemetry.OTLP_FROM_CONFIG, {
        signals: "traces",
        maxQueueSize: 1,
        onDrop: (count) => {
          dropped += count
        }
      })
      yield* Effect.forEach(["a", "b", "c"], (name) => Effect.logInfo(name).pipe(Effect.withSpan(name)), {
        concurrency: 1
      }).pipe(
        Effect.provide(Layer.provide(otlp, ConfigProvider.layer(ConfigProvider.fromEnv({ env })))),
        Effect.provideService(FetchHttpClient.Fetch, sent.fetch)
      )
      expect(Array.dedupe(pathsOf(sent.posts))).toEqual(["/v1/traces"])
      // The queue holds one span; the two that came while it was full are dropped and told.
      expect(dropped).toBe(2)
    }))
})

describe("exemplars to a collector", () => {
  /** A client that answers each request with `status`, and the requests it was given. */
  const client = (answer: Effect.Effect<Response>) => {
    const requests: Array<HttpClientRequest.HttpClientRequest> = []
    const layer = Layer.succeed(
      HttpClient.HttpClient,
      HttpClient.make((request) => {
        requests.push(request)
        return Effect.map(answer, (response) => HttpClientResponse.fromWeb(request, response))
      })
    )
    return { requests, layer }
  }
  /** A span of a flowchart's draw, 5 ms long by the test's clock. */
  const drawn = Effect.currentSpan.pipe(
    Effect.tap(() => TestClock.adjust("5 millis")),
    Effect.withSpan("effect-diagram/draw", { attributes: { type: "flowchart" } })
  )
  const bodyOf = (request: HttpClientRequest.HttpClientRequest | undefined) =>
    decodeJson(isBytes(request?.body) ? new TextDecoder().decode(request.body.body) : undefined)

  it.effect("are posted to /v1/metrics as OTLP/JSON when the scope closes, each with its trace, span, value and time", () =>
    Effect.gen(function*() {
      const { layer, requests } = client(Effect.sync(() => new Response("{}", { status: 200 })))
      yield* TestClock.adjust("1 second")
      const span = yield* Effect.gen(function*() {
        const made = yield* drawn
        yield* TestClock.adjust("2 millis")
        expect(requests).toEqual([])
        return made
      }).pipe(Effect.provide(Layer.provide(Telemetry.layerExemplars("http://collector.test/"), layer)))
      expect(Array.map(requests, (r) => [r.method, r.url, r.headers["content-type"]])).toEqual([
        ["POST", "http://collector.test/v1/metrics", "application/json"]
      ])
      // 20 bounds from 10 µs, each twice the last: 5 ms is in the bucket that ends at 5.12.
      const bounds = Array.makeBy(20, (i) => 0.01 * 2 ** i)
      expect(yield* bodyOf(requests[0])).toEqual({
        resourceMetrics: [{
          resource: { attributes: [{ key: "service.name", value: { stringValue: "effect-diagram" } }] },
          scopeMetrics: [{
            scope: { name: "effect-diagram" },
            metrics: [{
              name: "effect_diagram_span_ms",
              description: "How long each span took, in milliseconds, by span name and diagram type",
              histogram: {
                aggregationTemporality: 2,
                dataPoints: [{
                  attributes: [
                    { key: "span", value: { stringValue: "effect-diagram/draw" } },
                    { key: "type", value: { stringValue: "flowchart" } }
                  ],
                  startTimeUnixNano: "1000000000",
                  timeUnixNano: "1007000000",
                  count: "1",
                  sum: 5,
                  min: 5,
                  max: 5,
                  bucketCounts: Array.makeBy(21, (i) => i === 9 ? "1" : "0"),
                  explicitBounds: bounds,
                  exemplars: [{
                    timeUnixNano: "1005000000",
                    asDouble: 5,
                    traceId: span.traceId,
                    spanId: span.spanId,
                    filteredAttributes: []
                  }]
                }]
              }
            }]
          }]
        }]
      })
    }))

  it.effect("are not sent when no span was recorded", () =>
    Effect.gen(function*() {
      const { layer, requests } = client(Effect.die("nothing to answer"))
      yield* Effect.void.pipe(Effect.provide(Layer.provide(Telemetry.layerExemplars("http://collector.test"), layer)))
      expect(requests).toEqual([])
    }))

  it.effect("a collector that refuses them, or never answers, is said on stderr and the run's exit is left as it was", () =>
    Effect.gen(function*() {
      const ended = (answer: Effect.Effect<Response>) =>
        Effect.gen(function*() {
          const asked = yield* Deferred.make<void>()
          const { layer } = client(Effect.andThen(Deferred.succeed(asked, undefined), answer))
          const run = yield* Effect.forkChild(Effect.exit(
            Effect.as(drawn, "drawn").pipe(
              Effect.provide(Layer.provide(Telemetry.layerExemplars("http://collector.test"), layer))
            )
          ))
          yield* Deferred.await(asked)
          yield* TestClock.adjust("3 seconds")
          return yield* Fiber.join(run)
        })
      expect(yield* ended(Effect.sync(() => new Response("no", { status: 503 })))).toEqual(Exit.succeed("drawn"))
      expect(yield* ended(Effect.never)).toEqual(Exit.succeed("drawn"))
      const said = Array.map(yield* TestConsole.errorLines, (line) => globalThis.String(line))
      expect(said).toHaveLength(2)
      for (const line of said) {
        expect(line).toMatch(/^otlp: exemplars not sent to http:\/\/collector\.test\/v1\/metrics: \S/)
      }
    }).pipe(Effect.provide(TestConsole.layer)))

  /** What a draw under `env` posts to the collector's `/v1/metrics` that names the spans' histogram. */
  const timesSent = (env: Record<string, string>) =>
    Effect.gen(function*() {
      const sent = collector()
      const span = yield* Effect.currentSpan.pipe(
        Effect.withSpan("effect-diagram/draw"),
        Effect.provide(hostUnder({ ED_OTLP_URL: "http://collector.test", ...env })),
        Effect.provideService(FetchHttpClient.Fetch, sent.fetch),
        Effect.provideService(Metric.MetricRegistry, new Map())
      )
      const posts = Array.filter(
        sent.posts,
        (post) => String.endsWith("/v1/metrics")(post.url) && String.includes("effect_diagram_span_ms")(post.body)
      )
      return { span, posts, paths: pathsOf(sent.posts) }
    })

  it.effect("go with ED_OTLP_URL once, the metrics file printing the same ones, unless ED_OTLP_EXEMPLARS=0", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const file = `${yield* fs.makeTempDirectoryScoped({ prefix: "metrics-" })}/metrics.txt`
      const { posts, span } = yield* timesSent({ ED_METRICS: file })
      expect(posts).toHaveLength(1)
      expect(posts[0]?.body).toContain(`"traceId":"${span.traceId}","spanId":"${span.spanId}"`)
      const text = yield* fs.readFileString(file)
      expect(text).toContain(`# {trace_id="${span.traceId}",span_id="${span.spanId}"}`)
      expect(text).toMatch(/^effect_diagram_span_ms_count\{span="effect-diagram\/draw",type=""\} 1$/m)

      const off = yield* timesSent({ ED_OTLP_EXEMPLARS: "0" })
      expect(off.posts).toEqual([])
      expect(off.paths).toContain("/v1/traces")
      // One that does not read is said, and the rest still sent.
      const wrong = yield* timesSent({ ED_OTLP_EXEMPLARS: "maybe" })
      expect(wrong.posts).toEqual([])
      expect(wrong.paths).toContain("/v1/traces")
      const said = Array.map(yield* TestConsole.errorLines, (line) => globalThis.String(line))
      expect(Array.filter(said, String.startsWith("otlp: no exemplars: "))).toHaveLength(1)
    }).pipe(Effect.scoped, Effect.provide(Layer.merge(platform, TestConsole.layer))))
})

describe("knobs at work", () => {
  it.effect("ED_LOG_FORMAT=logfmt and pretty print each line with its trace and span", () =>
    Effect.gen(function*() {
      const printed = (format: string) =>
        Effect.gen(function*() {
          const span = yield* Effect.logInfo("hello").pipe(
            Effect.andThen(Effect.currentSpan),
            Effect.withSpan("work"),
            Effect.provide(hostUnder({ ED_LOG_FORMAT: format }))
          )
          const said = Array.map(yield* TestConsole.errorLines, (line) => globalThis.String(line))
          return [span, Array.findFirst(said, (line) => String.includes("hello")(line))] as const
        }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
      const [logfmt, line] = yield* printed("logfmt")
      expect(Option.getOrThrow(line)).toMatch(
        new RegExp(`level=INFO .*message=hello trace_id=${logfmt.traceId} span_id=${logfmt.spanId} `)
      )
      const [pretty, prettyLine] = yield* printed("pretty")
      expect(Option.getOrThrow(prettyLine)).toContain(
        `message=hello trace_id=${pretty.traceId} span_id=${pretty.spanId} `
      )
    }))

  it.effect("ED_RUNTIME_METRICS=1 counts the runtime's fibers; unset, it counts none", () =>
    Effect.gen(function*() {
      const started = (env: Record<string, string>) =>
        Effect.gen(function*() {
          yield* Effect.forkChild(Effect.void).pipe(Effect.flatMap(Fiber.join))
          const counted = Array.findFirst(yield* Metric.snapshot, (m) => m.id === "child_fibers_started")
          return Option.match(counted, {
            onNone: () => 0,
            onSome: (m) => (m.type === "Counter" ? globalThis.Number(m.state.count) : 0)
          })
        }).pipe(Effect.provide(hostUnder(env)), Effect.provideService(Metric.MetricRegistry, new Map()))
      expect(yield* started({ ED_RUNTIME_METRICS: "1" })).toBeGreaterThan(0)
      expect(yield* started({})).toBe(0)
    }).pipe(Effect.provide(TestConsole.layer)))
})

describe("a metrics file that cannot be written", () => {
  it.effect("is said on stderr, the run's exit left as it was", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const dir = yield* fs.makeTempDirectoryScoped({ prefix: "metrics-" })
      // A file where the metrics file's folder should be.
      const blocker = path.join(dir, "taken")
      yield* fs.writeFileString(blocker, "")
      const file = path.join(blocker, "metrics.txt")
      const exit = yield* Effect.exit(
        Effect.void.pipe(Effect.withSpan("work"), Effect.provide(Telemetry.layerMetricsFile(file)))
      )
      expect(Exit.isSuccess(exit)).toBe(true)
      const said = Array.map(yield* TestConsole.errorLines, (line) => globalThis.String(line))
      expect(said).toHaveLength(1)
      expect(said[0]).toMatch(new RegExp(`^metrics: not written to ${file}: \\S`))
    }).pipe(Effect.scoped, Effect.provide(Layer.merge(platform, TestConsole.layer))))
})
