# Spec 05: Composable `Diagram` Builder, `Layout.route` & Solvers, `Story` (`layer`/`scenario`/`step`) & `Agent` Animation Verbs

- **Phase:** 3
- **Governs:** `@effect-diagram/layout` (`Layout`, `route`, `layerBuiltins`, `layerElkWorker`, `Visual.graph`/`track`), `@effect-diagram/core` (`Diagram`, `DrawEnv`, `Story`), `@effect-diagram/types`, `@effect-diagram/agent`, `@effect-diagram/cli`, `apps/cli`, `@effect-diagram/testing` (`StoryLaws`)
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

The `Scene.Solver` service interface + `Capabilities` live in Layer 0 (`@effect-diagram/scene/Solver`, Spec 02 §3.1). `@effect-diagram/layout` implements providers and clean routing/fallback combinators:

```ts
/** Registers all built-in pure engines into `Layout.Engines` and provides `Scene.Solver` (`PAT-14`, zero global registration). */
export const layerBuiltins: Layer.Layer<Scene.Solver>

/** Separate subpath (`@effect-diagram/layout/Elk`) so ELK never bloats core bundles (`PAT-01`). */
export const layerElkWorker: Layer.Layer<Scene.Solver, LayoutError>

/** Input-driven routing (`PAT-20`, `S6`): accepts `Layer`s directly and builds each route once in scope! */
export const route: <E1, R1, E2, R2>(
  routes: ReadonlyArray<{
    readonly when: (request: LayoutRequest) => boolean
    readonly layer: Layer.Layer<Scene.Solver, E1, R1>
  }>,
  otherwise: Layer.Layer<Scene.Solver, E2, R2>
) => Layer.Layer<Scene.Solver, E1 | E2, R1 | R2>

/** Acquisition-time fallback: provider chosen once when the layer builds. */
export const layerElkOrBuiltin: Layer.Layer<Scene.Solver> = /*#__PURE__*/ layerElkWorker.pipe(
  Layer.catchCause(() => layerBuiltins)
)

/** Call-time retry & fallback on transient solver error (properly typed ExecutionPlan!). */
export const planElkThenBuiltin = /*#__PURE__*/ ExecutionPlan.make(
  { provide: layerElkWorker, attempts: 2 },
  { provide: layerBuiltins }
)
```

- **Capability honesty & `unhonored`:** When a model or drag gesture uses a `Layout.Rule` tag NOT in `solver.capabilities.honours`, draw reports an `unhonored` `Problem` (and `Diagram.dragTarget` refuses or degrades unsupported layout gestures cleanly).
- **Concurrent / batched async solving (P1-14):** Independent nested subgraphs solve concurrently via `Effect.forEach(..., { concurrency: "unbounded" })` or a `RequestResolver` with `batchN` (never serially!).
- **ELK-style interactive seeding & port constraints:** Solvers with `capabilities.interactive === true` seed layering, crossing minimization, and placement from `previous` coordinates (`considerModelOrder`); ports are first-class anchors with `PortConstraint` rules (`FREE` … `FIXED_POS`).

### 2.2 Immutable, `Pipeable` `Diagram<M, E>` Struct, `DrawEnv` & `Diagram.dragTarget` (`@effect-diagram/core/Diagram`, P0-06 & P0-09)

```ts
export const TypeId = "~effect-diagram/core/Diagram" as const
export type TypeId = typeof TypeId

/** Drawing environment passed to a diagram's `visual` builder (explicit `measure` aligned with `Text.TextMetrics` Service!). */
export interface DrawEnv {
  readonly look: Look.Look
  readonly width: number
  readonly measure: Text.Measure
  readonly engines: ReadonlyArray<Layout.Engine>
  readonly previous: Option.Option<Visual.PreparedVisual>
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

- **`Diagram.draw` (`dual` + `Effect.fn`):** Declares `R = Text.TextMetrics` (explicit `Context.Service`, P0-09), reads `Look.Current`, `Layout.Engines`, optional `Scene.Solver`, and `Kernel.Budget`, returns `Drawn` holding `{ prepared: Visual.PreparedVisual, scene: Scene.Scene, problems, form }`, and separates typed `DrawError` from defects (use `Diagram.drawTotal`/`drawUnknown` for untrusted agent input).
- **`Mermaid` codec cleanup (`PAT-19`, P1-13):** Replace `packages/core/src/Mermaid.ts:60`'s module `WeakMap` with a public branded field on the codec value so wrapped/proxied codecs keep working identically.

### 2.3 All 33 Built-In Types Mapped Cleanly to `Visual` (P2-10, P2-11, P2-12, P2-13)

| Kit (count)    | Types                                                                                                              | Key v2 `Visual` & Layout Requirements                                                                                                                                                                                                 |
| -------------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Graph (13)** | agentflow, architecture, block, c4, class, er, flowchart, requirement, state, usecase, mindmap, ishikawa, treeview | Ports as first-class anchors with `PortConstraint` rules; ELK-like interactive seeding; Stage-1 engine route + Stage-2 rubber-band; bounded track-sizing fixpoints (block, c4); tidy trees via `Envelope`/`beside`                    |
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

## 3. Executable Laws (`StoryLaws`)

1. **`diagramBuilderImmutableLaw` & `diagramUsesPublicVisualLaw`:** Builder combinators never mutate original `Diagram` or `.schema`; `Diagram.toVisual(d, m)` compiled via `Visual.compile` equals `Diagram.draw(d, m).scene`.
2. **`visualFoldRoundTripLaw` (P2-10):** Serializing a `Visual` to JSON and decoding compiles to an `Equal` `Scene` (closures allowed only via registered, versioned keys).
3. **`effectEngineSinglePassLaw`, `capabilitiesHonestLaw` & `routeTotalLaw`:** Mock/async solvers run at most once per distinct graph (concurrently/`batchN` across siblings); every tag in `capabilities.honours` passes `VisualLaws`; `Layout.route` sends every request to exactly one solver.
4. **`drawSeparatesDefectLaw`:** Unexpected defects fail as Fiber Defects in `Diagram.draw`; `TooLarge` / `LayoutError` fail in typed channel `E`.
5. **`storyInheritanceLaw` (P1-11):** Verifies exact mark presence for `Story.layer` (fresh), `Story.scenario` (inherits base, not prior scenario), and `Story.step` (inherits previous step), plus `Story.SpecSchema` round-trip via `TestSchema`.
6. **`smallEditSmallMoveLaw` (P2-12):** Adding or removing a single node moves untouched nodes by a normalized mean displacement $\le k_{\text{kit}}$ (recorded per kit in `bench/budgets.json`), alongside `nearStill` fixpoint stability.

## 4. Acceptance Criteria

- [ ] `Layout.route`, `Layout.layerBuiltins`, `Layout.layerElkWorker` (subpath), `Layout.layerElkOrBuiltin` (`Layer.catchCause`), `Layout.planElkThenBuiltin`, and concurrent/`batchN` async solver execution implemented.
- [ ] `Diagram` refactored to immutable `Pipeable` struct with `.schema`, `DrawEnv`, `Diagram.dragTarget`, `.select`, `.differ`, public `Visual` compilation, and `Mermaid.ts` `WeakMap` removed across all 33 types (meeting `allocBytesPerDraw <= 1.5x` and `customLayout` share metrics).
- [ ] `@effect-diagram/core/Story` implemented with distinct `layer`/`scenario`/`step`/`stepAt` + `Story.SpecSchema` + `Agent` `animate`/`film` verbs.
- [ ] All 6 `StoryLaws` suites pass; `bun run ready` passes green.

### Open (found 2026-12-14)

None of the four items is met yet. Each gap has a milestone in [FINISH.md](FINISH.md).

- Item 1: the solver layers exist, but nothing reads `Solver.Solver` from the context. `Diagram.draw` still runs the
  32-round serial loop (`draw.ts`), so providing ELK changes nothing. (M4)
- Item 2: the struct, `.schema`, `.select`, `.differ` and `dragTarget` exist, and the `Mermaid` WeakMap is gone.
  But no type draws a `Visual`: `Diagram.draw` wraps the drawn `Scene` in a stand-in prepared visual (`drawn.ts`),
  and `Diagram.toVisual` cuts the drawn marks into `fromScene` leaves (`parts.ts`). (M4, scoped by decision D1)
- Item 3: Story (`layer`, `scenario`, `step`, `stepAt`, `SpecSchema`) and the `animate` verb landed on 2026-12-14.
  No `film` verb takes a story yet. A step is seeded from the previous `Scene`, not its `PreparedVisual`, and the
  spec round trip saves a failed patch as an empty one. (M6)
- Item 4: `storyInheritanceProperty` runs the story law over generated models; `diagramUsesPublicVisual`,
  `visualFoldRoundTrip` and `drawSeparatesDefect` each fail on a planted mutant (`diagram.test.ts`); and
  `smallEditSmallMove` edits every type but info, where it fails on requirement (REQUIREMENT_SHIFTS, `it.fails`). (M5)
