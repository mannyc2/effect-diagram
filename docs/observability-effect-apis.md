# Effect `4.2.1` API Adoption Map (`v2-observability`)

Verified directly against `node_modules/effect/dist/*.d.ts` and `*.js` (`effect@4.2.1`) and cross-referenced against the **164 distinct `effect/*` modules** already imported across `effect-diagram`.

Every symbol, stability tag, runtime behavior, and boundary rule below is checked against the actual package implementation and the repository's architecture gates (`observability.test.ts`, `boundary.test.ts`, `runs.test.ts`, `layers.test.ts`, `bench/gates/pure.ts`).

## Boundary Legend (Enforced by Architecture Tests)

| Boundary Tag | Allowed In | Enforced By |
|---|---|---|
| **Library (`packages/*`)** | Any `@effect-diagram/*` package's `src/**` (Layers 0–5), `apps/*`, `bench/*` | `observability.test.ts`, `boundary.test.ts`, `layers.test.ts`, `bench/gates/pure.ts` |
| **UI (`packages/board/src/ui`)** | Only `packages/board/src/ui/**` and `BoardView.ts` (plus `apps/docs`) | `.oxlintrc.json` `effect/ui` override |
| **Host (`apps/cli`, `bench/*`)** | Strictly outside `packages/*/src/**` (`apps/cli/src/**`, `bench/**`, tests) | `observability.test.ts` bans `effect/observability/*`, `effect/Config`, `effect/ConfigProvider`; `boundary.test.ts` bans platform/IO modules |
| **Tests** | `**/test/**`, `packages/testing/src/**` | `@effect/vitest` (`PAT-09`) |

---

## 1. Distributed Tracing & Span Algebra

### 1.1 `effect/Tracer` (`stable` — **Library**)

| Export | Stability | How `effect-diagram` Uses It |
|---|---|---|
| `Tracer` (interface + `Context.Reference`), `Tracer.make` | `stable` | Host dev/CLI runtimes (`apps/cli/src/dev/telemetry.ts`) wrap the active `Tracer` via a non-destructive tap to feed the flight recorder, NDJSON trace store, derived exemplar metrics, and active-span watchdog while forwarding to OTLP/DevTools. |
| `nativeTracer` | `stable` | **Zero-cost fast-path sentinel** (`Tracer.d.ts:641`): library entrypoints (`draw.ts`, `Visual.ts`, `Layout`, `Board`, `Drag`) compare the active tracer against `Tracer.nativeTracer` (alongside `Observe.Current === undefined`) to skip attribute allocation when no tracing backend is installed. |
| `NativeSpan` | `stable` | Default in-memory span with lazy `_traceId`, `_spanId`, `_attributes`, `_events`; used in unit tests and local test tracers. |
| `Span`, `AnySpan`, `SpanStatus`, `SpanKind`, `SpanOptions`, `SpanOptionsNoTrace`, `TraceOptions` | `stable` | Type contracts for the span tap, trace bundle schema, Perfetto/Speedscope converters, and `{ captureStackTrace: false }` hot-path span options. |
| `ParentSpan`, `ParentSpanKey` | `stable` | Read synchronously inside `Observe.correlatedLogger` (`Context.getOption(fiber.context, Tracer.ParentSpan)`) to inject W3C `trace_id`/`span_id` into local structured JSON logs — closing the gap where `Logger.formatStructured`/`formatJson` omit trace IDs. |
| `ExternalSpan`, `externalSpan` | `stable` | Rehydrates incoming W3C `traceparent` / B3 headers (`HttpTraceContext.fromHeaders`) in Workbench HTTP endpoints and MCP requests. |
| `SpanLink` | `stable` | Models **causal fan-in / fan-out** across async boundaries: `Drag` render fiber ↔ triggering pointer batch, `Board` `EventLog` pull ↔ remote replica events, `Png`/`Elk` worker job ↔ requesting draw/frame. Exported as Perfetto `s`/`f` causal flow arrows. |
| `CurrentTraceLevel`, `MinimumTraceLevel` | `stable` | Built-in hierarchical span sampling (`internal/effect.js:2928`): coarse lifecycle spans (`draw`, `board/commit`, `drag/session`, `eventlog/sync`) run at `"Info"`, per-pass/per-render spans at `"Debug"`, deep sub-stages at `"Trace"`. |
| `DisablePropagation` | `stable` | Isolates internal observability background fibers (NDJSON writer, watchdog, workbench HTTP/SSE server) so telemetry infrastructure never pollutes user traces. |

### 1.2 `effect/Effect` — Tracing Combinators (`stable` — **Library**)

| Export | Stability | How `effect-diagram` Uses It |
|---|---|---|
| `Effect.fn(name, options)` | `stable` | Standard (`PAT-05`) on public effectful entrypoints; hot entrypoints pass `{ captureStackTrace: false }` to avoid `new Error()` capture overhead while preserving named spans. |
| `Effect.fnUntraced`, `Effect.fnUntracedEager` | `stable` | Internal telemetry plumbing (ring-buffer flusher, span tap, hot internal helpers) that must never allocate span frames. |
| `Effect.withSpan` | `stable` | Stage boundaries (`draw`, `check`, `measure`, `layout`, `engine`, `paint`, `drag/render`, `board/commit`, `eventlog/sync`) with `{ captureStackTrace: false }`. Also fixes `check` (missing `captureStackTrace: false`) and `paint` (previously wrapped `Effect.yieldNow`). |
| `Effect.makeSpan`, `makeSpanScoped`, `withSpanScoped`, `useSpan` | `stable` | Binds a span's exact lifetime to a `Scope` for long-lived resources (`Drag.Session`, `Board`, `Motion.Player`, `Png` worker session, `EventLog.sync`) for visual scope-lifetime & leak attribution. |
| `Effect.annotateSpans`, `annotateCurrentSpan`, `spanAnnotations` | `stable` | Ambient dimensions (`law`, `seed`, `type`, `run`, `documentId`, `replicaId`) propagate to descendants; per-operation metrics (`marks`, `form`, `units`, `slices`, `casRetries`) attach lazily only when instrumented. |
| `Effect.linkSpans`, `spanLinks` | `stable` | Attaches `Tracer.SpanLink`s across async handoffs (drag actor → render fiber, board commit → EventLog replay, frames stream → worker pool). |
| `Effect.currentSpan`, `currentParentSpan`, `withParentSpan` | `stable` | Captures active span IDs for `Observe.Event`, `Observe.WideEvent`, and `ExemplarHistogram` observations; `withParentSpan` restores trace context across actor/worker callbacks. |
| `Effect.tracer`, `withTracer`, `withTracerEnabled`, `withTracerTiming` | `stable` | `withTracerEnabled(false)` disables tracing on internal writer/exporter fibers and backs `Observe.without`; `withTracerTiming(false)` enables deterministic zero-clock-skew trace assertions. |

### 1.3 `effect/Stream` & `effect/Sink` — Streaming Telemetry (`stable` — **Library & Host**)

| Export | Stability | How `effect-diagram` Uses It |
|---|---|---|
| `Stream.withSpan` | `stable` | Spans long-lived streams (`Kernel.progress`, `Frames.stream`, `Board.frames`, `Diagram.scenes`). |
| `Stream.groupedWithin` | `stable` | Batches high-frequency `Ended` spans and `Observe.Event`s (`8192` records or `250 millis`) onto the untraced NDJSON file sink with bounded syscalls. |
| `Stream.tap`, `tapCause`, `tapDefect` | `stable` | Non-intrusive observation of `Frames.stream` pacing drift, `Player.frames` budget overruns, and stream failures routed into the flight recorder. |
| `Sink.forEach`, `Sink.collectAllN`, `Sink.fold` | `stable` | Streaming consumers for NDJSON trace aggregation without materializing giant trace files into memory. |

---

## 2. Structured Logging, Wide Events & Correlation

### 2.1 `effect/Logger` & `effect/LogLevel` (`stable`; `Logger.toFile` `unstable` — **Library**, `toFile` **Host**)

| Export | Stability | Verified `4.2.1` Behavior & How `effect-diagram` Uses It |
|---|---|---|
| `Logger.make`, `Logger.map`, `Logger.isLogger` | `stable` | Builds `Observe.correlatedLogger` (pure, Layer 0): reads `Tracer.ParentSpan` from `options.fiber.context`, `fiber.id`, `CurrentLogAnnotations`, and `CurrentLogSpans`, emitting W3C `trace_id`, `span_id`, `trace_flags`, and `fiber_id` (bridging `Logger.formatStructured`/`formatJson` at `Logger.js:508-536` which omit trace IDs). |
| `Logger.tracerLogger` | `stable` | Default built-in logger (`internal/effect.js:3605`) that appends every `Effect.log*` inside an active span as a `span.event(...)`. Always retained via `mergeWithExisting: true`. |
| `Logger.layer(loggers, { mergeWithExisting })`, `CurrentLoggers`, `LogToStderr` | `stable` | Composes `Observe.correlatedLogger`, flight-recorder log tap, and stderr host formatters cleanly without corrupting stdout (SVG/JSON/MCP). |
| `Logger.formatJson`, `formatStructured`, `formatLogFmt`, `formatSimple` | `stable` | Base formatters selectable in `apps/cli` via `ED_LOG_FORMAT=json\|logfmt\|pretty`. |
| `Logger.consolePretty`, `consolePrettyTty`, `consolePrettyBrowser`, `consoleJson`, `withConsoleError`, `withLeveledConsole` | `stable` | Terminal and browser DevTools formatting for CLI and interactive board debugging. |
| `Logger.batched`, `Logger.toFile` (`unstable`, **Host**) | `stable` / `unstable` | Batched scoped log writing to `.cache/telemetry/<run>/logs.jsonl` when `ED_LOG_FILE` is set. |
| `LogLevel.LogLevel`, `Severity`, `Order`, `getOrdinal`, `isEnabled`, `isGreaterThanOrEqualTo` | `stable` | Per-subsystem log threshold filtering and trace-level comparisons inside `Observe`. |

### 2.2 `effect/Effect` Logging + `effect/Formatter`, `effect/Inspectable`, `effect/Redactable`, `effect/Redacted` (`stable` — **Library**)

| Module & Exports | Stability | How `effect-diagram` Uses Them |
|---|---|---|
| `Effect.log`, `logInfo`, `logDebug`, `logTrace`, `logWarning`, `logError`, `logFatal`, `logWithLevel`, `annotateLogs`, `annotateLogsScoped`, `withLogSpan`, `withLogger` | `stable` | Emits Canonical Wide Events per draw/commit/session and structured anomaly warnings (HLC skew, missing assets, refused commits, drag defects) correlated to active spans. |
| `Formatter.format`, `Formatter.formatJson` | `stable` | Cycle-safe formatting of wait targets (`FiberDiagnostics` `blockedOn`), causes, and structured log JSON payloads. |
| `Inspectable.Inspectable`, `toJson`, `toStringUnknown`, `Class` | `stable` | Implemented on `Observe.FlightRecorder` and diagnostic handles for ergonomic inspection. |
| `Redactable.redact`, `Redacted.isRedacted`, `Redacted.make`, `Redacted.value` | `stable` | Guarantees auth headers/tokens (`Assets.layerHttp`, `OtlpProxy`) are redacted before entering flight-recorder snapshots, wide events, or exported reproducers. |

---

## 3. Metrics, Runtime Telemetry & Exemplars

### 3.1 `effect/Metric` (`stable`; registry mutations `unstable` — **Library**)

| Export | Stability | Verified `4.2.1` Behavior & How `effect-diagram` Uses It |
|---|---|---|
| `Metric.counter`, `gauge`, `histogram`, `frequency`, `timer` | `stable` | Module-scope pure (`/*#__PURE__*/`) metrics across `Frames`, `Script`, `Solver`, `Png`, `Drag`, `Board`, `EventLog`, and host-derived draw/stage metrics. |
| `Metric.summary`, `summaryWithTimestamp` | `stable` | Sliding-window quantiles (`p50`/`p95`/`p99`) for live 60–120fps frame-budget and event-loop-lag monitoring in `Drag`, `Motion.Player`, and Workbench live gauges. |
| `Metric.exponentialBoundaries`, `linearBoundaries`, `boundariesFromIterable` | `stable` | Standardized HDR-style log-linear bucket boundaries (`10 µs .. 10 s` spans/layouts, `0.5 ms .. 250 ms` frame budgets, `1 .. 65536` mark counts). |
| `Metric.withAttributes`, `CurrentMetricAttributes`, `mapInput`, `withConstantInput` | `stable` | Low-cardinality ambient labeling (`subsystem`, `type`, `stage`, `outcome`), wrapped by `Observe.CardinalityGuard` (default 256 label-sets per metric, overflowing into `__other__`). |
| `Metric.update`, `modify`, `value`, `snapshot`, `snapshotUnsafe`, `dump` | `stable` | Feeds Prometheus, OTLP, Effect DevTools `MetricsRequest`, CLI `metrics`, and Workbench `/api/metrics`. |
| `Metric.MetricRegistry` | `stable` | Isolated per-test `Context.Reference` (`Effect.provideService(Metric.MetricRegistry, new Map())`) preventing parallel Vitest metric cross-talk. |
| `Metric.FiberRuntimeMetrics`, `enableRuntimeMetrics`, `enableRuntimeMetricsLayer`, `disableRuntimeMetrics`, `disableRuntimeMetricsLayer` | `stable` | Verified (`Metric.js:1691-1791`): records `child_fibers_active`, `child_fibers_started`, `child_fiber_successes`, `child_fiber_failures`. Enabled opt-in in dev/bench/workbench hosts; off by default. |
| `Metric.remove`, `removeUnsafe`, `registerUnsafe` | `unstable` | Cleans up ephemeral per-session metric series when scoped sessions close. |
| `Effect.track`, `trackDuration`, `trackSuccesses`, `trackErrors`, `trackDefects`, `Effect.timed` | `stable` | Declarative duration/outcome tracking on Effect pipelines. |

> **Verified `4.2.1` Gap Bridged:** `OtlpMetrics.d.ts:256,325-338` types `IExemplar`, but `OtlpMetrics.js` never populates `exemplars`, and `Metric.histogram` does not store trace IDs. Layer-0 `Observe.ExemplarHistogram` wraps `Metric.histogram` to capture per-bucket exemplars (`{ value, timeUnixNano, traceId, spanId, attributes }`) and emits both **OpenMetrics `# {trace_id="...",span_id="..."}`** and **OTLP JSON `exemplars`**.

---

## 4. Concurrency Forensics, Supervisors, Scopes & Error Reporting

### 4.1 `effect/Supervisor` & `effect/FiberDiagnostics` (`experimental` — **Library & Host**)

| Export | Stability | Verified `4.2.1` Behavior & How `effect-diagram` Uses It |
|---|---|---|
| `Supervisor.Supervisor` (`onStart`, `onEnd`, `onBlock`, `onUnblock`), `layer`, `combine`, `Effect.withSupervisor` | `experimental` | Synchronous runtime hooks (`Supervisor.d.ts:179-184`). `onBlock(fiber, blockedOn)` supplies the exact wait primitive (`Deferred`, `Queue`, `PubSub`, `Subscription`, `Latch`, `Semaphore`, `Pool`, `Fiber`, `Array<Fiber>`, `Set<Fiber>`, `Array<TxRef>`, `Effect.never`, `TestClock` latch, or `undefined` for external I/O/timer). Feeds `FiberTimelineSupervisor` → Perfetto fiber swimlanes + wait-cause breakdown. |
| `FiberDiagnostics.make`, `makeUnsafe`, `snapshot`, `snapshotUnsafe`, `stats`, `statsUnsafe` | `experimental` | Captures live `Running \| Blocked \| Pending` fiber graphs with active stack frame (`References.CurrentStackFrame`) and active span ID for `ED_WATCHDOG_MS` dumps, `SIGUSR2`, Workbench `/api/fibers`, and leak assertions. |
| `FiberDiagnostics.watch` | `experimental` | Quiet-period stall detector distinguishing CPU spin (`Running` fibers — e.g. `agentflow 710020` / `c4 710017` runaway layout loops) from external I/O wait (`Pending`) and Effect deadlock (`All Blocked`). |
| `FiberDiagnostics.unjoinedDefects`, `unjoinedDefectsUnsafe`, `settle` | `experimental` | Surfaces up to 100 silent background-fiber defects in `dev fibers`, `anomalies`, and law failures; `settle` provides deterministic leak-check barriers. |

### 4.2 `effect/ErrorReporter` (`unstable` — **Library & Host**)

| Export | Stability | How `effect-diagram` Uses It |
|---|---|---|
| `ErrorReporter.make`, `layer`, `report`, `CurrentErrorReporters`, `Effect.withErrorReporting` | `unstable` | Deduplicated error/defect reporting pipeline. `Observe.flightRecorderErrorReporter` plugs into `ErrorReporter.layer(..., { mergeWithExisting: true })` to freeze the rolling flight-recorder ring buffer and emit a hermetic reproducer on failure/defect. |
| `ErrorReporter.ignore`, `severity`, `attributes`, `Reportable` | `unstable` | Expected CLI usage errors opt out via `[ErrorReporter.ignore] = true`; `BudgetExceeded`, `DrawError`, and defects attach severity + structured forensic attributes. |

### 4.3 `effect/Fiber`, `Cause`, `Exit`, `Scope`, `Clock`, `References`, `Runtime` (`stable` — **Library**)

| Module & Exports | Stability | How `effect-diagram` Uses Them |
|---|---|---|
| `Fiber` (`id`, `context`, `getRef`, `getCurrent`, `pollUnsafe`, `isFiber`) | `stable` | Correlates logs, spans, and supervisor events by `fiber.id` without retaining strong references. |
| `Cause` (`pretty`, `prettyErrors`, `squash`, `hasInterruptsOnly`, `hasDies`, `hasFails`, `findErrorOption`, `findDefect`, `interruptors`, `StackTrace`, `InterruptorStackTrace`) | `stable` | Classifies span exits (`ok` / `fail` / `defect` / `interrupted` + interruptor fiber ID) for anomaly triage, wide events, and reproducers. |
| `Exit` (`isSuccess`, `isFailure`, `hasDies`, `hasInterrupts`, `getCause`) | `stable` | Zero-allocation span-end status classification in `Tapped.end` and `Supervisor.onEnd`. |
| `Scope` (`Scope`, `addFinalizer`, `addFinalizerExit`, `fork`, `close`) | `stable` | `Observe.trackScope(name)` records scope open/close duration, finalizer count, and detects unclosed scopes. |
| `Clock` (`Clock`, `clockWith`, `currentTimeMillis`, `currentTimeNanos`, `monotonicTimeNanos`) | `stable` | `monotonicTimeNanosUnsafe()` gives sub-microsecond timing in `Kernel.sliced`, `draw.ts`, and `Observe` while staying 100% deterministic under `TestClock`. |
| `References` (`CurrentLogAnnotations`, `CurrentLogLevel`, `CurrentLogSpans`, `CurrentStackFrame`, `MinimumLogLevel`, `TracerEnabled`, `TracerSpanAnnotations`, `TracerSpanLinks`, `TracerTimingEnabled`, `UnhandledLogLevel`, `MaxOpsBeforeYield`, `PreventSchedulerYield`) | `stable` | Names live fibers in `FiberDiagnostics`, powers `Observe.without`, enables deterministic trace snapshots, and records scheduler yield configuration in run metadata. |
| `Runtime` (`errorReported`, `errorExitCode`, `getErrorReported`, `getErrorExitCode`) | `stable` | Prevents double-reporting handled failures in `apps/cli/src/host.ts` and `bench/lib/host.ts`. |

---

## 5. Schema, Codecs, AST, Compilation & Wire Formats (Repo's #1 Data Layer — 430+ imports)

### 5.1 `effect/Schema` (`stable` — **Library & Host**)

Every observability record (`Observe.Event`, `WideEvent`, `SpanRecord`, `TraceBundle`, `ReproducerBundle`, `QueryInput`, `QueryResult`, `WorkbenchConfig`) is defined **once** as a pure `/*#__PURE__*/` `Schema` (hoisted codecs per `.oxlintrc.json` `hoist-schema-codecs`):

| Export | Stability | How `effect-diagram` & `v2-observability` Use It |
|---|---|---|
| `Schema.Struct`, `TaggedStruct`, `TaggedUnion`, `Union`, `Tuple`, `Record`, `Array`, `ReadonlyMap`, `ReadonlySet`, `Literal`, `Literals`, `Enum` | `stable` | Canonical tagged-union ADT for `Observe.Event` (`PassSnapshot`, `MatchStat`, `RuleEval`, `CacheOp`, `KernelSlice`, `DetourStep`, `FitRung`, `DragFrame`, `MotionFrame`, `BoardCommit`, `EventLogSync`, `PoolSample`, `FiberEvent`, `WideEvent`) and all forensic query inputs/outputs. |
| `Schema.Class`, `TaggedClass`, `Error`, `TaggedError` | `stable` | Schema-backed yieldable errors (`ObserveError`, `TraceStoreError`, `QueryError`, mirroring `DrawError`, `PngError`, `AssetError`, `VideoError` with unique-symbol brand markers). |
| `Schema.Finite`, `Int`, `NonEmptyString`, `Json`, `Duration`, `DurationFromMillis`, `DateTimeUtc`, `DateTimeUtcFromMillis`, `Option`, `Result`, `Cause`, `Exit`, `Defect`, `Redacted`, `RedactedFromValue` | `stable` | Exact wire types for timestamps, finite geometry coordinates (`Finite` rejects `NaN`/`Infinity` bugs early!), serialized Effect `Cause`/`Exit`/`Defect` in crash reproducers, and auto-redacted secrets via `Schema.Redacted`. |
| `Schema.optionalKey`, `optional`, `NullOr`, `UndefinedOr`, `NullishOr`, `withDecodingDefault`, `withConstructorDefault`, `mutableKey` | `stable` | Forward/backward-compatible trace schema evolution (`v1` `SpanRecord` files decode cleanly alongside `v2` enriched bundles via `withDecodingDefault`). |
| `Schema.check`, `refine`, `brand`, `Opaque`, `makeFilter`, `makeFilterGroup`, `isFinite`, `isInt`, `isBetween`, `isGreaterThan`, `isNonEmpty`, `isMaxLength`, `isPattern`, `isUUID`, `isULID` | `stable` | Bounds cardinality/string lengths on trace payloads, validates query flags (`limit`, `top`, `seed`), and enforces branded IDs (`TraceId`, `SpanId`, `RunId`). |
| `Schema.decodeTo`, `encodeTo`, `fromJsonString`, `toCodecJson`, `toCodecIso`, `toCodecStringTree`, `toEncoderXml` | `stable` | Hoisted JSON codecs (`Schema.decodeUnknownSync(Schema.fromJsonString(S))`, `Schema.toCodecJson(S)`) drive NDJSON lines, CLI `--json`, Workbench HTTP JSON, and MCP tool I/O with zero manual `JSON.parse` casts. |
| `Schema.decodeUnknownSync`, `decodeUnknownResult`, `decodeUnknownOption`, `decodeUnknownEffect`, `decodeUnknownExit`, `encodeSync`, `encodeEffect`, `is`, `asserts` | `stable` | `decodeUnknownResult` (hoisted) gives non-throwing validation in trace readers and MCP inputs; `is` provides compiled runtime type guards without `as` assertions (`consistent-type-assertions: "never"`). |
| `Schema.annotate`, `annotateKey`, `toJsonSchemaDocument`, `toStandardSchemaV1`, `toStandardJSONSchemaV1` | `stable` | **Single-source contract generation**: annotations (`title`, `description`, `examples`) on each query Schema automatically generate JSON Schema Draft 2020-12 (`toJsonSchemaDocument`), MCP `Tool` parameter schemas, CLI help docs, and Standard Schema V1 exports for third-party consumers. |
| `Schema.toDifferJsonPatch` | `stable` | **Built-in Schema-driven structural diffing** (`Schema.d.ts:12959`): derives `Differ<T, JsonPatch>` directly from any Schema — used to compute minimal structural deltas between consecutive pass snapshots, `Fit` rungs, and `Board` commits! |
| `Schema.toEquivalence`, `toFormatter`, `toIso`, `toIsoSource`, `toIsoFocus`, `toRepresentation` | `stable` | Structural equality in test assertions & deduplication (`toEquivalence`), human-readable formatting (`toFormatter`), `Optic.Iso` lenses (`toIso`), and inspectable schema AST metadata (`toRepresentation`). |

### 5.2 `effect/SchemaAST`, `SchemaIssue`, `SchemaGetter`, `SchemaTransformation`, `SchemaRepresentation`, `JsonSchema`, `StandardSchema` (`stable` — **Library**)

| Module & Exports | Stability | How `effect-diagram` & `v2-observability` Use Them |
|---|---|---|
| `SchemaAST` (`AST`, `ParseOptions`, `isUnion`, `isObjects`, `isSuspend`, ...) | `stable` | Already used in `Part.ts`, `kit/Model.ts`, `motion/mix.ts`, `cli/args.ts`. In observability: introspects model schemas to attribute `Diagram.check` failures back to exact `Part` paths and counts per-AST-node decode hotspots. |
| `SchemaIssue` (`Issue`, `Pointer`, `MissingKey`, `UnexpectedKey`, `InvalidType`, `Filter`, `makeFormatterDefault`, `makeFormatterStandardSchemaV1`) | `stable` | Already used in `Data.ts`, `Part.ts`, `check.ts`. Structured `SchemaIssue.Pointer` paths flow directly into `Observe.WideEvent` and `Diagram.check` diagnostics so schema-validation failures pinpoint exact JSON Pointers without scraping error strings. |
| `SchemaGetter` & `SchemaTransformation` (`transform`, `transformOptional`, `durationFromNanos`, `durationFromMillis`, `dateFromMillis`, `byteSizeFromNumber`, `optionFromUndefinedOr`, `numberFromString`, `trim`, `snakeToCamel`) | `stable` | Pure reversible wire codecs for `Duration`, `DateTime`, `ByteSize`, and `Option` fields across trace files, Perfetto JSON (`ts` µs ↔ `Duration`), and CLI config parsing. |
| `JsonSchema` (`Document`, `fromSchemaDraft2020_12`, `fromSchemaDraft07`, `fromSchemaOpenApi3_1`, `toMultiDocumentOpenApi3_1`) | `stable` | Already used in `Diagram.ts`, `agent/toolkit.ts`, `dev/questions.ts`. Emits JSON Schemas for the Workbench OpenAPI/HTTP endpoints and MCP tools. |
| `StandardSchema` (`StandardSchemaV1`, `StandardJSONSchemaV1`) | `stable` | Interop surface when library consumers pass `Observe` schemas into external validators/frameworks. |

### 5.3 `effect/schema/SchemaJITCompiler`, `SchemaCompiler`, `VariantSchema` (`unstable` — **Library & Host**)

| Module & Exports | Stability | Verified `4.2.1` Behavior & How `effect-diagram` Uses Them |
|---|---|---|
| `schema/SchemaJITCompiler.enable(ast)` | `unstable` | Lazy JIT compilation of Schema decoders (`SchemaJITCompiler.d.ts:22`); safely falls back to interpreted parsing if CSP blocks `new Function`. Used in **Host** trace ingestion (`apps/cli/src/dev/`) to accelerate decoding `10^5–10^6` NDJSON `SpanRecord` / `Observe.Event` lines (and directly complements `v2/perf-abstractions`'s `CompiledSchema`). |
| `schema/SchemaCompiler` (`CompiledDecoder`, `set`, `invalid`, `missing`) | `unstable` | Low-level decoder registry inspected when benchmarking/profiling `Diagram.check` decode cost (`CompiledSchema` hit vs interpreted fallback). |
| `schema/VariantSchema` (`make`, `Struct`, `Field`, `Class`, `Union`, `Extract`, `Overrideable`) | `unstable` | Defines multi-view telemetry models from one schema definition (e.g., compact `"wire"` / `"ring"` view vs full `"query"` / `"workbench"` view with derived fields) without duplicating struct definitions. |

### 5.4 `effect/encoding/*` (`unstable` / `experimental` — `SchemaBinary`/`Base64` **Library**, streaming formats **Host**)

| Module & Exports | Stability | How `effect-diagram` & `v2-observability` Use Them |
|---|---|---|
| `encoding/SchemaBinary` (`toCodec`, `encoder`, `parser`, `encode`, `decode`, `duplex`, `fieldId`, `int32`, `uint32`, `int64`, `uint64`) | `unstable` | Already used in `packages/board/src/internal/eventlog/events.ts`. Gives us a compact zero-dep binary encoding for high-volume trace bundles / reproducer snapshots (3–6x smaller & faster than JSON for large pass-geometry captures). |
| `encoding/Ndjson` (`encodeSchema`, `decodeSchema`, `encodeSchemaString`, `decodeSchemaString`, `NdjsonError`) | `unstable` | **Host**: Schema-validated streaming NDJSON trace writer & reader with `maxLineBytes` safety guard and `ignoreEmptyLines: true`, replacing raw `split("\n")` in `apps/cli/src/dev/`. |
| `encoding/Sse` (`encode`, `encodeSchema`, `encoder`, `Event`, `Retry`) | `unstable` | **Host**: Live Server-Sent Events (`/api/stream`) for the Visual Workbench (`effect-diagram dev viz`) pushing live spans, wide events, fiber stats, and watchdog alerts with automatic CR/LF sanitization. |
| `encoding/Zip` (`file`, `fileStream`, `directory`, `encode`, `decode`, `ZipError`) | `experimental` | **Host**: Bundles hermetic forensic reproducers (`.zip` containing `reproducer.json`, `trace.ndjson`, `perfetto.json`, `report.html`) with zero external archive dependencies. |
| `encoding/Csv` (`encodeSchema`, `encodeSchemaString`) & `encoding/JsonArray` (`encodeSchema`, `decodeSchema`) | `unstable` | **Host**: Exports `MATCH_STATS` leaderboards, stage latency tables, and differential regression benchmarks to CSV or streaming JSON arrays (`effect-diagram dev export --format csv\|json\|ndjson`). |
| `encoding/Base64` (`encode`, `decode`, `encodeUrl`, `decodeUrl`) | `stable` | Embeds compact PNG/SVG thumbnails and compressed snapshot payloads in standalone HTML forensic reports. |

---

## 6. Context, Services, Layers & Managed Runtimes

### 6.1 `effect/Context`, `Layer`, `LayerMap`, `LayerRef`, `ManagedRuntime` (`stable`; `LayerMap`/`LayerRef` `unstable` — **Library & Host**)

| Module & Exports | Stability | How `effect-diagram` & `v2-observability` Use Them |
|---|---|---|
| `Context.Service` / `Context.ServiceClass` | `stable` | Capability services with explicit `R` tracking (`PAT-19`): `Observe.FlightRecorder`, `TraceStore`, `WorkbenchServer`. |
| `Context.Reference` | `stable` | Ambient fiber-inherited defaults (`R = never`): **`Observe.Current`** (`Context.Reference<Observe.Sink | undefined>`, default `undefined`) and **`Observe.Mask`** (bitmask override). Guarantees library API signatures never gain an `Observe` requirement and disabled checks are a single `undefined` reference check! |
| `Context.getOrUndefined`, `getOption`, `getOrElse`, `make`, `add`, `merge`, `pick`, `omit` | `stable` | Zero-throw reads of `Tracer.ParentSpan`, `References.CurrentStackFrame`, and `Observe.Current` inside synchronous logger/supervisor callbacks. |
| `Layer.withSpan`, `span`, `parentSpan`, `withParentSpan`, `MemoMap`, `makeMemoMap`, `CurrentMemoMap`, `unwrap`, `catchCause`, `effect`, `scoped`, `succeed`, `mergeAll`, `provideMerge` | `stable` | Traces Layer construction & teardown (`Text.layerTables`, `Png.layerWasmPool`, `Elk.layerWorker`, `BoardEventLog.layer`); `Layer.unwrap` keeps unconfigured telemetry at `Layer.empty`; `MemoMap` observes hot-reload layer reuse in `--watch`. |
| `LayerMap` (`make`, `fromRecord`, `Service`) | `unstable` | Already used in `packages/agent/src/internal/agent/mcp.ts`. Dynamic keyed layer caching with idle TTL — ideal for Workbench per-run trace-store caches (`LayerMap` keyed by `runDir`, automatically closing unused trace indexes!). |
| `LayerRef` (`make`, `Service`) | `unstable` | Already used in `apps/cli/src/watch.ts` & `apps/docs/src/watch.ts`. Enables hot-swapping active observability filters/sampling masks in `--watch` and Workbench without restarting the process! |
| `ManagedRuntime.make` | `stable` | Already used in `apps/cli` & `bench`. Host entrypoint runtime hosting shared telemetry, `FiberDiagnostics`, `ErrorReporter`, and `Flusher` across imperative/web callbacks. |

---

## 7. Structural Diffing, Pointers, Optics, Graphs & Prefix Indexes

### 7.1 `effect/JsonPointer`, `JsonPatch`, `Differ`, `Optic`, `TextDiff` (`stable`; `TextDiff` `experimental` — **Library & Host**)

| Module & Exports | Stability | How `effect-diagram` & `v2-observability` Use Them |
|---|---|---|
| `JsonPointer` (`escapeToken`, `unescapeToken`, `parseUriFragment`, `formatUriFragment`) | `stable` | Already the canonical `Part` addressing language across `packages/doc` and `packages/types`. Every provenance record links `Mark.id ↔ JsonPointer` (`Part`) so backward causal slicing maps any pixel/mark directly back to the exact model JSON Pointer! |
| `JsonPatch` (`JsonPatch`, `JsonPatchOperation`, `get`, `apply`) | `stable` | Already used in `doc/internal/model/patch.ts` & `board/positions.ts`. Captures exact `Fit` restatement patches, `Board` commits, and compact structural diffs between geometry passes instead of storing full repeated model copies. |
| `Differ` (`Differ`, `empty`, `diff`, `combine`, `patch`) | `stable` | Already used in `doc/Patch.ts` & `core/Diagram.ts`. Combined with `Schema.toDifferJsonPatch`, computes lossless structural diffs between consecutive layout/visual passes and between baseline vs candidate A/B runs. |
| `Optic` (`Iso`, `Lens`, `Prism`, `Optional`, `Traversal`, `id`, `key`, `at`, `some`, `get`, `getAll`, `modify`, `modifyAll`, `replace`) | `stable` | Already used across `Story`, `Board`, `Motion`, `Testing`. Used in `Observe` for declarative field projection, PII/secret redaction traversals before snapshot export, and immutable query-state updates. |
| `TextDiff` (`diff`, `lines`, `hunks`, `unified`, `apply`, `invert`) | `experimental` | Already used in `doc/Patch.ts`. Generates unified diffs of rendered SVG output, Mermaid source, and canonical wide-event JSON in `effect-diagram dev diff` and Workbench A/B comparison views! |

### 7.2 `effect/Graph` & `effect/Trie` (`Graph` `unstable`, `Trie` `stable` — **Library & Host**)

| Module & Exports | Stability | How `effect-diagram` & `v2-observability` Use Them |
|---|---|---|
| `Graph` (`directed`, `mutate`, `addNode`, `addEdge`, `fromSnapshot`, `toSnapshot`, `topo`, `isAcyclic`, `findCycle`, `dijkstra`, `bellmanFord`, `stronglyConnectedComponents`, `connectedComponents`, `dfs`, `bfs`, `inducedSubgraph`, `neighborhood`, `neighborsDirected`, `toMermaid`) | `unstable` | Already used in `doc/GraphView.ts` & `motion/manner.ts`. Powers **four** forensic analyzers in `v2-observability` with zero custom graph code: **(1) Critical-path DAG analysis** over parent-child spans + `SpanLink`s (`topo` + longest-path relaxation), **(2) Backward causal slicing** (`reverse` + `bfs` / `inducedSubgraph` from a target `Mark` back to `Look`/`Fit`/`Layout`/`Model`), **(3) Fiber wait-graph deadlock cycle detection** (`findCycle` / `stronglyConnectedComponents` over `Supervisor.onBlock` edges), and **(4) `EventLog` HLC causal DAGs** (`topo` + `toMermaid`!). |
| `Trie` (`empty`, `insert`, `get`, `keysWithPrefix`, `entriesWithPrefix`, `longestPrefixOf`, `remove`, `size`) | `stable` | O(key-length) prefix index for span-name hierarchies (`effect-diagram/layout/*`), `Look` selector rules, and `JsonPointer` part-tree provenance queries (`/nodes/api/*`) inside the Trace Store and Workbench search bar. |

---

## 8. Concurrency, State, STM, Caching, Pooling, Batching & Failover

> Note: These modules play a **dual role** — (A) the observability platform **uses** several internally, and (B) `effect-diagram` already uses them heavily across `Board`, `Drag`, `Render`, `Layout`, and `Motion`, so `v2-observability` specifically **instruments** their real failure modes (CAS/STM retries, pool starvation, cache thrashing, ExecutionPlan failover).

### 8.1 State, Queues, PubSub & Fiber Collections (`stable` — **Library & Host**)

| Module & Exports | Stability | Platform Usage & Target Instrumentation |
|---|---|---|
| `Ref`, `SynchronizedRef`, `SubscriptionRef` (`make`, `get`, `modify`, `update`, `changes`) | `stable` | `SubscriptionRef` (98 imports in repo: `Board`, `Drag`, `Motion`) feeds live Workbench/HUD reactive state; `Ref` tracks atomic drop/cardinality counters. |
| `Queue` (`bounded`, `dropping`, `sliding`, `offerUnsafe`, `takeAll`, `flushUnsafe`) & `PubSub` (`dropping`, `sliding`, `publishUnsafe`, `subscribe`) | `stable` | **Non-blocking telemetry backpressure**: `Queue.dropping` / `Queue.sliding` decouples hot producers from async NDJSON/SSE/OTLP sinks with explicit drop accounting (zero blocking on hot render fibers!). `PubSub.sliding` fans out live events to multiple connected Workbench SSE clients. |
| `Deferred`, `Latch`, `Semaphore` | `stable` | `Latch` coordinates clean flush/shutdown barriers; `Semaphore` bounds concurrent heavy forensic analyses (e.g., hybrid CPU profile stitching) — and `Supervisor.onBlock` attributes exact wait times on any repo `Deferred`/`Latch`/`Semaphore`. |
| `FiberHandle`, `FiberMap`, `FiberSet` (`make`, `run`, `join`, `awaitEmpty`, `size`) | `stable` | Already used in `Board`, `Drag`, `Motion`. Manages background Workbench SSE fan-out fibers, watchdog fiber, and per-client DevTools sessions with automatic scoped cleanup (`FiberSet.size` exported as a live health metric). |

### 8.2 Software Transactional Memory (`effect/TxRef`, `TxPubSub`, `TxQueue`, `Effect.tx`, `Effect.txRetry` — `stable` — **Library**)

| Module & Exports | Stability | Target Instrumentation in `Board` & `Drag` |
|---|---|---|
| `TxRef`, `TxPubSub`, `TxQueue`, `Effect.tx`, `Effect.txRetry` | `stable` | Used heavily in `packages/board/src/internal/board/{commit,live,land,persistence,board}.ts`, `eventlog/{hub,sync}.ts`, and `packages/drag/src/internal/drag/actor.ts`. We instrument `Effect.tx` commit wrappers with `casRetries`, `txDurationUs`, `outboxDepth`, and `Supervisor.onBlock(fiber, txRefs)` STM retry-wait attribution — making board contention and drag-vs-sync rebase races directly visible! |

### 8.3 Caching, Resource Pools, Batching, Schedules & Failover Plans (`stable` / `unstable` — **Library & Host**)

| Module & Exports | Stability | Platform Usage & Target Instrumentation |
|---|---|---|
| `Pool` (`make`, `makeWithTTL`, `get`, `use`, `invalidate`, `reserve`, **`Pool.stats`** `unstable`: `{ idle, used, acquiring, pending, min, max }`) | `stable` / `unstable` | `packages/render/src/internal/render/pool.ts` already runs Resvg workers on `effect/Pool`! Sampling `Pool.stats(pool)` + timing `Pool.get` exposes exact worker queue wait (`pending`), active utilization (`used`/`max`), worker startup (`acquiring`), and invalidations! |
| `Cache` & `ScopedCache` (`make`, `makeWith`, `get`, `getOption`, `invalidate`, `size`) | `stable` | Already used in `layout/solver.ts`, `render/assets.ts`, `render/pngEngine.ts`, `motion/line.ts`. Instrumenting lookup paths emits unified `Observe.CacheOp` (`hit`, `miss`, `evict`, `invalidate`, `size`, `keyKind`) into the `MATCH_STATS` & cache-health leaderboard! Also used in Workbench to cache parsed trace summaries. |
| `RcRef`, `RcMap`, `ScopedRef` | `stable` | Already used in `render/pngEngine.ts` and `board/{live,input,board}.ts`. Tracked via `Observe.trackScope` to catch reference-count leaks where WASM engines or board scopes stay alive past teardown. |
| `Request` & `RequestResolver` (`make`, `makeGrouped`, `batchN`, `grouped`, **`withSpan`**, **`around`**, **`asCache`**, **`withCache`**) | `stable` | Already used in `layout/solver.ts` and `render/assets.ts`. `RequestResolver.withSpan` and `RequestResolver.around` wrap batched ELK/asset resolutions natively with batch-size & cache-hit span attributes! |
| `Schedule` (`exponential`, `spaced`, `fixed`, `windowed`, `cron`, `jittered`, `recurs`, `upTo`, **`CurrentMetadata`**, **`tap`**) | `stable` | `Schedule.tap` + `Schedule.CurrentMetadata` record retry attempt numbers, backoff delays, and elapsed time on asset fetches, OTLP flushes, and EventLog sync reconnects. `Schedule.spaced` drives periodic watchdog & `Pool.stats` sampling. |
| `ExecutionPlan` (`make`, `merge`, `CurrentMetadata`, **`Event`** [`AttemptStart`, `AttemptSuccess`, `AttemptFailure`]) + **`Effect.withExecutionPlan(eff, plan, { onEvent })`** | `unstable` | Already used in `packages/layout/src/Elk.ts` and `packages/render/src/Video.ts`! Passing `onEvent` into `Effect.withExecutionPlan` captures exact provider failover cascades (`stepIndex`, `attempt`, `stepAttempt`, `duration`, `cause`) with zero custom retry code! |

---

## 9. Domain Modeling, Algebraic Combinators & Collections

| Module & Exports | Stability | Boundary | How `effect-diagram` & `v2-observability` Use Them |
|---|---|---|---|
| `Data` (`Class`, `TaggedClass`, `TaggedEnum`, `Error`, `TaggedError`) | `stable` | Library | Lightweight structural-equality value objects (`Equal` + `Hash` out of the box) for internal non-serialized telemetry descriptors & statistical test results. |
| `Brand` (`Branded`, `nominal`, `make`, `check`, `all`) & `Newtype` (`Newtype`, `value`, `makeIso`, `makeEquivalence`, `makeOrder`, `makeCombiner`, `makeReducer`) | `stable` / `unstable` | Library | `Newtype` is already used in `packages/scene/src/Units.ts`. Zero-runtime-cost nominal types for `TraceId`, `SpanId`, `Micros`, `Nanos`, `RuleId`, `PassIndex` preventing unit-mixing bugs (ms vs µs vs ns!). |
| `Equal` (`equals`, `asEquivalence`), `Hash` (`hash`, `structure`, `combine`), `HashMap`, `HashSet` | `stable` | Library | Structural deduplication of geometry/style states, content-addressed snapshot interning, and deterministic map/set keys. |
| `Order` (`Number`, `String`, `BigInt`, `Struct`, `Tuple`, `mapInput`, `combine`, `combineAll`, `flip`, `min`, `max`, `clamp`), `Equivalence` | `stable` | Library | Deterministic tie-broken sorting for `MATCH_STATS` leaderboards, slowest-span tables, Mann-Whitney U rank calculation, and quantile sorting. |
| `Combiner` (`min`, `max`, `first`, `last`, `make`) & `Reducer` (`make`, `flip`) | `stable` | Library | Composable monoidal fold algebra for rolling metric summaries, span-tree rollups (min/max/sum/count/exclusive), and trace-shard merges. |
| `Match` (`value`, `type`, `tag`, `tagsExhaustive`, `when`, `literalsExhaustive`, `exhaustive`) & `Filter` (`make`, `fromPredicate`, `tagged`, `or`, `compose`) | `stable` | Library | Exhaustive compile-time-checked dispatch over `Observe.Event` variants, `Supervisor` wait-primitive classification, and composable trace query predicates. |
| `Array`, `Record`, `Struct`, `String`, `Number`, `Option`, `Result`, `Predicate`, `Pipeable`, `Function`, `Rational` | `stable` | Library | Core repo idioms (`PAT-01..20`); `Array` + `Option` + `Result` enforce zero raw `null`/`undefined` branching and pure functional transforms throughout `Observe` and `dev/*`. |

---

## 10. Event Sourcing, Reactivity, UI, RPC & Agent Surfaces

| Module & Exports | Stability | Boundary | How `effect-diagram` & `v2-observability` Use Them |
|---|---|---|---|
| `eventlog/EventLog`, `EventJournal` (`Entry`, `RemoteEntry`, `EntryId`, `EntryIdOrder`, **`entryIdMillis`**), `Event`, `EventGroup` | `unstable` | Library | Already drives `packages/board/src/EventLog.ts`. `Observe` instruments write/compact/replay/sync boundaries with HLC vs `EventJournal.entryIdMillis` clock-skew deltas, conflict/rebase counts, remote entry lag, and causal `SpanLink`s from remote batches into local replays! |
| `reactivity/Atom`, `AtomRegistry`, `Reactivity` (`make`, `mutation`, `query`, `stream`, `invalidate`) | `unstable` | Library / UI | Already drives `packages/board/src/ui/board/plugins/*` (`minimap`, `snapGuides`, `cards`, `zoomHud`). Allows an optional live **Observability HUD plugin** inside `BoardView` driven by `Atom`s (frame-budget sparkline, HLC/sync lag, drag hysteresis state, click-to-inspect mark provenance) with zero React/framework coupling. |
| `ui/MessageLog` (`makeMemory`, `fanout`, `makeEncoded`, `redactSchema`, `Entry`) | `experimental` | **UI Only** | Captures `BoardView` UI lifecycle (`Mounted`, `Update`, `CommandStarted/Ended/Interrupted`, `SubscriptionStarted`, `Failed`) and fans out cleanly into the `Observe` sink at the host boundary. |
| `rpc/Rpc` (**`TracingEnabled`**, `exitSchema`, `make`), `RpcGroup`, `RpcClient`, `RpcMiddleware`, `rpc/RpcTest` | `unstable` | Library / Host | Already used in `packages/agent/src/internal/agent/toolkit.ts`. `Rpc.TracingEnabled` controls `"both" \| "client" \| "server" \| "none"` span propagation across agent RPC calls; `RpcMiddleware` hooks per-RPC wide events and latency exemplars. |
| `ai/McpServer` (`layerStdio`, `layerHttp`, `toolkit`, `resource`, `middleware`), `ai/Tool`, `ai/Toolkit`, `ai/McpTest` (`makeClient`), `ai/Telemetry` (`addSpanAttributes`, `CurrentSpanTransformer`), `ai/AgUi*` | `unstable` | Host / Agent | Generates the autonomous forensic MCP server (`effect-diagram dev mcp`, exposing `ed_obs_*` + backwards-compatible `ed_spans_*`) from the **single canonical Schema-driven query registry**, tested deterministically in-process with `McpTest.makeClient`. |

---

## 11. Host Exporters, CLI, HTTP Workbench, Persistence, Crypto & Workers (**Host Only** except `Digest`/`Transferable` where noted)

### 11.1 `effect/observability/*` & `effect/devtools/*` (`unstable` — **Host Only**, banned in `packages/*/src` by `observability.test.ts`)

| Module & Exports | Stability | How `apps/cli` Uses Them |
|---|---|---|
| `Otlp` (`layerJson`, `layerProtobuf`, `layerFromConfig`, `layer`), `OtlpTracer`, `OtlpMetrics`, `OtlpLogger`, `OtlpResource`, `OtlpSerialization` | `unstable` | Unified OTLP export supporting both `ED_OTLP_URL` (`ED_OTLP_FORMAT=json\|protobuf`) and standard `OTEL_EXPORTER_OTLP_*` env vars via `Otlp.layerFromConfig`. |
| `OtlpExporter.Flusher`, `layerFlusher` | `unstable` | Explicit flush before CLI exit and on watchdog/crash capture so tail spans are never lost. |
| `OtlpProxy` (`layer`, `layerFromConfig`, `make`) | `unstable` | Optional `/otlp/v1/{traces,logs,metrics}` proxy on Workbench server so browser boards/docs export OTLP safely without CORS/credential exposure. |
| `PrometheusMetrics` (`format`, `formatUnsafe`, `layerHttp`) | `unstable` | `ED_METRICS` file snapshots (augmented with OpenMetrics exemplar comments) + live `/metrics` endpoint on the Workbench server. |
| `DevTools` (`layer`, `layerWebSocket`, `layerSocket`) & `DevToolsServer` (`run`, `DevToolsSchema`) | `unstable` | Streams live spans/metrics to VS Code Effect DevTools (`--devtools`), and lets `effect-diagram dev viz` act as a standalone live Effect DevTools receiver without VS Code. |

### 11.2 `effect/cli/*` (`unstable` — **Host Only**)

| Module & Exports | Stability | How `apps/cli` Uses Them |
|---|---|---|
| `cli/Command`, `cli/Flag`, `cli/Argument`, `cli/GlobalFlag` (`Setting`, `Action`, `LogLevel`, `BuiltIns`) | `unstable` | Powers `effect-diagram dev {list,tree,slowest,summary,provenance,slice,match-stats,fibers,anomalies,flamegraph,diff,export,viz,mcp}` plus global `--log-level`, `--observe`, `--trace`, `--perfetto` flags cleanly via `Command.withGlobalFlags` / `GlobalFlag.Setting`. |
| `cli/CommandSpec` (`resolve`), `cli/CliOutput` (`Formatter`, `Presenter`, `displayWidth`), `cli/TerminalCapabilities` | `unstable` | Width-aware table/flamegraph/sparkline terminal rendering respecting TTY/color capabilities and structured `--json` output. |

### 11.3 `effect/http/*` (`unstable` — **Host Only**)

| Module & Exports | Stability | How `apps/cli` Uses Them |
|---|---|---|
| `http/HttpRouter` (`make`, `add`, `addAll`, `schemaJson`, `schemaParams`, `schemaPathParams`, `cors`, `serve`, `toWebHandler`, `disableLogger`) & `http/HttpServerResponse` (`json`, `schemaJson`, `html`, `stream`, `text`, `empty`) | `unstable` | Powers the local Visual Workbench server (`effect-diagram dev viz`): serves the interactive HTML/SVG Workbench, Schema-validated `/api/query/*` endpoints (shared with CLI & MCP!), `/api/stream` SSE, `/metrics`, and optional `/otlp/*` proxy. |
| `http/HttpTraceContext` (`toHeaders`, `fromHeaders`, `w3c`, `b3`, `CurrentBaggage`, `baggageFromHeader/ToHeader`) & `http/HttpMiddleware` (`tracer`, `logger`, `baggage`, `layerTracerDisabledForUrls`) | `unstable` | W3C `traceparent` + `baggage` propagation on Jaeger/OTLP clients and Workbench routes, with `layerTracerDisabledForUrls` suppressing self-tracing on `/metrics`, `/otlp/*`, and `/api/stream`. |
| `http/ProblemDetails` (`Schema`, `toResponse`, `contentType`) & `http/Etag` (`Generator`, `layer`, `layerWeak`) | `unstable` | RFC 9457 structured error responses on Workbench API failures (`ProblemDetails.toResponse`) and conditional HTTP caching (`Etag`) for large trace slices and static bundles. |
| `http/HttpClient`, `HttpClientResponse`, `FetchHttpClient` | `unstable` | Queries Jaeger `/api/traces` and posts OTLP exports. |

### 11.4 `effect/persistence/*`, `effect/crypto/Digest`, `effect/workers/Transferable`, `effect/Config`, `FileSystem`, `Path`, `ChildProcess`

| Module & Exports | Stability | Boundary | How `effect-diagram` & `v2-observability` Use Them |
|---|---|---|---|
| `Config` (`String`, `Int`, `Boolean`, `LogLevel`, `ByteSize`, `Duration`, `Literals`, `option`, `withDefault`, `all`), `ConfigProvider` | `stable` | **Host Only** | All `ED_*` / `OTEL_*` environment knobs in `apps/cli/src/{host,telemetry,dev/telemetry}.ts`. Zero `process.env` reads in `packages/*`. |
| `ByteSize` (`bytes`, `mebibytes`, `format`) & `Duration` & `DateTime` | `stable` | Library & Host | Bounds flight-recorder memory, NDJSON log size, and formats heap/duration/ISO metadata. |
| `persistence/UserDirectories` (`layerPlatform`) & `persistence/KeyValueStore` (`layerFileSystem`, `layerMemory`, `toSchemaStore`) & `persistence/PersistedCache` | `unstable` | **Host Only** | OS-standard default cache/profile paths (`UserDirectories`) and Schema-typed baseline/index persistence (`KeyValueStore.toSchemaStore`) for cross-run statistical regression tracking (`dev diff`). |
| `persistence/RateLimiter` (`make`, `layerStoreMemory`) & `persistence/CircuitBreaker` (`make`, `consecutive`, `rate`, `State`, `Transition`) | `unstable` / `experimental` | **Host Only** | Protects host OTLP/Jaeger exporters against collector outages (`CircuitBreaker` fast-fail + state transition logging) and caps adaptive tail-reproducer disk writes (`RateLimiter`) during crash storms. |
| `crypto/Digest` (`sha256`, `layerWebCrypto`) | `unstable` | Library / Host | Content-addressed hashing for deduplicated IR/geometry snapshots, reproducer bundle fingerprints, and baseline signatures. |
| `workers/Transferable` (`Collector`, `Uint8Array`, `addAll`) | `unstable` | Library (Render) | Already used in `packages/render/src/internal/render/pool.ts`; tracked in `Observe` to verify zero-copy byte transfers vs structured-clone copies. |
| `FileSystem`, `Path`, `PlatformError`, `ChildProcess`, `ChildProcessSpawner`, `Terminal`, `Stdio` | `stable` / `unstable` | **Host Only** | Trace/profile directory I/O, atomic bundle writes, CPU-profiler subprocess orchestration (`bun`/`node` sampling), and interactive terminal formatting. |

---

## 12. Property Testing, Determinism & Verification (**Tests**)

| Module & Exports | Stability | How `effect-diagram` & `v2-observability` Use Them |
|---|---|---|
| `Arbitrary` (`schema`, `checkEffect`, `sampleEffect`, `Replay`, `Falsified`, `formatCheckFailure`, `map`, `filter`, `array`) & `Random` | `unstable` / `stable` | Already used in 33+ test/law files! Powers **property-based trace-law verification** (e.g., for arbitrary generated `Observe.Event` sequences & ring-buffer capacities: zero OOM, exact drop-count conservation, causal DAG acyclicity, lossless Perfetto/SchemaBinary round-trips) with minimal shrinking via `Falsified` + `Replay`. |
| `testing/TestClock` (`adjust`, `setTime`, `withLive`) | `stable` | Proves 100% deterministic timestamps, `Kernel.sliced` quantum accounting, `FrameClock` drift, `Drag` hysteresis timelines, and `EventLog` HLC skew under `@effect/vitest` (`it.effect`). |
| `testing/TestConsole` (`layer`, `logLines`, `errorLines`) | `unstable` | Deterministic verification of correlated JSON log output and CLI table/stderr rendering. |
| `testing/TestSchema` (`Asserts`, `Decoding`, `Encoding`) | `unstable` | Exhaustive Schema codec round-trip and error-message verification for every `Observe` and query Schema. |
| `ai/McpTest.makeClient` & `rpc/RpcTest` | `unstable` | In-process deterministic integration tests verifying CLI/MCP/Workbench parity without spawning subprocesses. |

---

## 13. Effect `4.2.1` APIs Intentionally NOT Adopted in `packages/*` (and Why)

- **`effect/observability/*` & `effect/Config` / `ConfigProvider` inside `packages/*/src/**`:** Forbidden by Spec 07 §2.6 (`observability.test.ts`); strictly isolated to `apps/cli` and `bench` so consumer bundles stay lean and pure.
- **Platform/IO (`FileSystem`, `HttpRouter`, `HttpClient`, `Ndjson`, `Sse`, `Zip`, `UserDirectories`) inside `packages/*/src/**`:** Forbidden by `boundary.test.ts` (`LAY-08`); Layer-0 `Observe` stays pure, synchronous-fast-path, browser/edge/SSR-safe.
- **`Effect.runSync` inside plain hot loops:** Forbidden by `runs.test.ts` and too slow; plain geometry/layout loops accept `sink?: Observe.Sink` read **once** from `Observe.Current` (`Context.Reference`) at the Effect boundary.
- **`SchemaJITCompiler.enable` inside `packages/*/src/**`:** Kept in Host ingestion (`apps/cli/src/dev/`) so library bundles never invoke `new Function` in strict CSP browser environments (while remaining compatible with `v2/perf-abstractions`'s `CompiledSchema`).
- **`Metric.FiberRuntimeMetrics` enabled by default:** Opt-in via `Metric.enableRuntimeMetricsLayer` in dev/bench/workbench hosts so default production draws pay zero per-fiber metric overhead.
