# Spec 99: Adversarial Architecture & Competitor API Audit

- **Audits:** `specs/README.md`, `specs/00-effect-api-matrix.md` … `specs/07-ecosystem-integrations.md` (all Draft), the live code on `refactor/layers` at `6b8b1792` (`packages/*`, `docs/patterns.md`, `docs/layout.md`), against `effect@4.2.1` as installed (`node_modules/effect/dist/`).
- **Date:** 2026-12-13
- **Status:** Audit. Read-only: no spec, doc or package was changed. Every proposal below is a patch to be applied by whoever owns the spec.
- **North star used as the yardstick:** (1) visuals, motion and drag feel correct by construction, proven by headless executable laws (`SceneLaws`, `VisualLaws`, `MorphLaws`, `MotionLaws`, the 11 `DragFeelLaws`, `StoryLaws`, `RenderLaws`, `InteractionLaws`, `EcosystemLaws`); (2) PAT-19, strict transparent layering with no secret internal API; (3) PAT-20, every capability declared once, apart from its providers, swappable in about 10 LOC.

## 0. Method and evidence legend

Every claim carries one of these marks:

| Mark | Meaning                                                                                                                                                |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| ✅   | Verified in this repository or in `node_modules/effect/dist/` at the cited `file:line` (paths in `dist/` are relative to `node_modules/effect/dist/`). |
| 🌐   | Verified against the competitor's primary source (its repository, paper or official docs) during this audit.                                           |
| 📚   | A standard published result or well-known API, cited by name, not re-fetched for this audit.                                                           |
| 🔶   | A derivation made in this document (math, a counter-example, or an argument from the cited code).                                                      |
| ❓   | Not verified; stated as an open question.                                                                                                              |

Line numbers in `specs/*` refer to the files as they stand at the time of this audit. "The spec" without a number means the whole v2 suite.

---

## 1. Executive verdict and the top 10 blind spots

### 1.1 Verdict

The v2 suite aims at the right target. Executable laws over headless values are the one approach that can make "feel" checkable by an agent, and PAT-19/PAT-20 are the right discipline for a library meant to be swapped into hosts. The live code is also further along than the specs credit in places: the PNG worker already transfers its pixel buffer (`packages/render/src/internal/render/worker.ts:63` ✅), and `Board` already reaches drag only through the public `Drag` API ✅.

The suite as written cannot deliver its north star, for three structural reasons:

1. **Several laws are unsatisfiable or untestable as worded.**
   - "Rebase never jumps while the pointer is still" is impossible when an external edit reflows the layout.
   - `order` cannot hold for `vary`, because the Broyden slope update (`land.ts:159–165`) depends on arrival order.
   - `still` is broken by path-length admission under pointer jitter.
   - The spring semigroup law is broken by the settle snap (`spring.ts:22–23`).
   - Timeline associativity is broken by negative offsets.
   - `colorMixLaw` ("2-way `mixMany` equals `mix`") is broken by the OKLCH-to-OKLab switch.

   A law that cannot pass gets weakened ad hoc in the test file, and the guarantee silently disappears. §2 gives the corrected statements.
2. **The concurrency design misreads Effect 4.2.1.**
   - `Effect.retryTransaction` does not exist (✅ no such export; the real one is `Effect.txRetry`, `Effect.d.ts:21962`).
   - `Effect.tx` detects conflicts by `TxRef` version under `Object.is`, so a mutable drag memory placed in a `TxRef` is invisible to conflict detection and is not rolled back on retry.
   - Every commit wakes every waiter on every written ref (`Effect.js:8744–8850` ✅).
   - `TxPriorityQueue` fixes its `Order` at construction (`TxPriorityQueue.d.ts:78` ✅), but the drag's priority is a function of a moving pointer.
   - Both `TxSubscriptionRef` and `SubscriptionRef` buffer unboundedly (`TxSubscriptionRef.js:69–71`, `SubscriptionRef.js:67` ✅).

   The 120 Hz drag kernel must be a single-owner actor. STM belongs only on the Board document, where its multi-ref atomicity is worth having (§2.4.3).
3. **PAT-20 is pinned to the wrong primitive.** `ExecutionPlan` is a retry-and-fallback-on-error policy:
   - Its steps advance only on failure, and `while` sees the _error_.
   - It provides the step's layer per wrapped invocation (`internal/executionPlan.js:76` ✅).
   - Its type is a single config record, so `ExecutionPlan.ExecutionPlan<Solver, LayoutError>` (`specs/05:39`) does not type-check (`ExecutionPlan.d.ts:87–99` ✅).
   - On streams it re-emits from the fallback after partial output unless `preventFallbackOnPartialStream` is set (`Stream.d.ts:8798` ✅).

   Routing by input belongs in a router service. Choosing a provider at acquisition belongs in `Layer.catchCause` (`Layer.d.ts:3256` ✅). `ExecutionPlan` keeps only its honest job, which is call-time retry and fallback.

Beyond these three, the specs miss several defects that are live in the code today:

- **A hidden PAT-19 backdoor.** `packages/core/src/Mermaid.ts:60` keeps a module `WeakMap` of codec internals, consulted at `:330`, `:345` and `:404` ✅.
- **Feel constants in world pixels.** `ADMIT = 64` (`packages/drag/src/internal/drag/memory.ts:18` ✅), so drag feel changes with zoom.
- **Rotations collapse under blending.** Component-wise averaging of affine matrices (`packages/motion/src/internal/motion/tween.ts:62–66` ✅) maps R(θ) and R(θ+π) to the zero matrix.
- **Marks pop in `between`.** The blend draws only the heaviest state's marks (`packages/drag/src/internal/drag/view.ts:22–34` ✅).
- **IDW drifts toward the mean far away.** `between` uses inverse-distance weights (`match.ts:297` ✅), so far from every target the result tends to the average of all of them.

Competitors set the bar in specific, adoptable places:

- **Dragology:** `between` uses hull projection with Delaunay or natural-neighbour weights 🌐; `vary` runs a constrained optimiser with per-parameter pixel scaling 🌐; `whenFar` takes separate `gapIn` and `gapOut` 🌐.
- **Bluefish:** each bbox dimension has an owner 🌐.
- **`diagrams`:** `Trace`/`Envelope`, and qualified names via `.>>` and `localize` 🌐.
- **tldraw:** history marks, bindings, and a spatial index 🌐.
- **GSAP:** a position grammar and `overwrite` 🌐.
- **Manim:** `align_points` and shape-keyed matching 🌐.
- **Framer Motion:** scale correctors 🌐.
- **Remotion:** integer frames, seeded `random`, extrapolation modes 🌐.
- **ELK:** interactive strategies and port constraints 🌐.
- **Vega-Lite:** `resolve` 🌐.

§3 turns each of these into a TypeScript signature and a law, and lists what to reject.

### 1.2 Top 10 blind spots, ranked

| #  | Blind spot                                                           | Evidence                                                                                                                                                                                                                            | Consequence if shipped                                                                                                                                                        | Fix (detail in)                                                                                                                                                                                                       |
| -- | -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1  | **Feel laws are white-box, and 3 of 11 are unsatisfiable as worded** | `specs/04:399–409`; laws read `Started.memory` (`engine.ts:80–83` ✅); `feel.ts:63` path steps ≤ 2 px never produce a flick ✅                                                                                                      | Laws can't check a swapped engine (PAT-20 fails for drag); `flick` (law 8) is never exercised; `rebase`/`order`/`still` get weakened in the test file without anyone noticing | Black-box laws over the `Preview` stream stamped with `pointerSeq`; corrected `still`/`order`/`rebase`; new `jitter`, `zoomInvariance`, `rateInvariance`; a flick and reversal path generator (§2.4.6)                |
| 2  | **STM drag engine unsound on Effect 4.2.1**                          | `specs/04:164–168`, `04:375`; `Effect.js:8744–8850`, `TxPriorityQueue.d.ts:78`, `TxSubscriptionRef.js:69–71` ✅                                                                                                                     | Lost updates, double-applied mutation on retry, landing transactions starved by 120 Hz moves, waiter storms, unbounded preview queues                                         | Single-owner actor + `Queue.sliding(1)` for moves + spatial k-nearest + `SubscriptionRef`/`PubSub.sliding(1)` previews + a tiny `TxRef<Status>`; the Board document as an immutable `TxRef` with version CAS (§2.4.3) |
| 3  | **Blend degeneracies**                                               | `tween.ts:62–66`, `tween.ts:135–147`, `view.ts:22–34`, `match.ts:297` ✅; `specs/02:456–462`, `02:511–523`                                                                                                                          | Marks shrink or vanish mid-rotation; bow-tie morphs; marks pop; the colour path jumps when a third weight leaves 0; far-field "average layout"                                | Polar decomposition + anchor-unwrapped angles; reversal in contour matching; union mark set with opacity Σwᵢ; OKLab premultiplied for every N; hull projection + Delaunay weights (§2.3.1, §3.2.4)                    |
| 4  | **Layering contradictions**                                          | `specs/02:24` (scene's Stage 1 reads `Layout.Solver`) vs `02:4` (layout bridges `Visual`); `specs/04:173` drag/Catalog imports `Diagram`, and core already imports drag; Camera in L3 (`README:34`) vs `scene/Camera` (`03:190`) ✅ | Package cycles scene↔layout and drag↔core; the layers test either fails or gets an exception list                                                                             | Solver _interface_ in scene, implementations in layout; the Catalog bridge only in core; Camera in scene; `TransitionOptions` moved down to L2 (§4.3)                                                                 |
| 5  | **Stage-1 cache key and relation ownership undefined**               | `specs/02:24` "memoizable per subtree hash"; `customLayout { key: string, solve }` at `02:303–313`; `Hash.optimize` keeps 31 bits (`Hash.js:231` ✅)                                                                                | Stale layouts after closure or constraint changes; for 10⁵ subtrees a 31-bit hash collides with ≈ 90 % probability 🔶; conflicting `align` inside `row` silently resolved     | Key = (structural hash, `Equal` check on hit, incoming constraints, env version); per-dimension ownership with `LayoutError`; Tarjan SCC; LCA frames; relayout boundaries (§2.2.1–2.2.2)                              |
| 6  | **`ExecutionPlan` as router**                                        | `specs/05:27–39`, `01:162–170`, `06:25`; `ExecutionPlan.d.ts:87–99`, `executionPlan.js:76`, `Stream.d.ts:8798` ✅                                                                                                                   | Type error; no input-based routing; ELK worker layer rebuilt per call; streamed frames duplicated after fallback                                                              | `Layout.route` router + `Solver.capabilities`; `Layer.catchCause` for acquisition fallback; `preventFallbackOnPartialStream: true` (§3.2.9)                                                                           |
| 7  | **Silent defaults for text metrics and look**                        | `specs/02:35` "`R = never` by default via `Context.Reference`s"; `Context.js:674–687` caches the default on the Reference object ✅                                                                                                 | A server render with no fonts silently uses estimated metrics, and legibility laws pass against wrong numbers; the first default computed wins for the whole process          | Keep `Text.TextMetrics` a `Context.Service` (as today, `text/src/Text.ts:63` ✅), or stamp a metrics fingerprint into the `Scene` and make every renderer verify it (§2.2.6)                                          |
| 8  | **Physics breaks C¹**                                                | `spring.ts:22–23` snap with one `rest = 0.01` for every unit; `curve.ts:48–56` subtracts the residual linearly; Camera `interpolate` linear in zoom (`specs/03:226`); `Session.move(at, timestampMs?)` (`04:143–154`)               | Velocity jumps at spring start and end; zoom flights feel wrong; dt = 0 under `TestClock` gives infinite velocity; non-2D channels lose velocity on interrupt                 | Never-snapping `step` + `isSettled`; smoothstep residual; van Wijk–Nuij or log-zoom with a fixed anchor; required pointer timestamps + least-squares velocity; per-channel velocity map (§2.3.2–2.3.4)                |
| 9  | **Hidden couplings defeat PAT-19/20**                                | `core/src/Mermaid.ts:60`; `layout/src/internal/layout/groups.ts:36–62` (WeakSets `trusted`, `whole`, …); `dragTypes.ts:31,52,65`; `specs/01:144–151` `EngineMetaSymbol` ✅                                                          | A wrapped codec or engine behaves differently from the original; swapping a solver silently drops rules the drag relies on                                                    | Public metadata, declared `Solver.capabilities.honours`, and substitution laws that run each law suite against every provider (§4)                                                                                    |
| 10 | **Render premises stale; the real costs are not addressed**          | `specs/06:14` claims an 8.3 MB copy per frame, but `worker.ts:63` already transfers ✅; `Frames.ts:156,374` evaluates twice ✅                                                                                                      | Effort goes to a solved problem while 3.7 GB per reel of allocation churn, float time drift, blurry zoom-ins and grain that breaks `reuse` stay                               | Buffer pool with a release protocol; integer ticks with rational fps; manifest sizes at maximum camera zoom; grain seeded statically in world space; `RequestResolver.withCache` (§2.6)                               |

### 1.3 Spec claims that are false against effect@4.2.1 or the repository

| #  | Claim                                                                                                 | Where                                      | Reality                                                                                                                                                                                                                                | Evidence                                                                                        |
| -- | ----------------------------------------------------------------------------------------------------- | ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| 1  | `awaitSettled` blocks via `Effect.retryTransaction`                                                   | `specs/04:168`, `04:375`                   | No such export. The idiom is `Effect.tx(body)` where `body` calls `Effect.txRetry` to suspend until a read `TxRef` changes                                                                                                             | `Effect.d.ts:21924` (`tx`), `:21962` (`txRetry`); `Effect.js:8897` ✅                           |
| 2  | `planDefault: ExecutionPlan.ExecutionPlan<Solver, LayoutError>`                                       | `specs/05:39`                              | `ExecutionPlan` takes one type argument, a record `{ provides; input; error; requirements }`                                                                                                                                           | `ExecutionPlan.d.ts:87–99`, `make` at `:155` ✅                                                 |
| 3  | Hosts "route dynamically via `ExecutionPlan`" (fast local engine, then ELK on a complexity threshold) | `specs/05:27–28`, `05:38`; `01:162–170`    | Steps advance only when the previous step fails; `while(input)` receives the _error_. There is no input-driven routing                                                                                                                 | `ExecutionPlan.d.ts:87–99` ✅                                                                   |
| 4  | `Png.planDefault` needs "zero caller changes"                                                         | `specs/06:25`                              | A plan applies only where the caller writes `Effect.withExecutionPlan(plan)` (`Effect.d.ts:8154`), and the step layer is provided per invocation, so a WASM rasteriser is re-initialised per call unless the layer is memoised outside | `internal/executionPlan.js:76` ✅                                                               |
| 5  | A `SignedDurationInput` type is needed for negative offsets                                           | `specs/01:90`                              | `Duration.Input` already admits negatives and `"-Infinity"`: `fromInputUnsafe(-150)` and `fromInputUnsafe("-150 millis")` both give −150 ms                                                                                            | `Duration.d.ts:118` ✅, run under bun ✅                                                        |
| 6  | `.differ: Differ<M, Patch>` supports rebase                                                           | `specs/05:87`, `04:378`                    | `Differ` is `{ empty; diff; combine; patch }`, and `patch(old, p)` is total. It has no transform, conflict or rebase operation                                                                                                         | `Differ.d.ts:28–33` ✅                                                                          |
| 7  | `TxSubscriptionRef` gives a bounded or "latest" preview stream                                        | `specs/04:165`, `04:371`                   | `TxSubscriptionRef.make` builds `TxPubSub.unbounded()` and takes no capacity. `SubscriptionRef` uses `PubSub.unbounded({ replay: 1 })`                                                                                                 | `TxSubscriptionRef.js:69–71`, `SubscriptionRef.js:67` ✅                                        |
| 8  | `TxPriorityQueue` serves "nearest-to-pointer" renders                                                 | `specs/04:166`                             | `empty(order)` fixes the `Order` for the queue's lifetime. `offer` copies the sorted chunk (O(n) per offer). A priority that depends on the current pointer needs a full rebuild on every move                                         | `TxPriorityQueue.d.ts:78`, `TxPriorityQueue.js:273` ✅                                          |
| 9  | Auto-sync `Motion.ReducedMotion` from `HtmlSubscription.onMediaQuery`                                 | `specs/04:388`                             | `onMediaQuery(query, handler)` returns a UI `Subscription<Msg>`, a message source for an `effect/ui` program, not a writer for a `Context.Reference`. The listen callback lives on the `MediaQueries` Reference                        | `ui/html/HtmlSubscription.d.ts:657` (`onMediaQuery`), `:586/:598` (`MediaQueries`, `listen`) ✅ |
| 10 | `Context.Reference` defaults give "`R = never`" with no cost                                          | `specs/02:35`                              | The default is computed once and cached on the Reference object under `"~effect/Context/defaultValue"`, so it is process-global and the first caller wins                                                                              | `Context.js:674–687`, `Context.d.ts:1806` ✅                                                    |
| 11 | `LayerRef` live-reloads `Look.Current` "without tearing down Board"                                   | `specs/07:92`                              | `LayerRef` wraps an `RcRef` of a built layer, with `invalidate`. A Board that pinned its services with `Context.pick` (`specs/04:369`) holds the old values forever                                                                    | `LayerRef.d.ts:40–60`, `Context.d.ts:1725` ✅                                                   |
| 12 | Workers copy 8.3 MB RGBA buffers (~3.7 GB per reel)                                                   | `specs/06:14`                              | The worker already posts with a transfer list: `reply({ _tag: "Done", ...frame }, [frame.data.buffer])`. The real cost is _allocating_ a fresh 8,294,400-byte buffer per frame                                                         | `packages/render/src/internal/render/worker.ts:63` ✅                                           |
| 13 | `Drag.between` is Dragology's `between`                                                               | `specs/04` §2 (`between` with `sharpness`) | Dragology projects the pointer onto the convex hull of the targets and blends with Delaunay barycentric (default) or natural-neighbour weights, with `sharpness` as a power then renormalised. The repo uses IDW                       | Dragology `between` 🌐; `match.ts:297` ✅                                                       |
| 14 | "149 modules + 26 families", "97 References", "103 subpaths imported"                                 | `specs/00`                                 | 150 top-level `.d.ts` including `index` (26 families ✓); 98 exported `Context.Reference` consts; 101 distinct `effect/*` subpaths imported across `packages`, `apps`, `bench`                                                          | counted in `dist/` and the repo ✅                                                              |

---

## 2. Adversarial stress test of specs 01–07

### 2.1 Spec 01: conventions

**01-A. A prototype on plain data does not survive the code that exists.** `specs/01:83` puts `TypeId`, `Pipeable` and `Equal` on plain IR values through a `SchemaTransformation`.

- The packages contain 22 `{ ...scene` spreads ✅ (`grep -rn "{ \.\.\.scene" packages/*/src`). A spread copies own enumerable properties and drops the prototype.
- The failure is silent: `Scene.isScene` is `hasProperty(u, "marks")` (`packages/scene/src/Scene.ts:165` ✅), so a spread scene still passes the guard. Afterwards it has no `pipe`, no structural `Equal`, and no `TypeId`.

Fix (🔶):

1. Brand IR data with an _own_ string-keyed field, `"~effect-diagram/scene/Scene": "~effect-diagram/scene/Scene"`. Spread keeps it.
2. Keep IR values free of methods. Every operation is a `dual` function, so there is nothing for `pipe` to carry.
3. Make `isScene` check the brand rather than `marks`.
4. Lint against spreading a branded value outside its own module, so `Scene.modify(self, f)` is the only way to derive one.

**01-B. `SignedDurationInput` is redundant** (§1.3 #5). What is missing is _validation_.

- Clip durations must be finite and ≥ 0.
- Offsets may be negative.
- `Infinity` is legal only for `loop`.

Put these as Schema checks at the constructor boundary, parse once, and carry `number` milliseconds inside (§5.3).

**01-C. `Look.withOverride` does not compose under `Layer.merge`** (`specs/01:127–141`).

- `Layer.merge(a, b)` builds both layers against the _same_ outer context, so two overrides merged side by side each read the outer `Look.Current`, not each other.
- The context merge then keeps one of them, and the other is lost.

Specify `withOverride` as an `Effect`-level combinator built on `Effect.updateService(Look.Current, f)` (`Effect.d.ts:12591` ✅), or as a `Layer.provide` chain. Add a law: `withOverride(f) ∘ withOverride(g)` = `withOverride(f ∘ g)`.

**01-D. `EngineMetaSymbol` is itself a secret internal API** (`specs/01:144–151`). An engine written outside the package cannot carry the private symbol, so it cannot take part in composition (grouping, flow and detour treatment). This is exactly what PAT-19 forbids. Use a public `meta: Layout.EngineMeta` field, or `Layout.describe(engine)`. Make the composition rules read only public fields (§4.2).

**01-E. The PAT-14 exception list mixes two kinds of module state.** `docs/patterns.md` lists two kinds of exception together:

- **Memo caches with no observable semantics.** Examples: `scene/Color.ts:26` `let table`, `flowchart/mermaid.ts:59` `let aliases`, and the `flatOf` WeakMap. These are fine.
- **Identity side-channels that change behaviour.** Examples: the `trusted`, `whole`, `flowEngine` and `detourEngine` WeakSets in `layout/src/internal/layout/groups.ts:36–62` ✅, and `core/src/Mermaid.ts:60` ✅. A value wrapped by user code loses its membership and behaves differently. These are PAT-19 violations and need their own rule.

Spec 01 should define the two kinds and allow only the first. Add a law: wrapping any public value in a forwarding proxy, or spreading it, preserves behaviour. `viewAdapterProxyLaw` (`specs/04:418`) does this for one value; generalise it (§4.4).

**01-F. The laws section (`specs/01:202–213`) has no import-surface law.** PAT-19 is enforced today by the layers test and lint. It is not stated as a law over the _public export surface_: "every symbol one package uses from another is in that package's public exports, and no exported function's behaviour depends on a module-level identity set". The Mermaid backdoor passed every gate because none of them checks the second half.

### 2.2 Spec 02: Scene, Visual, Color, Viewport

#### 2.2.1 The Stage-1 cache key (`specs/02:24`, "memoizable per subtree hash")

A subtree's prepared layout depends on more than its structure:

- The incoming constraints: the available width and the min/max box.
- The `Look` version, the `TextMetrics` fingerprint, and the solver's identity and version.
- Any closure-valued prop. `customLayout` takes `key: string` and `solve: (measured) => Effect` (`specs/02:303–313`). Two `customLayout`s with the same `key` and different closures collide. A closure edited without changing its key returns a stale layout.

The hash alone is not a safe key either (🔶):

- `Hash.hash` reduces to 31 significant bits through `optimize` (`Hash.js:231` ✅).
- For n subtrees, the birthday bound gives P(collision) ≈ 1 − exp(−n²/2³²).
- n = 10⁵: 10¹⁰/4.29·10⁹ ≈ 2.33, so P ≈ 0.90. n = 10⁴: P ≈ 0.023.

A large board _will_ collide.

Required key: `(structuralHash, constraints, envVersion)` as the bucket, with `Equal.equals` on every hit. Any prop that holds a function must carry an explicit `(key, version)` pair. A dev-mode check asserts that one key never maps to two function identities within a session.

Use stable ids (`Visual.ref`) for _identity_: motion matching, drag parts and edge endpoints. Use the hash only for _caching_. Bluefish identifies by name 🌐, and `diagrams` by qualified names 🌐. Neither uses structural hashes for identity. Manim's shape hash is an opt-in matcher (§3).

#### 2.2.2 Relations without an ownership model (`specs/02:249–286`)

`align`, `distribute`, `surround` and the anchor algebra can all write to the same box.

- Example conflict: `align([a, b], "centerX")` where `a` sits inside a `row`. The row owns `a.left`, and `align` writes `a.centerX`. One axis has 2 degrees of freedom across 4 dimensions (`left`, `centerX`, `right`, `width`), and the spec does not say which writer wins.
- Bluefish's paper raises an error on a write to an owned dimension. Its current source warns and skips 🌐.

The spec must fix the rule. Each relation _claims_ dimensions. A claim on an already-owned dimension is a `LayoutError` with `reason: "Overconstrained"`, raised in `prepare`. It must not be a warning: a warning in a headless law suite is a pass.

- **Cycles.** Relations that reference nodes in other subtrees form a graph. Stage 1 must run Tarjan's SCC over it. An SCC larger than one node that no declared solver claims is a `LayoutError` with `reason: "Cycle"`, carrying the member ids. Otherwise solve in topological order, breaking ties by declaration order, so the result is deterministic.
- **Frames.** A relation between nodes in different subtrees resolves in their lowest common ancestor's frame, as Bluefish does 🌐. The spec must also say what "align centerX" means when one participant is rotated. Recommended: relations act on the _transformed AABB in the LCA frame_, and a law checks it.
- **Protocol.** Constraints go down and sizes come up (`BoxConstraints {minW, maxW, minH, maxH}`). A node whose size does not depend on its children is a _relayout boundary_. The "5–20× cheaper speculative renders" claim (`specs/02:33`) holds only if boundaries stop invalidation from climbing to the root. Without them, a child changing size re-runs every ancestor.
- **Fixpoints.** Text wrap width depends on column width, which depends on content. Typst iterates at most 5 times and warns "did not converge within five attempts" 🌐. Today's draw loop allows 32 rounds (`packages/core/src/internal/run/draw.ts:36–70` ✅). The spec should bound rounds and raise a `Problem` (`reason: "NotConverged"`) rather than silently keep the last round.

#### 2.2.3 Stage 2's 0.05 ms budget against orthogonal routing (`specs/02:27`, `02:347–363`)

Obstacle-avoiding orthogonal routing (libavoid-class, 📚) builds an orthogonal visibility graph and runs A* on it per edge: O(n log n) per edge in practice. At 0.05 ms (about 10⁴–10⁵ simple operations in JS), Stage 2 can re-route a handful of edges, not "every `Visual.connect`".

Split routing in two (🔶):

- **Stage 1 (engine route):** full obstacle-avoiding routing. It is cached with the layout.
- **Stage 2 (rubber band):** when endpoints move by δ_src and δ_dst, move the interior bends by the similarity transform that maps the old endpoint pair onto the new one. Then repair the two end segments with an orthogonal elbow, inserting or removing one jog so the first and last segments stay axis-aligned. This costs O(bends).
- **Law** `connectAttachedLaw`: after any Stage-2 evaluation, every endpoint lies on its node's trace (ε = 0.5 px), and every `orthogonal` route has only axis-aligned segments. A full re-route is deferred to the next Stage-1 pass, which runs when the scene goes idle.

`compileSync` (`specs/02:392–436`) cannot run `customLayout.solve`, which returns an `Effect`. Type it to refuse: `compileSync: (v: Visual<never, "sync">) => Scene`. Track solver synchrony in the `Visual`'s type parameter, or fail with a typed `NeedsAsync` error. Do not rely on `Effect.runSync` throwing.

#### 2.2.4 Geometry and `Scene.trace` (`specs/02:503`, "exact outer perimeter")

| Case                                              | What breaks                                                                                                                   | Rule to specify                                                                                                                                                                                                                                                            |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Concave (L-shapes, C-shaped swimlanes, crescents) | A ray exits and re-enters, so "the" perimeter point is ambiguous                                                              | Return the **outermost** hit by default. `diagrams`' `Trace` returns every signed hit, sorted, and `maxTraceV` takes the farthest 🌐. Offer `{ hit: "outermost" \| "first" }`                                                                                              |
| Origin outside the shape                          | The centroid of a crescent lies outside it, so rays start in empty space                                                      | Default origin = the pole of inaccessibility (polylabel 📚) for non-convex outlines, or the node's declared anchor                                                                                                                                                         |
| Self-intersection, holes                          | "Inside" depends on the fill rule                                                                                             | `trace` and hit-testing honour `fillRule: "nonzero" \| "evenodd"`. Today `Outline` is one contour `{ points, closed }` (`packages/scene/src/internal/scene/sceneTypes.ts:149` ✅), so a donut, a ring chart or the glyph "O" cannot be represented at all                  |
| Zero area (a line, `w = 0`, a point)              | The ray misses and the result is NaN                                                                                          | Fall back to the bbox, then to the point itself. Law: `trace` never returns NaN and never returns `None` for a mark with finite bounds                                                                                                                                     |
| Transforms, including anisotropic `scale`         | `scale?: number \| [sx, sy]` (`sceneTypes.ts:178` ✅). Transforming every outline point per query is O(n) and loses precision | Trace in _local_ space: map the ray by A⁻¹. A ray p₀ + t·d maps to A·p₀ + t·A·d, so the hit parameter t is invariant under affine maps 🔶. Only the final point is transformed back                                                                                        |
| Stroke                                            | Edges stop at the path, under the stroke, so the arrow tip is buried by sw/2 or more                                          | Visible-boundary offset along the ray: t′ = t + (sw/2) / max(\|n·d\|, 1/miterLimit), with n the unit normal at the hit. The miter limit caps the blow-up at grazing angles. Then subtract the marker setback (arrowhead length) so the tip touches the stroke's outer edge |

**Non-scaling strokes.** `vector-effect` appears nowhere in `packages/*/src` ✅, and `scale` may be anisotropic. During a zoom or a scale animation every stroke fattens and distorts. Two fixes:

- Add `stroke.scaling: "scale" | "fixed"`, emitted as SVG `vector-effect="non-scaling-stroke"`. Whether resvg honours it in the PNG path is ❓, so add a `RenderLaws` check that SVG and PNG stroke widths agree.
- In morphs, interpolate _geometry_, not transforms. Framer Motion needs scale correctors (`correctBorderRadius`, `addScaleCorrector`) precisely because it animates transforms 🌐.

#### 2.2.5 Color (`specs/02:456–462`, `02:511–523`)

- **The colour space switches with N.**
  - If 2-way `mix` interpolates in OKLCH (hue) and `mixMany` uses OKLab for k ≥ 3 (because a hue mean of three colours is ill-defined), then `mixMany([a, b, c], [w, 1−w, ε])` → `mix(a, b, w)` fails as ε → 0.
  - The blend jumps from the OKLCH path to the OKLab path the moment a third weight becomes non-zero. For complementary hues the OKLCH path runs around the wheel at full chroma, while the OKLab path passes near grey.
  - So `colorMixLaw` as written ("2-way `mixMany` equals `mix`") either fails, or forces OKLCH for N-way and inherits the ill-defined hue mean.
  - Fix: OKLab for _every_ N. Keep OKLCH hue interpolation (`"shorter" | "longer"`, as in CSS Color 4 🌐) only as an explicit option on 2-way tweens. Replace the law with continuity: ‖mixMany(c, w) − mixMany(c, w′)‖_OKLab ≤ L·‖w − w′‖₁.
- **Premultiplied alpha.** CSS Color 4 interpolates in premultiplied form 🌐. Without it, mixing an opaque colour with a transparent one drags the colour toward the transparent colour's undefined hue and gives dark fringes. Specify premultiplication for every mix and blend.
- **Gamut.** An OKLCH or OKLab mix of two in-gamut colours can leave sRGB. CSS Color 4 specifies a gamut-mapping algorithm: reduce chroma in OKLCH by binary search, stopping when the clipped colour is within a ΔE_OK just-noticeable difference of 0.02 🌐. Name it, and add `inGamut(evaluate(…))` to `VisualLaws`.

#### 2.2.6 Silent defaults (`specs/02:35`)

"`R = never` by default via `Context.Reference`s `Look.Current` and `Text.TextMetrics`" turns the legibility guarantee into a guess:

- A server or CI render without fonts silently uses the default metrics.
- The default is cached on the Reference object for the life of the process (`Context.js:674–687` ✅).
- So the first default computed in a process wins, even for a later fiber that meant to supply its own.

Pick one of two options:

- **(a) Keep `TextMetrics` a `Context.Service`.** It is one today (`packages/text/src/Text.ts:63` ✅), and `Visual.compile` declares `R = Text.TextMetrics`. A one-line `Layers.standard` supplies it.
- **(b) Fingerprint the metrics.** Keep the Reference, but stamp `metrics: { id, version }` into every `Scene`, and make every renderer and legibility law check the stamp against the fonts it actually loaded (a `RenderError` on mismatch).

Option (a) is simpler and matches PAT-20. `Look.Current` as a Reference is fine: a default look is a design choice, not a measurement.

### 2.3 Spec 03: Morph, Spring, Signal, Camera, Timeline

#### 2.3.1 `Morph.blend` degeneracies (`specs/03:112–147`)

**Affine averaging collapses rotations** (`tween.ts:62–66` ✅ averages matrices component by component).

- For R(θ₁), R(θ₂) with weights ½, ½, the average is cos(Δ/2)·R((θ₁+θ₂)/2) with Δ = θ₂ − θ₁ 🔶. The mark shrinks by cos(Δ/2).
- At Δ = 180° the average is the zero matrix, and the mark collapses to a point.

The fix is polar decomposition:

1. Write each input as Mᵢ = R(θᵢ)·Sᵢ, with Sᵢ symmetric positive-definite.
2. Unwrap each angle against an anchor: θᵢ′ = θ_a + wrap(θᵢ − θ_a) into (−π, π]. The anchor is the drag's start state, or the first input of a tween.
3. Blend θ′ linearly, Sᵢ linearly (or log-Euclidean for large scale ratios), and translation linearly. Recompose.

The plain weighted circular mean atan2(Σwᵢ sin θᵢ, Σwᵢ cos θᵢ) is undefined when the resultant vanishes, and it jumps near there. The anchor-relative mean is defined for every weight vector, and it is continuous as long as no input sits exactly opposite the anchor.

**Rotation unwinding in 2-way tweens.** 350° → 10° should turn +20°, not −340°. The spec says nothing. Add `rotation: "shortest" | "literal"`, defaulting to `"shortest"`.

**Topology changes pop.** `view.ts:22–34` ✅ draws only `heaviest[0].marks`. When the heaviest state changes (the 0.5 crossover in a 2-way blend), every mark that exists only in the other state appears or disappears in one frame. Fix: blend over the _union_ of marks by key, each with opacity Σ_{i : key ∈ Sᵢ} wᵢ. The `blend` law (`specs/04:403`) then holds by construction.

**Path correspondence.**

- `tween.ts` filters path peers by equal point count. Mismatched peers fall back to a crossfade.
- `morph` resamples everything to `SEGMENTS = 24` (`tween.ts:26` ✅), which rounds the corners of a rounded rectangle and destroys glyphs.
- Manim pads with null subpaths and inserts points into curves (`align_points`) 🌐. Lottie in practice needs equal vertex counts, because `interpolateShape` works index by index 🌐.

Fix:

1. Resample by arc length to max(nₐ, n_b, ⌈perimeter / 2 px⌉).
2. Insert both shapes' corner vertices into both, so corners land on corners.
3. Align contours across multi-contour outlines, padding with zero-area contours at the hole's centroid.

**Bow-ties.** `bestTurn` (`tween.ts:135–147` ✅) tries only cyclic shifts. A clockwise contour matched against a counter-clockwise one self-intersects mid-morph. Normalise winding by signed area first, then search the 2n candidates: n shifts × 2 directions.

**The IDW far field** (`match.ts:297` ✅: `w = fade / max(1e-6, gap)^sharpness`).

- When the pointer is at distance D from a cluster of targets of diameter r ≪ D, gap_i = D + O(r), so wᵢ/wⱼ → 1.
- The result tends to the uniform mean of _every_ candidate state: an "average layout" no state ever had.
- Dragology projects the pointer onto the convex hull of the targets and blends with Delaunay barycentric weights (at most 3 non-zero, exact at the vertices), or natural-neighbour weights. Outside the hull it blends at most two states along the nearest hull edge 🌐.

Also, `evalBetween` ignores `Vary` children (`activeLeaf`), so `between([vary…])` blends nothing parametric. Specify that `between` evaluates each child at the pointer, _including_ solving its `vary`, before weighting.

**Contrast under morph.** Text over a fill whose OKLab L crosses the text colour's L drops below 4.5:1 for several frames mid-morph. Add `contrast: { min, policy: "hold" | "crossfade" }`. Inside the window where the blended pair falls below `min`, the text colour either holds its end value or crossfades through the window. Law `contrastNeverBelow(min)` samples the blend at 64 points.

#### 2.3.2 Spring and Curve (`specs/03:47–104`)

**Settle snap** (`spring.ts:22–23` ✅): `settled = |x| < eps && |v| < eps`, then `value: target, velocity: 0`, with one `rest = 0.01` for every unit.

- **The threshold is unit-blind.** 0.01 px is invisible. 0.01 is 1 % opacity, 0.57° of rotation in radians, 1 % of scale, or 1 % of OKLab L. Every channel gets a different visible snap.
- **The semigroup law fails** ("`spring(spring(s, a), b)` = `spring(s, a + b)`", `specs/03:464–472`). After a snap the state is exactly (target, 0). A single long step from the same start is still e^{−ζωt}·x off. Both are correct physics, but they are not equal.

Fix:

1. `Spring.step` never snaps.
2. `Spring.isSettled(state, rest)` is a separate predicate, with `rest = { value, velocity }` in the channel's own unit.
3. The Player stops ticking when every channel `isSettled`, then commits the target as one discrete, logged event.
4. State the semigroup law for `step` only.

**The `sprung` residual** (`curve.ts:48–56` ✅).

- The curve is `y(x) = 1 + s(x·T) − x·rest`, where s is the spring offset from −1 and `rest = s(T)`.
- Differentiating in progress units (🔶): y′(0) = T·v₀ − rest, so the initial velocity handed in is off by `rest`. Also y′(1⁻) = T·v(T) − rest, while y′(1⁺) = 0, so there is a kink at the end.
- At ζωT ≈ 1.39, e^{−ζωT} ≈ 0.25, so `rest` and both velocity errors reach about 25 % of the span per unit of progress.

Fix, keeping the exact landing:

- Use y(x) = 1 + s(x·T) − rest·h(x), with h(x) = 3x² − 2x³ (h(0) = 0, h(1) = 1, h′(0) = h′(1) = 0).
- Then y′(0) = T·v₀ exactly, and y′(1⁻) = T·v(T): the true spring velocity, which is small when the spring is nearly settled.
- Add laws: `curveStartVelocity` (|y′(0) − T·v₀| < 1e-9) and `curveEndsAtOne`.

**C¹ retargeting.** A closed-form spring retargets continuously if it is given the current (x, v) in absolute units. But `Player.interrupt(initialVelocity: Map<string, Point>)` (`specs/03:447–450`) carries only 2D points. Opacity, rotation, scale and colour channels lose their velocity on every interrupt. Use per-channel vectors: `Map<ChannelKey, ReadonlyArray<number>>`, where colour is a 3-vector in OKLab and a pose is (tx, ty, θ, sx, sy).

**Pointer velocity is unspecified** (`specs/04:143–154`). `Session.move(at, timestampMs?)` makes the timestamp optional:

- Under `TestClock` many moves share dt = 0, so the velocity is infinite or NaN.
- At 120 Hz with coalesced events, a finite difference amplifies sensor noise by a factor of about 2/dt.

Make `PointerSample { at, t, seq, coalesced? }` required. Estimate velocity by least squares over a short window. Flutter's `VelocityTracker` uses a 20-sample ring, a 100 ms horizon, "stopped" after a 40 ms gap, and a degree-2 polynomial 📚. The 1€ filter (Casiez et al., CHI 2012 📚) is for the _displayed_ position. Law `rateInvariance`: the same path sampled at 60 Hz and at 120 Hz gives release velocities within 5 %.

#### 2.3.3 Signal and Timeline (`specs/03:157–188`, `03:337–393`)

**`Signal.at(time: Duration.Input)` parses on every sample.** A string `"1.5 seconds"` goes through `Duration` decoding on each call. That is the same per-element cost PAT-04 measured at 9–50× for `Option` and `Number.clamp` in hot loops (`docs/patterns.md`). Add a number kernel, `Signal.sample(self, ms: number)`, and make `at` a thin adapter over it.

**The time base is float.** Frame i at 29.97 fps is i·1001/30000 s. Accumulating float frame durations drifts, and boundary tests (`t >= start`) flip by one frame between platforms. Remotion works in integer frames (`Sequence from` / `durationInFrames`) 🌐. Use:

- A `Tick` integer and `Fps = number | readonly [num, den]`.
- `Signal.atFrame(self, i, fps)`.
- Clip boundaries quantised to frames with a stated rounding (start = ⌈s·fps⌉, end = ⌈e·fps⌉, half-open).
- Law `frameExactBoundaries`.

**`then` with negative offsets is not associative** (`specs/03:337–359`, law at `03:464–472`). Take `then(a, b, o)` to start `b` at end(a) + o, with the composite ending at max(end(a), end(b)), and durations Dₐ, D_b (🔶):

- (a ⟶_{o₁} b) ⟶_{o₂} c starts c at max(Dₐ, Dₐ + o₁ + D_b) + o₂.
- a ⟶_{o₁} (b ⟶_{o₂} c) starts c at Dₐ + o₁ + D_b + o₂.
- These differ exactly when o₁ + D_b < 0, that is, when b ends before a does.

GSAP separates the anchors 🌐: `">"` is the end of the most recently _added_ animation, `"<"` its start, and `"+=" / "-="` are relative to the end of the whole timeline. Anchoring `then` on the previous clip's end (`">"`) makes it associative: c starts at end(b) + o₂ in both groupings. Specify the position grammar as data (§3.2.7), and state associativity only for the `AfterPrevious` anchor.

**Two clips writing one property is undefined.** When two clips overlap on `node.x`, the spec does not say which wins. WAAPI defines `composite: "replace" | "add" | "accumulate"` 🌐. GSAP defines `overwrite: true | "auto" | false` (default `false`) 🌐. Specify `composite` per clip (default `replace`, where the later start wins inside the overlap). Add the law `noSilentOverlap`: two `replace` clips that overlap on one channel are a `Problem` unless one of them declares `overwrite`.

**`visualSignal` defeats Stage 1** (`specs/03:329–332`). Binding a signal to a prop that affects layout (text content, a leaf's size inside a `row`) forces Stage 1 to run on every frame. Every frame then becomes `manifest.dynamic`, the cache is useless, and rendering goes serial. Classify props into three kinds:

- _Paint-only:_ colour, opacity, and the transform of a leaf no relation reads.
- _Local geometry._
- _Layout._

Add the law `paintOnlySignalsPrepareOnce`: a `Visual` whose signals bind only paint-only props runs Stage 1 exactly once per timeline. The repository already has this idea for looks (`paintOnly` in `packages/testing/src/testing/lookLaws.ts` ✅); extend it to signals.

#### 2.3.4 Camera (`specs/03:190–226`)

- **Its home is inconsistent.** `specs/README.md:34` lists `Camera` under Layer 3 (Motion). `specs/03:190` says `@effect-diagram/scene/Camera`. Put the data and the pure interpolation in scene (Layer 0), so `Board`, `Stage` and renderers can use it without motion. Motion owns only `Camera.flyTo` signals.
- **Zoom is interpolated linearly** (`interpolate(from, to, t)` at `specs/03:226`). Perceived speed scales with 1/z, so a linear zoom from 1 to 8 spends most of its time in the last doubling. Interpolate log z at minimum. For combined pan and zoom, use van Wijk and Nuij's optimal path ("Smooth and efficient zooming and panning", InfoVis 2003 📚), with ρ ≈ 1.4 as their user-tested default.
- **Anchored zoom.** Wheel and pinch zoom must keep the world point under the cursor fixed: c(t) = a_w − (a_s − v_c)/z(t), where a_w is the anchor in world space, a_s its screen position, and v_c the viewport centre. Law `zoomAnchorLaw`: the anchor's screen position moves by < 0.5 px over any zoom gesture.

### 2.4 Spec 04: Drag, Interaction, Stage, Board

#### 2.4.1 Line-level critique of the drag kernel (`packages/drag/src/internal/drag/*`)

| Site ✅                                                                                                      | What it does                                                                                                                                                                         | Failure (🔶 unless marked)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Fix                                                                                                                                                                                                                                                                             |
| ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `memory.ts:18` `ADMIT = 64`; `match.ts:372–388` `glide`                                                      | A freshly landed render owes `penalty = ADMIT`. Every frame the debt is paid by the pointer's **path length** d: `penalty −= d`, `fade += d / ADMIT`, `eff = toward(eff, target, d)` | (1) **Flicks.** At d ≥ 64 px per frame the whole debt is paid in one frame: fade goes 0 → 1 in a single frame, a visible pop. Fast flicks get the worst pops, which is the inverse of what feel needs. (2) **Jitter.** ±2 px of sensor noise at 120 Hz is about 240 px/s of path while the hand is still, so the debt is paid in about 0.27 s and the target snaps in with the pointer "still". `still` (`specs/04:400`) is violated in spirit, and the white-box law misses it because it reads `memory` rather than the screen | Admit by **displacement since landing** (\|p − p_land\|), not path length, and cap the fade gain per frame (≤ 1/3). Below a jitter radius (2 screen px) admit by time with τ = 120 ms. All constants in screen px (2.4.2)                                                       |
| `match.ts:372–388` `toward(eff, target, d)`                                                                  | The effective position glides toward the target by the pointer's step                                                                                                                | On a reversal the glide still moves toward the target, so the dragged item moves _away_ from the pointer for a few frames                                                                                                                                                                                                                                                                                                                                                                                                        | Glide speed ≤ the component of pointer velocity toward the target, clamped at ≥ 0, or a time-based ease that is independent of pointer direction                                                                                                                                |
| `match.ts:169–174` `gapOf`; `memory.ts:154–156` `inBox`                                                      | A zone's gap is `inBox(effBox, p) ? penalty : Infinity`, where `inBox` is an AABB test                                                                                               | (1) **Concave zones** (L-shaped swimlane, C-shaped group) accept the pointer in the empty part of their bbox. (2) **Nested zones.** Child and parent both have gap = penalty. A newly landed child still owes ADMIT while the admitted parent owes 0, so the parent wins until the debt is paid. Entering a child flickers parent → child                                                                                                                                                                                        | Hit-test the actual outline under its fill rule (§2.2.4), and use a hysteresis region for membership: (B_shown ∪ B_start) inflated by stickiness in screen px. That also breaks the 2-cycle below                                                                               |
| Nested reflow (`specs/04:407`)                                                                               | A child zone grows when the item joins it                                                                                                                                            | **2-cycle:** pointer in the child → the child grows and the parent reflows → the pointer is no longer in the child's new box → the item leaves → reflow back → in again. Any render arrival order reproduces it                                                                                                                                                                                                                                                                                                                  | The hysteresis region above. Law `nestedReflow` stated over the Preview stream: no match id repeats with period 2 while the pointer is still                                                                                                                                    |
| `match.ts:246–263` `pick`, tie at `:252`                                                                     | Stickiness of 8 world px; ties go to the smaller area only on an **exactly** equal gap                                                                                               | Stickiness scales with zoom (8 world px is 2 screen px at z = 0.25 and 32 at z = 4). Float noise defeats the exact-tie rule                                                                                                                                                                                                                                                                                                                                                                                                      | Screen-px stickiness; tie when \|gapₐ − g_b\| < ε_screen                                                                                                                                                                                                                        |
| `match.ts:284–311` `evalBetween`, `:297`                                                                     | IDW: `w = leaf.fade / max(1e-6, r.gap) ** sharpness`; `Vary` children are skipped through `activeLeaf`                                                                               | Far-field mean (§2.3.1); no parametric blend                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Hull projection with Delaunay or natural-neighbour weights 🌐; evaluate `vary` children (§3.2.5)                                                                                                                                                                                |
| `match.ts:324–329` `whenFar`                                                                                 | One `gap` threshold                                                                                                                                                                  | Chatter at the boundary: in, out, in on ±1 px                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | `{ gapIn, gapOut }` with gapOut > gapIn, as Dragology does 🌐                                                                                                                                                                                                                   |
| `match.ts:425–443` `adopt`                                                                                   | Adopts a landed render only if the match is unchanged                                                                                                                                | Under continuous motion across many boundaries the match changes every few frames, so renders are never adopted: progress starvation                                                                                                                                                                                                                                                                                                                                                                                             | Adopt into the candidate set regardless of the current match. The match is re-evaluated next frame, and admission is what keeps it smooth                                                                                                                                       |
| `match.ts:398–413` `adoptPending` (8 nearest); `land.ts:44–58` `next`                                        | `next` tries shown first, then vary, then a **linear scan** for the nearest pending candidate                                                                                        | O(n) per pick is fine at n ≈ 600 (kanban, 20 × 30), but the queue's ordering is rebuilt from scratch on every pick, which is why the spec reaches for a priority queue                                                                                                                                                                                                                                                                                                                                                           | A static spatial index over candidate anchors, with `kNearest(pointer, k)` (§3.2.8). Candidates don't move, the pointer does                                                                                                                                                    |
| `engine.ts:197–203` `stale()`                                                                                | Interrupts the in-flight job when `distance(inFlight) > 2·distance(job) + 48`                                                                                                        | On a steady sweep each new job is soon more than 2× + 48 closer than the in-flight one, so every render is interrupted before it lands. That is a livelock of progress: the preview never improves mid-sweep                                                                                                                                                                                                                                                                                                                     | An EWMA cost model: never interrupt a job with expected remaining time < one frame, or with progress > 50 %. Guarantee one completion per 100 ms                                                                                                                                |
| `engine.ts:111` `let memory`, `:121` `let inFlight`, `:128–176` `mem !== memory` guards, `:152` `yieldNow`   | Mutable kernel shared between the input path and render fibers, guarded by identity checks                                                                                           | The guards are needed only because two fibers touch `memory`                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | One owner fiber (§2.4.3): the guards disappear by construction, not by STM                                                                                                                                                                                                      |
| `solve.ts:67` normal equations `A = JᵀJ + 1e-9·I`; `:41` pivot < 1e-12 → zero step                           | 4 Gauss–Newton iterations with a forward-difference Jacobian, `h = 1e-3·max(1, \|x\|)`                                                                                               | J is 2 × n (pointer x, y against n parameters), so JᵀJ is n × n with rank ≤ 2. λ = 1e-9 is absolute: with nearly redundant parameters the small eigenvalues give huge steps. A pivot under 1e-12 silently gives a zero step, so the drag freezes. Each iteration costs n + 1 full layouts                                                                                                                                                                                                                                        | **Dual form:** dq = Jᵀ(JJᵀ + μI)⁻¹r is a 2 × 2 solve whatever n is, in closed form. μ = λ₀·tr(JJᵀ)/2 is scale-aware. Add a trust region ‖D·dq‖ ≤ Δ with per-parameter scaling D (pixels per unit, as Dragology scales parameters 🌐), and Broyden updates for J between layouts |
| `solve.ts:77–91` constraint `farthest`; `:98–101` `kept`                                                     | 52 bisection steps toward the feasible boundary, then per-axis moves; if the final check fails, the whole solve is rejected                                                          | Per-axis moves give a staircase along a diagonal boundary, and `kept` rejecting the whole step freezes the drag at the boundary instead of sliding along it                                                                                                                                                                                                                                                                                                                                                                      | Project the LM step onto the active constraint set, so the item slides along the boundary. Fall back to a derivative-free constrained optimiser (COBYLA, which Dragology uses through `DistanceMinimizer` 🌐) behind a `Drag.VarySolver` service                                |
| `land.ts:159–165` `landVary` Broyden rank-1 update                                                           | The slope is updated with each landed sample, in arrival order                                                                                                                       | B after (r₁, r₂) ≠ B after (r₂, r₁) in general, so `order` (`specs/04:404`) is false for `vary`                                                                                                                                                                                                                                                                                                                                                                                                                                  | An order-free estimate: least squares over all landed samples, J = argmin Σ‖Δyₖ − JΔqₖ‖², which is symmetric in the samples. Or restate `order` to hold for the _match id_ only, with parameters within ε                                                                       |
| `land.ts:173–204` `switched`                                                                                 | Re-presses with `before` patches after a state switch                                                                                                                                | Switching back recomputes rather than restores, so float drift accumulates across back-and-forth switches (§2.4.5)                                                                                                                                                                                                                                                                                                                                                                                                               | A stack of frames (state, grab offset, spec): switching back _pops_                                                                                                                                                                                                             |
| `view.ts:22–34` `blend`                                                                                      | Maps only `heaviest[0].marks`                                                                                                                                                        | Marks pop (§2.3.1)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Union by key, opacity Σwᵢ                                                                                                                                                                                                                                                       |
| `view.ts:129–148` `towards` (45° cone)                                                                       | Direction hysteresis                                                                                                                                                                 | Sound, but the cone is applied in world space                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Screen space                                                                                                                                                                                                                                                                    |
| `nodes.ts:68` vs `:94`                                                                                       | `fitsConstraint` accepts ≤ 1e-9; `reach` accepts ≤ 0                                                                                                                                 | A state accepted by the solver can be reported unreachable, so `reach` (`specs/04:399`) fails on float noise                                                                                                                                                                                                                                                                                                                                                                                                                     | One `Drag.tolerance`, used by both                                                                                                                                                                                                                                              |
| `nodes.ts:62` `instanceof`                                                                                   | Spec detection by class                                                                                                                                                              | Breaks with two copies of the package (the dual-package hazard)                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | String `SpecTypeId`, as `specs/04:163` already says ✓                                                                                                                                                                                                                           |
| `dragTypes.ts:31` `Choice.layout`, `:52` `Draggable.engines`, `:65` `Target.render` reads `Text.TextMetrics` | Candidate moves are generated in the built-in engines' rule vocabulary                                                                                                               | With a swapped solver that does not honour a `Layout.Rule` (ELK honours port constraints but not, say, an "order" rule), drag silently offers candidates whose layout ignores the rule. Spec 04's defect list (`04:11–17`) names `Choice` and `TextMetrics` but not this                                                                                                                                                                                                                                                         | `Solver.capabilities.honours`, and drag refuses or degrades (with a `Problem`) when a needed rule isn't honoured (§3.2.9)                                                                                                                                                       |
| `feel.ts:63` `pathOf`                                                                                        | Step length `0.25 + rng·1.75`, so ≤ 2 px                                                                                                                                             | `flick` (law 8, 20–120 px/frame) is never generated                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Add a flick and reversal generator, a coalesced-event generator, and a jitter generator (2.4.6)                                                                                                                                                                                 |

#### 2.4.2 ADMIT = 64 under 20–120 px/frame flicks

A worked example (🔶). The pointer crosses three nested zones at 60 Hz, and a render lands in frame k:

| Pointer speed                 | Frames to pay 64 px of debt                 | Fade duration | Feel                                                                                 |
| ----------------------------- | ------------------------------------------- | ------------- | ------------------------------------------------------------------------------------ |
| 20 px/frame                   | 3.2                                         | ≈ 53 ms       | Smooth                                                                               |
| 64 px/frame                   | 1                                           | ≈ 17 ms       | A visible pop                                                                        |
| 120 px/frame                  | 0.53 (debt fully paid in the landing frame) | 0             | A hard pop. The target also lands _behind_ the pointer, and the glide then chases it |
| Still, ±2 px jitter at 120 Hz | ≈ 32 frames                                 | ≈ 0.27 s      | The target snaps in while the user is not moving                                     |

Zoom multiplies every row: at z = 0.25 the 64 world px are 16 screen px, so pops come at slow speeds. At z = 4 they are 256 screen px, and drag feels sluggish.

Put every feel constant in a `Drag.Feel` Reference expressed in **screen px**, converted with the current camera zoom. Laws `zoomInvariance` and `jitter` (2.4.6) pin it.

#### 2.4.3 STM under 120 Hz input: exact transaction boundaries

What Effect 4.2.1 transactions actually do (`Effect.js:8744–8850` ✅):

- **Journal and version check.** A transaction body runs against a journal. Every `TxRef` read records the ref's version. At the end, `isTransactionConsistent` compares the recorded versions with the current ones. If they are consistent, `commitTransaction` applies the writes synchronously inside `uninterruptibleMask`. If not, the body re-runs _immediately_. There is no backoff and no contention manager.
- **Version bumps.** `commitTransaction` bumps a ref's version only when `!Object.is(newValue, ref.value)`.
- **Waiter wake-ups.** It schedules _every_ pending waiter on every ref it wrote, through `scheduleTask`, whether or not the value changed.
- **`txRetry`** (`Effect.js:8897`) marks the transaction as retrying, registers it as a waiter on every ref it read (`awaitPendingTransaction`), and parks the fiber.

Consequences for `specs/04:164–168`:

1. **In-place mutation is invisible.** `Leaf.penalty`, `fade` and `status` and `Memory.pointer`/`shown` are mutated in place (`memory.ts` ✅).
   - A transaction that mutates the memory and writes back _the same object_ does not bump the version. A concurrent transaction that read it never conflicts, and its update is lost.
   - A transaction that retries after mutating in place is not rolled back, because the journal holds a reference, not a copy. The retry applies the mutation twice: the penalty is decremented twice.
   - So STM needs a persistent memory, which allocates per leaf per frame. That is exactly the hot-loop cost PAT-04 forbids.
2. **Yielding bodies livelock.** If a landing transaction yields (it awaits Stage 1, or `Kernel.sliced` yields), every 8.3 ms move invalidates its read of `pointer`, and it re-runs. A 3 ms landing re-runs on most moves, and at worst never commits.
3. **Waiter storms.** `awaitSettled` waits on `state`. Every move writes `state`, so every waiter re-runs its predicate 120 times a second, even while settled-ness is unchanged.
4. **A fixed-order priority queue.** `TxPriorityQueue.empty(order)` (`TxPriorityQueue.d.ts:78` ✅). "Nearest to the _current_ pointer" changes order on every move. Re-prioritising means draining and re-offering, O(n²) with the O(n) `offer` (`TxPriorityQueue.js:273` ✅).
5. **Unbounded previews.** `TxSubscriptionRef.make` builds `TxPubSub.unbounded()` (`TxSubscriptionRef.js:69–71` ✅). A subscriber slower than 120 Hz, such as a 60 Hz view or a backgrounded tab, accumulates one `Scene` per move without bound.

**Prescription: a single-owner actor, with STM only where atomicity across refs pays.**

| Event                                  | Runs on                  | Primitive (4.2.1)                                                                                                                                                                                                                       | Reads                 | Writes        | Notes                                                                                                                       |
| -------------------------------------- | ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------- | ------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Pointer move (120 Hz)                  | Caller fiber             | `Queue.sliding(1)` (`Queue.d.ts:503` ✅), offering `PointerSample { at, t, seq, coalesced }`                                                                                                                                            | none                  | Inbox         | Moves coalesce: only the latest sample matters to the kernel. Coalesced points feed the velocity tracker                    |
| Command (drop, cancel, rebase, switch) | Caller fiber             | `Queue.bounded(64)` mailbox, polled **before** moves on every actor turn                                                                                                                                                                | none                  | Mailbox       | Never dropped. A drop processes the latest move first, then drops                                                           |
| Kernel step (match, glide, adopt)      | Actor fiber, synchronous | Plain mutable `Memory` (a documented PAT-04 exception)                                                                                                                                                                                  | Memory                | Memory        | One owner: no `mem !== memory` guards and no transactions. Rebase and cancel are serialised with steps by construction      |
| Render job selection                   | Actor fiber              | `Scene.index(candidates).kNearest(pointer, k)` (§3.2.8)                                                                                                                                                                                 | Index                 | none          | Replaces `TxPriorityQueue`: the index is static per spec generation                                                         |
| Render execution                       | Worker fibers            | `FiberHandle`/`FiberSet`, with results posted back to the mailbox                                                                                                                                                                       | An immutable snapshot | Mailbox       | Results are stamped with the spec generation, and the actor discards stale ones. Interruption follows the EWMA rule (2.4.1) |
| Preview publish                        | Actor fiber              | `PubSub.sliding({ capacity: 1, replay: 1 })` (`PubSub.d.ts:427` ✅) or a `SubscriptionRef` read by polling views                                                                                                                        | none                  | Preview       | Lossy by design, latest wins. Each preview carries `pointerSeq` and `epoch` for the laws                                    |
| Status                                 | Actor fiber              | `TxRef<Status>`, set **only when the status changes** (user-code guard: same-value writes still wake waiters)                                                                                                                           | none                  | Status        | `{ phase, inFlight, settled }`. A few writes per gesture                                                                    |
| `awaitSettled`                         | Caller fiber             | `Effect.tx(TxRef.get(status).pipe(Effect.flatMap((s) => s.settled ? Effect.void : Effect.txRetry)))`                                                                                                                                    | Status                | none          | Wakes only on status changes. Replaces both "`retryTransaction`" and the `n > 100_000` spin (`board.ts:229` ✅)             |
| Board commit (accept → draw → commit)  | Board fiber              | `accept` and Stage 1 run **outside** any transaction; the commit is `Effect.tx`: if `doc.version === base`, write `TxRef<Doc>` and publish to a bounded `TxPubSub` (`TxPubSub.js:80` ✅) in the same transaction; otherwise re-validate | `doc`                 | `doc`, events | The legitimate STM use: model, look, version, undo/redo and event all change atomically, at human rates                     |

On `SynchronizedRef` for `accept` + `draw` (`specs/04:373`): holding its lock across `accept` serialises every edit behind whatever I/O `accept` does, such as an authorisation service. Use optimistic CAS as in the last row. Keep `SynchronizedRef` only if `accept` is documented as fast and pure.

#### 2.4.4 Rebase: a formal conflict predicate (`specs/04:376–379`, law 11 at `04:409`)

**Definitions** (🔶):

- A patch Π is a list of RFC 6902 operations. φ(Π) is its **write set**: the written JSON pointers, normalised by id. Each array index is rewritten to the element's id (`/nodes/3` → `/nodes/@n17`). For an `add`, `remove` or `move` in a collection, the collection's _membership pointer_ (`/nodes/#`) is included too, because order changes affect siblings.
- ρ(Π) is the **read set**: pointers the generation of Π depended on. That is its `test` operations, the dragged part's subtree, and the parent's membership pointer when the candidate depends on order.
- p ⋈ q (**overlap**) holds iff one pointer is a token-wise prefix of the other.
- σ(spec) is the **support**: pointers the spec generator read when it produced the candidate set, for example the list of kanban columns.
- Π_shown is the patch of the currently matched candidate. C is the candidate set.

**Rule for an external edit E that arrives mid-drag:**

1. **Abort** iff the dragged part's id is not alive in E(model), or φ(E) ⋈ (φ(Π_shown) ∪ ρ(Π_shown)).
2. **Regenerate** iff φ(E) ⋈ σ(spec). The spec is re-run at the current pointer and the session is kept.
3. **Otherwise rebase.**
   - model′ = E(model).
   - Keep a candidate c iff φ(E) does not overlap φ(Π_c) ∪ ρ(Π_c), and drop the rest.
   - Mark every kept render _Stale_, because its layout was computed against the old model, and re-render nearest-first.
   - The shown preview stays on screen until its fresh render lands.

**Law amendment.** "Neither aborts the drag nor jumps the preview while the pointer is still" (`specs/04:409`) is unsatisfiable when E reflows unrelated parts. Example: a node added above the dragged one in a vertical flow shifts every node below it. Restate it as two parts:

- (a) The held part's grab point stays within 0.5 screen px of the pointer throughout.
- (b) Every other mark's screen position is C⁰ in _time_: the reflow is animated over ≥ 150 ms (a `Motion` transition), never applied in one frame.

Both are checked on the Preview stream.

**Order gestures need fractional indices.** An index-based reorder (`move /cards/3 → /cards/7`) does not commute with a concurrent insert at index 2. With fractional indexing (a key strictly between the two neighbours' keys 📚, as in Figma's multiplayer ordering), a reorder writes one field, `/cards/@id/order`. Its φ then overlaps only edits of that card.

**Collaboration** (`specs/07`, the integer version at `specs/04:278–282`). Replicas converge only under a total order and deterministic validation. Order events by hybrid logical clock (HLC) timestamp plus replica id. Every replica replays in that order and re-runs `accept`'s _pure_ validation, so a rejected event becomes a no-op everywhere. An integer version cannot order concurrent writes from two replicas. Client-side, rebase pending local mutations on every pull, as Replicache does 📚.

#### 2.4.5 Chaining and rollback

Dragology's `withChaining` and `switchToStateAndFollow` 🌐 let a drag continue from a _new_ state when a branch switches mid-gesture. `land.ts:173–204` recomputes on every switch. If the pointer returns, the switch back recomputes patches against a layout produced from slightly different float positions, and drift accumulates over repeated back-and-forth.

Specify a stack of `(state, grabOffset, spec, generation)` frames:

- A switch to a new branch pushes a frame.
- A switch back to the previous branch _pops_ it.
- Law `chainRoundTrip`: switch A → B, then B → A along the reversed pointer path, yields a state `Equal` to A and the original grab offset, exactly.

#### 2.4.6 Black-box feel laws

Today's laws read `Started.memory` (`engine.ts:80–83` ✅), and `docs/layout.md` says DragTesting must stay beside the engine because "its feel laws read the engine's memory". A second engine therefore cannot be law-checked, and PAT-20 fails for the most important service in the library.

Restate every law over what a user sees: the `Preview` stream, where each preview carries `pointerSeq` (the input it reflects), `epoch` (the spec generation), the match id, and the scene.

| Law                    | Black-box statement                                                                                                                                                               |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `still` (amended)      | Over an interval with \|Δpointer\| < 0.5 screen px and no command: the match id is constant, and every mark moves at most v_max·Δt (bounded-speed settling, no jumps)             |
| `fresh` (new)          | `pointerSeq` never decreases, and after the input stops the last preview reflects the last sample within 2 frames                                                                 |
| `order` (amended)      | Over every permutation of render arrival order, the settled _match id_ is equal; parameter values agree within ε = 0.5 px of their effect on screen                               |
| `jitter` (new)         | ±2 screen px of uniform noise around a still point for 1 s never changes the match id; total mark displacement ≤ 4 px                                                             |
| `zoomInvariance` (new) | Scaling the camera by s and the pointer path by s yields the same sequence of match ids                                                                                           |
| `rateInvariance` (new) | The same path sampled at 60 and at 120 Hz yields the same match-id sequence (after removing consecutive duplicates); release velocity within 5 %                                  |
| `flick` (generator)    | Paths with 20–120 px/frame segments and ≥ 120° reversals across nested zones: no period-2 oscillation of match ids, and no preview with `pointerSeq` older than one already shown |
| `rebase` (amended)     | 2.4.4 (a) and (b)                                                                                                                                                                 |

Generators: add flick, reversal, jitter and coalesced-event path generators next to `pathOf` (`feel.ts:63`). Engine-specific checks of `memory` may remain as _unit tests_ of one engine. They are not laws.

#### 2.4.7 Interaction, Tool, Stage, Board, accessibility

- **Tools need hierarchy.** `Tool` with a flat `onInput` (`specs/04:177–223`) forces every multi-mode tool (idle → pointing → dragging → rotating; two-finger pinch inside select) to re-implement a statechart by hand. tldraw's tools are `StateNode`s with `children` and `initial` 🌐, and Zag's components are explicit machines 🌐. Specify `Tool` as a hierarchical state node (§3.2.8).
- **One drag, one undo entry.** `boardUpdateUndoRedoLaw` (`specs/04:414`) doesn't say how a drag's many intermediate states collapse. tldraw uses `markHistoryStoppingPoint`, `squashToMark` and `bailToMark` 🌐. Add `Board.batch({ history })` (§3.2.8) and the law "a completed drag adds exactly one undo entry; an escaped drag adds none".
- **Camera input.** Wheel vs trackpad pinch, zoom steps, pan constraints: tldraw's `TLCameraOptions` has `zoomSteps`, `constraints` and `wheelBehavior` 🌐. `unifiedCameraLaw` (`specs/04:416`) needs these as named options, plus the anchored-zoom law (§2.3.4).
- **Culling and hit-testing at scale.** tldraw culls through an R-tree (`getCulledShapes`, RBush) 🌐. Board needs `Scene.index` (§3.2.8) above about 5k marks.
- **Accessibility.**
  - Drag announcements ("Card A over Done, position 3 of 5") must be debounced or a screen reader queues dozens per second. Zag's `createLiveRegion({ level, delay })` 🌐 shows the shape.
  - Keyboard drag needs specifying: arrow keys move to the nearest candidate in that direction, Enter drops, Escape cancels. This works over the same candidate set and spatial index.
- **Two kinds of subscription ref.** ViewAdapter uses `SubscriptionRef` and Board uses `TxSubscriptionRef` (`specs/04:320–364`). After 2.4.3 both are a `SubscriptionRef`, or a `PubSub.sliding(1)` for previews, so pick one.
- **effect/ui wiring** (`specs/04:384–393`). `ReducedMotion` is a `Context.Reference`. It cannot be "auto-synced" at runtime, because a fiber resolves References from its context. Make reduced motion _state_: a `Motion.Preferences` service holding a `SubscriptionRef<boolean>`, fed by `HtmlSubscription.MediaQueries.listen` (`HtmlSubscription.d.ts:598` ✅), with `onMediaQuery` (`:657`) used only inside `effect/ui` programs. Likewise `AnimationFrames.listen` (`:504` ✅) bridges into `FrameClock`.
- **`Context.pick` against hot reload.** `specs/04:369` pins services at Board creation, and `specs/07:92` hot-reloads `Look.Current` via `LayerRef`. Both cannot hold: a pinned value never changes. Rule: anything hot-reloadable is _state_ (a `SubscriptionRef` inside a service), not context.

### 2.5 Spec 05: Diagram, Layout.Solver, Story

- **05-A. One `solve`, a mistyped plan, serial effect engines.**
  - `Layout.Solver` is a single `solve(LayoutRequest)` (`specs/05:29–36`), and `planDefault` is mistyped (§1.3 #2).
  - Today's draw runs effect engines _serially_ (`for (const w of unplaced)` in `packages/core/src/internal/run/draw.ts:36–70` ✅). With an async ELK worker, N subgraphs are solved one after another.
  - Specify `Effect.forEach(…, { concurrency: "unbounded" })` over independent subgraphs, or a `RequestResolver` with `batchN` so the worker receives one batch.
- **05-B. Solver capabilities.** Drag and the forms ladder both assume the built-in engines honour every `Layout.Rule`. A swapped solver must declare what it honours (§3.2.9). The repository already has the vocabulary: `unhonored` problems for look rules (`packages/core/src/internal/kits/unhonored.ts`, raised at `graphPrepare.ts:362,381` and `chartRules.ts:25,49` ✅). Extend it to layout rules a solver can't honour.
- **05-C. Mutable schema** (`packages/core/src/Diagram.ts:120–138` ✅, `Object.defineProperty`/`Object.assign` on the annotated schema). `specs/05:44` fixes this ✓.
- **05-D. `Differ` cannot rebase** (§1.3 #6). `Patch.differ` produces index-based patches, so order gestures conflict (2.4.4). Add `Patch.rebase(self: Patch, over: Patch): Option<Patch>`, implementing the predicate, plus a law that it agrees with the predicate on generated pairs.
- **05-E. D2's three inheritance rules are conflated** (`specs/05:168–231`). In D2, _layers_ do not inherit from their parent board, _scenarios_ inherit from the base, and _steps_ inherit from the previous step 🌐. Spec 05's "scenario (D2-inspired)" mixes them. Specify `Story.layer` (fresh), `Story.scenario(base, overrides)` and `Story.step(previous, patch)`. Test each rule with a law over which marks are present.
- **05-F. Stability laws.**
  - `storyLayoutContinuityLaw` (`specs/05:249`) and today's `nearStill` (`packages/testing/src/testing/drawLaws.ts:192` ✅) check a _fixpoint_: the same model drawn with `previous` = its own scene is unchanged. Neither checks _mental-map preservation under small edits_, which is what a story needs.
  - ELK's interactive strategies and `considerModelOrder` 🌐 seed layering, crossing minimisation and placement from the previous coordinates.
  - Add `smallEditSmallMove`: adding or removing one node moves the others by a normalised mean displacement ≤ k (per kit, measured and recorded in `bench/budgets.json`).
- **05-G. `DrawEnv.measure`** (`specs/05:54`) is explicit and good. It contradicts spec 02's silent default (§2.2.6). Align spec 02 to spec 05.
- **05-H. Two homes for the Catalog bridge** (`specs/04:173`, `@effect-diagram/drag/Catalog`, and `specs/05:145`, `Diagram.dragTarget`) (§4.3). Keep only `Diagram.dragTarget`, in core.

#### 2.5.1 Diagram ↔ Visual mapping for all 33 types

The forms ladder (`packages/core/src/Fit.ts` ✅) goes per form, widest first: wrap labels, tighten one density step, then scale, never below `minText`. Every family ends in a rail. Draw budgets are medians in ms (`bench/budgets.json:189–215` ✅).

| Group (kit)   | Types                                                                                                                                                      | Forms and Fit                                                                     | Part.Catalog parts                                    | Look paint / `unhonored`                                                | Stability risk (`nearStill`, small edits)                                                                                           | Visual-mapping requirement (v2)                                                                                                                                                                                                                                                                                            | Budget (ms) |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- | ----------------------------------------------------- | ----------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- |
| Graph (13)    | agentflow, architecture, block (+Grid), c4 (+Grid), class, er, flowchart, requirement, state, usecase, mindmap (+Tree), ishikawa (+Tree), treeview (+Tree) | wide → tall → rail; label wrap feeds node size, which feeds layering (a fixpoint) | nodes, edges, groups, ports, compartments (class, er) | Compartment types refuse a look rule's shape (`graphPrepare.ts:362` ✅) | High: layered crossing minimisation is unstable under one insertion. Needs ELK-like interactive seeding 🌐 and `considerModelOrder` | Ports as first-class anchors with ELK-style `portConstraints` (FREE … FIXED_POS) 🌐. Edges: Stage-1 engine route, Stage-2 rubber band (§2.2.3). Grid (block, c4): track sizing is a fixpoint, bounded like Typst 🌐. Tree subgroup: tidy-tree layout _is_ contour juxtaposition, so use `Envelope`/`beside` (§3.2.1)       | 0.33        |
| Order (7)     | eventmodeling, gantt, gitgraph, journey, kanban, sequence, timeline                                                                                        | wide → rail; time axis compresses before labels wrap                              | lanes, lifelines, messages, bars, cards, commits      | Shared-axis types honour paint only                                     | Medium: kanban and gitgraph reorder under edits                                                                                     | **Sequence:** column gaps are a longest-path problem: label width of a message i → j constrains the sum of gaps between lifelines i and j, so solve on the lifeline DAG, not per adjacent pair 🔶. **Gantt, timeline:** one time scale across rows (Vega-Lite `resolve` 🌐). **Kanban:** fractional order keys (2.4.4)     | 0.22–0.24   |
| Chart (6)     | pie, quadrant, radar, sankey, venn, xychart                                                                                                                | wide → tall; the axis-label width ↔ plot width fixpoint                           | marks, series, axes, legend                           | `unhonored` and `unknown-engine` for charts (`chartRules.ts:25,49` ✅)  | Low for values; high for venn and sankey under topology edits                                                                       | Cross-sibling shared scales (Vega-Lite `resolve: { scale: { y: "shared" \| "independent" } }` 🌐). Axes are a two-pass fixpoint: tick labels → axis width → plot width → ticks. Plot-style data-array marks (§2.5.2)                                                                                                       | 0.13–0.15   |
| Tree (1)      | treemap                                                                                                                                                    | wide → tall                                                                       | cells                                                 | paint only                                                              | **High:** squarified treemaps (Bruls et al. 📚) reshuffle under small value changes                                                 | An ordered or slice-and-dice option for stories, plus the `smallEditSmallMove` law with a treemap-specific bound                                                                                                                                                                                                           | 0.33        |
| Draw only (6) | cynefin, info, packet, railroad, swimlane, wardley                                                                                                         | per type                                                                          | per type                                              | per type                                                                | Low                                                                                                                                 | The types most at risk of becoming one big `customLayout`. Railroad is a box-combinator algebra (each item has up/down/width, as in Tab Atkins' railroad-diagrams 📚), so express it with `beside`/`above`. Swimlanes are concave drop zones (outline hit-tests, §2.4.1). Wardley maps data to position through two scales | 0.13–0.33   |

**`customLayout` must not become the universal escape hatch.**

- Add a metric to `bench/measure.ts`: the share of marks whose position is produced by a declared relation or solver (live identity) rather than by a `customLayout` closure, per type.
- Add the law `visualFoldRoundTrip`: a `Visual` serialised to JSON and decoded yields an `Equal` `Scene`. Closures are allowed only through registered, keyed functions.
- Track both per type. A type that moves to v2 and drops below its v1 share has regressed, even if it looks the same.

#### 2.5.2 Throughput on `bench/measure.ts`

v2 adds a layer: `Visual` nodes → `PreparedVisual` → `Scene`.

- **The risk.** A per-mark `Visual` node with its own box and relations costs about 3× the allocations of today's direct scene building (🔶 estimate: one node object, one box, one prepared record per mark). Today's budgets are 0.13–0.33 ms per draw ✅. `bench/measure.ts` already records "the bytes one draw allocates" for its hot paths ✅.
- **Mitigation:** bulk leaf nodes, `Visual.marks(data, encode)`. One node carries a whole array of leaf marks and a single box, the way Plot's marks take a data array 🌐. Charts, packets and gantt bars use it.
- **Gate:** a budget row `allocBytesPerDraw` per family, ratio 1.5 against today.

### 2.6 Spec 06: Render and Frames

- **06-A. Allocation, not copies.** `worker.ts:63` already transfers (§1.3 #12). The cost is a fresh 1080 × 1920 × 4 = 8,294,400-byte buffer per frame: 3.73 GB allocated per 450-frame reel.
  - Use a ping-pong pool of K = 2 × workers buffers with a release protocol. The main thread transfers each buffer back after encoding. Declare it with `Transferable.Uint8Array` (`workers/Transferable.d.ts:133` ✅) and a collector (`makeCollector`).
  - Law: steady-state allocation per frame < 64 KB.
- **06-B. Double evaluation and substring scan.** `Frames.ts:156` and `:374` both call `timeline.at` ✅, and `:349` scans serialised SVG with `String.includes` ✅. The spec's fix is right ✓. Also make `readAt` reuse the `Scene` from the needs pass through a bounded LRU keyed by tick.
- **06-C. Manifest image sizes under zoom.** A manifest that decodes images at layout size upsamples blurry when the camera zooms in. Use decode size = max over the asset's visible ticks of (display size × camera zoom × device pixel ratio). The camera signal's bounds give the maximum zoom up front.
- **06-D. Grain under `reuse`.** Noise or grain seeded per frame breaks `reuse` (identical consecutive frames are skipped) and flickers on still shots. Seed statically in world space, as Remotion's `random(seed)` is deterministic per seed 🌐. Decide whether grain scales with the camera: in screen space it shimmers on pans, in world space it zooms.
- **06-E. Deduplication across frames.** `RequestResolver` deduplicates within one batch window (`setDelay`). Across frames, add `RequestResolver.withCache` / `asCache`, and `persisted` for disk (`RequestResolver.d.ts` ✅). Prefetch from the manifest so frame 0 doesn't stall.
- **06-F. Time base.** Integer ticks and rational fps (§2.3.3). The `bench/reel.ts` target of < 10 s for 450 frames leaves 22 ms per frame for evaluation, rasterisation and encoding.
- **06-G. `Png.planDefault`** → `Png.layerAuto = Png.layerWasm.pipe(Layer.catchCause(() => Png.layerJs))` (`Layer.d.ts:3256` ✅). The provider is chosen once, at acquisition (§3.2.9).
- **06-H. `let wasmInit`** (`Png.ts:199` ✅) → a scoped layer or `RcRef` ✓, as the spec says.

### 2.7 Spec 07: Ecosystem integrations

- **07-A. `Assets.layerHttp`** (`specs/07:38–63`) as specified is open to SSRF and decoder bombs. The fix has six parts:
  1. **Re-check `allow` on every redirect hop**, with redirects followed manually. Otherwise `allow("https://cdn.ok/…")` → 302 → `http://169.254.169.254/` reaches cloud metadata.
  2. **Resolve DNS yourself.** Reject loopback, link-local, private and unique-local ranges, then connect to the _resolved_ IP. Pinning the IP defeats DNS rebinding.
  3. **Sniff magic bytes against an allowlist** rather than trusting `Content-Type`:
     - PNG `89 50 4E 47 0D 0A 1A 0A`
     - JPEG `FF D8 FF`
     - GIF `47 49 46 38`
     - WebP `52 49 46 46 ?? ?? ?? ?? 57 45 42 50`
     - Reject SVG by sniffing too (`<svg`, `<?xml`), not only by MIME.
  4. **Enforce `maxBytes` on the stream**, not on `Content-Length`.
  5. **Cap decoded pixels** before decoding by reading the PNG IHDR or JPEG SOF dimensions (for example ≤ 64 MP).
  6. **Add each as an `EcosystemLaws` case** against a local test server: redirect to a private IP, mislabelled SVG, a 30k × 30k PNG.
- **07-B. EventLog persistence.** Integer version → HLC (2.4.4). `groupCompaction` exists in `eventlog` ✅. State that compaction must preserve the HLC order of the events it keeps.
- **07-C. LayerRef against `Context.pick`:** see 2.4.7.
- **07-D. `SchemaJITCompiler` and `Otlp*` exist ✅.** `ExecutionPlan` is marked unstable in its own docs ✅. Record "unstable" next to every such dependency in spec 00's matrix, so a minor Effect release that changes them is an expected edit.

---

## 3. Competitor mechanics: matrix and concrete API designs

### 3.1 Matrix

| Cluster                   | Library                          | Mechanism (as verified)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | effect-diagram today or in spec                                                             | Adopt as                                                                                                                                                                         | Reject                                                                                     |
| ------------------------- | -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Relational layout         | **Bluefish** 🌐                  | `Align`, `Distribute`, `StackH`/`StackV`, `Background`, `Arrow`, `Line`, `Group`, `Ref({ name, select })`. Bbox dimensions left/centerX/right/top/centerY/bottom/width/height with `bboxOwners` and an `Inferred` marker. One-pass local propagation; relations resolve in the LCA frame. The paper errors on a write to an owned dimension; the source warns and skips                                                                                                                                                                                                                                                                              | `align`/`distribute`/`surround` without ownership (`specs/02:249–272`)                      | Per-dimension ownership, `Ref` multi-membership (one node in several relations), LCA frames (§3.2.1)                                                                             | Warn-and-skip: raise `LayoutError`                                                         |
| Compositional geometry    | **diagrams** (Haskell), Chalk 🌐 | `Envelope`: the extent along v as a multiple of v. `Trace`: a `SortedList` of signed ray multipliers; `traceV`, `traceP`, `maxTraceV`, `rayTraceV`. `beside`/`juxtapose` keep the first argument's origin; `atop`. Names: `named`, `withName`, `.>`, `.>>` (qualify), `localize`, `Subdiagram`. Chalk: `connect`, `connect_outside`, `connect_perim`                                                                                                                                                                                                                                                                                                 | `Scene.trace` with a single "exact" hit (`specs/02:503`); no qualified names                | `Scene.trace` returning sorted hits with `outermost` by default; `envelope`; `beside(direction)`; `qualify`/`localize` for reusable components                                   | None                                                                                       |
| Typeset diagrams          | **Fletcher 0.6**, CeTZ, Typst 🌐 | Fletcher edges: `label-pos`, `label-side` (auto/flip/center), `label-sep`, `label-angle`, `crossing`/`crossing-fill`, `shift`, `corner-radius`, `marks`, `snap-to`, `extrude`; `bend` and `corner` belong to edge kinds (arc, `"-\|"`). CeTZ coordinates `(a, 50%, b)`, `(a, "\|-", b)`, `bary`, named anchors. Typst iterates layout ≤ 5 times and warns that it "did not converge within five attempts"                                                                                                                                                                                                                                            | `connect` with `route` (`specs/02:347–363`); anchors (`02:281–286`); draw loop of 32 rounds | Edge label placement as data (`labelSide: "auto"` flips to the outside of a bend); crossing gaps; `snapTo`; perpendicular anchors `"\|-"`; bounded fixpoints raising a `Problem` | None                                                                                       |
| Optimisation layout       | **Penrose** 🌐                   | Substance/Style/Domain; `forall … where … with`; `override`/`delete`; `ensure` (hard) and `encourage` (soft); `?` unknowns. Exterior-point penalty method (initial weight 1e3, ×10 per round, stop at 1e-3) around inner L-BFGS                                                                                                                                                                                                                                                                                                                                                                                                                      | None                                                                                        | `ensure`/`encourage` as the vocabulary of an _opt-in_ `Solver` ("beautify"), behind capabilities                                                                                 | As a default: non-convex, seed-dependent, too slow for Stage 1 or speculative drag renders |
| Graph engines             | **ELK**, Dagre, D2, Mermaid 🌐   | ELK `portConstraints` UNDEFINED/FREE/FIXED_SIDE/FIXED_ORDER/FIXED_RATIO/FIXED_POS; INTERACTIVE strategies for layering, crossing minimisation and node placement; `semiInteractive`; `considerModelOrder`; `hierarchyHandling: INCLUDE_CHILDREN`. D2: layers don't inherit, scenarios inherit from the base, steps inherit from the previous step                                                                                                                                                                                                                                                                                                    | `Layout.Engines`; `Solver` (`specs/05:29–39`); `scenario` (`05:168–231`)                    | Port constraints as `Layout.Rule`s; interactive seeding from `previous`; D2's three inheritance rules as three `Story` constructors                                              | ELK inside core's bundle: ship it as a `Solver` layer in its own subpath                   |
| Scripted animation        | **Motion Canvas** 🌐             | `createSignal`/`createComputed`, lazy with dirty flags and a cycle error. Flow: `all`, `any`, `chain`, `sequence(delay)`, `delay`, `waitFor`, `waitUntil(event)`, `loop`                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | `Signal<A>` (`specs/03:157–188`), `Motion.gen`                                              | Lazy computed signals with cycle detection (a `SignalError.Cycle`); `waitUntil(label)` maps to labels                                                                            | Generators that mutate scene nodes as the public model: keep `Signal` pure                 |
| Math animation            | **Manim** 🌐                     | `TransformMatchingShapes` (key = hash of normalised, rounded points), `TransformMatchingTex` (`tex_string`), `key_map`; `align_points` pads null subpaths; `LaggedStart` (`lag_ratio` 0.05), `Succession` (`lag_ratio` 1)                                                                                                                                                                                                                                                                                                                                                                                                                            | Morph by id only; resample to 24 (`tween.ts:26`)                                            | `match: "shape"` as an opt-in matcher; `align_points`-style resampling (§2.3.1); `Motion.stagger({ lagRatio })`                                                                  | Point hashes as _identity_                                                                 |
| Video                     | **Remotion** 🌐                  | `interpolate` with `extrapolateLeft`/`Right`: `extend` (default), `identity`, `clamp`, `wrap`. `Sequence` with `from`/`durationInFrames`; `random(seed)`; `delayRender`/`continueRender`/`cancelRender` with a 30 s timeout                                                                                                                                                                                                                                                                                                                                                                                                                          | Float time; curves clamp                                                                    | Integer ticks; extrapolation modes on `Curve` and `Signal`; seeded randomness as a `Random` service in tests                                                                     | `delayRender`'s global counter: Effect resources and the manifest do this job              |
| Timelines                 | **GSAP** 🌐                      | Position parameter: `"<"` start of previous, `">"` end of previous, `"+="`/`"-="` relative to the timeline's end, labels, `"<25%"`, percentages of the inserted animation. `overwrite: true \| "auto" \| false` (default `false`). Flip: `getState`/`from`, `data-flip-id`                                                                                                                                                                                                                                                                                                                                                                           | `then` with offsets, labels (`specs/03:337–359`)                                            | A position grammar as data (§3.2.7); `overwrite` and `composite` per clip                                                                                                        | String-parsed positions on hot paths; the implicit global timeline                         |
| Layout animation          | **Framer Motion** 🌐             | Projection nodes; `scaleCorrectors`/`addScaleCorrector`; `correctBorderRadius` rewrites radii as percentages; no blanket counter-scaling (children must opt in with `layout`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Morph averages transforms (`tween.ts:62–66`)                                                | The lesson: interpolate geometry, correct only what can't be                                                                                                                     | FLIP transforms as the morph core                                                          |
| Interactive vector        | **Rive** 🌐                      | State machine inputs are deprecated in favour of data binding; 1D and additive blend states; transitions with exit time                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | `between`, `withBranchTransition`                                                           | A 1D blend state is `between` over a scalar; _exit time_: a branch transition may wait for the running clip to reach a mark                                                      | Input triggers as the integration surface                                                  |
| Vector export             | **Lottie** 🌐                    | `interpolateShape` works by index, so in practice it needs equal vertex counts                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | None                                                                                        | An export target only                                                                                                                                                            | Equal vertex counts as a modelling constraint                                              |
| Declarative drag          | **Dragology** (UIST '26) 🌐      | Operators `fixed`, `between`, `closest`, `vary`, `varyFunc`, `custom`, `dropTarget`, `substate`, `switchToStateAndFollow`, `reactTo`. Methods: `onDrop`, `whenFar` (`gap` 50 or `gapIn`/`gapOut`), `withSnapRadius(radius, { transition, chain })`, `withDropTransition`, `withBranchTransition`, `withChaining`, `withFloating`, … `closest({ stickiness, lockPast })`; `between({ interpolation: "delaunay" \| "natural-neighbor", sharpness })` with hull projection; `vary` via COBYLA (`DistanceMinimizer`, warm start, per-parameter px scaling, constraints ≤ 0); transitions default to 200 ms cubic-out; user `operator`/`modifier` classes | IDW `between`; GN `vary`; closed `Node` union (`nodes.ts`)                                  | Hull + Delaunay `between`; `gapIn`/`gapOut`; `lockPast`; a swappable `VarySolver` with COBYLA; open `Drag.custom` operators under the black-box laws (§3.2.5)                    | None of its operators. Its constants are canvas px, so re-express them in screen px        |
| Canvas editors            | **tldraw** 🌐                    | Records store; `ShapeUtil` (`getGeometry`, `component`, `getIndicatorPath`; `indicator` deprecated); `BindingUtil` lifecycle hooks; `StateNode` with `children`/`initial`; `editor.run(fn, { history })`; `markHistoryStoppingPoint`/`squashToMark`/`bailToMark`; `TLCameraOptions` (`zoomSteps`, `constraints`, `wheelBehavior`); `getCulledShapes` over RBush                                                                                                                                                                                                                                                                                      | Board with `Patch` history; flat `Tool`                                                     | Bindings, history marks, hierarchical tools, camera options, a spatial index (§3.2.8)                                                                                            | A mutable editor singleton                                                                 |
| Node editors, whiteboards | XYFlow, Excalidraw, Figma 📚     | XYFlow: handles, `isValidConnection`, `extent: "parent"`, `snapGrid`. Excalidraw: element `version`/`versionNonce` reconciliation; arrow bindings with `focus`/`gap`. Figma: fractional indices for order; per-property last-writer-wins with server authority                                                                                                                                                                                                                                                                                                                                                                                       | `accept`; integer versions                                                                  | `isValidConnection` is `accept` for connect gestures; fractional order keys; bindings carry a `gap`                                                                              | Random-nonce tie-breaking (non-deterministic): use HLC + replica id                        |
| Headless UI               | Zag 🌐, Ariakit 📚               | Zag machines (context, states, transitions, guards, effects); `createLiveRegion({ level, delay })` with `announce`; no shared roving-tabindex helper found 🌐. Ariakit's composite store manages roving focus 📚                                                                                                                                                                                                                                                                                                                                                                                                                                     | None                                                                                        | Tools as machines; an `A11y.Announcer` service; keyboard traversal over drag candidates                                                                                          | None                                                                                       |
| Grammar of graphics       | Plot, Vega-Lite 🌐               | Plot: `fx`/`fy` facets; transforms `binX`, `groupX`, `stackY`, `dodgeY`; marks take whole data arrays. Vega-Lite: `resolve` per channel for scale, axis and legend, `shared` or `independent`. Plot's per-facet independent scales: ❓                                                                                                                                                                                                                                                                                                                                                                                                               | Chart kit with per-chart scales                                                             | `resolve` for sibling charts; data-array marks (§2.5.2)                                                                                                                          | None                                                                                       |
| Effect v4 ecosystem       | `effect@4.2.1` ✅                | `effect/ui` (`Feature`, `UiAtom.share`/`family`, `HtmlSubscription`), `effect/reactivity`, `workers/Transferable`, `eventlog` (`EventLog`, `EventJournal`, `EventLogRemote`, `groupCompaction`), `observability/Otlp*`, `SchemaJITCompiler`, `FiberDiagnostics`, `TestSchema`, `LayerRef`, `ExecutionPlan` (unstable)                                                                                                                                                                                                                                                                                                                                | Specs 04, 06, 07                                                                            | As specified, with the corrections in §1.3 and §5                                                                                                                                | `ExecutionPlan` as a router; STM on 120 Hz paths                                           |

### 3.2 Concrete API designs

All signatures follow the repository's conventions: `dual` with subject first, `Schema.TaggedError` for errors (as `DiagramError` and `AssetError` do ✅), `Context.Service` and `Context.Reference` (`Context.d.ts:196`, `:1806` ✅), and no static members on service classes (PAT-01).

#### 3.2.1 Visual: ownership, cycles, names, envelopes

```ts
// @effect-diagram/scene/Visual
export type Dimension = "left" | "centerX" | "right" | "width" | "top" | "centerY" | "bottom" | "height"

export class LayoutError extends /*#__PURE__*/ Schema.TaggedError<LayoutError>()("LayoutError", {
  reason: Schema.Literals(["Overconstrained", "Cycle", "Unresolved", "NotConverged"]),
  node: Schema.String,
  dimensions: Schema.Array(Schema.String),
  /** Relation ids that claim the dimension (Overconstrained) or form the cycle (Cycle). */
  owners: Schema.Array(Schema.String)
}) {}

/** Every relation states what it writes; `prepare` fails on a second writer of one dimension. */
export interface Claim {
  readonly relation: string
  readonly node: Ref
  readonly dimension: Dimension
}

/** Bluefish's `Ref`: one node may join several relations; they resolve in the members' lowest common ancestor. */
export const ref: (name: string, options?: { readonly select?: (prepared: Prepared) => Box }) => Ref

/** `diagrams`' `.>>`: prefix every name inside, so two instances of a component never clash. */
export const qualify: { (prefix: string): (self: Visual) => Visual; (self: Visual, prefix: string): Visual }
/** Hide the names inside from relations outside. */
export const localize: (self: Visual) => Visual

/** Extent along `direction`, as a multiple of it (`diagrams`' Envelope). */
export const envelope: { (direction: Vector): (self: Prepared) => number; (self: Prepared, direction: Vector): number }
/** Place `that` against `self` along `direction`, touching envelopes, keeping `self`'s origin. */
export const beside: {
  (that: Visual, options: { readonly direction: Vector; readonly gap?: number }): (self: Visual) => Visual
  (self: Visual, that: Visual, options: { readonly direction: Vector; readonly gap?: number }): Visual
}
```

Laws (`VisualLaws`):

- `ownership`: two relations claiming one (node, dimension) fail with `Overconstrained`, naming both.
- `cycle`: an unsolved SCC fails with `Cycle`, listing its members.
- `prepareDeterminism`: permuting independent relations yields an `Equal` `Scene`.
- `localizeSeals`: `localize(qualify(v, p))` exposes no names.
- `cacheSound`: preparing with the cache and without it yields `Equal` scenes over generated edit sequences.

#### 3.2.2 Scene: trace, outlines, spatial index

```ts
// @effect-diagram/scene/Scene
export interface Outline {
  readonly contours: ReadonlyArray<{ readonly points: ReadonlyArray<Point>; readonly closed: boolean }>
  readonly fillRule: "nonzero" | "evenodd"
}

export interface TraceOptions {
  /** `outermost` (default) is `diagrams`' maxTraceV; `first` is the nearest exit. */
  readonly hit?: "outermost" | "first" | undefined
  /** Default: the mark's anchor, else polylabel for non-convex outlines, else the bbox centre. */
  readonly origin?: "anchor" | "polylabel" | Point | undefined
  /** `outer` adds sw/2 / max(|n·d|, 1/miterLimit) so a tip touches the stroke's outer edge. */
  readonly stroke?: "path" | "outer" | undefined
  readonly setback?: number | undefined
}
/** Traced in the mark's local space (t is invariant under affine maps); never NaN; bbox fallback for zero area. */
export const trace: {
  (direction: Vector, options?: TraceOptions): (self: Mark) => Option.Option<Point>
  (self: Mark, direction: Vector, options?: TraceOptions): Option.Option<Point>
}

export interface SpatialIndex {
  readonly search: (box: Box) => ReadonlyArray<string>
  readonly kNearest: (point: Point, k: number, keep?: (id: string) => boolean) => ReadonlyArray<string>
}
/** A packed R-tree (STR bulk load) built once per Stage-2 scene: culling, hit-tests, drag candidate selection. */
export const index: (self: Scene) => SpatialIndex
```

Laws (`SceneLaws`):

- `traceOnBoundary`: the hit lies on the outline within 1e-6 and is the outermost.
- `traceAffine`: tracing a transformed mark equals transforming the trace of the untransformed mark.
- `traceTotal`: no NaN for any mark with finite bounds.
- `indexAgrees`: `search` and `kNearest` equal brute force on generated scenes.

#### 3.2.3 Color

```ts
// @effect-diagram/scene/Color: OKLab, premultiplied, for every N. OKLCH hue paths only on explicit 2-way requests.
export const mix: {
  (
    that: Color,
    t: number,
    options?: { readonly space?: "oklab" | "oklch"; readonly hue?: "shorter" | "longer" }
  ): (self: Color) => Color
  (
    self: Color,
    that: Color,
    t: number,
    options?: { readonly space?: "oklab" | "oklch"; readonly hue?: "shorter" | "longer" }
  ): Color
}
export const mixMany: (colors: Array.NonEmptyReadonlyArray<Color>, weights: ReadonlyArray<number>) => Color
/** CSS Color 4 gamut mapping: chroma reduction in OKLCH until within ΔE_OK 0.02 of the clipped colour. */
export const toGamut: (self: Color, gamut: "srgb" | "p3") => Color
```

Laws:

- `mixContinuous`: ‖mixMany(c, w) − mixMany(c, w′)‖ ≤ L·‖w − w′‖₁.
- `mixOklabAgrees`: `mixMany` with 2 colours equals `mix(…, { space: "oklab" })`.
- `inGamut`: every evaluated paint is inside the target gamut.

#### 3.2.4 Morph

```ts
// @effect-diagram/motion/Morph
export interface MorphOptions {
  /** Paint: OKLab premultiplied (default). OKLCH only for 2-way. */
  readonly space?: "oklab" | "oklch-shorter" | "oklch-longer" | undefined
  /** Correspondence: by id (default), by shape (Manim), or by a key function. */
  readonly match?: "id" | "shape" | ((mark: Scene.Mark) => string) | undefined
  /** `polar` (default): R(θ)·S per input, θ unwrapped against `anchor`. */
  readonly transform?: "polar" | "matrix" | undefined
  readonly rotation?: "shortest" | "literal" | undefined
  /** Index of the input whose angles anchor unwrapping (default 0). */
  readonly anchor?: number | undefined
  /** Arc-length resampling floor in px; corners of both shapes are kept. */
  readonly resample?: number | undefined
  readonly contrast?: { readonly min: number; readonly policy: "hold" | "crossfade" } | undefined
}
/** N-way blend over the UNION of keyed marks; a mark's opacity is the sum of the weights of the inputs that have it. */
export const blend: (
  scenes: ReadonlyArray<Scene.Scene>,
  weights: ReadonlyArray<number>,
  options?: MorphOptions
) => Scene.Scene
```

Laws (`MorphLaws`):

- `noCollapse`: blending a mark with its own rotation by any angle never shrinks its area by more than 1e-9 relative.
- `unionContinuity`: every mark's opacity is continuous in the weights.
- `noBowTie`: a 2-way morph of two simple polygons stays simple at 64 sample points (for star-shaped inputs).
- `contrastNeverBelow(min)`.

#### 3.2.5 Drag

```ts
// @effect-diagram/drag/Drag
/** Screen-px feel; converted with the camera's zoom on every frame. */
export interface FeelConfig {
  readonly admitPx: number // 64
  readonly stickinessPx: number // 8
  readonly farPx: number // 48
  readonly jitterPx: number // 2
  readonly admitMs: number // 120
}
export const Feel: Context.Reference<FeelConfig> = /*#__PURE__*/ Context.Reference<FeelConfig>(
  "~effect-diagram/drag/Feel",
  {
    defaultValue: () => ({ admitPx: 64, stickinessPx: 8, farPx: 48, jitterPx: 2, admitMs: 120 })
  }
)

export interface PointerSample {
  readonly at: Point // screen px
  readonly t: number // ms, monotonic, required
  readonly seq: number
  readonly coalesced?: ReadonlyArray<{ readonly at: Point; readonly t: number }> | undefined
}

export const between: <S, A>(
  targets: ReadonlyArray<Spec<S, A>>,
  options?: {
    readonly interpolation?: "delaunay" | "natural-neighbor" | undefined // default "delaunay", as in Dragology
    readonly sharpness?: number | undefined // weights^sharpness, renormalised
    readonly outside?: "project" | "nearest-edge" | undefined // default "project" onto the hull
  }
) => Spec<S, A>
export const closest: <S, A>(
  targets: ReadonlyArray<Spec<S, A>>,
  options?: { readonly stickiness?: number | undefined; readonly lockPast?: number | undefined }
) => Spec<S, A>
export const whenFar: {
  <S, A>(options: { readonly gapIn: number; readonly gapOut: number }): (self: Spec<S, A>) => Spec<S, A>
  <S, A>(self: Spec<S, A>, options: { readonly gapIn: number; readonly gapOut: number }): Spec<S, A>
}

/** The vary solver as a service: LM (dual 2×2 form, trust region, px scaling) by default; COBYLA as a provider. */
export interface VaryProblem {
  readonly params: ReadonlyArray<number>
  readonly scale: ReadonlyArray<number> // px per unit, per parameter
  readonly residual: (params: ReadonlyArray<number>) => Effect.Effect<readonly [number, number]> // grab point − pointer
  readonly constraints: ReadonlyArray<(params: ReadonlyArray<number>) => number> // feasible when ≤ 0
}
export class VarySolver extends /*#__PURE__*/ Context.Service<VarySolver, {
  readonly solve: (problem: VaryProblem) => Effect.Effect<ReadonlyArray<number>>
}>()("~effect-diagram/drag/VarySolver") {}
export const layerLevenbergMarquardt: Layer.Layer<VarySolver>
export const layerCobyla: Layer.Layer<VarySolver>

/** Open operators: anything with this shape runs under the black-box feel laws. */
export const custom: <S, A>(operator: {
  readonly name: string
  readonly evaluate: (pointer: PointerSample, context: OperatorContext<S, A>) => Match<A>
}) => Spec<S, A>
```

Laws:

- The amended `DragFeelLaws` (§2.4.6), run against `layerLevenbergMarquardt` and `layerCobyla` alike.
- `betweenExactAtVertices`: at a target's own anchor the blend equals that target.
- `betweenFarField`: outside the hull the blend has at most 2 non-zero weights.

#### 3.2.6 Spring, per channel

```ts
// @effect-diagram/motion/Spring
export type Unit = "px" | "rad" | "opacity" | "scale" | "oklab"
export interface Rest {
  readonly value: number
  readonly velocity: number
}
/** Proposed defaults (🔶): px 0.05 / 5 px·s⁻¹; rad 1e-3 / 1e-2; opacity 1/512 / 1e-2; scale 1e-4 / 1e-3; oklab 1e-3 / 1e-2. */
export const rest: Readonly<Record<Unit, Rest>>

export interface Channel {
  readonly key: string
  readonly unit: Unit
  readonly value: ReadonlyArray<number>
  readonly velocity: ReadonlyArray<number>
  readonly target: ReadonlyArray<number>
}
/** Closed form; never snaps; frame-rate independent. */
export const step: { (dtMs: number): (self: Channel) => Channel; (self: Channel, dtMs: number): Channel }
export const isSettled: { (rest?: Rest): (self: Channel) => boolean; (self: Channel, rest?: Rest): boolean }
/** Retarget keeping (value, velocity): C¹ by construction. */
export const retarget: {
  (target: ReadonlyArray<number>): (self: Channel) => Channel
  (self: Channel, target: ReadonlyArray<number>): Channel
}
```

`Player.interrupt` takes `ReadonlyMap<string, ReadonlyArray<number>>`, one velocity vector per channel.

Laws:

- `stepSemigroup`: step(step(s, a), b) ≈ step(s, a + b) within 1e-9.
- `retargetC1`: value and velocity are continuous across `retarget`.
- `curveStartVelocity` (§2.3.2).

#### 3.2.7 Timeline: position grammar, composite, ticks

```ts
// @effect-diagram/motion/Timeline
export type Position =
  | { readonly _tag: "AfterPrevious"; readonly offset: number } // GSAP ">"; associative
  | { readonly _tag: "WithPrevious"; readonly offset: number } // GSAP "<"
  | { readonly _tag: "AtEnd"; readonly offset: number } // GSAP "+=" relative to the timeline's end
  | { readonly _tag: "AtLabel"; readonly label: string; readonly offset: number }
  | { readonly _tag: "Absolute"; readonly at: number }
  | { readonly _tag: "Percent"; readonly of: "previous" | "self"; readonly percent: number } // GSAP "<25%"
export type Composite = "replace" | "add" | "accumulate" // WAAPI
export const add: {
  (
    clip: Clip,
    position?: Position,
    options?: { readonly composite?: Composite; readonly overwrite?: "none" | "auto" | "all" }
  ): (self: Timeline) => Timeline
  (
    self: Timeline,
    clip: Clip,
    position?: Position,
    options?: { readonly composite?: Composite; readonly overwrite?: "none" | "auto" | "all" }
  ): Timeline
}
export const stagger: (clips: ReadonlyArray<Clip>, options: { readonly lagRatio: number }) => Clip // Manim LaggedStart

export type Fps = number | readonly [num: number, den: number]
/** Integer frame sampling: no float drift; boundaries quantised half-open. */
export const atFrame: {
  (frame: number, fps: Fps): <A>(self: Signal<A>) => A
  <A>(self: Signal<A>, frame: number, fps: Fps): A
}
export type Extrapolate = "extend" | "clamp" | "identity" | "wrap" // Remotion
```

Positions are numbers in ms, parsed once at the `Duration.Input` boundary.

Laws:

- `afterPreviousAssociative`.
- `frameExactBoundaries`.
- `noSilentOverlap`.
- `extrapolationModes`, each mode against its definition.

#### 3.2.8 Board: bindings, history, order keys, tools, announcements

```ts
// @effect-diagram/board/Board
/** tldraw's BindingUtil, as data plus a pure reaction: an arrow bound to a node, a label bound to an edge. */
export interface Binding<M> {
  readonly type: string
  readonly from: Part.PartRef
  readonly to: Part.PartRef
  readonly gap?: number | undefined
  /** Called after either end changes; returns the patch that keeps the binding true (or None). */
  readonly react: (model: M, changed: Part.PartRef) => Option.Option<Patch.Patch>
}

/** Group edits into one history entry, or none. */
export const batch: {
  (
    options: { readonly history: "record" | "ignore" | "squash"; readonly mark?: string }
  ): <A, E, R>(self: Effect.Effect<A, E, R>) => Effect.Effect<A, E, R | Board>
  <A, E, R>(
    self: Effect.Effect<A, E, R>,
    options: { readonly history: "record" | "ignore" | "squash"; readonly mark?: string }
  ): Effect.Effect<A, E, R | Board>
}
export const mark: (name: string) => Effect.Effect<void, never, Board>
export const squashToMark: (name: string) => Effect.Effect<void, never, Board>
export const bailToMark: (name: string) => Effect.Effect<void, never, Board>

// @effect-diagram/doc/Order: fractional indices
export type OrderKey = string & Brand.Brand<"OrderKey">
export const keyBetween: (before: Option.Option<OrderKey>, after: Option.Option<OrderKey>) => OrderKey

// @effect-diagram/board/Interaction: tools as hierarchical states (tldraw StateNode, Zag)
export interface ToolState<Ctx> {
  readonly id: string
  readonly initial?: string | undefined
  readonly children?: ReadonlyArray<ToolState<Ctx>> | undefined
  readonly on: (input: Input, context: Ctx) => Transition<Ctx>
}

// @effect-diagram/board/A11y
export class Announcer extends /*#__PURE__*/ Context.Service<Announcer, {
  /** Debounced per level (Zag createLiveRegion's `delay`); the latest message per key wins. */
  readonly announce: (
    message: string,
    options?: { readonly level?: "polite" | "assertive"; readonly key?: string }
  ) => Effect.Effect<void>
}>()("~effect-diagram/board/Announcer") {}
```

Laws (`InteractionLaws`):

- `oneDragOneUndo`.
- `escapeNoHistory`.
- `bindingHolds`: after any edit, every binding's `react` returns `None`.
- `keyBetweenOrdered`: before < keyBetween(before, after) < after.
- `announceRate`: at most one announcement per 250 ms per key.

#### 3.2.9 Layout: capabilities, routing, fallback

```ts
// @effect-diagram/scene/Solver: the interface lives where Visual lives (§4.3); implementations live in layout.
export interface Capabilities {
  readonly honours: ReadonlySet<string> // Layout.Rule tags this solver respects
  readonly interactive: boolean // seeds from `previous` (ELK INTERACTIVE-like)
  readonly incremental: boolean
  readonly deterministic: boolean
  readonly maxNodes?: number | undefined
}
export class Solver extends /*#__PURE__*/ Context.Service<Solver, {
  readonly capabilities: Capabilities
  readonly solve: (request: LayoutRequest) => Effect.Effect<Placed, LayoutError>
}>()("~effect-diagram/scene/Solver") {}

// @effect-diagram/layout/Layout
/** Input-driven routing: the job ExecutionPlan cannot do. */
export const route: (
  routes: ReadonlyArray<
    { readonly when: (request: LayoutRequest) => boolean; readonly solver: Context.Service.Shape<typeof Solver> }
  >,
  otherwise: Context.Service.Shape<typeof Solver>
) => Layer.Layer<Solver>

/** Acquisition-time fallback: the provider is chosen once, when the layer builds. */
export const layerElkOrBuiltin: Layer.Layer<Solver> = layerElkWorker.pipe(Layer.catchCause(() => layerBuiltins))

/** Call-time retry and fallback on failure: ExecutionPlan's real job, typed by its config record. */
export const planElkThenBuiltin = ExecutionPlan.make(
  { provide: layerElkWorker, attempts: 2 },
  { provide: layerBuiltins }
)
// usage: Layout.solve(request).pipe(Effect.withExecutionPlan(planElkThenBuiltin))
// streams: Stream.withExecutionPlan(plan, { preventFallbackOnPartialStream: true })
```

The same shape serves PNG: `Png.layerAuto = Png.layerWasm.pipe(Layer.catchCause(() => Png.layerJs))`.

Laws:

- `capabilitiesHonest`: for every rule tag in `honours`, `VisualLaws` pass with that rule active.
- `routeTotal`: every request reaches exactly one solver.
- `substitution` (§4.4).

### 3.3 What to reject, and why

| Proposal or competitor mechanism                                  | Why it is rejected                                                                                                                                                |
| ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| STM (`TxRef`, `TxPriorityQueue`) for the 120 Hz drag kernel       | In-place mutation is invisible to version checks and not rolled back; yielding bodies livelock; waiters wake on every write; the priority order is fixed (§2.4.3) |
| `ExecutionPlan` as a complexity router or "zero-change" default   | It is error-driven, it provides its layer per call, and it replays partial streams (§1.3 #2–4)                                                                    |
| IDW `between`                                                     | Its far field tends to the mean of every state, and it is inexact unless the gap is exactly 0 (§2.3.1)                                                            |
| Component-wise affine blending                                    | Rotations collapse (§2.3.1)                                                                                                                                       |
| Silent `Context.Reference` default for `TextMetrics`              | The legibility guarantee becomes a guess, and the default is process-global (§2.2.6)                                                                              |
| Bluefish's warn-and-skip on owned dimensions                      | A warning is a pass in a headless suite                                                                                                                           |
| Penrose-style optimisation as the default layout                  | Non-convex, seed-dependent, too slow for speculative drag renders; fine as an opt-in solver                                                                       |
| Framer-style FLIP transforms as the morph core                    | Distorts children and needs per-property correctors; we own the geometry                                                                                          |
| Lottie's equal-vertex constraint; Manim's point hash as identity  | Resampling removes the first; ids are identity, the hash is only a matcher                                                                                        |
| GSAP's implicit global timeline and string positions on hot paths | Hidden mutable state; parsing per sample                                                                                                                          |
| Remotion's `delayRender` counters                                 | Effect resources plus the manifest express readiness without a global counter                                                                                     |
| Excalidraw-style random nonces to break ties                      | Non-deterministic: use HLC + replica id                                                                                                                           |
| `SignedDurationInput`                                             | `Duration.Input` already covers it (§1.3 #5)                                                                                                                      |
| `EngineMetaSymbol`                                                | A private symbol is a secret API (§2.1 01-D)                                                                                                                      |

---

## 4. PAT-19 / PAT-20 audit

### 4.1 Service by service

"Swap cost" means: lines a host writes to replace the provider, _and_ whether every law still runs against the replacement.

| Capability             | Declared as (today ✅ / spec)                                                                    | Providers                 | Swap cost today                                       | Blocking coupling                                                                                                                            | Fix                                                               |
| ---------------------- | ------------------------------------------------------------------------------------------------ | ------------------------- | ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| Text metrics           | `Context.Service` (`text/src/Text.ts:63` ✅); the spec wants a Reference default (`specs/02:35`) | Measured fonts, estimates | ≈ 5 LOC ✓                                             | None today; the spec would add a silent default                                                                                              | Keep the Service (§2.2.6)                                         |
| Look                   | `Look.Current` Reference                                                                         | Themes                    | ≈ 3 LOC ✓                                             | `withOverride` under `merge` (§2.1 01-C)                                                                                                     | An Effect-level override                                          |
| Layout engines, solver | `Layout.Engines`; `Solver` (`specs/05:29–36`)                                                    | Built-ins, ELK, worker    | High                                                  | `groups.ts:36–62` WeakSets (`trusted`, `whole`, `flowEngine`, `detourEngine`) and `held` change behaviour by identity ✅; `EngineMetaSymbol` | `Capabilities` + public metadata; delete the identity sets        |
| Drag engine            | `Drag.start` (`Drag.ts:282–289`, curried)                                                        | One                       | Not swappable _with laws_                             | `DragTesting` reads `Started.memory` (`engine.ts:80–83`) ✅                                                                                  | Black-box laws (§2.4.6)                                           |
| Vary solver            | Hard-coded (`solve.ts`)                                                                          | GN                        | Not swappable                                         | Internal                                                                                                                                     | `Drag.VarySolver` (§3.2.5)                                        |
| PNG rasteriser         | `let wasmInit` (`Png.ts:199`) ✅; `Png.planDefault` (`specs/06:25`)                              | resvg WASM, JS            | Medium                                                | Module state                                                                                                                                 | `Png.layerAuto` via `Layer.catchCause`                            |
| Video encoder          | Missing; `Video.Encoder` (`specs/06:27–49`)                                                      | ffmpeg, WebCodecs, GIF    | Not swappable                                         | Encoding wired into CLI helpers                                                                                                              | As specified ✓                                                    |
| Assets                 | Spec: `RequestResolver`                                                                          | File, HTTP                | ≈ 10 LOC                                              | `layerHttp` safety (§2.7)                                                                                                                    | §2.7 07-A                                                         |
| Persistence and sync   | Integer version (`specs/04:278–282`)                                                             | EventLog                  | ≈ 10 LOC                                              | Ordering                                                                                                                                     | HLC (§2.4.4)                                                      |
| Frame clock            | `Motion.FrameClock` Reference                                                                    | rAF, test, UI             | ≈ 5 LOC ✓                                             | `play.ts:57` `Effect.sleep(16)` ✅                                                                                                           | As specified ✓                                                    |
| Mermaid codecs         | `Mermaid.make`                                                                                   | Per type                  | A wrapped codec fails "not a codec Mermaid.make made" | `core/src/Mermaid.ts:60` module `WeakMap` ✅, read at `:330`, `:345`, `:404`                                                                 | Carry the internals as a public, branded field on the codec value |
| Diagram types          | `Diagram.register`, `Types.layer`                                                                | 33 built-ins + user types | ≈ 10 LOC ✓                                            | None found                                                                                                                                   | None                                                              |

### 4.2 Hidden couplings (none listed in specs 00–07 unless marked)

1. **`packages/core/src/Mermaid.ts:60`:** `const internals = new WeakMap<object, Internals>()`, consulted at `:330`, `:345` and `:404`. An identity side-channel: a host that wraps a codec (logging, caching, a proxy) loses its Mermaid behaviour.
2. **`packages/layout/src/internal/layout/groups.ts:36–62`:** the `flatOf` WeakMap (a memo: fine), plus the `trusted`, `whole`, `flowEngine` and `detourEngine` WeakSets and the `held` array with `note()` (behavioural: not fine). A user-built engine identical in behaviour to a built-in is treated differently.
3. **`packages/drag/src/internal/drag/dragTypes.ts:31,52,65`:** drag candidate generation depends on the built-in rule vocabulary (`Choice.layout`, `Draggable.engines`), and `Target.render` requires `Text.TextMetrics`. Spec 04 names the second (`04:11`) but not the first.
4. **`packages/drag/src/internal/drag/engine.ts:80–83`:** `Started.memory` is exposed so `feel.ts` can read it. This is a test-only backdoor shaping a public type.
5. **`specs/01:144–151` `EngineMetaSymbol`:** a secret API introduced _by the spec_.
6. **`packages/board/src/internal/board/board.ts:64–66`:** the `viewed` WeakMap. `viewAdapterProxyLaw` (`specs/04:418`) targets it ✓. Also the `moves` WeakMap at `:113`.
7. **`packages/types/src/types/flowchart/drawing.ts:58,82`:** a `measures` WeakMap and a one-entry `let last` memo, documented as a PAT-14 exception at `:80`. It is correct only while measure and draw run without a fiber switch between them. Two boards drawing different flowcharts interleaved will thrash it. Record the "no yield between set and read" invariant next to it, or key it by fiber.
8. **Module `let`s:** `flowchart/mermaid.ts:59` (`aliases`) and `scene/src/Color.ts:26` (`table`) are lazy tables, which is fine. `agent/src/internal/agent/refs.ts:20` (`storeSeq`) is a process-global counter, so ids depend on how many stores were made before: non-deterministic across runs and tests. Replace it with a counter in the store's own state.
9. **World-px feel constants:** `memory.ts:18` and the stickiness and far constants. Behaviour depends on the camera, which drag does not import (§2.4.2).
10. **Two Catalog bridges:** `specs/04:173` (`@effect-diagram/drag/Catalog`) and `specs/05:145` (`Diagram.dragTarget`). The first is also a package cycle (§4.3).

### 4.3 Layering contradictions, in plain words

Today's dependencies ✅:

- scene → doc, text
- layout → doc
- motion → doc, scene
- drag → doc, layout, motion, scene, text
- core → doc, drag, grammar, layout, scene, text
- board → core, doc, drag, layout, motion, render, scene, text

`docs/layout.md` puts drag _below_ core.

1. **scene ↔ layout.** Spec 02 has scene's Stage 1 read `Layout.Solver` (`specs/02:24`) while layout provides the `Visual.graph` bridge (`02:4`). As written, scene would import layout and layout would import scene.
   - Proposal: the solver's _interface_ moves into scene, so layout may now import scene, because it implements scene's solver interface.
   - Scene never imports layout.
2. **drag ↔ core.** `specs/04:173` places a Catalog bridge in drag that builds targets "for any `Diagram<M>` through public `Drag` + `Diagram` APIs". Drag would import core while core already imports drag.
   - Keep the bridge only in core (`Diagram.dragTarget`, `specs/05:145`).
   - Drag stays generic over `Target<S, A>`.
3. **drag → motion, sideways.** `README:34` makes Motion and Drag peers in Layer 3. `Drag.withDropTransition(Motion.TransitionOptions)` imports sideways.
   - Move transition options and spring configuration down into Layer 2 (`Spring`, `Curve`).
   - Drag may then import Spring, because both Motion and Drag animate with it, and neither imports the other.
4. **Camera's home** differs between `README:34` (Motion) and `specs/03:190` (scene).
   - Proposal: scene. Board and the renderers need a camera without motion.
5. **Morph (L2) and Motion (L3) share a package.** The layers test works per package, so nothing stops Morph from importing Motion inside `@effect-diagram/motion`.
   - Either split out `@effect-diagram/morph`, or add a module-level import rule inside the package.

### 4.4 Substitution laws: PAT-20 made executable

- **Provider substitution.** For every service S with providers P₁…Pₙ, the law suite for S runs once per provider:
  - `DragFeelLaws` × {LM, COBYLA} × {built-in engine, any future engine}.
  - `VisualLaws` × every `Solver`, restricted to the rules in its `capabilities.honours`.
  - `RenderLaws` × {WASM, JS}.

  A provider that cannot run the suite is not swappable, whatever its LOC.
- **Wrapping.** For every public value v and its forwarding proxy p(v) (or `{ ...v }` for data), every public function f gives f(v) ≡ f(p(v)). Run it over codecs, engines, view adapters and scenes. This law catches items 1, 2 and 6 of §4.2.
- **Fold.** A `Visual` serialised to JSON and decoded compiles to an `Equal` `Scene` (§2.5.1). It catches closures smuggled into the tree.

---

## 5. Effect 4.2.1 idiom and performance audit

### 5.1 Usage table

| Spec usage                                                    | Verdict | 4.2.1 idiom                                                                                         | Evidence ✅                                       |
| ------------------------------------------------------------- | ------- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| `Effect.retryTransaction`                                     | ✗       | `Effect.tx` + `Effect.txRetry`                                                                      | `Effect.d.ts:21924`, `:21962`                     |
| `TxPriorityQueue` keyed by pointer distance                   | ✗       | A static spatial index + `Queue`                                                                    | `TxPriorityQueue.d.ts:78`, `.js:273`              |
| `TxSubscriptionRef` for previews                              | ✗       | `PubSub.sliding({ capacity: 1, replay: 1 })` or a polled `SubscriptionRef`                          | `TxSubscriptionRef.js:69–71`, `PubSub.d.ts:427`   |
| `TxRef` + `TxPubSub` for the Board document and events        | ✓       | Immutable values only; commit by version CAS; `accept`/`draw` outside                               | `TxPubSub.js:80`                                  |
| `SynchronizedRef` around `accept` + `draw`                    | ~       | Only if `accept` is pure and fast; otherwise optimistic CAS                                         | none                                              |
| `ExecutionPlan` for routing and defaults                      | ✗       | A router layer; `Layer.catchCause`; `ExecutionPlan` only for call-time fallback                     | `ExecutionPlan.d.ts:87–99`, `executionPlan.js:76` |
| `Stream.withExecutionPlan` for frames                         | ~       | Always `preventFallbackOnPartialStream: true`                                                       | `Stream.d.ts:8798`                                |
| `Context.Reference` for `TextMetrics`                         | ✗       | `Context.Service`                                                                                   | `Context.js:674–687`                              |
| `Context.Reference` for `Look`, `Feel`, `FrameClock`, presets | ✓       | Defaults are process-global; keep them pure constants                                               | `Context.d.ts:1806`                               |
| `Context.pick` pinning + `LayerRef` hot reload                | ✗       | Hot-reloadable values are state (`SubscriptionRef` in a service)                                    | `Context.d.ts:1725`, `LayerRef.d.ts:40–60`        |
| `HtmlSubscription.onMediaQuery` → Reference                   | ✗       | `MediaQueries.listen` → a `SubscriptionRef` service; `onMediaQuery` inside `effect/ui` programs     | `HtmlSubscription.d.ts:586–657`                   |
| `Differ<M, Patch>` for rebase                                 | ✗       | `Differ` for diff and apply; a separate `Patch.rebase` with the §2.4.4 predicate                    | `Differ.d.ts:28–33`                               |
| `Optic.Optional` for `Diagram.at`                             | ✓       | Good fit                                                                                            | `Optic.d.ts:342`                                  |
| `Newtype`                                                     | +       | Brand `ScreenPx`, `WorldPx`, `Ms`, `Tick`: stops the world-vs-screen bugs of §2.4.2 at compile time | `Newtype.d.ts`                                    |
| `FiberDiagnostics` for zero-leak laws                         | ✓       | It is a `Supervisor`: provide it in law runs only                                                   | `FiberDiagnostics.d.ts`                           |
| `workers/Transferable`                                        | ✓       | `Transferable.Uint8Array` + `makeCollector`; add the return-to-pool protocol                        | `workers/Transferable.d.ts:133`                   |
| `RequestResolver` for assets                                  | ~       | Add `withCache`/`asCache` across frames; `persisted` for disk; `batchN` for ELK batches             | `RequestResolver.d.ts`                            |
| `Duration.Input` on per-sample APIs                           | ✗       | Parse at the boundary; `number` ms kernels                                                          | `Duration.d.ts:118`                               |
| `TestSchema`                                                  | ✓       | `Asserts`/`Decoding`/`Encoding` for every `SpecSchema` round-trip law                               | `testing/TestSchema.d.ts`                         |

### 5.2 When to use STM: a decision rule

Use `Effect.tx` only when all four hold:

1. Two or more refs must change atomically.
2. The body is short, synchronous, and does not yield.
3. Writes are rare (human rates, well under 1 kHz) and readers tolerate re-runs.
4. Every value is immutable, so `Object.is` change detection is sound.

Otherwise, use a single-owner fiber with a mailbox.

- The drag kernel fails rules 2, 3 and 4.
- The Board document passes all four.
- `awaitSettled` passes, if `status` is written only on change.

### 5.3 PAT-04 kernel twins

Every public, Effect-typed or `Duration`-typed API on a per-frame or per-element path gets a plain `number` twin. The public API is a thin adapter over it.

| Public                         | Kernel twin                                      |
| ------------------------------ | ------------------------------------------------ |
| `Signal.at(Duration.Input)`    | `Signal.sample(ms: number)`, `Signal.atFrame`    |
| `Spring` (Effect clock)        | `Spring.step(channel, dtMs)` (pure)              |
| `Morph.blend` (Effect options) | `blendInto(out, scenes, weights)` (preallocated) |
| `Scene.trace`                  | Already pure; keep it allocation-free            |
| Drag kernel                    | Mutable `Memory`, owned by one fiber (§2.4.3)    |

### 5.4 Bundle hazards

- **PAT-01 for services.** A `class Solver extends Context.Service` with static `layerElk` would drag ELK into every bundle that touches `Solver`. Keep providers as module-level `/*#__PURE__*/` constants in their own subpaths (`@effect-diagram/layout/Elk`).
- **Heavy Reference defaults.** A `Context.Reference` whose default thunk closes over heavy data (a full `Look.standard` with fonts) is bundled wherever the Reference is imported. Keep defaults small, or make heavy ones lazy imports behind a layer.

### 5.5 Layer gotchas the specs rely on

- `Layer.merge` siblings build against the same input and never see each other (§2.1 01-C).
- An `ExecutionPlan` step's layer is provided per invocation (`executionPlan.js:76`). Memoise expensive providers outside the plan, or use `Layer.catchCause` at acquisition.
- `LayerRef` caches a _built_ layer in an `RcRef` and rebuilds on `invalidate`. Consumers must re-read through `LayerRef.get` or `contextEffect`. Anything captured earlier, such as via `Context.pick`, is stale.
- `Layer.unwrap` (`Layer.d.ts:1402`) is the idiom for choosing a layer from configuration at build time. `Layers.*` presets (`specs/01:162–170`) should use it rather than a plan.

### 5.6 Testing idioms

- **Required timestamps.** With `TestClock`, every `PointerSample.t` is explicit, so tests never divide by a zero dt.
- **Black-box observation.** Drag laws consume the `Preview` stream (`Stream.take`, `Stream.runCollect`). No law imports an `internal/` path; lint can enforce this for `packages/testing`.
- **Zero-leak checks.** `FiberDiagnostics` in `escape` and `boardScopeZeroLeakLaw`.
- **Determinism.** Every random choice in laws and renders comes from a seeded `Random` service, so a failing seed replays.

---

## 6. Spec patch checklist

P0: a law is false, a named API does not exist, or a package cycle is introduced. P1: correctness or swappability, without which a law is weak. P2: quality, coverage and hygiene.

### P0

| ID    | Where                                          | Change                                                                                                                                                                                                                       | Proven by                                                          |
| ----- | ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| P0-01 | `specs/04:168`, `04:375`                       | Replace `Effect.retryTransaction` with `Effect.tx` + `Effect.txRetry` over a `TxRef<Status>` written only on change                                                                                                          | Type-checks; `awaitSettled` law under `TestClock`                  |
| P0-02 | `specs/04:164–167`, `04:370–373`               | Replace the STM drag kernel with the single-owner actor of §2.4.3. Keep STM for the Board document with version CAS; `accept`/`draw` outside the transaction                                                                 | `fresh`, `order`, `escape`; a 120 Hz soak with no growth in memory |
| P0-03 | `specs/04:399–409`                             | Rewrite the feel laws black-box over `Preview` with `pointerSeq` (§2.4.6); amend `still`, `order`, `rebase`; add `fresh`, `jitter`, `zoomInvariance`, `rateInvariance`; add flick, reversal, jitter and coalesced generators | Laws run against two vary solvers                                  |
| P0-04 | `specs/05:27–39`, `01:162–170`, `06:25`        | Fix the `ExecutionPlan` type; routing via `Layout.route` + `Capabilities`; acquisition fallback via `Layer.catchCause`; `preventFallbackOnPartialStream: true` on streams                                                    | `routeTotal`, `capabilitiesHonest`                                 |
| P0-05 | `specs/02:24`, `02:4`                          | Break scene ↔ layout: the `Solver` interface lives in scene, implementations in layout                                                                                                                                       | Layers test with no exceptions                                     |
| P0-06 | `specs/04:173`                                 | Delete the drag/Catalog bridge; keep `Diagram.dragTarget` in core (`05:145`)                                                                                                                                                 | Layers test                                                        |
| P0-07 | `specs/03:112–147`, `02:456–462`, `02:511–523` | Morph: union marks with opacity Σwᵢ; polar transforms; OKLab premultiplied for every N; `bestTurn` with reversal; replace `colorMixLaw` with `mixContinuous` + `mixOklabAgrees`                                              | `noCollapse`, `unionContinuity`, `noBowTie`, `mixContinuous`       |
| P0-08 | `specs/03:464–472`                             | Semigroup law for the non-snapping `step` only, with `isSettled` separate; smoothstep residual in `sprung`; associativity only for `AfterPrevious`                                                                           | `stepSemigroup`, `curveStartVelocity`, `afterPreviousAssociative`  |
| P0-09 | `specs/02:35`                                  | `TextMetrics` stays a `Context.Service` (or fingerprint + renderer check)                                                                                                                                                    | A legibility law fails without fonts                               |
| P0-10 | `specs/04:376–379`, `04:278–282`, `07`         | The rebase predicate of §2.4.4; HLC ordering for persistence and sync                                                                                                                                                        | `rebase` (amended); a two-replica convergence law                  |
| P0-11 | `specs/07:38–63`                               | `layerHttp`: re-check `allow` per redirect, resolve and pin IPs, sniff magic bytes, stream `maxBytes`, cap pixels                                                                                                            | `EcosystemLaws` against a local server                             |

### P1

| ID    | Where                                   | Change                                                                                                                                                                     | Proven by                                                     |
| ----- | --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| P1-01 | `specs/02:24`, `02:249–313`             | Per-dimension ownership and `LayoutError`; Tarjan SCC; LCA frames; `BoxConstraints`; relayout boundaries; cache key with `Equal` on hit; closure props keyed and versioned | `ownership`, `cycle`, `prepareDeterminism`, `cacheSound`      |
| P1-02 | `specs/02:503`, `sceneTypes.ts:149,178` | `Scene.trace` options (§3.2.2); multi-contour `Outline` with a fill rule; non-scaling strokes                                                                              | `traceOnBoundary`, `traceAffine`, `traceTotal`                |
| P1-03 | `specs/02:347–363`, `02:392–436`        | Stage-1 engine routes with Stage-2 rubber band; `compileSync` typed to refuse async solvers                                                                                | `connectAttachedLaw`                                          |
| P1-04 | `specs/03:157–188`, `06`                | `Signal.sample(ms)`; integer ticks; rational fps; `atFrame`; extrapolation modes                                                                                           | `frameExactBoundaries`                                        |
| P1-05 | `specs/03:190–226`, `README:34`         | Camera in scene; log-zoom or van Wijk–Nuij; anchored zoom                                                                                                                  | `zoomAnchorLaw`                                               |
| P1-06 | `specs/03:447–450`                      | `Player.interrupt` with per-channel velocity vectors                                                                                                                       | `retargetC1`                                                  |
| P1-07 | `specs/04:143–154`                      | Required `PointerSample { at, t, seq, coalesced }`; least-squares velocity                                                                                                 | `rateInvariance`                                              |
| P1-08 | `specs/04:49–127`                       | `Drag.Feel` in screen px; `whenFar({ gapIn, gapOut })`; `between` with hull + Delaunay; `closest({ lockPast })`; `Drag.VarySolver` (LM dual + COBYLA); one tolerance       | `zoomInvariance`, `betweenExactAtVertices`, `betweenFarField` |
| P1-09 | `specs/04:177–223`, `04:414`            | Hierarchical tools; `Board.batch` and history marks                                                                                                                        | `oneDragOneUndo`, `escapeNoHistory`                           |
| P1-10 | `specs/04:384–393`, `07:92`             | `MediaQueries.listen` into a `Motion.Preferences` service; hot-reloadable values as state, not pinned context                                                              | A UI test toggling the media query mid-animation              |
| P1-11 | `specs/05:168–231`                      | D2's three inheritance rules as `Story.layer`, `Story.scenario` and `Story.step`                                                                                           | `StoryLaws` over mark presence                                |
| P1-12 | `specs/06:9–16`, `03:379–393`           | Buffer pool with a return protocol; manifest sizes at maximum zoom; static grain seed; `RequestResolver.withCache`; correct the copy premise                               | Steady-state allocation law; `reuse` with grain on            |
| P1-13 | `specs/01:144–151`, `01:83`             | `EngineMetaSymbol` → public metadata; remove the Mermaid WeakMap and the `groups.ts` identity sets; brand IR with an own field; lint against spreads of branded values     | Wrapping law (§4.4)                                           |
| P1-14 | `specs/05:29–36`                        | Effect engines solved concurrently or batched (`batchN`), not serially                                                                                                     | A bench row with an async solver                              |

### P2

| ID    | Where                                                                     | Change                                                                                        | Proven by                                             |
| ----- | ------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| P2-01 | `specs/03:337–359`                                                        | `composite` and `overwrite` per clip; `stagger({ lagRatio })`                                 | `noSilentOverlap`                                     |
| P2-02 | `specs/03:112–147`                                                        | Contrast-safe morphs                                                                          | `contrastNeverBelow`                                  |
| P2-03 | `specs/02`, `04`                                                          | `Scene.index` (R-tree) for culling, hit-tests and drag candidates                             | `indexAgrees`                                         |
| P2-04 | `specs/04:384–393`                                                        | `A11y.Announcer` with debounce; keyboard drag over candidates                                 | `announceRate`; a keyboard-only drag law              |
| P2-05 | `specs/00`                                                                | Counts: 98 References, 101 imported subpaths; mark `ExecutionPlan` and other unstable modules | Recount script                                        |
| P2-06 | `specs/01:90`                                                             | Drop `SignedDurationInput`; validate finite and non-negative where required                   | Schema tests                                          |
| P2-07 | `specs/01`                                                                | `Newtype` brands for `ScreenPx`, `WorldPx`, `Ms`, `Tick`                                      | Type tests                                            |
| P2-08 | `specs/04`, `05`                                                          | Fractional order keys for order gestures; `Patch.rebase`                                      | `keyBetweenOrdered`; rebase agrees with the predicate |
| P2-09 | `specs/04`                                                                | The chain stack and round-trip law                                                            | `chainRoundTrip`                                      |
| P2-10 | `specs/02:303–313`, `05`                                                  | `customLayout` share metric; `visualFoldRoundTrip`                                            | Bench row; law                                        |
| P2-11 | `specs/05` (charts)                                                       | `resolve` for shared scales; two-pass axis fixpoint                                           | Chart laws                                            |
| P2-12 | `specs/05:249`, `testing/drawLaws.ts:192`                                 | Longest-path sequence columns; `smallEditSmallMove` per kit                                   | Per-kit bounds in `bench/budgets.json`                |
| P2-13 | `bench/budgets.json`                                                      | `allocBytesPerDraw` per family; bulk leaf nodes `Visual.marks`                                | Bench gate                                            |
| P2-14 | `packages/agent/src/internal/agent/refs.ts:20`, `flowchart/drawing.ts:82` | Per-store counter; document or key the one-entry memo                                         | A determinism test across two runs                    |

---

## Appendix A. Open questions (❓)

1. Does resvg honour `vector-effect="non-scaling-stroke"` in the PNG path? If not, non-scaling strokes must be resolved to geometry before rasterising.
2. Does Plot support per-facet independent scales? It matters only if a `Chart.facet` wants to copy Plot rather than Vega-Lite.
3. Is any competitor's drag feel measured in screen px? Dragology's constants appear to be canvas px. If a published study gives screen-px thresholds for admission or stickiness, the defaults in §3.2.5 should cite it instead of today's values.
