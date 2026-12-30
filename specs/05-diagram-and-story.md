# Spec 05: Composable `Diagram` Builder, `Layout.route` & Solvers, `Story` (`layer`/`scenario`/`step`) & `Agent` Animation Verbs

- **Phase:** 3
- **Governs:** `@effect-diagram/layout` (`Layout`, `route`, `layerBuiltins`, `layerElkWorker`, `Visual.graph`/`track`), `@effect-diagram/core` (`Diagram`, `DrawAttempt`, `Story`), `@effect-diagram/types`, `@effect-diagram/agent`, `@effect-diagram/cli`, `apps/cli`, `@effect-diagram/testing` (`StoryLaws`)
- **Module Curation Sheet:** [curation/03-diagram-layout-and-render.md](curation/03-diagram-layout-and-render.md) (complete `layout`/`core` audit & zero-ellipsis signatures)
- **Status:** Ready (updated with all audit findings + Golden Program seam refinement `S6`)

## 1. Motivation & Baseline Defects

1. **Mutated Schema functions (`packages/core/src/Diagram.ts:125-138`):** Mutating a cloned Schema function via `Object.defineProperty`/`Object.assign` breaks standard Effect Schema combinators.
2. **Naming & layering bugs:** `Diagram.Context` shadows `effect/Context`; `Mermaid.ts:60` uses a hidden module `WeakMap`; putting `Solver` inside `layout` causes a `scene ↔ layout` cycle; putting a Catalog bridge in `drag` causes a `drag ↔ core` cycle.
3. **Serial async layout & mistyped `ExecutionPlan`:** `packages/core/src/internal/run/draw.ts:36-70` runs `EffectEngine` subgraphs serially in a 32-round retry loop; `ExecutionPlan` cannot route by input complexity (it only falls back on error and rebuilds layers per call).
4. **Conflated story inheritance & weak stability laws:** D2 distinguishes `layer` (fresh), `scenario` (inherits base), and `step` (inherits previous); `nearStill` only tests fixpoint stability on an unchanged model rather than mental-map stability under small edits.
5. **Unmeasured `Visual` migration cost:** Naive per-mark `Visual` nodes risk 3× allocation regressions on `bench/measure.ts` (0.13–0.33 ms budgets), and unconstrained `customLayout` could become a backdoor defeating live relations.

## 2. Normative Public API

### 2.1 Layout Solvers, Input Routing & Fallbacks (`@effect-diagram/layout/Layout`, P0-04, P0-05, P1-14)

The `Solver.Solver` service interface + `Capabilities` live beside the engines (`@effect-diagram/layout/Solver`, Spec 02 §3.1). `@effect-diagram/layout` implements providers and clean routing/fallback combinators:

```ts
/** Registers all built-in pure engines into `Layout.Engines` and provides `Solver.Solver` (`PAT-14`, zero global registration). */
export const layerBuiltins: Layer.Layer<Solver.Solver>

/** Separate subpath (`@effect-diagram/layout/Elk`) so ELK never bloats core bundles (`PAT-01`). */
export const layerElkWorker: Layer.Layer<Solver.Solver, LayoutError>

/** Input-driven routing (`PAT-20`, `S6`): accepts `Layer`s directly and builds each route once in scope! */
export const route: <E1, R1, E2, R2>(
  routes: ReadonlyArray<{
    readonly when: (request: Solver.Request) => boolean
    readonly layer: Layer.Layer<Solver.Solver, E1, R1>
  }>,
  otherwise: Layer.Layer<Solver.Solver, E2, R2>
) => Layer.Layer<Solver.Solver, E1 | E2, R1 | R2>

/** Acquisition-time fallback: provider chosen once when the layer builds. */
export const layerElkOrBuiltin: Layer.Layer<Solver.Solver> = /*#__PURE__*/ layerElkWorker.pipe(
  Layer.catchCause(() => layerBuiltins)
)

/** Call-time retry & fallback on transient solver error (properly typed ExecutionPlan!). */
export const planElkThenBuiltin = /*#__PURE__*/ ExecutionPlan.make(
  { provide: layerElkWorker, attempts: 2 },
  { provide: layerBuiltins }
)
```

- **Capability honesty & `unhonored`:** When a model or drag gesture uses a `Layout.Rule` tag NOT in `solver.capabilities.honours`, draw reports an `unhonored` `Problem` (and `DragTarget.make` refuses or degrades unsupported layout gestures cleanly).
- **Concurrent / batched async solving (P1-14):** Independent nested subgraphs solve concurrently via `Effect.forEach(..., { concurrency: "unbounded" })` or a `RequestResolver` with `batchN` (never serially!).
- **ELK-style interactive seeding & port constraints:** Solvers with `capabilities.interactive === true` seed layering, crossing minimization, and placement from `previous` coordinates (`considerModelOrder`); ports are first-class anchors with `Port` rules (`side`, `order`, `offset`; `free` where the solver may choose the side).

### 2.2 Immutable, `Pipeable` `Diagram<M, E>` Struct, `DrawAttempt` & `DragTarget.make` (`@effect-diagram/core/Diagram`, P0-06 & P0-09)

```ts
export const TypeId = "~effect-diagram/core/Diagram" as const
export type TypeId = typeof TypeId

/** What a drawing gets for one attempt, explicit (contract C1 v2, `test/contracts/drawing.ts`). */
export interface DrawAttempt {
  readonly look: Look.Look
  readonly style: Look.Resolved
  readonly width: number | undefined
  readonly measure: Text.Measure
  readonly settings: Layout.Settings
  readonly engines: ReadonlyArray<Layout.Engine>
  /** The last drawing of this diagram, given to the attempt that drew it; `undefined` on a first draw (contract C1). */
  readonly previous: Visual.PreparedVisual | undefined
  /** What the form's `needs` worked out for this attempt (`Fit.Need.prepared`). */
  readonly prepared?: unknown
}

/** One pass: a drawing waits where it must, on an engine, the solver or a visual's custom layout. */
export interface Drawing<in M, R = never> {
  (model: M, attempt: DrawAttempt): Effect.Effect<Picture, Solver.LayoutError | Kernel.BudgetExceeded, R>
}

export interface Diagram<M, E = M> extends Drawable<M>, Pipeable.Pipeable, Inspectable.Inspectable {
  readonly [TypeId]: TypeId
  /** The underlying Effect Schema codec — never mutated, safe for all Schema combinators. */
  readonly schema: Schema.Codec<M, E>
  readonly catalog: Part.Catalog
  readonly collections: ReadonlyArray<Part.Keying & { readonly id: string }>
  readonly guide: Guide<M>
  readonly table: Option.Option<Data.Table>
  readonly drag: Option.Option<Drag.Override<M>>
  readonly codes: ReadonlyArray<Problem.TypeCodeInfo>
  readonly part: <K extends Part.Collections<M>>(collection: K, id: string) => Part.Ref
  readonly at: <K extends Part.Collections<M>>(collection: K, id: string) => Optic.Optional<M, Part.ElementOf<M, K>>
  /** Type-safe `Part.Select` builder: autocompletes user model fields while compiling to plain JSON `Part.Select` (zero hardcoded fields). */
  readonly select: <K extends Part.Collections<M>>(
    collection: K,
    options?: {
      readonly where?:
        | Partial<{ readonly [F in keyof Part.ElementOf<M, K>]: Part.Test | Part.ElementOf<M, K>[F] }>
        | undefined
      readonly ids?: ReadonlyArray<string> | undefined
      readonly class?: string | undefined
      readonly role?: (typeof Part.MARK_ROLES)[number] | undefined
    }
  ) => Part.Select
  /** Standard `effect/Differ` for this diagram's model (`Patch.differ(this)`). Rebase uses `Patch.rebase`. */
  readonly differ: Differ.Differ<M, Patch.Patch>
}

/**
 * The ONE Catalog bridge (`PAT-19`, P0-06 — zero `drag ↔ core` cycle):
 * builds a public `DragTarget<M>` (a `Drag.Target<M, Choice, Text.TextMetrics, never>`, its render a `Scene`) from any
 * `Diagram<M, E>` using `Patch.differ` and `Solver.capabilities.honours`. Dual; frozen as contract C2
 * ([`test/contracts/diagram.ts`](../packages/effect-diagram/test/contracts/diagram.ts)), `Choice` being core's.
 */
export const dragTarget: {
  <M>(options?: DragTargetOptions<M>): <E>(diagram: Diagram<M, E>) => DragTarget<M>
  <M, E>(diagram: Diagram<M, E>, options?: DragTargetOptions<M>): DragTarget<M>
}
```

- **`Diagram.draw` (`dual` + `Effect.fn`):** Declares `R = Text.TextMetrics` (explicit `Context.Service`, P0-09), reads `Look.Current`, `Layout.Engines`, optional `Solver.Solver`, and `Kernel.Budget`, returns `Drawn` holding `{ prepared: Visual.PreparedVisual, scene: Scene.Scene, problems, form }`, and separates typed `DrawError` from defects (use `Diagram.drawTotal`/`drawUnknown` for untrusted agent input).
- **`Mermaid` codec cleanup (`PAT-19`, P1-13):** Replace `packages/core/src/Mermaid.ts:60`'s module `WeakMap` with a public branded field on the codec value so wrapped/proxied codecs keep working identically.

### 2.3 All 33 Built-In Types Mapped Cleanly to `Visual` (P2-10, P2-11, P2-12, P2-13)

| Kit (count)    | Types                                                                                                              | Key v2 `Visual` & Layout Requirements                                                                                                                                                                                                 |
| -------------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Graph (13)** | agentflow, architecture, block, c4, class, er, flowchart, requirement, state, usecase, mindmap, ishikawa, treeview | Ports as first-class anchors with `Port` rules; ELK-like interactive seeding; Stage-1 engine route + Stage-2 rubber-band; bounded track-sizing fixpoints (block, c4); tidy trees via `Envelope`/`beside`                              |
| **Order (7)**  | eventmodeling, gantt, gitgraph, journey, kanban, sequence, timeline                                                | **Sequence:** longest-path DAG solver for lifeline column gaps (message `i -> j` label width constrains sum of intermediate gaps); **Gantt/Timeline:** shared time scale via Vega-Lite `resolve`; **Kanban:** fractional `OrderKey`s  |
| **Chart (6)**  | pie, quadrant, radar, sankey, venn, xychart                                                                        | Cross-sibling scale resolution (`resolve: { scale: { x?: "shared" \| "independent", y?: "shared" \| "independent" } }`); bounded two-pass axis fixpoint (ticks → axis width → plot width → ticks); bulk **`Visual.marks`** leaf nodes |
| **Tree (1)**   | treemap                                                                                                            | Ordered / slice-and-dice story mode alongside squarified mode (`smallEditSmallMove` bound)                                                                                                                                            |
| **Draw (6)**   | cynefin, info, packet, railroad, swimlane, wardley                                                                 | Railroad via `beside`/`above` combinator algebra; Swimlanes with multi-contour outline hit-tests (concave zones); Packet via `Visual.marks`; Wardley via two shared scales                                                            |

- **Anti-backdoor & perf gates (`bench/measure.ts`):**
  1. Track the share of marks positioned by declared relations/solvers vs. `customLayout` closures per type (no type may regress below its v1 live-relation share).
  2. Enforce `allocBytesPerDraw` per family with budget ratio `<= 1.5x` against v1 baseline (achieved via `Visual.marks` bulk leaf nodes!).

### 2.4 Diagram Storyboard with D2's Three Inheritance Rules (`@effect-diagram/core/Story`, P1-11)

Cleanly separate D2's three inheritance rules instead of conflating them:

- **`Story.layer(name, diagram, model)`:** Fresh independent board — inherits **nothing** from the parent/base model.
- **`Story.scenario(name, override, options?)`:** Named variant inheriting strictly from the **base** model (applying `Patch | (base: M) => M` + optional `Look.Override`, auto-diffed via `Patch.differ`).
- **`Story.step(change, options?)` / `Story.stepAt(optic, fn, options?)`:** Progressive animation beat inheriting strictly from the **previous step's** model and `PreparedVisual` (Stage-1 memoization + interactive seeding for mental-map continuity!).
- Compiles strictly via public `Diagram` + `Visual` + `Motion` into `CompiledStory { timeline, prepared, scenes, problems, audit }` (`R = Text.TextMetrics`), with JSON-serializable `Story.SpecSchema` for Agents, MCP, AG-UI, and CLI (`animate`, `film` verbs).
- **How a story films (restated at M6 to what is built):** `Story.compile(story).timeline` is a `Motion.Timeline`, so it films as any timeline does (`Frames.stream` into `Video.encode`, as G2 does). The agent's `animate` verb takes a story's entries (`AnimateParams.story`) and answers with its labels, length, audit and keyframes, over RPC, the toolkit, MCP and AG-UI. The CLI's `render` takes a story's JSON (`Story.SpecSchema`: an object with `base` and `entries`) wherever it takes a diagram, and writes its frames or its video, all in one frame: the widest entry's width by the tallest's height, each entry at its own scale in the middle (`Motion.inViewport` with `fit: "none"`), since each entry is drawn at its own size and a film's frames share one ([`CliRender.test.ts`](../packages/cli/test/CliRender.test.ts) "a story whose entries differ in size"). The verbs named `film` (`film`, `film_plan`, `film_sheet`) take a film script (`@effect-diagram/motion/Film`), which is not a story.

## 3. Executable Laws (`StoryLaws`)

1. **`diagramBuilderImmutableLaw` & `diagramUsesPublicVisualLaw`:** Builder combinators never mutate original `Diagram` or `.schema`; `Diagram.toVisual(d, m)` compiled via `Visual.compile` equals `Diagram.draw(d, m).scene`.
2. **`visualFoldRoundTripLaw` (P2-10):** Serializing a `Visual` to JSON and decoding compiles to an `Equal` `Scene` (closures allowed only via registered, versioned keys).
3. **`effectEngineSinglePassLaw`, `capabilitiesHonestLaw` & `routeTotalLaw`:** Mock/async solvers run at most once per distinct graph (concurrently/`batchN` across siblings); every tag in `capabilities.honours` passes `VisualLaws`; `Layout.route` sends every request to exactly one solver.
4. **`drawSeparatesDefectLaw`:** Unexpected defects fail as Fiber Defects in `Diagram.draw`; `TooLarge` / `LayoutError` fail in typed channel `E`.
5. **`storyInheritanceLaw` (P1-11):** Verifies exact mark presence for `Story.layer` (fresh), `Story.scenario` (inherits base, not prior scenario), and `Story.step` (inherits previous step), plus `Story.SpecSchema` round-trip via `TestSchema`.
6. **`smallEditSmallMoveLaw` (P2-12):** Adding or removing a single node moves untouched nodes by a normalized mean displacement $\le k_{\text{kit}}$ (recorded per kit in `bench/budgets.json`), alongside `nearStill` fixpoint stability.

## 4. Acceptance Criteria

Ticked at M6 (2026-12-16) where every clause links to what proves it. A box left open says what is met and what is not.

- [x] `Layout.route`, `Layout.layerBuiltins`, `Layout.layerElkWorker` (subpath), `Layout.layerElkOrBuiltin` (`Layer.catchCause`), `Layout.planElkThenBuiltin`, and concurrent/`batchN` async solver execution implemented.
  - `Diagram.draw` reads `Solver.Solver` from the context and solves every waiting graph at once (`solveAll`), in place of the 32-round loop (M4, 6fd4a72e): [G5](../packages/effect-diagram/test/golden/g5.test.ts) "a spy solver sees the 41-node model".
  - `effectEngineSinglePassLaw`, `capabilitiesHonestLaw` and `routeTotalLaw` hold under every solver provider, and the honesty law catches a planted solver: [`laws/solver.test.ts`](../packages/effect-diagram/test/laws/solver.test.ts).
  - The ELK layers (`@effect-diagram/layout/Elk`), the fallback when ELK does not load, the plan, seeding from a previous placement and the port constraints: [`Elk.test.ts`](../packages/layout/test/Elk.test.ts), [`SolverPorts.test.ts`](../packages/layout/test/SolverPorts.test.ts) (an unkept rule is reported `unhonored`), [`Solving.test.ts`](../packages/effect-diagram/test/Solving.test.ts).
- [x] `Diagram` refactored to immutable `Pipeable` struct with `.schema`, `DrawAttempt`, `DragTarget.make`, `.select`, `.differ`, public `Visual` compilation, and `Mermaid.ts` `WeakMap` removed across all 33 types (meeting `allocBytesPerDraw <= 1.5x` and `customLayout` share metrics).
  - Met: the struct never changes its Schema (`diagramBuilderImmutableLaw`, all 33 types); `Visual.compile(Diagram.toVisual(d, m))` is `Diagram.draw(d, m).scene` and a visual read back from JSON compiles to an equal scene (`diagramUsesPublicVisualLaw`, `visualFoldRoundTripLaw`, all 33 types, each failing on a planted mutant): [`laws/diagram.test.ts`](../packages/effect-diagram/test/laws/diagram.test.ts). `dragTarget` is contract C2 ([`contracts/diagram.ts`](../packages/effect-diagram/test/contracts/diagram.ts)). Every type's share of marks placed by relations or a solver is held to its floor (`bench/budgets.json` `kits.share`): [`laws/kitShare.test.ts`](../packages/effect-diagram/test/laws/kitShare.test.ts). `packages/core/src/Mermaid.ts` holds no `WeakMap`.
  - Scoped by **the user's decision (D1)** and M5 scope call #1's default (FINISH.md, confirmed by the 2026-12-17 audit): in v2.0 three types draw a `Visual` (flowchart, sequence, pie: the D1 pilot, M4, 05a8cec1); the other 30 draw a `Scene`, which `Diagram.toVisual` cuts into leaves, until v2.1. "Across all 33 types" and the 1.5× ratio move to v2.1 with them.
  - The pilot measured again on 2026-12-17 (`node --expose-gc --max-semi-space-size=1024 --min-semi-space-size=1024 --conditions=@effect-diagram/source bench/kits.ts --types flowchart,sequence,pie`, node v24.14.1; bytes one draw allocates, median of five windows), against the figures before the pilot (FINISH.md, "D1 pilot, measured"): flowchart 3,030,782 B (1.40× of 2.17 MB), sequence 2,116,518 B (1.63× of 1.30 MB), pie 1,063,679 B (1.48× of 0.72 MB); `Visual.compile` of `Diagram.toVisual` 3,096,080, 2,384,380 and 1,123,364 B. Sequence stays past 1.5×. `--check` holds each family's mean to 1.5× v1's (`kits.alloc`): the graph, order and chart kits were past it before the pilot and still are.
- [x] `@effect-diagram/core/Story` implemented with distinct `layer`/`scenario`/`step`/`stepAt` + `Story.SpecSchema` + `Agent` `animate`/`film` verbs.
  - The three rules and the spec's round trip: `storyInheritanceLaw` on the toy, flowchart, and over generated models (toy, flowchart, pie, gantt), failing on three planted mutants, one for each rule (a scenario chained to the scenario before it, a step taken from the base, a layer that keeps the step before it): [`laws/story.test.ts`](../packages/effect-diagram/test/laws/story.test.ts).
  - A step's drawing starts from the step before's `PreparedVisual`, a scenario's from the base's, a layer's from none; the timeline, its labels and `stepAt`: [`Story.test.ts`](../packages/core/test/Story.test.ts).
  - `animate` takes a story: [`Animate.test.ts`](../packages/agent/test/Animate.test.ts), and on a finished type [`AgentAnimate.test.ts`](../packages/effect-diagram/test/AgentAnimate.test.ts), [`AgUiAnimate.test.ts`](../packages/effect-diagram/test/AgUiAnimate.test.ts). `render` films a story's JSON: [`CliRender.test.ts`](../packages/cli/test/CliRender.test.ts) "a story's JSON is filmed entry by entry". "`film` verbs" is read as §2.4 restates it: a story films through `render` and `animate`; the `film` verbs take a film script.
  - Deferred to v2.1: `Story.toSpec` writes an entry whose patch did not apply with an empty patch ([`Story.test.ts`](../packages/core/test/Story.test.ts) pins it); keeping the patch as given needs a field on `Story.Entry`.
- [x] All 6 `StoryLaws` suites pass; `bun run ready` passes green.
  - Laws 1, 2 and 4 on all 33 types ([`laws/diagram.test.ts`](../packages/effect-diagram/test/laws/diagram.test.ts)); law 3 under every solver provider ([`laws/solver.test.ts`](../packages/effect-diagram/test/laws/solver.test.ts)); law 5 ([`laws/story.test.ts`](../packages/effect-diagram/test/laws/story.test.ts)); law 6 on 32 types against its kit's `k` in `bench/budgets.json`, with no `.fails` left ([`laws/smallEdit.test.ts`](../packages/effect-diagram/test/laws/smallEdit.test.ts)). The laws are spread over `DiagramLaws`, `SolverLaws` and `StoryLaws` in `effect-diagram/testing`.
  - REQUIREMENT_SHIFTS is fixed (2026-12-17): drawn from a last scene, the layered engine puts a node new to it with no line and no pin last in its rank, so a requirement added to the example takes the free end of the first rank and pay and shop keep their x ([`laws/smallEdit.test.ts`](../packages/effect-diagram/test/laws/smallEdit.test.ts) "a requirement added with no relation takes the free end of its rank").
  - `info` is exempt, as no law can check it: Mermaid's version card has no collection in its catalog, so `DiagramLaws.nodeEdits` has nothing to edit, and the law fails a model with no edit ("exempts info alone", "a model with no part to edit fails").
  - `bun run ready` green at the lane's close (`READY_WORKERS=4`, 2026-12-17).
