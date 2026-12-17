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
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as TestConsole from "effect/testing/TestConsole"
import * as Host from "../src/host.ts"
import * as Telemetry from "../src/telemetry.ts"

const platform = Layer.merge(BunFileSystem.layer, BunPath.layer)
const decodeLine = Schema.decodeUnknownEffect(Observe.BundleLineJson)
const decodePerfetto = Schema.decodeUnknownEffect(Schema.fromJsonString(Observe.PerfettoTrace))
const decodeJson = Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Unknown))

/** A file's bundle, read line by line as `effect-diagram dev` reads it. */
const bundleIn = (file: string) =>
  Effect.gen(function*() {
    const text = yield* (yield* FileSystem.FileSystem).readFileString(file)
    const lines = Array.filter(String.split(text, "\n"), (l) => l !== "")
    return Observe.bundleOfLines(yield* Effect.forEach(lines, (l) => decodeLine(l), { concurrency: 1 }))
  })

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
    const none = { observe: Option.none(), perfetto: Option.none(), flightRecorder: Option.none() }
    expect(Telemetry.observing(none)).toEqual(Option.none())
    expect(Telemetry.observing({ ...none, observe: Option.some("pass,match") })).toEqual(
      Option.some({ mask: Observe.PASS | Observe.MATCH, perfetto: Option.none(), bundle: Option.none() })
    )
    expect(Telemetry.observing({ ...none, perfetto: Option.some(undefined) }, { argv: "draw" })).toEqual(
      Option.some({
        mask: Observe.ALL,
        perfetto: Option.some("effect-diagram.perfetto.json"),
        bundle: Option.none(),
        meta: { argv: "draw" }
      })
    )
    expect(Option.map(Telemetry.observing({ ...none, flightRecorder: Option.some("b.ndjson") }), (o) => o.bundle))
      .toEqual(Option.some(Option.some("b.ndjson")))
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
      expect(bundle.meta).toEqual({ argv: "draw a.mmd", exit: "Success" })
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
      expect(bundle.meta).toEqual({ exit: "Failure" })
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
})
