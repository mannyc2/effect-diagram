# Spec 01: Effect v4 Conventions, Transparent Layering, Service Contracts & Workspace Layout

- **Phase:** 0 (Foundations)
- **Governs:** Cross-cutting conventions across all `@effect-diagram/*` packages, `effect-diagram` umbrella, `apps/cli`, `docs/patterns.md`, and `docs/layout.md`
- **Status:** Ready (updated with all P0/P1/P2 audit findings from [99-competitor-api-audit.md](99-competitor-api-audit.md))

## 1. Motivation & Baseline Defects

On `refactor/layers` (`6b8b1792`), Effect adoption is enforced primarily at the data-helper lint level (`effect/Array`, `effect/String`, `effect/Number`), producing 153 `pattern-exception` comments and 174 `oxlint-disable` directives while leaving nine structural defects across public APIs:

1. **Secret internal identity channels breaking `PAT-19`:** `packages/core/src/Mermaid.ts:60` keeps a module-level `WeakMap` of codec internals (`:330`, `:345`, `:404` — wrapping a codec breaks it); `packages/layout/src/internal/layout/groups.ts:36-62` keeps `const held: Array<Engine> = []` + behavioral `WeakSet`s (`trusted`, `whole`, `flowEngine`, `detourEngine`); `packages/board/src/internal/board/board.ts:64-66,113` uses hidden `WeakMap`s (`viewed`, `moves`); `packages/drag/src/internal/drag/engine.ts:80-83` exposes white-box `Started.memory` for feel tests.
2. **Process-global mutable counters & fiber-unsafe memos:** `packages/agent/src/internal/agent/refs.ts:20` (`storeSeq`) makes store IDs non-deterministic across runs; `packages/types/src/types/flowchart/drawing.ts:82` (`let last`) thrashes under interleaved concurrent flowchart draws.
3. **Tightly coupled provider implementations:** No swappable `Video.Encoder`, `Scene.Solver`, or `Drag.VarySolver` service contract; `Png.write` hardcodes regex rewrites; `Look` is excluded from Context; no `RequestResolver.withCache` asset deduplication.
4. **No `Duration.Input` anywhere:** Raw ms `number`s everywhere in `Motion`, `Look`, `Kernel`, `Board`.
5. **Incomplete `TypeId` & `Pipeable` discipline:** Only `Drag.Spec` implements `Pipeable`; `dual` predicates rely on fragile duck-typing (`hasProperty(u, "at")`, `isObject(args[0])`, `instanceof Nodes.SpecImpl`), and `{ ...scene }` spreads (22 sites) would silently strip prototype-attached brands.
6. **Inconsistent `Option` vs. `undefined` return types:** `Scene.hit`, `Scene.find`, `Look.colorOf` return `undefined`, while `Part.fromKey` and `Problem.suggest` return `Option`.
7. **Manual double-currying & defect swallowing:** `Diagram.draw(Flowchart)(model, opts)` instead of `dual`; missing `Effect.fn` spans; blanket `Effect.catchDefect` in `packages/core/src/internal/run/draw.ts:64-66`.
8. **Naming collisions across public modules:** 5 meanings of `frame`, 2 meanings of `Track`, `Diagram.Context` shadowing `effect/Context`.
9. **Workspace hygiene bugs:** Deployable Bun CLI lives in `packages/effect-diagram-cli` instead of `apps/cli`; `layers.test.ts` crashes with `ENOTDIR` on macOS `.DS_Store`; lockfile contains duplicate `effect@4.2.0` + `effect@4.2.1` triggering 111 `effecttsgo(duplicate-package)` lint errors.

## 2. Normative Requirements

### 2.0 Strict Transparent Layering (`PAT-19`) & Declaration-vs-Implementation Separation (`PAT-20`)

#### `PAT-19`: Strict Public-Layer Composition (Zero Secret Internal APIs)

1. Every package layer (Layers 0 → 5 in [README.md](README.md)) MUST expose a complete, standalone, generalizable public API, strictly acyclic (`scene` owns `Camera`, `layout` the `Solver` interface; `@effect-diagram/morph` is Layer 2; `Motion` and `Drag` are symmetric Layer 3 peers with zero sideways import; `DragTarget.make` lives strictly in `@effect-diagram/core`).
2. Every higher layer MUST build **strictly** on the public APIs of lower layers:
   - `Diagram` compiles strictly through the public `Visual` API (Spec 02, 05).
   - `Motion` and `Drag` build strictly on public Layer 2 `@effect-diagram/morph` (`Morph`, `Spring`, `Curve`, `TransitionOptions`) (Spec 03, 04).
   - `Board` and `Stage` build strictly on public `Drag`, `Motion`, `Camera`, and `Visual`/`Diagram` (Spec 04).
   - `BoardView` builds strictly on public `Board.ViewAdapter` + `effect/ui` — zero private `WeakMap` backdoors (Spec 04).
   - `DragTesting.feel` evaluates **black-box** over `Drag.Preview` streams — zero `Started.memory` white-box hooks (Spec 04).
3. **Distinguishing benign memo caches from forbidden identity channels (`PAT-14` refinement):**
   - **Allowed:** Pure memoization caches with zero observable semantic difference (e.g., `scene/Color.ts:26` CSS table, `flowchart/mermaid.ts:59` aliases, `flatOf` cache).
   - **FORBIDDEN:** Any module-level `WeakMap`/`WeakSet`, array (`held`), or private symbol (`EngineMetaSymbol`) that changes behavior by object identity! Specifically delete:
     - `packages/core/src/Mermaid.ts:60` `internals` `WeakMap` → carry codec internals as a public, branded field on the codec value.
     - `packages/layout/src/internal/layout/groups.ts:36-62` `held`, `trusted`, `whole`, `flowEngine`, `detourEngine` → public `engine.meta: Layout.EngineMeta` + `Solver.capabilities`.
     - `packages/board/src/internal/board/board.ts:64-66,113` `viewed` and `moves` `WeakMap`s → public `board.viewAdapter`.
     - `packages/agent/src/internal/agent/refs.ts:20` module-global `storeSeq` → per-store counter inside the store's state.
     - `packages/types/src/types/flowchart/drawing.ts:82` `let last` → fiber-safe or explicitly non-yielding invariant documented & verified.
4. Enforced by `layers.test.ts` (zero cross-package `*/internal/**` imports, zero package cycles) AND by the executable **Wrapping Law** and **Provider Substitution Law** (§3).

#### `PAT-20`: Separating Declaration from Implementation (Zero Vendor Lock-in)

Every swappable capability MUST define its minimal service contract once, cleanly separated from live `Layer`s (~10 LOC provider churn). Follow Effect 4.2.1's exact semantics for `Context.Service` vs `Context.Reference` (noting `Context.Reference` caches its default process-globally on the Reference object, `Context.js:674-687`):

- **`Context.Service`** for capabilities where silent fallback would undermine correctness (such as `Text.TextMetrics`!) OR that require platform IO, heavy optional peers, or stateful runtime backends.
- **`Context.Reference`** strictly for **pure, lightweight, process-safe design defaults** and additive `PAT-14` registries (`Look.Current`, `Drag.Feel`, `Motion.FrameClock`, `Layout.Engines`, `Diagram.Types`, `Motion.Presets`, `Kernel.Budget`).
- **Hot-reloadable values are state, NOT pinned Context:** Any capability that changes live at runtime inside a long-lived `Board` or `Player` (such as `Motion.Preferences.reducedMotion` fed by `MediaQueries.listen`, or live theme switching) MUST be exposed as a `SubscriptionRef` inside a service, never pinned via `Context.pick`.

| Capability                                                              | Kind                                                                                  | Contract Package                               | Default / Built-in Layers                                                                          | Swappable Alternatives (~10 LOC Layer)                                                                                                                                               |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------- | ---------------------------------------------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `Text.TextMetrics`                                                      | **`Context.Service`** _(kept explicit — zero silent wrong-font legibility failures!)_ | `@effect-diagram/text/Text`                    | — (provided in 1 line via `Text.layerBuiltin`, `Layers.headless`, `Layers.browser`, `Layers.test`) | `Text.layerTables`, `Text.layerCanvas`, OpenType / HarfBuzz, `TestTextMetrics`                                                                                                       |
| `Text.Fonts`                                                            | `Context.Service`                                                                     | `@effect-diagram/text/Text`                    | — (keeps 11.6 KB+ font bytes & IO out of minimal bundles)                                          | `Text.layerFontsBuiltin`, `FontFiles.layer(...)`, remote CDN fonts                                                                                                                   |
| `Solver.Solver`                                                         | `Context.Service` (optional override; declares `capabilities: Capabilities`)          | `@effect-diagram/layout/Solver`                | Dispatches to `Layout.Engines`                                                                     | `Layout.layerBuiltins`, `Layout.layerElkWorker`, `Layout.route(...)` (input routing), `Layout.layerElkOrBuiltin` (`Layer.catchCause`), `Layout.planElkThenBuiltin` (`ExecutionPlan`) |
| `Drag.VarySolver`                                                       | `Context.Service`                                                                     | `@effect-diagram/drag/Drag`                    | `Drag.layerLevenbergMarquardt` (dual 2×2 LM)                                                       | `Drag.layerCobyla`, custom constrained optimizer                                                                                                                                     |
| `Look.Current`                                                          | `Context.Reference`                                                                   | `@effect-diagram/scene/Look`                   | `Look.standard` (lightweight constant)                                                             | `Look.layer(...)`, `Look.withOverride(...)` (`Effect.updateService` / `Layer.provide`)                                                                                               |
| `Drag.Feel`                                                             | `Context.Reference`                                                                   | `@effect-diagram/drag/Drag`                    | `{ admitPx: 64, stickinessPx: 8, farPx: 48, jitterPx: 2, admitMs: 120 }` (**screen px**)           | `Drag.layerFeel(...)`                                                                                                                                                                |
| `Motion.FrameClock`                                                     | `Context.Reference`                                                                   | `@effect-diagram/motion/FrameClock`            | Clock-paced 60 fps (`Clock.Clock` → works with `TestClock`)                                        | `FrameClock.layerUi` (`AnimationFrames.listen`), `FrameClock.layerRaf`, `FrameClock.layerFixed(fps)`                                                                                 |
| `Motion.Preferences`                                                    | `Context.Service` (optional)                                                          | `@effect-diagram/motion/Motion`                | `reducedMotion = false`                                                                            | `Preferences.layerStatic(bool)`, `Preferences.layerUi` (fed by `HtmlSubscription.MediaQueries.listen`)                                                                               |
| `Assets.Assets`                                                         | `Context.Service` (optional via `serviceOption`)                                      | `@effect-diagram/render/Assets`                | — (missing images emit `missing-image` placeholder)                                                | `Assets.layerMemory`, `Assets.layerFiles`, hardened `Assets.layerHttp`, S3/R2 + `RequestResolver.withCache`                                                                          |
| `Png.Rasterizer`                                                        | `Context.Service`                                                                     | `@effect-diagram/render/Png`                   | — (`serviceOption` on `Png.write`, required on `Frames.stream`)                                    | `Png.layerNative`, `Png.layerWasmPool`, `Png.layerWasm`, `Png.layerAuto` (`Layer.catchCause`), Sharp, Playwright                                                                     |
| `Video.Encoder`                                                         | `Context.Service`                                                                     | `@effect-diagram/render/Video`                 | — (platform-neutral streaming contract)                                                            | `Video.layerFfmpeg*` (`@effect-diagram/render/Video`, via `ChildProcessSpawner`), WebCodecs, GIF, Cloud transcoder                                                                   |
| `Board.Persistence`                                                     | `Context.Service` (optional)                                                          | `@effect-diagram/board/Board`                  | In-memory only                                                                                     | `BoardEventLog.layer` (HLC `effect/eventlog`), LocalStorage, `@effect/sql`                                                                                                           |
| `A11y.Announcer`                                                        | `Context.Service` (optional)                                                          | `@effect-diagram/board/A11y`                   | No-op                                                                                              | Debounced live region (`effect/ui`), test recorder                                                                                                                                   |
| `Layout.Engines` / `Diagram.Types` / `Motion.Presets` / `Kernel.Budget` | `Context.Reference`                                                                   | Respective packages                            | Empty / default limits (`PAT-14`)                                                                  | Additive `register` / `Budget` layers                                                                                                                                                |
| `Agent.Refs` / `Cli.ConfigImport`                                       | `Context.Service`                                                                     | `@effect-diagram/agent`, `@effect-diagram/cli` | —                                                                                                  | `Agent.refs()` (per-store counter), host config loader                                                                                                                               |
| `Tracer` / `Metric`                                                     | Effect built-ins                                                                      | All `packages/*` (`Effect.fn` + `Metric`)      | No-op until observed                                                                               | `Otlp.layerJson`, DevTools, Console (`apps/*` only)                                                                                                                                  |

#### Provider Selection Primitives (Honest Effect 4.2.1 Mapping)

Do NOT misuse `ExecutionPlan` for input-based routing or build-time selection:

1. **Input-based routing** (e.g., graph size/capabilities → solver): explicit router service (`Layout.route(routes, otherwise)`).
2. **Build-time acquisition fallback** (e.g., native resvg → WASM pool → JS): `Layer.catchCause` (`Png.layerAuto`, `Layout.layerElkOrBuiltin`) — chosen once when the layer builds.
3. **Config-driven layer choice** (a host's, as `apps/cli` reads its config): `Layer.unwrap`. The `effect-diagram/Layers`
   presets read no config: each is a constant layer.
4. **Call-time retry & fallback on transient error**: `ExecutionPlan.make({ provide, attempts }, ...)` applied explicitly via `Effect.withExecutionPlan(plan)` (with expensive layers memoised outside the plan) and `Stream.withExecutionPlan(plan, { preventFallbackOnPartialStream: true })` for streams.

#### Canonical Naming Table (Zero Collisions Across All 5 Primitives)

| Old / Ambiguous Term                                  | Canonical v2 Name                                 | Rationale                                                                                                                          |
| ----------------------------------------------------- | ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `Graphic` (proposed) + 5 disconnected layout builders | **`Visual`**                                      | One composable 2D primitive tree unifying containers, relations, anchors, bulk marks, graphs, charts, and live `connect`/`callout` |
| `Motion/Track` (proposed)                             | **`Signal<A>`**                                   | Eliminates collision with `@effect-diagram/layout/Track`                                                                           |
| `Scene.Frame` / `Frame` (aspect/safe-area box)        | **`Viewport`** (`@effect-diagram/scene/Viewport`) | Reserves `Frame` exclusively for one rendered animation/video frame (`Frames.Frame`)                                               |
| `Drag.Frame`                                          | **`Drag.Preview`**                                | Distinguishes live interactive drag previews from rendered animation/video frames                                                  |
| `Scene.frame(scene)` (bounding box helper)            | **`Scene.boundsOf(scene)`**                       | Eliminates the 5th meaning of "frame"                                                                                              |
| `Diagram.Context`                                     | **`DrawEnv`**                                     | Stops shadowing `effect/Context`                                                                                                   |

### 2.1 `TypeId`, `Pipeable`, `Inspectable`, `Equal`/`Hash`, and `Newtype` Discipline

1. **Own-field `TypeId` on plain IR data (survives spreads!):**
   - Plain serializable IR values (`Scene`, `Look`, `Viewport`, `Camera`) MUST carry an **own** string-keyed field:
     ```ts
     export const TypeId = "~effect-diagram/scene/Scene" as const
     export type TypeId = typeof TypeId
     // Inside Scene: readonly [TypeId]: TypeId
     ```
     so `{ ...scene }` spreads preserve the brand (unlike prototype properties, which spreads strip silently). Plain IR values stay method-free (all operations are `dual` functions; `Schema.encode` omits the brand via `SchemaTransformation`), and oxlint forbids spreading branded IR values outside their owning module (prefer `Scene.modify(self, f)`).
   - Builder/controller/runtime values (`Visual`, `Curve`, `Signal`, `Clip`, `Timeline`, `Transition`, `Drag.Spec`, `Diagram`, `Story`, `Stage`, `Board`) carry string-literal `TypeId`, `Pipeable.Pipeable`, and `Inspectable.Inspectable`.
2. Each module MUST export a total type guard `is<Name>(u: unknown): u is <Name>` checking `Predicate.hasProperty(u, TypeId) && u[TypeId] === TypeId`. `instanceof` MUST NOT be used.
3. Structural value types (`Point`, `Box`, `Pose`, `Viewport`, `Camera`, `CurveSpec`) MUST implement `Equal.symbol` and `Hash.symbol` so `Equal.equals`, Stage-1 cache hit checks, and `HashMap`/`HashSet` compare values structurally.
4. **Compile-time unit brands (`effect/Newtype`):** Define zero-runtime-cost nominal brands for `ScreenPx`, `WorldPx`, `Ms`, and `Tick` (plus `MarkId` / `GroupId`) to eliminate world-vs-screen zoom bugs and time-unit mix-ups at compile time.
5. Every `dual` predicate on a domain subject MUST check `is<Name>(args[0])`. Bare `Predicate.isObject(args[0])` or `Predicate.hasProperty(u, "at")` MUST NOT be used.

### 2.2 `Duration.Input` Validation & Number-ms Kernel Twins

1. **`Duration.Input` natively supports negative durations** (`Duration.fromInputUnsafe(-150)` and `Duration.fromInputUnsafe("-150 millis")` both yield `-150 ms` in Effect 4.2.1!). Drop redundant `SignedDurationInput` and use standard `Duration.Input` everywhere, paired with explicit constructor/Schema validation:
   - Clip durations: finite and `>= 0`.
   - Timeline offsets: finite (may be negative).
   - `Infinity`: valid ONLY for `Motion.loop`.
   - The unsafe twin checks the same: `Units.millisUnsafe(input, kind)` throws `InvalidDuration` for a number its kind
     refuses as for a string (M6: a plain number passed unchecked before).
2. **Boundary parse + `PAT-04` kernel twins:** Parse `Duration.Input` **once** at public constructor/boundary entrypoints and carry plain `number` milliseconds internally. Every per-frame/per-element public API exposes a plain `number` kernel twin (e.g., `Signal.sample(ms: number)` / `Signal.atFrame(frame, fps)` beneath `Signal.at(Duration.Input)`, `Spring.step(channel, dtMs)`, `Morph.blendInto(out, scenes, weights)`).

### 2.3 Coherent `Option` Return Contract

1. Every public fallible lookup, search, parse-or-absent, or optional-result function MUST return `Option.Option<A>` instead of `A | undefined`:
   - `Scene.hit`, `Scene.find`, `Scene.trace`, `Scene.safeImageHref`, `Scene.unproject`
   - `Look.colorOf`, `Look.widthOf`
   - `Drag.Session.drop`, `Drag.Session.towards`, `Drag.Preview.choice`
   - `Patch.rebase`
   - `Board.Event` `"Hovered"` `part`, `A11yState.activeDescendant`, `A11yState.liveAnnouncement`
2. Optional record properties in config/input objects (`options?: { readonly width?: number | undefined }`) continue using `T | undefined`.

### 2.4 Uniform `dual`, `Effect.fn` & Error vs. Defect Discipline

1. Public functions operating on a subject MUST use `dual` (zero manual double-currying `fn(a)(b, c)`).
2. An operation with work of its own MUST run in a span named `effect-diagram/<Module>/<fn>`: `Effect.fn` for a generator, `Effect.withSpan` around another call ([`docs/patterns.md`](../docs/patterns.md), PAT-05).
3. Separate typed errors (`Schema.TaggedError` in channel `E`, usable with `Effect.catchTag`) from defects (zero blanket `Effect.catchDefect` in `Diagram.draw`; use explicit `Diagram.drawTotal`/`drawUnknown` for resilient untrusted-input drawing).

### 2.5 Context, Layers, STM Discipline & Standard Library Alignments

1. **`Look.Current` & Composable `Look.withOverride`:**
   - Because `Layer.merge(a, b)` evaluates siblings against the same outer context (dropping one override!), `Look.withOverride(override)` MUST be provided as an Effect-level combinator via `Effect.updateService(Look.Current, (outer) => merge(outer, override))` (or chained via `Layer.provide`), verified by `withOverride(f) ∘ withOverride(g) ≡ withOverride(f ∘ g)`.
   - Explicit `options.look` takes precedence over `Look.Current`.
2. **STM 4-Rule Decision Discipline:**
   Use `Effect.tx` + `Effect.txRetry` ONLY when ALL FOUR conditions hold:
   1. Two or more refs must change atomically,
   2. The transaction body is short, synchronous, and does not yield,
   3. Writes occur at human rates (well under 1 kHz) and readers tolerate re-runs,
   4. Stored values are immutable (so `Object.is` version checks and rollbacks are sound).
      Otherwise, use a **single-owner actor fiber** with bounded/sliding mailboxes (`Queue.sliding(1)` + `Queue.bounded(64)`).
   - **Passes STM:** `Board` document commit (`TxRef<BoardDoc>` version CAS + bounded `TxPubSub` events), and tiny `TxRef<Status>` for `awaitSettled` (guarded so writes happen ONLY on actual status transitions).
   - **Uses Single-Owner Actor:** 120 Hz `Drag` kernel (Spec 04 §2.4.3).
3. **`effect-diagram.config.ts` Slot Expansion (`PAT-02`):**
   ```ts
   export const slots = ["fonts", "assets", "look", "presets", "rasterizer", "encoder", "engines", "types"] as const
   ```
4. **Curated Composite Host Layers (`effect-diagram/Layers`, `@effect-diagram/board/Layers`):** four constant layers,
   each a `Layer.mergeAll` of the services a program asks for by name (curation/04 "One-Line Layer Presets", contract
   C3; built 2026-12-14). `Look.Current` and `FrameClock` are references with defaults (`Look.standard`, 60 fps paced
   on Effect's `Clock`), so no preset provides them.
   - `Layers.headless`: `Text.layerBuiltin` + `Text.layerFontsBuiltin` + `Layout.layerBuiltins` +
     `Preferences.layerStatic(false)`. Pure: no platform.
   - `Layers.render`: `headless` + `Png.layerAuto` (its own `Layer.catchCause` chain). The rasterizer reads its WASM
     and faces through `FileSystem` and `Path`, and the library reads no platform, so `render` requires them in its
     type and the host provides them (`BunServices.layer`).
   - `Layers.browser`: `headless` plus the page's services, built in M2 with the views in `@effect-diagram/board/ui`
     (platform code):
     - a `FrameClock` on animation frames;
     - `Preferences` that follow the reduced-motion query;
     - `A11y.layerUi`, an `Announcer` that speaks through live regions.
   - `Layers.test`: `headless`: the built-in measure is alike on every machine, and `FrameClock`'s default is driven by
     `TestClock`.
   - Every preset provides `Drag.VarySolver` (`Drag.layerLevenbergMarquardt`).
5. **Standard Library Alignments:**
   - `@effect-diagram/doc/Patch`: `Patch.differ(diagram): Differ.Differ<M, Patch.Patch>` + separate `Patch.rebase(self, over): Option.Option<Patch.Patch>`.
   - `@effect-diagram/doc/Order`: fractional `OrderKey` (`keyBetween`) for conflict-free list ordering.
   - `@effect-diagram/doc/Data`: replace hand-rolled CSV parser (`rowsOf`) with `effect/encoding/Csv`.
   - `@effect-diagram/render/Assets`: `Request`/`RequestResolver` + `RequestResolver.withCache`/`asCache`.
   - `apps/cli`: `effect/Config` + `ConfigProvider` for host knobs (zero ambient env reads in `packages/*`). The knobs
     are `ED_OTLP_URL`, `ED_WORKERS`, `ED_FFMPEG` (Spec 07 §2.6), `ED_DEVTOOLS_URL` and `ED_LOG_LEVEL` (M6: the host
     read `EFFECT_DIAGRAM_*` names before, which Spec 07 never named).
   - `@effect-diagram/testing`: `effect/testing/TestSchema`, `effect/FiberDiagnostics` (Supervisor in law runs only), deterministic seeded `Random`.

### 2.6 Deployables in `apps/` (`apps/cli`) & Workspace Hygiene

1. Move `packages/effect-diagram-cli` → `apps/cli` (`"name": "effect-diagram-cli"`, `"directory": "apps/cli"`). Zero platform code (`@effect/platform-*`, `node:*`, `bun:*`, `process`, `fetch`, `Bun`) anywhere in `packages/*`.
2. Update `bench/lib/workspace.ts`, `vitest.config.ts`, `bench/ready.ts`, `.oxlintrc.json`, `layers.test.ts`, `docs/layout.md`, `.github/workflows/publish.yml`.
3. **Pre-existing baseline fixes in Phase 0:**
   - Replace `fs.readDirectory` + `fs.exists` with `fs.readDirectoryEntries` filtered to `entry.type === "Directory"` (`.DS_Store`-safe).
   - Deduplicate `effect@4.2.0`/`4.2.1` in `bun.lock` (`bun install`) to clear all 111 `duplicate-package` diagnostics.

### 2.7 Pragmatic `PAT-04` Kernel Rule

1. Keep Effect's data-module lint strict across all public modules, services, layers, orchestration, `agent`, `cli`, `board`, `ui`, `apps/*`, and `test/`.
2. Documented kernel twins (`Signal.sample`, `Spring.step`, `Morph.blendInto`, `Scene.trace`, single-owner Drag `Memory`, layout engine inner loops) carry a single top-of-file benchmarked kernel declaration verified by `layers.test.ts`.

## 3. Executable Laws (`EffectLaws`, `ContextLaws`, `LayerTransparencyLaws`)

1. **`typeIdGuardLaw`:** Own-field `TypeId` survives internal transforms and rejects plain duck-typed objects (`{ marks: [] }`, `{ at: () => {} }`, `{ _tag: "Fixed" }`).
2. **`pipeableAndDualParityLaw`:** `x.pipe(f) ≡ pipe(x, f)`; `fn(subject, a, b) ≡ subject.pipe(fn(a, b))`.
3. **`durationValidationLaw`:** `480`, `"480 millis"`, `"0.48 seconds"`, and `Duration.millis(480)` agree; negative clip durations and `NaN` fail validation; negative offsets work natively via `Duration.Input`.
4. **`lookOverrideCompositionLaw`:** `withOverride(f)` followed by `withOverride(g)` equals `withOverride(f ∘ g)`; explicit `options.look` wins over `Look.Current`.
5. **`layoutZeroGlobalStateLaw`:** Importing `@effect-diagram/layout/Layout` performs zero global registration; unknown engines fail unless explicitly registered or passed.
6. **`wrappingLaw` (`PAT-19`):** For every public value `v` (Mermaid codecs, layout engines, view adapters, branded IR data) and its forwarding proxy `p(v)` (or copy), every public function satisfies `f(v) ≡ f(p(v))` — mechanically proving zero secret `WeakMap`/`WeakSet`/private-symbol channels!
7. **`providerSubstitutionLaw` (`PAT-20`):** Every service's law suite runs once per provider (`DragFeelLaws` × `{LM, COBYLA}`, `VisualLaws` × each `Solver` restricted to `capabilities.honours`, `RenderLaws` × `{WASM, JS}`), proving every ~10 LOC swap preserves all invariants.
8. **`appsCliBoundaryLaw`:** Zero platform imports in `packages/*/src/**`, zero cross-package `internal/**` imports, zero package cycles, and `apps/cli` builds/tests/packs cleanly.

## 4. Acceptance Criteria

- [x] `bun.lock` deduplicated (`effect@4.2.1`); `.DS_Store`-safe `readDirectoryEntries`; `packages/effect-diagram-cli` moved to `apps/cli`. Proof: B1 in §5.
- [x] Hidden identity channels deleted (`Mermaid.ts:60`, `groups.ts:36-62`, `board.ts:64-66,113`, `agent/refs.ts:20`); `EngineMeta` made public; `Text.TextMetrics` retained as `Context.Service`. Proof: B2 in §5.
- [x] Own-field `TypeId`, `Pipeable`, `Inspectable`, `Equal`/`Hash`, `Newtype` (`ScreenPx`/`WorldPx`/`Ms`/`Tick`), `Option`, `Duration.Input` validation, `Look.Current`/`withOverride`, `Patch.differ`, `Order.keyBetween`, `encoding/Csv` implemented. Proof: B3 in §5.
- [x] All 8 `EffectLaws`, `ContextLaws`, & `LayerTransparencyLaws` pass; `docs/patterns.md` (`PAT-01`–`PAT-20`) & `docs/layout.md` updated; `bun run ready` passes green. Proof: B4 in §5.

### Landed (2026-12-13, branch `v2/phases`, on released `364b1a43`, not `6b8b1792`)

Phase 0 landed as four merges (`p5-jit` aside): `v2/p0-workspace`, `v2/p0-channels`, `v2/p0-conventions`, with
`bun run ready` green on the merged tree. Where it differs from the text above:

- The `effect@4.2.0` duplicate was already gone on the released code; nothing to dedupe.
- `Scene.point` / `box` / `size` return plain records. Effect 4.2.1's `Equal.equals` already compares plain objects field
  by field, and a value with its own `Equal` never equals a plain one, so prototype values would break comparisons with
  the plain points and boxes every package already makes.
- `EngineMeta` is public; `Solver.capabilities` on engines waits for `scene/Solver` (Phase 1; `layout/Solver` since 4.0).
- `Board.ViewAdapter` is today's view-read shape; the generic Phase 4 shape replaces it there.
- `Duration.Input` is validated at `Motion.curve`, `Motion.reduced`'s `fade` and `Mix`; the rest of motion's raw ms
  inputs move with Phase 2's `Signal`/`Clip`.
- No `Effect.fn` names were missing: the `effect-fn-opportunity` lint (PAT-05) flags no export.
- `providerSubstitutionLaw` runs over the three `TextMetrics` providers; rasterizer, solver and vary-solver substitution
  arrive with their phases.
- Found and left for Phase 2: `motion/src/internal/motion/move.ts` keeps a module-level `WeakSet` (`unsized`) that a
  copied `Length` falls out of, a PAT-19 identity channel.
- CSV reading through `effect/encoding/Csv` is stricter: a space around a quoted cell or a quote inside an unquoted cell
  is now a syntax error.
- A `Diagram.draw` whose drawing throws now dies; `Diagram.drawTotal` keeps the old "omitted" result for hosts.

### M6 (2026-12-16, branch `v2/m6-phase01`)

- Host knobs take Spec 07's names (§2.5.5). `ED_DEVTOOLS_URL` and `ED_LOG_LEVEL` are new names with the same prefix:
  Spec 07 names neither knob.
- `Units.millisUnsafe` checks a number for its kind (§2.2). A transition or a clip given a negative or `NaN` number of
  ms now throws `InvalidDuration` where it fell back or clamped.
- `Effect.runSync` and `Effect.runSyncExit` in `packages/*/src`: no use is left (3.0.0), and [`architecture/runs.test.ts`](../packages/effect-diagram/test/architecture/runs.test.ts) fails on one.
  - `doc/src/Data.ts` has none: `Data.csv(diagram, options?)(text)` returns an `Effect` that fails with `DiagramError`,
    over `effect/encoding/Csv` (§2.5.5). It needs no service and never waits, so a host may run it with
    `Effect.runSync`. Until 3.0.0 it was a plain function that returned a `Result` and ran the channel itself.
  - `board/src/ui/figure.ts` has none: `Figure(h, forms, options?)` takes forms its host drew and runs no Effect. The
    older `Figure(h, diagram, model)`, which drew on the read, is gone (M7: `apps/docs` draws its own forms).
- The board's two lint-disable comments are gone: `ui/memo.ts` keeps no module-level count (an identity trie instead),
  and `ui/board/copy.ts` settles its image through `Promise.withResolvers` (ES2024: Chrome 119, Firefox 121,
  Safari 17.4; an older browser is told in words that it cannot copy a picture).

## 5. Proof Index (M6 sweep)

Every MUST above and every acceptance box, with the test, law or gate that proves it. Paths are under
[`packages/effect-diagram/test/`](../packages/effect-diagram/test/); a law's code is in `packages/testing/src/testing/`.

| Requirement                                                             | Proof                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| §2.0 PAT-19.1: every layer public and acyclic                           | [`architecture/boundary.test.ts`](../packages/effect-diagram/test/architecture/boundary.test.ts) "forms no cycle among the workspace's packages, by manifest or by import"; [`architecture/layers.test.ts`](../packages/effect-diagram/test/architecture/layers.test.ts) "places every file under a group's src/ in that group", "imports across groups only as LAY-02 and LAY-05 allow"                                                                                                                                                                                                                                       |
| §2.0 PAT-19.2: higher layers build on public APIs only                  | [`architecture/boundary.test.ts`](../packages/effect-diagram/test/architecture/boundary.test.ts) "imports no other package's internal modules, and no relative import leaves its package"; [`architecture/feel-blind.test.ts`](../packages/effect-diagram/test/architecture/feel-blind.test.ts) (the feel reads no engine's memory)                                                                                                                                                                                                                                                                                            |
| §2.0 PAT-19.3: no identity channel                                      | `wrappingLaw` in [`laws/layer-transparency.test.ts`](../packages/effect-diagram/test/laws/layer-transparency.test.ts) (codecs, types, engines, a board and its view adapter, each as a copy and a proxy; "a value a module knew only by identity fails the law"); the `effect-diagram/no-module-let` lint, with no disable comment left ([`architecture/layers.test.ts`](../packages/effect-diagram/test/architecture/layers.test.ts) "holds every file to one lint config: no rule off but by a ruling")                                                                                                                      |
| §2.0 PAT-20: one contract, swappable layers                             | `providerSubstitutionLaw`: [`laws/layer-transparency.test.ts`](../packages/effect-diagram/test/laws/layer-transparency.test.ts) "the laws hold under every TextMetrics provider"; [`laws/solver.test.ts`](../packages/effect-diagram/test/laws/solver.test.ts) "hold under every solver provider"                                                                                                                                                                                                                                                                                                                              |
| §2.0 PAT-20: a value that changes live is state in a service            | [`stage/browser.test.ts`](../packages/effect-diagram/test/stage/browser.test.ts) "the motion preferences follow the page's prefers-reduced-motion query as it flips". Deferred: nothing forbids `Context.pick` of such a value mechanically.                                                                                                                                                                                                                                                                                                                                                                                   |
| §2.1.1, §2.1.2: own-field `TypeId`, total guards, no `instanceof` guard | `typeIdGuardLaw` in [`laws/conventions.test.ts`](../packages/effect-diagram/test/laws/conventions.test.ts); a copy keeps its brand under `wrappingLaw`, which an `instanceof` guard would fail                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| §2.1.3: structural `Equal`/`Hash`                                       | [`Visual.test.ts`](../packages/effect-diagram/test/Visual.test.ts) "compares and hashes by structure"; `viewportSchemaRoundTrip` in [`laws/scene.test.ts`](../packages/effect-diagram/test/laws/scene.test.ts) (compares by `Equal.equals`). Points and boxes are plain records (see Landed).                                                                                                                                                                                                                                                                                                                                  |
| §2.1.4: unit brands                                                     | [`types/Units.type.test.ts`](../packages/effect-diagram/test/types/Units.type.test.ts)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| §2.1.5, §2.4.1: `dual` with an `is<Name>` predicate                     | `pipeableAndDualParityLaw` in [`laws/conventions.test.ts`](../packages/effect-diagram/test/laws/conventions.test.ts); [`Dual.test.ts`](../packages/effect-diagram/test/Dual.test.ts). Checked by search in this sweep: no `dual` in `packages/*/src` tests `Predicate.isObject(args[0])` or `hasProperty(args[0], …)`. Deferred: no lint holds that.                                                                                                                                                                                                                                                                           |
| §2.2: durations checked for their kind                                  | `durationValidationLaw` in [`laws/conventions.test.ts`](../packages/effect-diagram/test/laws/conventions.test.ts); [`Units.test.ts`](../packages/effect-diagram/test/Units.test.ts)                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| §2.3: `Option` from every fallible lookup                               | [`Scene.test.ts`](../packages/effect-diagram/test/Scene.test.ts), [`Space.test.ts`](../packages/effect-diagram/test/Space.test.ts) "hits and finds marks where they are drawn", [`laws/clip-hit.test.ts`](../packages/effect-diagram/test/laws/clip-hit.test.ts) (`Scene.hit`), [`SceneM6.test.ts`](../packages/effect-diagram/test/SceneM6.test.ts) (`Scene.trace`), [`Image.test.ts`](../packages/effect-diagram/test/Image.test.ts) (`safeImageHref`), [`Patch.test.ts`](../packages/effect-diagram/test/Patch.test.ts) (`Patch.rebase`). Deferred: the `Drag` and `Board` entries were not traced to a test in this sweep. |
| §2.4.2: `Effect.fn` on an exported generator                            | The `effectFnOpportunity` diagnostic (`tsconfig.base.json`, an error), run by `bun run ready`'s lint gate                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| §2.4.3: errors apart from defects                                       | [`Diagram.test.ts`](../packages/effect-diagram/test/Diagram.test.ts) "is a defect under drawTotal and drawUnknown, where a drawing that throws is a scene saying omitted"                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| §2.5.1: `Look.withOverride` composes; an explicit look wins             | `lookOverrideCompositionLaw` in [`laws/conventions.test.ts`](../packages/effect-diagram/test/laws/conventions.test.ts); [`Look.test.ts`](../packages/effect-diagram/test/Look.test.ts) "withOverride merges over the look around it, the inner over the outer, and drops none"                                                                                                                                                                                                                                                                                                                                                 |
| §2.5.5: standard library alignments                                     | [`Patch.test.ts`](../packages/effect-diagram/test/Patch.test.ts), [`Order.test.ts`](../packages/effect-diagram/test/Order.test.ts), [`Data.test.ts`](../packages/effect-diagram/test/Data.test.ts); host knobs by name in [`apps/cli/test/Bin.test.ts`](../apps/cli/test/Bin.test.ts). Deferred: no test names `Assets`' `RequestResolver` cache.                                                                                                                                                                                                                                                                              |
| §2.6.1: no platform code in `packages/*`                                | `appsCliBoundaryLaw`: [`architecture/boundary.test.ts`](../packages/effect-diagram/test/architecture/boundary.test.ts) "keeps platform imports, platform globals and platform dependencies out of packages/"                                                                                                                                                                                                                                                                                                                                                                                                                   |
| §2.7: kernel exceptions declared                                        | [`architecture/layers.test.ts`](../packages/effect-diagram/test/architecture/layers.test.ts) "gives every pattern-exception comment a rule and a reason", "holds every file to one lint config"                                                                                                                                                                                                                                                                                                                                                                                                                                |
| §3.1 to §3.4                                                            | [`laws/conventions.test.ts`](../packages/effect-diagram/test/laws/conventions.test.ts)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| §3.5 to §3.7                                                            | [`laws/layer-transparency.test.ts`](../packages/effect-diagram/test/laws/layer-transparency.test.ts) ("engines draw the same held as a copy or a proxy, and Layout registers nothing of its own")                                                                                                                                                                                                                                                                                                                                                                                                                              |
| §3.8                                                                    | [`architecture/boundary.test.ts`](../packages/effect-diagram/test/architecture/boundary.test.ts)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| B1: lockfile, `readDirectoryEntries`, `apps/cli`                        | [`architecture/boundary.test.ts`](../packages/effect-diagram/test/architecture/boundary.test.ts) "keeps the command in apps/cli, published as effect-diagram-cli, with its bin there". Deferred: no test plants a `.DS_Store`, and the lockfile had no duplicate to remove (see Landed).                                                                                                                                                                                                                                                                                                                                       |
| B2: identity channels deleted; `TextMetrics` a service                  | The PAT-19.3 row; [`Visual.test.ts`](../packages/effect-diagram/test/Visual.test.ts) "compiles the golden architecture card with TextMetrics". Deferred: `agent/refs.ts`'s per-store counter has no test of two stores.                                                                                                                                                                                                                                                                                                                                                                                                        |
| B3: the conventions                                                     | The §2.1 to §2.5 rows                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| B4: the laws pass; docs; `bun run ready`                                | The §3 rows; `docs/patterns.md` PAT-06 follows §2.2 as of M6; `bun run ready` is the lead's gate                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
