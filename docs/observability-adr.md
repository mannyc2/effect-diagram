# ADR: `effect-diagram` Frontier Observability Platform (`v2-observability`)

- **Status:** Accepted (Phase 2 Design Record → Phase 3 Implementation)
- **Branch:** `v2/lane-observability` (based on `origin/v2/devtools` @ `e4555477`, 1 commit above `origin/v2/phases` @ `039afd09`)
- **Runtime Baseline:** Effect `4.2.1`, TypeScript 7 (`@effect/tsgo`), Bun `1.4.2`, Vitest `5.1.2`
- **Effect `4.2.1` API Map:** [`docs/observability-effect-apis.md`](observability-effect-apis.md)

---

## 1. Context & Phase 1 Audit Findings

### 1.1 Evaluation of `v2/devtools` (`e4555477`)

`v2/devtools` established several strong foundations worth keeping and extending:

- **Keep & extend:**
  - `apps/cli/src/telemetry.ts`: clean separation of host OTLP + Effect DevTools exporters behind `effect/Config` (`ED_OTLP_URL`, `ED_DEVTOOLS_URL`), zero env reads in `packages/*`.
  - Schema-driven single-source-of-truth `Question` registry (`apps/cli/src/dev/questions.ts` + `command.ts`) generating both CLI subcommands and MCP tools from the exact same Effect `Schema` definitions.
  - Zero-load gating in `vitest.config.ts` and `bench/lib/host.ts` (`asked(knobs) === false` → `Layer.empty`), plus `SPAN = { captureStackTrace: false }` in `draw.ts` and `testing/run.ts`.
  - V8/JSC `.cpuprofile` / `.heapprofile` / `.heapsnapshot` decoder and self/inclusive recursive-safe tally (`apps/cli/src/dev/profiles.ts`) and `bench/micro/draw.bench.ts`.
- **Structural limitations to replace or overcome:**
  1. **Blind to the plain-JS compiler/geometry/layout/style core:** `Kernel.slices`, `Fit` ladder rungs, `Look` selector cascade, `Visual` Stage-1 cache & relations solver, `layered`/`stress`/`grid`/`detour` passes, `Scene.overlaps`/`legible`, and `Morph` pairing/resampling emit zero provenance, zero pass snapshots, and zero hit/miss/convergence telemetry.
  2. **Dark interactive & collaborative subsystems:** `Drag` (120 Hz actor, EWMA preemption, feel hysteresis, drop-zone scoring, LM `VarySolver`, rebase/reflow), `Motion` (`FrameClock` drift, `Player` velocity carry, spring settling), `Board` (optimistic CAS retries, binding rounds, conflict footprints), and `EventLog` (HLC clock skew, compaction, full replay cost) have almost zero spans, metrics, or structured events.
  3. **End-only span logging fails on hangs:** `dev/telemetry.ts` only emits a JSONL record in `span.end()`. Real repo bugs like `agentflow` seed `710020` and `c4` seed `710017` (exponential float infinite loops in layout/detour) never reach `span.end()`, leaving empty logs.
  4. **No signal cohesion or exemplars:** Effect `4.2.1`'s `Logger.js` does not attach W3C `trace_id`/`span_id` to local JSON logs, and `OtlpMetrics.js` does not populate `IExemplar` on histograms. There are no Canonical Wide Events or cardinality guards.
  5. **No production consumer API:** `apps/cli/src/dev/*` is unshipped dev-only code; library consumers in browser apps, SSR, or agent runtimes cannot attach a bounded in-memory flight recorder, run backward causal mark slicing, export Perfetto traces, or write trace-based tests.
  6. **No visual/spatial debugger, critical-path analysis, statistical testing, or hybrid flamegraphs:** `Spans.diff` computes raw mean ratios without statistical significance (Mann-Whitney U / bootstrap CIs / bimodality); CPU profiles are disconnected from Effect spans; there is no interactive SVG geometry scrubber or Perfetto exporter.

### 1.2 Verified Codebase Invariants & Constraints

Every architectural decision below is verified against live repo gates:

1. **`observability.test.ts` (Spec 07 §2.6):** `packages/*/src/**` MUST NOT import `effect/observability/*`, `effect/Config`, or `effect/ConfigProvider`. Allowed: `effect/Effect`, `effect/Tracer`, `effect/Logger`, `effect/Metric`, `effect/Supervisor`, `effect/FiberDiagnostics`, `effect/Context`, `effect/Schema`.
2. **`boundary.test.ts` (`LAY-08`):** `packages/*/src/**` MUST NOT import `node:*`, `bun:*`, `@effect/platform-*`, or touch `process`, `Bun`, `fetch`.
3. **`runs.test.ts`:** `Effect.runSync` / `runSyncExit` banned in `packages/*/src/**` (except `doc/src/Data.ts`).
4. **`layers.test.ts` (`LAY-01..07`, `PAT-19`/`PAT-20`):**
   - `doc: []`, `text: []`, `scene: ["doc", "text"]`, `layout: ["doc", "text", "scene"]`, `render: ["doc", "text", "scene"]`, `morph: ["doc", "text", "scene"]`, `motion: ["doc", "text", "scene", "morph"]`, `drag: ["scene", "morph"]`, `core: ["doc", ..., "drag"]`, `board/agent/cli/testing` at Layer 5.
   - New files under `packages/<group>/src/` must be registered in `PLACES` (`layers.test.ts`), mirrored 1-to-1 in `packages/effect-diagram/src/` and `package.json`, and listed in `etc/files.txt`.
   - Strict lint: `max-lines: 800`, `max-lines-per-function: 200`, `max-depth: 4`, `complexity: 20`, `one-var: "never"`, `no-module-let`, `no-unbounded-module-collection`, `consistent-type-assertions: "never"`, `no-explicit-any`, `no-non-null-assertion`.
5. **`curation-diff.ts`:** Existing curated modules (`specs/curation/01..05.md`) MUST NOT gain unrecorded exports (and `specs/curation/*` MUST NOT be edited). Brand-new modules not listed in curation sheets pass cleanly.
6. **`bench/gates/pure.ts` & `packed.ts`:** All module-level calls in `packages/*/src/**` must be marked `/*#__PURE__*/`; core `.d.ts` must compile under TypeScript 7 with `lib: ["ES2023"]` (zero DOM globals).
7. **Coordination with `v2/perf-abstractions`:** Avoid unnecessary churn in `Scene.Index`/`CompiledSchema`/`GraphView` internals; design `Observe` events (`visual.cache`, `scene.index`, `scene.lint`, `fit.attempt`, `detour.route`) so both current and `v2/perf-abstractions` implementations report into the exact same schema.

---

## 2. Architectural Route Comparisons (6 Decision Axes)

### Axis 1: Public Library API vs. Internal Dev Harness Boundary

| Route                                                                                                                                                                        | Description                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Pros                                                                                                                                                                                                                                                                                                                                        | Cons                                                                                                                                                                                                                                                             | Verdict    |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| **1A: Dev-only (`apps/cli/src/dev`)**                                                                                                                                        | Keep all observability unshipped inside `apps/cli/src/dev`.                                                                                                                                                                                                                                                                                                                                                                                                                               | Zero SemVer surface; zero package bundle impact.                                                                                                                                                                                                                                                                                            | Production browser/SSR consumers get zero flight recorder, provenance, Perfetto export, or trace testing; plain-JS core stays dark.                                                                                                                              | Rejected   |
| **1B: New package `@effect-diagram/observability`**                                                                                                                          | Publish a 17th workspace package at Layer 0.                                                                                                                                                                                                                                                                                                                                                                                                                                              | Dedicated installable package.                                                                                                                                                                                                                                                                                                              | Violates `LAY-01` ("helper package"), requires adding a dependency to 12+ manifests, new tsconfigs, `packed.ts` consumer matrix, and heavy `layers.test.ts` churn.                                                                                               | Rejected   |
| **1C: Split Layer-0 Pure Contract (`@effect-diagram/doc/Observe`, mirrored at `effect-diagram/Observe`) + Out-of-Band Host/Dev Platform (`apps/cli/src/{telemetry,dev/*}`)** | Tiny, zero-platform, `/*#__PURE__*/` public module `Observe` in Layer-0 `@effect-diagram/doc` (schemas, bitmask sink, `Context.Reference`, bounded ring-buffer flight recorder, backward causal slicer, `MATCH_STATS` aggregator, W3C correlated logger, cardinality-guarded exemplar metrics, Perfetto/Speedscope pure serializers); heavy I/O, OTLP/DevTools exporters, CPU/heap profile stitching, statistical analysis, CLI/MCP server, and visual workbench live in `apps/cli/src/`. | Zero new workspace dependencies (`doc` is already Layer 0); passes `curation-diff` untouched (new module); passes `observability.test.ts` & `boundary.test.ts` (zero `effect/observability/*`, zero platform imports); tree-shakes to **0 B** when unused; empowers both production apps (browser/SSR/workers) AND repo maintainers/agents. | `packages/drag` (`MAY.drag = ["scene", "morph"]`) does not directly import `doc`; resolved cleanly because `drag`'s Effect actor emits structured `Tracer` spans/events with canonical `ed.obs.*` attributes that the unified capture layer ingests identically. | **CHOSEN** |

### Axis 2: Instrumentation Mechanism & Zero-Cost Hot-Path Strategy

| Route                                                                                                                                                                                              | Description                                                                                                                                                                                                                                                                                                                                                                                                                                          | Hot-Path Overhead (Off)                                                                                                             | Fiber Safety & Scope                                                                       | Verdict                                                                              |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| **2A: Effect `withSpan`/`log`/`Metric` only**                                                                                                                                                      | Instrument only Effect boundaries.                                                                                                                                                                                                                                                                                                                                                                                                                   | Low (~0.6–2 µs per `Effect.fn` boundary)                                                                                            | Fiber-scoped                                                                               | Insufficient — leaves plain-JS `Kernel`/`Fit`/`Layout`/`Look`/`Visual`/`Scene` blind |
| **2B: Global mutable hook (`let activeSink`)**                                                                                                                                                     | Module-level flag checked in plain loops.                                                                                                                                                                                                                                                                                                                                                                                                            | ~0 ns                                                                                                                               | **Illegal:** violates `PAT-14` (`no-module-let`) and races across concurrent fibers/tests. | Rejected                                                                             |
| **2C: `Context.Reference<Observe.Sink \| undefined>` read ONCE at Effect boundary + explicit `sink?: Observe.Sink` with integer bitmask `(sink.mask & MASK) !== 0` + `Tracer.nativeTracer` guard** | `Observe.Current` (`Context.Reference`, default `undefined`) is read once on entry to `draw`, `Kernel.sliced`, `Visual.prepare`, `Layout.solveAll`, `Frames.stream`, `Board`, `EventLog`, `Player`. Plain engines take optional `sink` (via `DrawEnv` / internal options). Every probe checks `if (sink !== undefined && (sink.mask & MASK) !== 0)`. Scoped `Observe.without` / `Observe.withMask` mirror tinygrad's `Context(TRACK_MATCH_STATS=0)`. | **~0% (<1%)**, 0 heap allocations, monomorphic branch-predicted null check; `SPAN = { captureStackTrace: false }` on all hot spans. | 100% fiber-scoped, concurrent-safe, deterministic under `TestClock`, zero global state.    | **CHOSEN**                                                                           |
| **2D: Dual build / compile-time strip**                                                                                                                                                            | Separate instrumented vs uninstrumented builds.                                                                                                                                                                                                                                                                                                                                                                                                      | 0% in prod                                                                                                                          | Cannot enable flight-recorder or diagnostics in production apps; doubles test matrix.      | Rejected                                                                             |

### Axis 3: Trace Data Model, Snapshot Fidelity & Storage Architecture

| Route                                                                                                                                                                                                                                          | Description                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Memory / Disk Scaling (10⁵–10⁶ spans)                                                                                               | Hang & Failure Survival                                                                  | Verdict      |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | ------------ |
| **3A: Eager full-Scene JSON/pickle per pass (tinygrad style)**                                                                                                                                                                                 | Dump entire `Scene` on every pass/rung.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | OOM / multi-GB blowup on soak runs.                                                                                                 | Lost on hang if buffered in memory.                                                      | Rejected     |
| **3B: End-only flat span JSONL (`v2/devtools`)**                                                                                                                                                                                               | Write 1 JSON line per ended span.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Bounded by `ED_SPAN_LOG_MAX` (512 MiB).                                                                                             | **Blind to hangs** (never reaches `end()`); no geometry/rule/cache provenance.           | Insufficient |
| **3C: 3-Tier Architecture — (1) O(1) Bounded Ring-Buffer Flight Recorder + Tail-Triggered Reproducer Capture, (2) Structural-Delta Compact Geometry Snapshots, (3) Streaming NDJSON TraceBundle + In-Flight Watchdog + On-Read Indexed Store** | In-memory fixed-size circular ring (`Observe.ringBuffer`, O(1) write, explicit `dropped` counter) with tail triggers (`DrawError`, `BudgetExceeded`, `Scene.lint` error, law failure, slice/frame jank, HLC skew, latency > p99) that auto-dump full provenance + hermetic deterministic reproducer. Geometry snapshots store compact node/mark boxes + `(Δx, Δy, Δw, Δh)` structural deltas (20–50× smaller than full Scene JSON). Disk stream (`apps/cli/src/dev/`) writes typed NDJSON records (`span`, `event`, `fiber`, `wide`, `metric`, `breadcrumb`) with optional `ED_WATCHDOG_MS` hang dump. | Constant RAM in flight-recorder mode (`O(capacity)`); bounded disk in streaming mode; fast indexed reads via on-load columnar maps. | Survives infinite-loop hangs via watchdog + start breadcrumbs + `FiberDiagnostics` dump. | **CHOSEN**   |

### Axis 4: Visual Workbench vs. Open Standards vs. CLI/MCP

- **Open Standards (pure serializers in `Observe` + host exporters in `apps/cli`):**
  - **Perfetto / Chrome Trace Event JSON** (`Observe.toPerfettoJson`): complete `X` spans, fiber/process swimlanes, **`s`/`f` causal flow arrows** across async solver/worker/actor/sync handoffs, **`C` counter tracks** (marks, units, slice ms, drag EWMA, pool queue, cache hit rate), and **`i` instant markers** (Fit rungs, cache evictions, HLC skew, rebases, jank).
  - **Speedscope JSON** (`Observe.toSpeedscopeJson` + `dev/flamegraph.ts`): exclusive/inclusive span flamegraphs + hybrid V8/JSC CPU-sample & allocation flamegraphs stitched onto Effect span intervals + differential red/blue flamegraphs.
  - **OTLP JSON (Traces + Correlated Logs + Metrics with `IExemplar`)** + **Prometheus/OpenMetrics text with `# {trace_id="...",span_id="..."}` exemplars** + **Effect DevTools WS**.
- **Bespoke Visual Workbench (`effect-diagram dev viz` + single-file HTML export):**
  - Unlocks capabilities Perfetto/Jaeger/Speedscope fundamentally lack:
    1. **Interactive 2D SVG Pass-by-Pass Scrubber** (Fit rungs → layout passes → detour obstacle avoidance → Look paint → Scene.lint) with **Displacement Vector Field `(Δx, Δy)`**, **Detour/Obstacle Ray Overlays**, **Spatial/R-tree Bounds**, and **Problem Pins**.
    2. **Click-any-Mark Backward Causal Slicer** (`Mark → Part/JsonPointer → Look rule cascade (matched + overridden) → Fit rung & restatement Patch → Layout pass / constraint residual / detour tries → Model/Seed`).
    3. **`MATCH_STATS` & Cache Leaderboards** (Look selector hit/miss/cost, Visual Stage-1 cache hit/miss/eviction/clone, Fit `drawnAs` reuse, Layout convergence curves, Detour retries, Solver/Assets cache).
    4. **Critical-Path Waterfall, Fiber Swimlanes & Differential A/B View** (statistical Mann-Whitney U + bootstrap CIs + visual geometry diff).
- **Single Canonical Schema-Driven Query Layer (`apps/cli/src/dev/questions.ts`):**
  - Every query (`logs`, `laws`, `count`, `list`, `get`, `diff`, `slice`, `match-stats`, `critical-path`, `fibers`, `wide-events`, `anomalies`, `perfetto`, `repro`, `flamegraph`) is defined ONCE with Effect `Schema` input/output codecs, driving:
    - CLI (`effect-diagram dev <query> [--json]`)
    - MCP server (`effect-diagram dev mcp`: `ed_obs_<query>` + backwards-compatible `ed_spans_<query>`)
    - Workbench HTTP API (`/api/query/<query>`)

### Axis 5: Logging, Wide Events, Metrics & Signal Cohesion

- **W3C Trace Context Correlation (`Observe.correlatedLogger`):** reads active `Tracer.ParentSpan` and `fiber.id` from `Logger.Options.fiber` and attaches `trace_id`, `span_id`, `fiber_id`, `subsystem` onto every structured log line (both JSON stderr and ring buffer).
- **Canonical Wide Events (`Observe.WideEvent`):** 1 rich structured summary per high-level unit of work (`draw`, `board.commit`, `drag.session`, `eventlog.sync`, `frames.batch`, `law.model`), carrying high-cardinality fields without log-line explosion.
- **HDR-bucketed Histograms with OpenTelemetry Exemplars (`Observe.ExemplarMetric`):** retains exact trace/span exemplars per histogram bucket (preferring tail outliers) and exports them in both OTLP JSON (`exemplars: [IExemplar]`) and OpenMetrics text format.
- **Cardinality Guard (`Observe.CardinalityGuard`):** enforces bounded distinct label combinations per metric (default cap 256), collapsing overflow to `__other__` and tracking overflow count.

### Axis 6: Verification & Zero-Overhead Proof Strategy

1. **Deterministic unit & integration tests (`TestClock` + `@effect/vitest`, PAT-09):**
   - `Observe` Schema round-trips, ring-buffer overwrite/drop invariants, tail-trigger reproducer capture, scoped `withMask`/`without` isolation, backward causal slicing accuracy, `MATCH_STATS` counting, W3C trace-log correlation, exemplar bucket retention, cardinality-cap overflow.
   - Perfetto JSON & Speedscope JSON schema/structure validation (valid flow ID pairing, monotonic timestamps, counter tracks).
   - Statistical engine accuracy (Mann-Whitney U exact p-values, Cliff's delta, bootstrap CIs, bimodal detection).
   - Hybrid flamegraph stitching, critical-path decomposition, fiber forensics (`Supervisor` + `FiberDiagnostics` wait-graph classification & unjoined defect capture).
   - CLI, MCP (`ed_obs_*` & `ed_spans_*`), and Workbench HTTP API parity tests.
   - Trace-based law assertions (`Observe.assertTrace` proving zero-layout repaint, Fit shot reuse, cache hits, no leaked fibers).
2. **Zero-cost-when-off empirical microbenchmarks (`bench/micro/observe.bench.ts`):**
   - Measure wall-time and allocation delta across real diagram types (`flowchart`, `architecture`, `c4`, `sequence`, `packet`):
     - Baseline (`Observe` off, native tracer)
     - Flight-recorder / blackbox mode (`Mask.Flight`)
     - Full provenance + geometry + `MATCH_STATS` mode (`Mask.All`)
   - Target: `<1%` (within noise) wall-time delta and `0` extra allocations when off.
3. **Real-workload dogfooding:**
   - Traced soak slice (`packet`, `architecture`, `c4`, `flowchart`), `Fit` ladder thrashing, `Look` selector attribution, `Visual` cache hit/miss, `Drag` session + rebase + reflow, `Motion.Player` pacing + interrupt carry, `Board` + `EventLog` HLC skew/conflict/sync replay, and `Frames` render metrics.
4. **Full repository gates:** `bun run fmt`, `READY_WORKERS=4 bun run ready`, `bun run pure`, `bun run build`, `bun run docs:build`.

---

## 3. Public API Summary (`@effect-diagram/doc/Observe` / `effect-diagram/Observe`)

```ts
// Category bitmask — zero-cost integer check on hot paths
export const Mask: {
  readonly None: 0
  readonly Lifecycle: 1 << 0   // draw/fit/layout/paint/drag/board/motion/eventlog stage boundaries
  readonly MatchStats: 1 << 1  // Look rule hits/misses, Visual cache, Fit reuse, Solver/Assets cache, Detour tries
  readonly Provenance: 1 << 2  // Mark/part causal attribution (Look cascade, Fit restatement, Layout rules)
  readonly Geometry: 1 << 3    // Pass-by-pass compact box/route snapshots & (dx, dy) deltas
  readonly Concurrency: 1 << 4 // Kernel.sliced quanta/yields, Fiber lifecycle/waits, Pool leases
  readonly Interactive: 1 << 5 // Drag samples/hysteresis/EWMA, Motion frame budget/springs, Board CAS/HLC
  readonly Wide: 1 << 6        // Canonical wide events
  readonly Flight: number      // Lifecycle | Wide | Concurrency (low-overhead always-on blackbox)
  readonly All: number         // Every category enabled
}

export interface Sink {
  readonly mask: number
  readonly emit: (event: Event) => void
}

export class Current extends Context.Reference<Sink | undefined>("effect-diagram/Observe/Current", {
  defaultValue: () => undefined
}) {}

// Scoped control (tinygrad Context(TRACK_MATCH_STATS=0) equivalent)
export const withSink: ...
export const withMask: ...
export const without: ...
export const layer: ...

// Bounded O(1) Flight Recorder (pure — runs in browsers, SSR, workers, Bun, Node)
export const ringBuffer: (options?: RingOptions) => FlightRecorder

// Pure forensic analyzers & standard format serializers
export const sliceMark: (events: ReadonlyArray<Event>, markOrPart: string) => CausalSlice
export const matchStats: (events: ReadonlyArray<Event>) => MatchStatsReport
export const geometryDiff: (before: GeometrySnapshot, after: GeometrySnapshot) => GeometryDiff
export const toPerfettoJson: (bundle: TraceBundle) => PerfettoTrace
export const toSpeedscopeJson: (bundle: TraceBundle) => SpeedscopeFile

// Signal cohesion: W3C trace-correlated logger + cardinality-guarded exemplar metrics + trace assertions
export const correlatedLogger: ...
export const makeExemplarRegistry: ...
export const assertTrace: ...
```
