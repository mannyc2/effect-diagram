# Module Curation Sheet 03: Phase 3 — `@effect-diagram/layout`, `@effect-diagram/core` (`Diagram`, `Story`, `Mermaid`, `Fit`) & `@effect-diagram/render` (`Svg`, `Png`, `Frames`, `Video`, `Assets`)

- **Governs:** Phase 3 ([specs/05-diagram-and-story.md](../05-diagram-and-story.md) &
  [specs/06-render-and-frames.md](../06-render-and-frames.md)) — Layer 1b & Layer 4 public API contracts
- **Audits:** [packages/layout/etc/layout.api.md](../../packages/layout/etc/layout.api.md) (42 v1 exports),
  [packages/core/etc/core.api.md](../../packages/core/etc/core.api.md) (`Diagram` 35, `Fit` 5, `Mermaid` 4, `kit/*` 196),
  and [packages/render/etc/render.api.md](../../packages/render/etc/render.api.md) (51 v1 exports)
- **Conforms to:** [docs/api-design.md](../../docs/api-design.md) (`API-01`–`API-10`) &
  [docs/patterns.md](../../docs/patterns.md) (`PAT-01`–`PAT-20`)
- **Status:** Ready for Review & Type-First Stubbing (`packages/effect-diagram/test/types/diagram-layout-render.type.test.ts`)

---

## 1. Mental Model & Non-Goals

Phase 3 connects Layer 1a `Visual` to three distinct, cleanly decoupled domains:

- **Layer 1b — `@effect-diagram/layout` (`Layout`, `Track`, subpath `Elk`):**
  - Owns the `Solver.Solver` contract (sheet 01, §3.1) and implements its layers (`layerBuiltins`, `Elk.layerElkWorker`, `layerElkOrBuiltin` via
    `Layer.catchCause`, input-driven `Layout.route` accepting `Layer`s directly, call-time `planElkThenBuiltin`),
    plus `Visual.graph` and `Visual.track` builders strictly over `Visual.customLayout` (`PAT-19`).
  - Deletes hidden `WeakSet`s (`trusted`, `whole`, `flowEngine`, `detourEngine`) in favor of public `engine.meta: EngineMeta`
    and `capabilities: Solver.Capabilities`.
- **Layer 4 — `@effect-diagram/core` (`Diagram`, `Story`, `Mermaid`, `Fit`, `kit/*`):**
  - Owns the immutable, `Pipeable` `Diagram<M, E>` struct (`.schema`, `.part`, `.at`, `.select`, `.differ`),
    `Diagram.toVisual`, `Diagram.draw` (`dual` + `Effect.fn`, `R = Text.TextMetrics`, typed `DrawError` separate from
    defects), `Diagram.drawUnknown` / `drawTotal`, the ONE `Catalog` bridge `DragTarget.make` (zero `drag ↔ core`
    cycle!), D2-style `Story` (`layer`/`scenario`/`step`), and backdoor-free `Mermaid` codecs (deleting `Mermaid.ts:60`
    `WeakMap`).
  - A diagram's `.schema` is both what decoding accepts and what `Testing.arbitrary` draws from. A type may narrow
    only what is drawn with a check every value passes, carrying an `arbitraryConstraint`: `packet` draws a field's
    `bits` from 1 to 512 and `bitsPerRow` from 1 to 128 (2.0, so its laws' models stay a few dozen rows), while
    `Packet.Model` still decodes up to 1,000,000 bits a field, 4096 a row and `MAX_ROWS` (10,000) rows, and its JSON
    Schema is unchanged.
- **Layer 4 — `@effect-diagram/render` (`Svg`, `Png`, `Frames`, `Video`, `Assets`):**
  - Owns platform-neutral vector serialization (`Svg`), literal rasterization (`Png.write` with geometry-baked
    non-scaling strokes + `Png.layerAuto` via `Layer.catchCause` + `RcRef` WASM init), single-pass `Frames.stream`
    (`Frames.Frame` with K=2×workers ping-pong `Transferable.Uint8Array` buffer pool, `< 64 KB/frame` steady-state alloc),
    swappable `Video.Encoder` + `dual` `Video.encode` accessor, and `Assets` backed by `RequestResolver.withCache`.
- **Explicit Non-Goals:**
  - Zero `node:*`, `bun:*` or `@effect/platform-*` code in `packages/*`. `Video.layerFfmpeg`, `Video.layerFfmpegAt`,
    and `Video.layerFfmpegFirst` live in `@effect-diagram/render/Video` (since the 2026-12-16 cleanup) and spawn only
    through the `ChildProcessSpawner` of `effect/process`, which the host provides (no binary encoder is bundled);
    hardened `Assets.layerHttp` lives in Phase 5 Spec 07.
  - Zero interactive pointer state or `effect/ui` bindings (owned by `@effect-diagram/drag` & `@effect-diagram/board`).

---

## 2. Complete Diff Audits Against Existing `etc/*.api.md` Reports

### 2.1 `@effect-diagram/layout` (42 v1 exports: 36 `Layout` + 6 `Track`)

| v1 Export                                                                                                                                                                                                                                                                                                                                                      | Cross-Repo Usage                                   | Disposition               | v2 Contract / Rationale                                                                                                                                                                                                                                                           |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- | ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Engine`, `engine`                                                                                                                                                                                                                                                                                                                                             | `core`, `drag`, `types`, `effect-diagram`          | **Upgrade (`PAT-19`)**    | Add public `meta: EngineMeta` and `capabilities: Solver.Capabilities`, deleting `groups.ts:36-62` `held` array & `WeakSet`s (`trusted`, `whole`, `flowEngine`, `detourEngine`). `run` gives an Effect, so one interface covers engines that wait (3.0.0: `EffectEngine` is gone). |
| `layered`, `tree`, `grid`, `radial`, `stress`, `rail`, `manual`, `Graph`, `Placed`, `Spacing`, `RunOptions`, `Rule`, `Settings`, `Direction`, `Axis`, `Side`, `Targets`, `Tag`, `ruleAt`, `ReducerSettings`, `combiner`, `Engines`, `Registry`, `register`, `provide`, `pick`, `best`, `leastWidth`, `flowOrder`, `targetIds`, `nodeIndex`, `sizes`, `quality` | `core`, `types`, `board`, `cli`, `docs`, `testing` | **Keep & Document**       | Zero `// (undocumented)` properties; `Rule` gains `"PortConstraint"` support; `Graph` supports `ports` and interactive `previous` seeding; `solveAll` solves sibling subgraphs concurrently (`Effect.forEach` / `batchN`).                                                        |
| `Track` (`Span`, `Item`, `Tracks`, `Options`, `Solved`, `solve`)                                                                                                                                                                                                                                                                                               | `core`, `types`, `effect-diagram`                  | **Keep (Tier-B Subpath)** | Remains at `@effect-diagram/layout/Track` / `effect-diagram/Track` (not in root barrel per `API-09`); add `Visual.track` bridge.                                                                                                                                                  |
| _(new)_                                                                                                                                                                                                                                                                                                                                                        | —                                                  | **Add**                   | `EngineMeta`, `layerBuiltins`, `route(routes, otherwise)` (taking `Layer`s per `S6`), `layerElkOrBuiltin` (`Layer.catchCause`), `planElkThenBuiltin` (`ExecutionPlan`), `visualGraph`, `visualTrack`, and isolated subpath `@effect-diagram/layout/Elk` (`layerElkWorker`).       |

### 2.2 `@effect-diagram/core` (`Diagram` 35, `Fit` 5, `Mermaid` 4, `kit/*` 196)

| v1 Export                                                                                                                                                                                                                                           | Cross-Repo Usage                                    | Disposition                                      | v2 Contract / Rationale                                                                                                                                                                                                                                                                            |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- | ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Diagram.Context`                                                                                                                                                                                                                                   | `layout`, `scene`, `types`, `effect-diagram`        | **Rename → `DrawAttempt`**                       | Stops shadowing `effect/Context` (`Spec 01`).                                                                                                                                                                                                                                                      |
| `Diagram.Diagram`, `Diagram.Members`, `Diagram.make`                                                                                                                                                                                                | `board`, `types`, `testing`, `docs`                 | **Upgrade (Immutable Struct)**                   | Never mutates the Schema function; exposes `.schema`, `.catalog`, `.collections`, `.guide`, `.table: Option`, `.drag: Option`, `.part`, `.at`, `.select`, `.differ`, `Pipeable`, `Inspectable`.                                                                                                    |
| `Diagram.draggable`                                                                                                                                                                                                                                 | `board`, `drag`, `testing`, `bench`                 | **Rename & Upgrade → `DragTarget.make`**         | The ONE `Catalog` bridge returning `Diagram.DragTarget<M>` (a `Drag.Target<M, Diagram.Choice, Text.TextMetrics, never>`, C2) (`PAT-19`, zero `drag ↔ core` cycle).                                                                                                                                 |
| `Diagram.draw`, `check`, `problems`, `salvage`, `describe`, `drawUnknown`, `atWidths`, `responsive`                                                                                                                                                 | `agent`, `board`, `cli`, `testing`, `types`, `docs` | **Upgrade → Predicate `dual` + `Effect.fn`**     | Eliminates manual double-currying `fn(d)(m, opts)`; `draw` separates typed `DrawError` from defects (`drawTotal`/`drawUnknown` handle untrusted input); `Drawn<M>` includes `{ model, prepared, scene, problems, form }`.                                                                          |
| `Diagram.TypeId`, `Any`, `Drawable`, `Drawing`, `Drawn`, `DrawOptions`, `Guide`, `Lint`, `isDiagram`, `isCodec`, `register`, `typeOf`, `Types`, `types`, `AnyCodec`, `Served`, `prefixes`, `scenes`, `fields`, `Options`, `toJsonSchema`, `network` | `agent`, `cli`, `board`, `types`, `testing`, `docs` | **Keep & Upgrade**                               | `Diagram.fields.look` references `Look.OverrideSchema`; `Drawing<M>` supports `Visual.Visual` via `Diagram.toVisual`; `toJsonSchema` reads `self.schema`.                                                                                                                                          |
| `Mermaid` (`Codec`, `make`, `read`, `write`)                                                                                                                                                                                                        | `agent`, `cli`, `testing`, `types`, `docs`          | **Upgrade (`PAT-19`)**                           | Delete module-level `WeakMap` (`Mermaid.ts:60`); carry codec internals on a public branded `TypeId` field so proxied/wrapped codecs pass the Wrapping Law.                                                                                                                                         |
| `Fit` (`Form`, `Need`, `Options`, `run`, `boundaries`)                                                                                                                                                                                              | `types`, `effect-diagram`                           | **Keep (Tier-B Subpath)**                        | Remains at `effect-diagram/Fit`; `Options.context` references `DrawAttempt`.                                                                                                                                                                                                                       |
| `kit/*` (`Chart`, `Draw`, `Graph`, `Grid`, `Mermaid`, `Model`, `Sectioned`, `Sheet`, `Table`, `Tree` — 196 exports)                                                                                                                                 | Built-in `packages/types` only                      | **Migrate Internally to `Visual` & Keep Tier-B** | Stays strictly at `effect-diagram/kit/*` (never in root barrel); `kit/Graph`, `kit/Chart`, `kit/Sheet`, `kit/Draw` compile through public `Visual` (including `Visual.marks` bulk nodes & Vega-Lite `resolve`), enforcing `customLayout` share ceiling (`<= 15%`) and `allocBytesPerDraw <= 1.5×`. |
| _(new)_                                                                                                                                                                                                                                             | —                                                   | **Add**                                          | `Diagram.DrawError`, `Diagram.drawTotal`, `Diagram.toVisual`, `Diagram.PartRef` helpers, and **`@effect-diagram/core/Story`** (`make`, `layer`, `scenario`, `step`, `drawAll`, `toTimeline`).                                                                                                      |

### 2.3 `@effect-diagram/render` (51 v1 exports: 13 `Assets`, 5 `Frames`, 10 `Png`, 23 `Svg`)

| v1 Export                                                                                                                                                                                                                                                                 | Cross-Repo Usage                            | Disposition                                    | v2 Contract / Rationale                                                                                                                                                                                                                                                                    |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- | ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `Frames.Still`                                                                                                                                                                                                                                                            | `bench/reel.ts`, `cli`                      | **Rename → `Frames.Frame`**                    | Canonical name freed once `Scene.Frame` became `Viewport`; adds ping-pong buffer release handle (`release: Effect.Effect<void>`).                                                                                                                                                          |
| `Frames.Seekable`, `Options`, `times`, `stream`                                                                                                                                                                                                                           | `cli`, `reel.ts`, `docs`                    | **Upgrade**                                    | Integer `Tick` + rational `Units.Fps`, `Viewport.Viewport`, optional static `manifest()`, single-pass evaluation, K=2×workers ping-pong `Transferable.Uint8Array` pool (`< 64 KB/frame`), static world-space grain seed, `Effect.fn` + `Metric`.                                           |
| `Png.write`                                                                                                                                                                                                                                                               | `agent`, `board`, `cli`, `docs`, `fx`       | **Upgrade (`dual` + Literal + Baked Strokes)** | Predicate-form `dual` + `Effect.fn("effect-diagram/Png/write")`; uses `Svg.writeWithFonts({ colorMode: "literal", background, font: "none" })` (zero regex `<rect>` hacks); bakes `strokeScaling: "fixed"` transforms into geometry for `resvg` parity (Appendix A #1); `RcRef` WASM init. |
| `Png.Rasterizer`, `PngError`, `Format`, `SessionOptions`, `Raster`, `Session`, `layerWasm`, `layerWasmPool`, `layerNative`                                                                                                                                                | `agent`, `board`, `cli`, `reel.ts`, `docs`  | **Keep & Upgrade**                             | Add **`Png.layerAuto`** (`Layer.catchCause` chain: native → WASM pool → WASM); `Session.render` supports preallocated transferable target buffer for ping-pong pooling.                                                                                                                    |
| `Assets.mimeOf`, `Assets.sizeOf`                                                                                                                                                                                                                                          | `agent`, `effect-diagram`                   | **Upgrade → `Option`**                         | Return `Option.Option<Mime>` / `Option.Option<Scene.Size>` instead of `\| undefined` (`API-06`).                                                                                                                                                                                           |
| `Assets.Assets`, `AssetError`, `Found`, `Mime`, `Resolved`, `layerFiles`, `layerMemory`, `findAll`, `resolveAll`, `pictures`                                                                                                                                              | `agent`, `cli`, `reel.ts`, `docs`           | **Keep & Upgrade**                             | Back lookups with `effect/Cache` for cross-frame deduplication (`Spec 06 §2.1`); remove duplicate `Assets.Size` (use `Scene.Size`).                                                                                                                                                        |
| `Svg.safeHref`                                                                                                                                                                                                                                                            | `board`, `effect-diagram`                   | **Upgrade → `Option`**                         | Return `Option.Option<string>` (`API-06`).                                                                                                                                                                                                                                                 |
| `Svg.write`, `writeWithFonts`, `writeSelfContained`, `responsive`, `toCss`, `Options`, plus Tier-3 writer pieces (`elements`, `faceOf`, `matrix`, `containerRules`, `cssVariable`, `fontStack`, `num`, `safeCssValue`, `safeText`, `Element`, `ElementOptions`, `Colour`) | `board`, `scene`, `text`, `testing`, `docs` | **Keep & Upgrade**                             | Emit `vector-effect="non-scaling-stroke"` when `paint.strokeScaling === "fixed"`; full TSDoc on every field.                                                                                                                                                                               |
| _(new)_                                                                                                                                                                                                                                                                   | —                                           | **Add**                                        | **`@effect-diagram/render/Video`** (`VideoError`, `EncodeOptions`, `EncodeReport`, `Encoder` Service, `EncoderLayer`, `dual` `Video.encode` accessor per `S7`).                                                                                                                            |

---

## 3. Complete Public Surface (Zero `...` Ellipses, `API-01` Sections 1–6)

### 3.1 `@effect-diagram/layout/Layout` & `@effect-diagram/layout/Elk` (Layer 1b)

```ts
import type * as Combiner from "effect/Combiner"
import type * as Context from "effect/Context"
import type * as Effect from "effect/Effect"
import type * as ExecutionPlan from "effect/ExecutionPlan"
import type * as Layer from "effect/Layer"
import type * as Reducer from "effect/Reducer"
import type * as Schema from "effect/Schema"
import type * as Kernel from "@effect-diagram/doc/Kernel"
import type * as Part from "@effect-diagram/doc/Part"
import type * as Problem from "@effect-diagram/doc/Problem"
import type * as Solver from "@effect-diagram/layout/Solver"
import type * as Visual from "@effect-diagram/scene/Visual"

// ── 1. Public Engine Metadata (Replaces `groups.ts` WeakSets, PAT-19) ────────

/** Public capability & behavioral metadata carried directly on every `Engine`. */
export interface EngineMeta {
  /** True when the engine handles nested compound groups natively in one pass. */
  readonly wholeGraph: boolean
  /** True when the engine honors hierarchical flow direction (`TB`/`LR`/`BT`/`RL`). */
  readonly flowOriented: boolean
  /** True when the engine routes obstacle-avoiding detours around sibling boxes. */
  readonly obstacleDetour: boolean
  /** True when engine placements pass deterministic layout invariants without post-fixup. */
  readonly deterministic: boolean
}

export type Axis = "x" | "y"
export type Direction = "TB" | "BT" | "LR" | "RL"
export type Side = "before" | "after" | "start" | "end" | "top" | "right" | "bottom" | "left"
export type Targets = ReadonlyArray<string> | Part.Select
/** A layout rule, JSON wherever it is written: `Pin`, `Nudge`, `Align`, `Distribute`, `Order`, `Rank`, `Gap`, `Near`, `Port`, `Group`, `Size`. */
export type Rule = Schema.Schema.Type<typeof Rule>
export type Tag = Rule["_tag"]

export interface Spacing { readonly node: number; readonly rank: number; readonly edge: number }
export interface Settings {
  readonly direction?: Direction | undefined
  readonly edgeLabels?: "inline" | "beside" | "notes" | undefined
  readonly engine?: string | undefined
  readonly forms?: ReadonlyArray<string> | undefined
  readonly routes?: "curved" | "orthogonal" | "straight" | undefined
  readonly rules?: ReadonlyArray<Rule> | undefined
  readonly spacing?: { readonly node?: number | undefined; readonly rank?: number | undefined } | undefined
}
export interface Graph {
  readonly direction: Direction
  readonly form?: string | undefined
  readonly nodes: ReadonlyArray<{ readonly id: string; readonly width: number; readonly height: number; readonly group?: string | undefined }>
  readonly edges: ReadonlyArray<{ readonly id: string; readonly from: string; readonly to: string; readonly label?: { readonly width: number; readonly height: number } | undefined; readonly minlen?: number | undefined; readonly weight?: number | undefined }>
  readonly groups: ReadonlyArray<{ readonly id: string; readonly parent?: string | undefined; readonly padding: number; readonly label?: { readonly width: number; readonly height: number } | undefined }>
  readonly rules: ReadonlyArray<Rule>
  readonly previous?: ReadonlyMap<string, { readonly x: number; readonly y: number }> | undefined
}
export interface Placed {
  readonly width: number
  readonly height: number
  readonly x: Float64Array
  readonly y: Float64Array
  readonly groups: Float64Array
  readonly routes: ReadonlyArray<Float64Array>
  readonly labels?: Float64Array | undefined
  readonly unmet: ReadonlyArray<Rule>
  /** Where the content starts when it passes the top or left edge and stays there (an engine that honours `Pin`; M2). */
  readonly origin?: { readonly x: number; readonly y: number } | undefined
  readonly problems?: ReadonlyArray<Problem.Problem> | undefined
}
export interface RunOptions { readonly engines?: ReadonlyArray<Engine> | undefined }

export interface EngineInfo {
  readonly name: string
  readonly honors: ReadonlyArray<Tag>
  readonly meta?: EngineMeta | undefined
  readonly capabilities?: Solver.Capabilities | undefined
}
/** One interface for every engine: placed at once, in slices (`Kernel.cooperative`), or by waiting. */
export interface Engine extends EngineInfo {
  readonly run: (
    graph: Graph,
    spacing: Spacing,
    options?: RunOptions
  ) => Effect.Effect<Placed, Solver.LayoutError | Kernel.BudgetExceeded>
  readonly level?: Engine | undefined
}

/** Each Schema carries its type's name, as built (`Layout.Rule` is the type and its codec): no `…Schema` twins. */
export const Direction: Schema.Codec<Direction>
export const Rule: Schema.Codec<Rule>
export const Settings: Schema.Codec<Settings>
export const ReducerSettings: Reducer.Reducer<Settings>
export const combiner: Combiner.Combiner<Settings>

// ── 2. Built-in Pure Engines & `Visual` Bridges ──────────────────────────────

export const layered: Engine
export const tree: Engine
export const grid: Engine
export const radial: Engine
export const stress: Engine
export const rail: Engine
export const manual: Engine
export const engine: (options: Engine) => Engine

/** Embed a laid-out graph cleanly inside any `Visual` tree via public `Visual.customLayout` (`PAT-19`). */
export const visualGraph: (options: {
  readonly key: string
  readonly version: number
  readonly direction?: Direction | undefined
  readonly nodes: ReadonlyArray<{ readonly id: string; readonly visual: Visual.Visual; readonly ports?: ReadonlyArray<{ readonly id: string; readonly side?: Side; readonly order?: number; readonly offset?: number }> | undefined }>
  readonly edges: ReadonlyArray<{ readonly id: string; readonly from: string; readonly to: string; readonly label?: string | Visual.Visual | undefined }>
  readonly rules?: ReadonlyArray<Rule> | undefined
}) => Visual.Visual

// ── 6. Registry, `Solver` Layers, Input Routing (`S6`) & Fallbacks ───────────

export interface Registry { readonly engines: Readonly<Record<string, Engine>> }
export class Engines extends /*#__PURE__*/ Context.Reference<Registry>("~effect-diagram/layout/Engines", { defaultValue: () => ({ engines: {} }) }) {}
export const register: (engines: ReadonlyArray<Engine>) => Layer.Layer<never>
export const provide: (engines: ReadonlyArray<Engine>) => Layer.Layer<never>

/** Registers all built-in pure engines and provides `Solver.Solver` (`/*#__PURE__*/`). */
export const layerBuiltins: Layer.Layer<Solver.Solver>

/** Input-driven router `Layer` (`PAT-20`, `S6`): builds each route's `Layer` once in scope! */
export const route: <E1, R1, E2, R2>(
  routes: ReadonlyArray<{
    readonly when: (request: Solver.Request) => boolean
    readonly layer: Layer.Layer<Solver.Solver, E1, R1>
  }>,
  otherwise: Layer.Layer<Solver.Solver, E2, R2>
) => Layer.Layer<Solver.Solver, E1 | E2, R1 | R2>

// Subpath `@effect-diagram/layout/Elk` (tree-shakeable, never imported by core bundles):
export declare namespace Elk {
  export const layerElkWorker: Layer.Layer<Solver.Solver, Solver.LayoutError>
  /** Acquisition-time fallback via `Layer.catchCause`: chosen once when the layer builds. */
  export const layerElkOrBuiltin: Layer.Layer<Solver.Solver>
  /** Call-time retry/fallback plan (properly typed `ExecutionPlan`). */
  export const planElkThenBuiltin: ExecutionPlan.ExecutionPlan<Solver.Solver, Solver.LayoutError, never>
}
```

### 3.2 `@effect-diagram/core/Diagram`, `@effect-diagram/core/Story` & `@effect-diagram/core/Mermaid` (Layer 4)

```ts
import type * as Data from "@effect-diagram/doc/Data"
import type * as Kernel from "@effect-diagram/doc/Kernel"
import type * as Part from "@effect-diagram/doc/Part"
import type * as Patch from "@effect-diagram/doc/Patch"
import type * as Problem from "@effect-diagram/doc/Problem"
import type * as Drag from "@effect-diagram/drag/Drag"
import type * as Layout from "@effect-diagram/layout/Layout"
import type * as Solver from "@effect-diagram/layout/Solver"
import type * as Transition from "@effect-diagram/morph/Transition"
import type * as Motion from "@effect-diagram/motion/Motion"
import type * as Look from "@effect-diagram/scene/Look"
import type * as Scene from "@effect-diagram/scene/Scene"
import type * as Visual from "@effect-diagram/scene/Visual"
import type * as Text from "@effect-diagram/text/Text"
import type * as Differ from "effect/Differ"
import type * as Effect from "effect/Effect"
import type * as Inspectable from "effect/Inspectable"
import type * as JsonSchema from "effect/JsonSchema"
import type * as Layer from "effect/Layer"
import type * as Optic from "effect/Optic"
import type * as Option from "effect/Option"
import type * as Pipeable from "effect/Pipeable"
import type * as Result from "effect/Result"
import type * as Schema from "effect/Schema"
import type * as Stream from "effect/Stream"
import type * as Fit from "./Fit.ts"

// ── 1. Model, DrawAttempt (Replaces Diagram.Context), Errors & Immutable Struct ──

export const TypeId = "~effect-diagram/core/Diagram" as const
export type TypeId = typeof TypeId

/** Typed recoverable failure during `Diagram.draw` (internal defects propagate instead of blanket `catchDefect`). */
export class DrawError extends /*#__PURE__*/ Schema.TaggedError<DrawError>()("DrawError", {
  reason: /*#__PURE__*/ Schema.Literals(["LayoutFailed", "BudgetExceeded", "InvalidModel"]),
  diagram: Schema.String,
  detail: /*#__PURE__*/ Schema.optionalKey(Schema.String),
  cause: /*#__PURE__*/ Schema.optionalKey(Schema.Defect)
}) {}

/** What a drawing gets for one attempt, explicit (no shadowing of `effect/Context`; contract C1 v2). */
export interface DrawAttempt {
  readonly look: Look.Look
  readonly style: Look.Resolved
  readonly width: number | undefined
  readonly measure: Text.Measure
  readonly settings: Layout.Settings
  readonly engines: ReadonlyArray<Layout.Engine>
  readonly previous: Visual.PreparedVisual | undefined
  /** What the form's `needs` worked out for this attempt (`Fit.Need.prepared`). */
  readonly prepared?: unknown
}

export interface DrawOptions {
  readonly width?: number | undefined
  readonly look?: Look.Look | undefined
  readonly minText?: number | undefined
  readonly previous?: Visual.PreparedVisual | Scene.Scene | undefined
  readonly budget?: Partial<Kernel.Limits> | undefined
}

export interface Drawn<M = unknown> {
  readonly model: M
  readonly prepared: Visual.PreparedVisual
  readonly scene: Scene.Scene
  readonly problems: ReadonlyArray<Problem.Problem>
  readonly form: string
}

export type Picture = Scene.Scene | Visual.Visual
export interface Drawing<in M, R = never> {
  (model: M, attempt: DrawAttempt): Effect.Effect<Picture, Solver.LayoutError | Kernel.BudgetExceeded, R>
}
export type Lint<M> = (model: M) => ReadonlyArray<Problem.Problem>
export interface Guide<M> {
  readonly summary: string
  readonly example: M
  readonly tips?: ReadonlyArray<string> | undefined
}

/** Immutable, `Pipeable` Diagram descriptor — NEVER mutates its `.schema` (`Spec 05 §2.2`). */
export interface Diagram<M, E = M> extends Pipeable.Pipeable, Inspectable.Inspectable {
  readonly [TypeId]: TypeId
  readonly name: string
  readonly schema: Schema.Codec<M, E>
  readonly drawing: Drawing<M>
  readonly catalog: Part.Catalog
  readonly collections: ReadonlyArray<Part.Keying & { readonly id: string }>
  readonly forms: ReadonlyArray<Fit.Form<M>>
  readonly engines: ReadonlyArray<Layout.Engine>
  readonly lint: ReadonlyArray<Lint<M>>
  readonly guide: Guide<M>
  readonly table: Option.Option<Data.Table>
  readonly drag: Option.Option<Drag.Override<M>>
  readonly codes: ReadonlyArray<Problem.TypeCodeInfo>
  readonly part: <K extends Part.Collections<M>>(collection: K, id: string) => Part.Ref
  readonly at: <K extends Part.Collections<M>>(collection: K, id: string) => Optic.Optional<M, Part.ElementOf<M, K>>
  /** Type-safe `Part.Select` builder autocompleting user model fields (compiles to plain JSON `Part.Select`). */
  readonly select: <K extends Part.Collections<M>>(
    collection: K,
    options?: {
      readonly where?:
        | Partial<{ readonly [F in keyof Part.ElementOf<M, K>]: Part.Test | Part.ElementOf<M, K>[F] }>
        | undefined
      readonly ids?: ReadonlyArray<string> | undefined
      readonly class?: string | undefined
      readonly role?: Scene.Role | undefined
    }
  ) => Part.Select
  readonly differ: Differ.Differ<M, Patch.Patch>
}

export type Any = Diagram<any, any>
export const isDiagram: (u: unknown) => u is Any

// ── 2–4. Constructors & Predicate-Form `dual` Operations ─────────────────────

/** `Diagram.Options` as built (the module's name says what it makes). */
export interface Options<M> {
  readonly name: string
  readonly drawing: Drawing<M>
  readonly guide: Guide<M>
  readonly forms?: ReadonlyArray<Fit.Form<M>> | undefined
  readonly engines?: ReadonlyArray<Layout.Engine> | undefined
  readonly lint?: ReadonlyArray<Lint<M>> | undefined
  readonly describe?: ((model: M) => string) | undefined
  readonly table?: Data.Table | undefined
  readonly drag?: Drag.Override<M> | undefined
  /** The parts its drawing gives no mark by design, which `fitSound` expects none for; absent, every part is marked. */
  readonly unmarked?: Unmarked<M> | undefined
  readonly codes?: ReadonlyArray<Problem.TypeCodeInfo> | undefined
  readonly draws?:
    | ReadonlyArray<keyof Look.Style>
    | ((scene: Scene.Scene) => ReadonlyArray<keyof Look.Style>)
    | undefined
  readonly derive?: ((model: M) => M) | undefined
  readonly styles?: ((model: M) => Iterable<readonly [part: string, style: Look.Style]>) | undefined
}

export const make: {
  <M>(options: Options<M>): <E>(schema: Schema.Codec<M, E>) => Diagram<M, E>
  <M, E>(schema: Schema.Codec<M, E>, options: Options<M>): Diagram<M, E>
}

/** Built-in type constructor combining a model Schema, its Schema-free `Drawable`, and type-only options. */
export const define: <M, E>(
  schema: Schema.Codec<M, E>,
  drawable: Drawable<NoInfer<M>>,
  options: Omit<Options<NoInfer<M>>, keyof Drawable<M>> & Partial<Options<NoInfer<M>>>
) => Diagram<M, E>

/** The diagram type of this name among served entries (`Diagram.Types`), or `None`. */
export const byName: {
  (name: string): (served: ReadonlyArray<Served>) => Option.Option<Any>
  (served: ReadonlyArray<Served>, name: string): Option.Option<Any>
}

export const draw: {
  <M>(
    model: M,
    options?: DrawOptions
  ): <E>(self: Diagram<M, E>) => Effect.Effect<Drawn<M>, DrawError | Solver.LayoutError, Text.TextMetrics>
  <M, E>(
    self: Diagram<M, E>,
    model: M,
    options?: DrawOptions
  ): Effect.Effect<Drawn<M>, DrawError | Solver.LayoutError, Text.TextMetrics>
}
/** Resilient untrusted-input drawing (salvages + captures recoverable errors as `Problem`s). */
export const drawUnknown: {
  (
    input: unknown,
    options?: DrawOptions
  ): <M, E>(self: Diagram<M, E>) => Effect.Effect<Drawn<M>, never, Text.TextMetrics>
  <M, E>(self: Diagram<M, E>, input: unknown, options?: DrawOptions): Effect.Effect<Drawn<M>, never, Text.TextMetrics>
}
export const drawTotal: {
  <M>(model: M, options?: DrawOptions): <E>(self: Diagram<M, E>) => Effect.Effect<Drawn<M>, never, Text.TextMetrics>
  <M, E>(self: Diagram<M, E>, model: M, options?: DrawOptions): Effect.Effect<Drawn<M>, never, Text.TextMetrics>
}
export const toVisual: {
  <M>(model: M, env: VisualEnv): (self: Drawable<M>) => Effect.Effect<Visual.Visual, Solver.LayoutError>
  <M>(self: Drawable<M>, model: M, env: VisualEnv): Effect.Effect<Visual.Visual, Solver.LayoutError>
}

// The one bridge from the catalog to a drag, and the actor, are entries of their own since 4.0 (`DragTarget.make`,
// `Actor.make`), so that drawing loads no drag, motion or morph. The bridge keeps contract C2's signature.

export const check: {
  (
    input: unknown,
    options?: { readonly budget?: Partial<Kernel.Limits> | undefined }
  ): <M, E>(self: Diagram<M, E>) => Result.Result<M, Problem.DiagramError>
  <M, E>(
    self: Diagram<M, E>,
    input: unknown,
    options?: { readonly budget?: Partial<Kernel.Limits> | undefined }
  ): Result.Result<M, Problem.DiagramError>
}
export const problems: {
  (
    input: unknown,
    options?: { readonly budget?: Partial<Kernel.Limits> | undefined }
  ): <M, E>(self: Diagram<M, E>) => ReadonlyArray<Problem.Problem>
  <M, E>(
    self: Diagram<M, E>,
    input: unknown,
    options?: { readonly budget?: Partial<Kernel.Limits> | undefined }
  ): ReadonlyArray<Problem.Problem>
}
export const salvage: {
  (
    input: unknown,
    options?: { readonly budget?: Partial<Kernel.Limits> | undefined }
  ): <M, E>(
    self: Diagram<M, E>
  ) => { readonly model: M; readonly applied: Patch.Patch; readonly problems: ReadonlyArray<Problem.Problem> }
  <M, E>(
    self: Diagram<M, E>,
    input: unknown,
    options?: { readonly budget?: Partial<Kernel.Limits> | undefined }
  ): { readonly model: M; readonly applied: Patch.Patch; readonly problems: ReadonlyArray<Problem.Problem> }
}
export const describe: {
  <M>(model: M): <E>(self: Diagram<M, E>) => string
  <M, E>(self: Diagram<M, E>, model: M): string
}
export const responsive: {
  <M>(
    model: M,
    options: DrawOptions & { readonly min: number; readonly max: number }
  ): <E>(
    self: Diagram<M, E>
  ) => Effect.Effect<
    ReadonlyArray<{ readonly from: number; readonly drawn: Drawn<M> }>,
    DrawError | Solver.LayoutError,
    Text.TextMetrics
  >
  <M, E>(
    self: Diagram<M, E>,
    model: M,
    options: DrawOptions & { readonly min: number; readonly max: number }
  ): Effect.Effect<
    ReadonlyArray<{ readonly from: number; readonly drawn: Drawn<M> }>,
    DrawError | Solver.LayoutError,
    Text.TextMetrics
  >
}
export const atWidths: {
  <M, Err, R>(
    model: M,
    widths: Stream.Stream<number, Err, R>,
    options?: DrawOptions
  ): <E>(self: Diagram<M, E>) => Stream.Stream<Drawn<M>, Err | DrawError | Solver.LayoutError, R | Text.TextMetrics>
  <M, E, Err, R>(
    self: Diagram<M, E>,
    model: M,
    widths: Stream.Stream<number, Err, R>,
    options?: DrawOptions
  ): Stream.Stream<Drawn<M>, Err | DrawError | Solver.LayoutError, R | Text.TextMetrics>
}
export const toJsonSchema: <M, E>(self: Diagram<M, E>) => JsonSchema.Document<"draft-2020-12">
export const register: (entries: ReadonlyArray<Any | Mermaid.Codec<any>>) => Layer.Layer<never>

// ── Story (`@effect-diagram/core/Story` — D2-Style Layer/Scenario/Step) ──────

export declare namespace Story {
  export const TypeId: "~effect-diagram/core/Story"
  export type Kind = "base" | "layer" | "scenario" | "step"
  export interface Entry<M> {
    readonly id: string
    readonly kind: Kind
    readonly model: M
    /** The patch as given when it did not apply: nothing changed, and `toSpec` writes it back. */
    readonly refused?: Patch.Patch | undefined
    readonly transition?: Transition.TransitionOptions | undefined
  }
  export interface Story<M, E = M> extends Pipeable.Pipeable, Inspectable.Inspectable {
    readonly [TypeId]: typeof TypeId
    readonly diagram: Diagram<M, E>
    readonly entries: ReadonlyArray<Entry<M>>
  }
  export const isStory: (u: unknown) => u is Story<unknown, unknown>
  export const make: <M, E>(diagram: Diagram<M, E>, base: M) => Story<M, E>
  /** Independent sub-board inheriting zero edits from base (`D2 layer`). */
  export const layer: {
    <M>(id: string, model: M): <E>(self: Story<M, E>) => Story<M, E>
    <M, E>(self: Story<M, E>, id: string, model: M): Story<M, E>
  }
  /** Alternative branch inheriting directly from base (`D2 scenario`). */
  export const scenario: {
    <M>(
      id: string,
      edit: (base: M) => M,
      options?: { readonly transition?: Transition.TransitionOptions | undefined }
    ): <E>(self: Story<M, E>) => Story<M, E>
    <M, E>(
      self: Story<M, E>,
      id: string,
      edit: (base: M) => M,
      options?: { readonly transition?: Transition.TransitionOptions | undefined }
    ): Story<M, E>
  }
  /** Sequential narrative progression inheriting from the previous entry (`D2 step`). */
  export const step: {
    <M>(
      id: string,
      edit: (prev: M) => M,
      options?: { readonly transition?: Transition.TransitionOptions | undefined }
    ): <E>(self: Story<M, E>) => Story<M, E>
    <M, E>(
      self: Story<M, E>,
      id: string,
      edit: (prev: M) => M,
      options?: { readonly transition?: Transition.TransitionOptions | undefined }
    ): Story<M, E>
  }
  /** Draw every entry sequentially seeding each step from the previous `PreparedVisual` (`smallEditSmallMove`). */
  export const drawAll: {
    (
      options?: CompileOptions
    ): <M, E>(
      self: Story<M, E>
    ) => Effect.Effect<ReadonlyArray<Drawn<M>>, DrawError | Solver.LayoutError, Text.TextMetrics>
    <M, E>(
      self: Story<M, E>,
      options?: CompileOptions
    ): Effect.Effect<ReadonlyArray<Drawn<M>>, DrawError | Solver.LayoutError, Text.TextMetrics>
  }

  // As built (M4–M6). There is no `toTimeline`: `compile` answers the timeline with what drawing and its audit
  // found (`CompiledStory.timeline`, a `Motion.Timeline`, so it films through `Frames.stream` and the CLI's
  // `render story.json`). An entry also keeps where it came from; a change is a patch or a function; a story is data.
  export const HOLD: number
  export type Change<M> = Patch.Patch | ((model: M) => M)
  export interface EntryOptions {
    readonly look?: Look.Override | undefined
    readonly transition?: Transition.TransitionOptions | undefined
    readonly hold?: import("effect/Duration").Input | undefined
  }
  export interface CompileOptions extends DrawOptions {
    readonly hold?: import("effect/Duration").Input | undefined
  }
  export interface CompiledStory<M> {
    readonly ids: ReadonlyArray<string>
    readonly drawn: ReadonlyArray<Drawn<M>>
    readonly timeline: Motion.Timeline
    readonly prepared: ReadonlyArray<Visual.PreparedVisual>
    readonly scenes: ReadonlyArray<Scene.Scene>
    readonly problems: ReadonlyArray<Problem.Problem>
    readonly audit: ReadonlyArray<Motion.Finding>
  }
  /** The next beat as a change of one part (`diagram.at`'s optic) of the model the step before it holds. */
  export const stepAt: {
    <M, A>(
      id: string,
      optic: Optic.Optional<M, A>,
      f: (a: A) => A,
      options?: EntryOptions
    ): <E>(self: Story<M, E>) => Story<M, E>
    <M, E, A>(
      self: Story<M, E>,
      id: string,
      optic: Optic.Optional<M, A>,
      f: (a: A) => A,
      options?: EntryOptions
    ): Story<M, E>
  }
  export const entry: {
    (id: string): <M, E>(self: Story<M, E>) => Option.Option<Entry<M>>
    <M, E>(self: Story<M, E>, id: string): Option.Option<Entry<M>>
  }
  /** Every entry drawn and played in order on one `Motion.Timeline`, a label at each entry's id. */
  export const compile: {
    (
      options?: CompileOptions
    ): <M, E>(self: Story<M, E>) => Effect.Effect<CompiledStory<M>, DrawError | Solver.LayoutError, Text.TextMetrics>
    <M, E>(
      self: Story<M, E>,
      options?: CompileOptions
    ): Effect.Effect<CompiledStory<M>, DrawError | Solver.LayoutError, Text.TextMetrics>
  }
  /** A story as data, for an agent, MCP, AG-UI or the CLI to write and a file to keep. */
  export const EntrySpec: Schema.Codec<EntrySpec>
  export type EntrySpec =
    | { readonly _tag: "Layer"; readonly id: string; readonly model: unknown }
    | { readonly _tag: "Scenario"; readonly id: string; readonly patch: Patch.Patch }
    | { readonly _tag: "Step"; readonly id: string; readonly patch: Patch.Patch }
  export const SpecSchema: Schema.Codec<Spec>
  export interface Spec {
    readonly type: string
    readonly base: { readonly id: string; readonly model: unknown }
    readonly entries: ReadonlyArray<EntrySpec>
  }
  export const toSpec: <M, E>(self: Story<M, E>) => Spec
  export const fromSpec: {
    (spec: Spec): <M, E>(diagram: Diagram<M, E>) => Result.Result<Story<M, E>, Problem.DiagramError>
    <M, E>(diagram: Diagram<M, E>, spec: Spec): Result.Result<Story<M, E>, Problem.DiagramError>
  }
}

// ── Mermaid (`@effect-diagram/core/Mermaid` — Zero WeakMap Backdoors, PAT-19) ─

/** `Mermaid.Codec` as built (its tag keeps the longer name), made by `Mermaid.make`, with `Mermaid.read` and `write`. */
export interface Codec<M> {
  readonly _tag: "MermaidCodec"
  readonly keyword: string
  readonly keywords: ReadonlyArray<string>
  readonly ignoreCase: boolean
  readonly codec: Schema.Codec<M, string>
  readonly diagram: Diagram<M, any>
  /** Public codec operations (replaces `Mermaid.ts:60` private WeakMap so wrapped/proxied codecs pass Wrapping Law!). */
  readonly parseBody: (
    body: string,
    budget?: Partial<Kernel.Limits>
  ) => Result.Result<{ readonly model: M; readonly problems: ReadonlyArray<Problem.Problem> }, Problem.DiagramError>
  readonly printBody: (model: M) => { readonly text: string; readonly problems: ReadonlyArray<Problem.Problem> }
}
```

### 3.2.1 `@effect-diagram/core/DragTarget` & `@effect-diagram/core/Actor` (Layer 4)

Entries of their own, so that `Diagram` loads no drag, motion or morph (docs/layout.md, LAY-02).

```ts
// ── The bridge from a type's catalog to a drag (`@effect-diagram/core/DragTarget`) ─

/** Contract C2's types; `valueSpec` is also a member of `Generated`, so a type's own value drag loads no drag. */
export type {
  Choice,
  DragTarget,
  DragTargetOptions,
  Generated,
  Gesture,
  Join,
  Override,
  Placeless,
  Played,
  ValueAxis,
  ValueSpec
}

export const make: {
  <M>(options?: DragTargetOptions<M>): <E>(self: Diagram<M, E>) => DragTarget<M>
  <M, E>(self: Diagram<M, E>, options?: DragTargetOptions<M>): DragTarget<M>
}
export const generate: {
  <M>(
    model: M,
    scene: Scene.Scene,
    part: Part.Ref,
    press?: Drag.Press
  ): <E>(self: Diagram<M, E>) => Generated<M>
  <M, E>(self: Diagram<M, E>, model: M, scene: Scene.Scene, part: Part.Ref, press?: Drag.Press): Generated<M>
}
export const moves: {
  <M>(
    model: M,
    scene: Scene.Scene,
    part: Part.Ref,
    options?: { readonly drag?: Override<M> | undefined }
  ): <E>(self: Diagram<M, E>) => ReadonlyArray<Choice>
  <M, E>(
    self: Diagram<M, E>,
    model: M,
    scene: Scene.Scene,
    part: Part.Ref,
    options?: { readonly drag?: Override<M> | undefined }
  ): ReadonlyArray<Choice>
}
export const valueSpec: <M>(
  axes: ReadonlyArray<ValueAxis>,
  label: (shown: ReadonlyArray<number>) => string,
  options?: { readonly precision?: number | undefined; readonly fine?: number | undefined }
) => Drag.Spec<M, Choice>

// ── A type as a script's actor (`@effect-diagram/core/Actor`) ─

export interface Motion<M, F = Script.Fact, R = never> {
  readonly facts: Schema.Codec<F, unknown>
  readonly update?: ((model: M, fact: F) => Effect.Effect<M, Script.ScriptError, Page.Page>) | undefined
  readonly manner?: Script.Manner<M, R> | undefined
  readonly idle?: Script.Actor<M, F, R>["idle"]
  readonly ride?: Script.Actor<M, F, R>["ride"]
  readonly align?: Script.Actor<M, F, R>["align"]
  readonly points?: Script.Actor<M, F, R>["points"]
  readonly hold?: Duration.Duration | undefined
}
export interface Moving<M, F, R> {
  readonly motion: Motion<M, F, R>
}
export const thesis: <M, E>(self: Diagram<M, E>) => Motion<M>
export const make: {
  <M, E, F, R>(
    self: Diagram<M, E> & Moving<M, F, R>,
    options?: DrawOptions
  ): Script.Actor<M, F, R | Text.TextMetrics>
  <M, E>(self: Diagram<M, E>, options?: DrawOptions): Script.Actor<M, Script.Fact, Text.TextMetrics>
}
```

### 3.3 `@effect-diagram/render` (`Svg`, `Png`, `Frames`, `Video`, `Assets` — Layer 4)

```ts
import type * as Motion from "@effect-diagram/motion/Motion"
import type * as Signal from "@effect-diagram/motion/Signal"
import type * as Look from "@effect-diagram/scene/Look"
import type * as Scene from "@effect-diagram/scene/Scene"
import type * as Viewport from "@effect-diagram/scene/Viewport"
import type * as Text from "@effect-diagram/text/Text"
import type * as Context from "effect/Context"
import type * as Effect from "effect/Effect"
import type * as FileSystem from "effect/FileSystem"
import type * as Layer from "effect/Layer"
import type * as Option from "effect/Option"
import type * as Path from "effect/Path"
import type * as Schema from "effect/Schema"
import type * as Scope from "effect/Scope"
import type * as Stream from "effect/Stream"

// ── Svg (`@effect-diagram/render/Svg`) ───────────────────────────────────────

export declare namespace Svg {
  export interface Options {
    readonly scheme?: Look.Scheme | undefined
    readonly colorMode?: "variables" | "literal" | undefined
    readonly background?: "canvas" | "transparent" | (string & {}) | undefined
    readonly size?: "natural" | "fill" | "none" | undefined
    readonly font?: "link" | "none" | Text.FontFace | ReadonlyArray<Text.FontFace> | undefined
    readonly idPrefix?: string | undefined
    readonly images?: ((href: string) => Option.Option<string>) | undefined
    readonly noise?: ((size: number, seed: number) => Option.Option<string>) | undefined
  }
  export const write: {
    (options?: Options): (self: Scene.Scene) => string
    (self: Scene.Scene, options?: Options): string
  }
  export const writeWithFonts: {
    (options?: Omit<Options, "font">): (self: Scene.Scene) => Effect.Effect<string, Text.FontError, Text.Fonts>
    (self: Scene.Scene, options?: Omit<Options, "font">): Effect.Effect<string, Text.FontError, Text.Fonts>
  }
  export const writeSelfContained: {
    (
      options?: Omit<Options, "font" | "images">
    ): (self: Scene.Scene) => Effect.Effect<string, Text.FontError, Text.Fonts>
    (self: Scene.Scene, options?: Omit<Options, "font" | "images">): Effect.Effect<string, Text.FontError, Text.Fonts>
  }
  export const responsive: (
    drawings: ReadonlyArray<{ readonly from: number; readonly scene: Scene.Scene }>,
    options?: Options
  ) => string
  export const toCss: (palette: Scene.Scene["palette"], scheme: Look.Scheme, prefix?: string) => string
  export const safeHref: (href: string) => Option.Option<string>
  // Tier 3 writer pieces: elements, faceOf, matrix, containerRules, cssVariable, fontStack, num, safeCssValue, safeText
}

// ── Png (`@effect-diagram/render/Png`) ───────────────────────────────────────

export declare namespace Png {
  export type Format = "rgba" | "png"
  export class PngError extends Schema.TaggedError<PngError>()("PngError", {
    reason: Schema.String,
    cause: Schema.optionalKey(Schema.Defect)
  }) {}
  export interface Raster {
    readonly width: number
    readonly height: number
    readonly data: Uint8Array
  }
  export interface SessionOptions {
    readonly format: Format
    readonly scale: number
    readonly fonts?: ReadonlyArray<Uint8Array> | undefined
    readonly images?: ReadonlyMap<string, Uint8Array> | undefined
  }
  export interface Session {
    readonly concurrency: number
    /** Render `svg` into optional preallocated transferable `target` buffer (ping-pong pool). */
    readonly render: (
      svg: string,
      images?: ReadonlyMap<string, Uint8Array>,
      target?: Uint8Array
    ) => Effect.Effect<Raster, PngError>
  }
  export class Rasterizer extends Context.Service<Rasterizer, {
    readonly rasterize: (
      svg: string,
      options: {
        readonly scale: number
        readonly format?: Format | undefined
        readonly fonts?: ReadonlyArray<Uint8Array> | undefined
        readonly images?: ReadonlyMap<string, Uint8Array> | undefined
      }
    ) => Effect.Effect<Uint8Array, PngError>
    readonly session: (options: SessionOptions) => Effect.Effect<Session, PngError, Scope.Scope>
  }>()("~effect-diagram/render/Png/Rasterizer") {}
  export interface WriteOptions {
    readonly scale?: number | undefined
    readonly scheme?: "light" | "dark" | undefined
    readonly look?: Look.Look | undefined
    readonly background?: "canvas" | "transparent" | (string & {}) | undefined
  }
  /** `dual` + `Effect.fn("effect-diagram/Png/write")`: literal SVG + geometry-baked non-scaling strokes (Appendix A #1). */
  export const write: {
    (options?: WriteOptions): (self: Scene.Scene) => Effect.Effect<Uint8Array, PngError | Text.FontError, Text.Fonts>
    (self: Scene.Scene, options?: WriteOptions): Effect.Effect<Uint8Array, PngError | Text.FontError, Text.Fonts>
  }
  export const layerNative: Layer.Layer<Rasterizer, PngError, FileSystem.FileSystem | Path.Path>
  /** 3.0: workers through `effect/workers` (`WorkerPlatform` + `Spawner`), speaking `effect/rpc`. */
  export const layerWasmPool: (
    options?: { readonly size?: number | undefined }
  ) => Layer.Layer<Rasterizer, PngError, FileSystem.FileSystem | Path.Path | Worker.WorkerPlatform | Worker.Spawner>
  /** Web Workers for `layerWasmPool` (Bun, Deno, browsers). */
  export const layerWebWorkers: Layer.Layer<Worker.WorkerPlatform | Worker.Spawner, PngError>
  /** The pool's worker server, for a host's own worker entry over its `WorkerRunnerPlatform`. */
  export const layerWorker: Layer.Layer<never, WorkerError, WorkerRunner.WorkerRunnerPlatform>
  export const layerWasm: Layer.Layer<Rasterizer, PngError, FileSystem.FileSystem | Path.Path>
  /** Acquisition-time fallback via `Layer.catchCause` (native -> WASM pool -> WASM, chosen once at layer build). */
  export const layerAuto: Layer.Layer<Rasterizer, PngError, FileSystem.FileSystem | Path.Path>
}

// ── Frames (`@effect-diagram/render/Frames`) ─────────────────────────────────

export declare namespace Frames {
  export interface Seekable {
    readonly durationMs: number
    readonly viewport?: Viewport.Viewport | undefined
    readonly atFrame: (frame: number, fps: Units.Fps) => Scene.Scene
    readonly manifest?: (() => Scene.Manifest) | undefined
  }
  export interface Options {
    readonly fps?: Units.Fps | undefined
    readonly scale?: number | undefined
    readonly format?: Png.Format | undefined
    readonly scheme?: "light" | "dark" | undefined
    readonly background?: "canvas" | "transparent" | (string & {}) | undefined
    readonly reuse?: "moving" | "exact" | "none" | undefined
  }
  /** Rendered animation frame (replaces v1 `Frames.Still`) with ping-pong pool buffer release hook. */
  export interface Frame {
    readonly index: number
    readonly timeMs: number
    readonly width: number
    readonly height: number
    readonly data: Uint8Array
    readonly repeat: boolean
    /** Transfers `data.buffer` back to the K=2×workers ping-pong pool once consumed (`< 64 KB/frame` steady-state alloc). */
    readonly release: Effect.Effect<void>
  }
  export const times: {
    (fps?: Units.Fps): (self: Seekable) => ReadonlyArray<number>
    (self: Seekable, fps?: Units.Fps): ReadonlyArray<number>
  }
  export const stream: {
    (
      options?: Options
    ): (self: Seekable) => Stream.Stream<Frame, Png.PngError | Text.FontError, Png.Rasterizer | Text.Fonts>
    (
      self: Seekable,
      options?: Options
    ): Stream.Stream<Frame, Png.PngError | Text.FontError, Png.Rasterizer | Text.Fonts>
  }
}

// ── Video (`@effect-diagram/render/Video` — Platform-Neutral Contract, S7) ───

export declare namespace Video {
  export class VideoError extends Schema.TaggedError<VideoError>()("VideoError", {
    reason: Schema.String,
    cause: Schema.optionalKey(Schema.Defect)
  }) {}
  export interface EncodeOptions {
    readonly format: "mp4" | "webm" | "mov" | "gif"
    readonly fps: Units.Fps
    readonly width: number
    readonly height: number
    readonly out: string
    readonly quality?: "draft" | "standard" | "high" | undefined
  }
  export interface EncodeReport {
    readonly out: string
    readonly frames: number
    readonly bytes: number
    readonly durationMs: number
  }
  export class Encoder extends Context.Service<Encoder, {
    readonly encode: (
      frames: Stream.Stream<Frames.Frame, Png.PngError | Text.FontError>,
      options: EncodeOptions
    ) => Effect.Effect<EncodeReport, VideoError | Png.PngError | Text.FontError>
  }>()("~effect-diagram/render/Video/Encoder") {}
  export type EncoderLayer<E = never, R = never> = Layer.Layer<Encoder, E, R>
  /** `dual` module-level service accessor (`API-06`, `S7`) wrapped in `Effect.fn("effect-diagram/Video/encode")`. */
  export const encode: {
    (
      options: EncodeOptions
    ): <R>(
      frames: Stream.Stream<Frames.Frame, Png.PngError | Text.FontError, R>
    ) => Effect.Effect<EncodeReport, VideoError | Png.PngError | Text.FontError, R | Encoder>
    <R>(
      frames: Stream.Stream<Frames.Frame, Png.PngError | Text.FontError, R>,
      options: EncodeOptions
    ): Effect.Effect<EncodeReport, VideoError | Png.PngError | Text.FontError, R | Encoder>
  }
  /** ffmpeg on PATH as `Encoder` (`layerFfmpegAt("ffmpeg")`), spawned via `ChildProcessSpawner` (`@stability unstable`). */
  export const layerFfmpeg: Layer.Layer<Encoder, never, ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem>
  /** The ffmpeg at `executable` as `Encoder` (`@stability unstable`). */
  export const layerFfmpegAt: (
    executable: string
  ) => Layer.Layer<Encoder, never, ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem>
  /** Try each ffmpeg executable in turn via `ExecutionPlan` (`@stability unstable`). */
  export const layerFfmpegFirst: (
    executables: Array.NonEmptyReadonlyArray<string>
  ) => Layer.Layer<Encoder, never, ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem>
}

// ── Assets (`@effect-diagram/render/Assets` — RequestResolver.withCache) ─────

export declare namespace Assets {
  export type Mime = "image/png" | "image/jpeg" | "image/webp" | "image/gif" | "image/avif"
  export interface Resolved {
    readonly bytes: Uint8Array
    readonly mime: Mime
  }
  export interface Found {
    readonly pictures: ReadonlyMap<string, Resolved>
    readonly missing: ReadonlyMap<string, AssetError>
  }
  export class AssetError extends Schema.TaggedError<AssetError>()("AssetError", {
    href: Schema.String,
    reason: Schema.String,
    cause: Schema.optionalKey(Schema.Defect)
  }) {}
  export class Assets extends Context.Service<Assets, {
    readonly resolve: (href: string) => Effect.Effect<Resolved, AssetError>
    readonly probe?: ((href: string) => Effect.Effect<Scene.Size, AssetError>) | undefined
  }>()("~effect-diagram/render/Assets") {}
  export const mimeOf: (bytes: Uint8Array) => Option.Option<Mime>
  export const sizeOf: (bytes: Uint8Array) => Option.Option<Scene.Size>
  export const findAll: (hrefs: ReadonlyArray<string>) => Effect.Effect<Found>
  export const resolveAll: (hrefs: ReadonlyArray<string>) => Effect.Effect<ReadonlyMap<string, Resolved>>
  export const pictures: (scene: Scene.Scene) => Effect.Effect<ReadonlyMap<string, Resolved>>
  export const layerMemory: (
    pictures: ReadonlyMap<string, Uint8Array> | Readonly<Record<string, Uint8Array>>
  ) => Layer.Layer<Assets>
  export const layerFiles: (root: string) => Layer.Layer<Assets, never, FileSystem.FileSystem | Path.Path>
}
```

---

## 4. Compile-Time Bad-Usage Matrix (`packages/effect-diagram/test/types/diagram-layout-render.type.test.ts`)

| #      | Assertion (`@ts-expect-error` / `expectTypeOf`)                                                                  | Proves                                                                                           |
| ------ | ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| **D1** | `Schema.decodeUnknownSync(Flowchart.Flowchart)(raw)` (passing `Diagram` instead of `Flowchart.Flowchart.schema`) | `Diagram<M, E>` is an immutable struct, never a mutated Schema function (`Spec 05`).             |
| **D2** | `Flowchart.Flowchart.select("nodes", { where: { nonExistent: 123 } })`                                           | Type-safe `select` rejects invalid field names at compile time (`T4`).                           |
| **D3** | `Diagram.draw(Flowchart.Flowchart)(model)` (v1 double-curried call)                                              | `dual` signature eliminates manual double-currying (`API-05`).                                   |
| **D4** | `Effect.runSync(Diagram.draw(Flowchart.Flowchart, model))` (no `TextMetrics`)                                    | Explicit `Text.TextMetrics` Service enforced (`P0-09`).                                          |
| **D5** | `Layout.route([{ when: () => true, solver: rawShape }], fallback)`                                               | `Layout.route` enforces `Layer<Solver, E, R>` (`S6`).                                            |
| **D6** | `Assets.mimeOf(bytes).startsWith("image/")` / `Svg.safeHref(u).length`                                           | `Option` return contract enforced on `Assets` & `Svg` (`API-06`).                                |
| **D7** | `Frames.stream(tl).pipe(Video.encode(opts))` inferred `R`                                                        | `expectTypeOf` confirms `R = Png.Rasterizer \| Text.Fonts \| Video.Encoder` (zero `Scope` leak). |

---

## 5. Four-Lens Adversarial Review Checklist

- [x] **Effect Maintainer:** Zero `WeakMap` / `WeakSet` backdoors (`Mermaid.ts`, `groups.ts`); `Diagram<M, E>` never
      mutates `Schema`; `Layout.route` composes `Layer`s directly; `Png.layerAuto` uses `Layer.catchCause`; `Assets` uses
      `RequestResolver.withCache`; all `dual` functions use `TypeId` predicates and `Effect.fn` spans.
- [x] **First-Time Author:** `Diagram.draw(Flowchart.Flowchart, model)` and `Frames.stream(tl).pipe(Video.encode(opts))`
      stay in single pipelines; `Story.step` builds multi-step animations in 4 lines; `Layers.render` wires `TextMetrics`,
      `Fonts`, and `Png.layerAuto` in one line.
- [x] **Extender / Provider Author:** `DragTarget.make` isolates the `Catalog` bridge in `core` (zero `drag ↔ core`
      cycle); `Video.Encoder`, `Png.Rasterizer`, `Solver.Solver`, and `Assets` all swap in ~10 LOC (`PAT-20`); `MermaidCodec`
      is transparently wrappable.
- [x] **AI Agent / LLM Author:** `Diagram.drawUnknown` cleanly separates untrusted LLM recovery from internal defects;
      `Diagram.toJsonSchema` exports draft 2020-12 from `.schema`; `Layout.Placed.unmet` and `Placed.problems` report
      exact ignored constraints.

## 6. Recorded export differences (M6)

Names the packages export that §3's blocks do not list, found by `bench/audit/curation-diff.ts` (FINISH.md goal 1) and
recorded here as built, so that the script fails only on a difference nobody has written down. A row "named in the
sheets" holds names a sheet already names outside the blocks (as `Module.name`, or in §2's audit of v1's exports); a
row "in no sheet" holds names built in M0–M5 that no sheet mentions: each is documented in its module's source, and
none has been reviewed against this sheet's design. A name a block lists and nothing exports is not recorded here: it
stays a failure until it is built or the user strikes it.

| Module          | Names                                                                                                                                                                                                        | Why                                                                                       |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| `core/Diagram`  | `AnyCodec`, `Choice`, `DragTarget`, `Drawable`, `Members`, `Served`, `Types`, `fields`, `isCodec`, `network`, `prefixes`, `scenes`, `typeOf`, `types`                                                        | Named in the sheets outside the blocks                                                    |
| `core/Diagram`  | `DragTargetOptions`, `Generated`, `Gesture`, `Join`, `Motion`, `Moving`, `Override`, `Placeless`, `Played`, `Ranged`, `Salvaged`, `SelectOptions`, `Unmarked`, `ValueAxis`, `Widths`, `isDrawable`, `moving` | In no sheet: as built (M0–M5), not reviewed                                               |
| `core/Mermaid`  | `read`, `write`                                                                                                                                                                                              | Named in the sheets outside the blocks                                                    |
| `layout/Elk`    | `capabilities`, `layerElkOrBuiltin`, `layerElkWorker`, `planElkThenBuiltin`                                                                                                                                  | Named in the sheets outside the blocks                                                    |
| `layout/Elk`    | `Api`, `ElkWorker`, `Elk`, `layerBundled`, `layerElk`, `layerSolver`, `layerWorker`                                                                                                                          | In no sheet: as built (M0–M5), not reviewed                                               |
| `layout/Layout` | `best`, `flowOrder`, `layerBuiltins`, `leastWidth`, `nodeIndex`, `pick`, `quality`, `route`, `ruleAt`, `sizes`, `targetIds`, `visualTrack`                                                                   | Named in the sheets outside the blocks                                                    |
| `layout/Layout` | `Route`, `SolveAllOptions`, `VisualGraphOptions`, `VisualTrackOptions`, `answerOf`, `builtins`, `capabilitiesOf`, `isBuiltins`, `layerEngine`, `rounded`, `singlePass`, `solveAll`                           | In no sheet: as built (M0–M5), not reviewed                                               |
| `layout/Layout` | `Asked`, `OWN`, `RULES`, `asked`, `isAlign`, `isGap`, `isGroup`, `isNudge`, `isPin`, `isPort`, `isSize`, `namesOf`, `pointerOf`, `refused`, `renamed`                                                        | A layout rule read in one place, for every package                                        |
| `render/Assets` | `PinnedHost`, `Pinned`, `WebAddress`, `isPublicAddress`                                                                                                                                                      | In no sheet: as built (M0–M5), not reviewed                                               |
| `render/Frames` | `isSeekable`, `metrics`                                                                                                                                                                                      | In no sheet: as built (M0–M5), not reviewed                                               |
| `render/Png`    | `RasterizeOptions`, `faces`, `literalSvg`                                                                                                                                                                    | In no sheet: as built (M0–M5), not reviewed                                               |
| `render/Svg`    | `Colour`, `ElementOptions`, `Element`, `containerRules`, `cssVariable`, `elements`, `faceOf`, `fontStack`, `matrix`, `num`, `safeCssValue`, `safeText`                                                       | Named in the sheets outside the blocks                                                    |
| `render/Video`  | `Format`                                                                                                                                                                                                     | Named in the sheets outside the blocks                                                    |
| `render/Video`  | `durationOf`                                                                                                                                                                                                 | In no sheet: as built (M0–M5), not reviewed                                               |
| `render/Video`  | `makeFfmpeg`                                                                                                                                                                                                 | Internal cross-package encoder constructor used by `packages/cli` (`@stability unstable`) |
