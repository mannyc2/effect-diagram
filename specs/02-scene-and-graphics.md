# Spec 02: Unified `Visual` Tree, 2-Stage Incremental Compiler, `Solver` & `Camera` Contracts, `Scene.trace`/`index`, Premultiplied OKLab & `Viewport`

- **Phase:** 1
- **Governs:** `@effect-diagram/scene` (`Visual`, `Scene`, `Solver`, `Camera`, `Look`, `Color`, `Viewport`), `@effect-diagram/layout` (`Visual.graph`, `Visual.track`, solver implementations), `@effect-diagram/core` (`Diagram.toVisual`), `@effect-diagram/testing` (`SceneLaws`, `VisualLaws`)
- **Module Curation Sheet:** [curation/01-scene-and-visual.md](curation/01-scene-and-visual.md) (complete 139-export audit & zero-ellipsis signatures)
- **Status:** Ready (updated with all audit findings + Golden Program seam refinements `S1`–`S2`)

## 1. Motivation & Baseline Defects

Today's visual layer has six deep structural limitations:

1. **Five disconnected layout worlds that cannot compose:** `Layout.Graph`, `Track.solve`, `kit/Grid`, `kit/Draw`, and manual absolute coordinates (`bench/reel.ts:71-157`) cannot nest cleanly inside each other.
2. **Dead post-layout `Scene` breaks live edges and dynamic reflow:** Animating or dragging compiled flat `Scene.Mark[]` arrays detaches connected edges whenever nodes move (`play.ts:11-20`'s `keep` splice hack) and blocks layout-aware reflows.
3. **Single-contour `Outline` & missing boundary tracing:** `sceneTypes.ts:149` represents `Outline` as one contour `{ points, closed }` (cannot model donuts, rings, or glyph holes); arrows connect to rectangular bounding boxes rather than exact shape boundaries; `vector-effect` / non-scaling strokes are absent.
4. **No perceptual, gamut-safe color blending:** `Color` has no premultiplied OKLab `mix`/`mixMany` or CSS Color 4 gamut mapping.
5. **No spatial index for culling/hit-testing/drag:** Linear scans over marks & candidates degrade at scale (> 5k marks).
6. **Naming & layering gaps:** `Scene.Frame` collides with animation/video `Frame`s; `Scene.frame` collides with bounding boxes; `Scene.project` lacks `Scene.unproject`; putting `Solver` inside `layout` while `scene` calls it would create a `scene ↔ layout` cycle.

## 2. Architecture: Strictly Acyclic Layer 0–1 + 2-Stage Incremental `Visual`

To keep packages strictly acyclic (`PAT-19`), **`@effect-diagram/scene`** (Layer 0–1a) owns the **`Solver` interface** (`@effect-diagram/scene/Solver`), **`Camera`** (`@effect-diagram/scene/Camera`), **`Viewport`**, **`Color`**, **`Look`**, **`Scene`**, and **`Visual`**. **`@effect-diagram/layout`** (Layer 1b) imports `@effect-diagram/scene` to implement `Solver` layers (`layerBuiltins`, `layerElkWorker`, `Layout.route`) and provide `Visual.graph`/`Visual.track` strictly via `Visual.customLayout`. Scene NEVER imports layout.

```text
Visual (declarative 2D tree: shapes, text, bulk Visual.marks, containers, Bluefish relations, Fletcher anchors, customLayout, live connect/callout)
   │
   ▼  Stage 1: Visual.prepare  (Effect, requires Text.TextMetrics Service; reads Look.Current + optional Scene.Solver)
      - Top-down BoxConstraints { minW, maxW, minH, maxH } + bottom-up sizes + relayout boundaries
      - Per-dimension Claim ownership (Overconstrained -> LayoutError) + Tarjan SCC (Cycle -> LayoutError)
      - LCA frame resolution + bounded fixpoint rounds (NotConverged -> LayoutError / Problem)
      - Verified cache key: (structuralHash, Equal.equals hit check, constraints, envVersion)
      - Full obstacle-avoiding Stage-1 edge routes cached with layout
      -> PreparedVisual
   │
   ▼  Stage 2: Visual.evaluate (pure, < 0.05 ms)
      - Applies live poses/opacities/paints & active Camera (preserving space: "viewport" pins)
      - O(bends) similarity rubber-band + orthogonal elbow repair on live connect/callout endpoints via Scene.trace
      - Premultiplied OKLab + CSS Color 4 gamut-mapped paint resolution
      -> Scene.Scene (own-field TypeId brand, method-free IR + optional Scene.index packed STR R-tree)
```

- **Explicit `Text.TextMetrics` (`Context.Service`, P0-09):** `Visual.prepare` and `Visual.compile` declare `R = Text.TextMetrics` (NOT a silent `Context.Reference` default) so server/CI renders never silently measure with wrong fallback fonts. Hosts wire `Text.layerBuiltin` or `Layers.standard` in 1 line.

## 3. Normative Public API

### 3.1 `@effect-diagram/scene/Solver` (Interface in Layer 0 — Zero `scene ↔ layout` Cycle, P0-05)

```ts
export interface Capabilities {
  /** Layout.Rule tags this solver actually respects (e.g., "Pin", "Order", "Rank", "PortConstraint"). */
  readonly honours: ReadonlySet<string>
  /** Seeds layout from `previous` coordinates (ELK INTERACTIVE / mental-map stability). */
  readonly interactive: boolean
  readonly incremental: boolean
  readonly deterministic: boolean
  readonly maxNodes?: number | undefined
}

export class LayoutError extends /*#__PURE__*/ Schema.TaggedError<LayoutError>()("LayoutError", {
  reason: /*#__PURE__*/ Schema.Literals(["Overconstrained", "Cycle", "Unresolved", "NotConverged", "SolverFailed"]),
  node: Schema.String,
  dimensions: /*#__PURE__*/ Schema.Array(Schema.String),
  /** Relation ids claiming the dimension (Overconstrained) or forming the cycle (Cycle). */
  owners: /*#__PURE__*/ Schema.Array(Schema.String),
  detail: /*#__PURE__*/ Schema.optionalKey(Schema.String)
}) {}

export class Solver extends /*#__PURE__*/ Context.Service<Solver, {
  readonly capabilities: Capabilities
  readonly solve: (request: LayoutRequest) => Effect.Effect<Placed, LayoutError>
}>()("~effect-diagram/scene/Solver") {}
```

### 3.2 `@effect-diagram/scene/Visual`

#### Core Type, Sync/Async Tagging, Ownership Claims & Qualified Names (`diagrams` `.>>`)

```ts
export const TypeId = "~effect-diagram/scene/Visual" as const
export type TypeId = typeof TypeId

export type Mode = "sync" | "async"
export type Dimension = "left" | "centerX" | "right" | "width" | "top" | "centerY" | "bottom" | "height"

export interface Claim {
  readonly relation: string
  readonly node: Ref
  readonly dimension: Dimension
}

export interface BoxConstraints {
  readonly minW: number
  readonly maxW: number
  readonly minH: number
  readonly maxH: number
}

export interface Visual<M extends Mode = Mode> extends Pipeable.Pipeable, Inspectable.Inspectable {
  readonly [TypeId]: TypeId
  readonly _mode: M
  readonly _tag: string
}

export const isVisual: (u: unknown) => u is Visual

export const RefTypeId = "~effect-diagram/scene/VisualRef" as const
export interface Ref extends Inspectable.Inspectable {
  readonly [RefTypeId]: typeof RefTypeId
  readonly id: string
  readonly top: AnchorRef
  readonly right: AnchorRef
  readonly bottom: AnchorRef
  readonly left: AnchorRef
  readonly center: AnchorRef
  readonly topLeft: AnchorRef
  readonly topRight: AnchorRef
  readonly bottomLeft: AnchorRef
  readonly bottomRight: AnchorRef
  /** Exact perimeter point at angle `deg` via `Scene.trace`. */
  readonly angle: (deg: number) => AnchorExpr
}

/** Bluefish's `Ref`: one node may participate in multiple relations resolved in their LCA frame. */
export const ref: (name: string, options?: { readonly select?: (prepared: PreparedVisual) => Scene.Box }) => Ref
export const bind: {
  (ref: Ref): <M extends Mode>(self: Visual<M>) => Visual<M>
  <M extends Mode>(self: Visual<M>, ref: Ref): Visual<M>
}

/** `diagrams`' `.>>` / `localize`: prefix names inside a reusable component or seal them from outside relations. */
export const qualify: {
  (prefix: string): <M extends Mode>(self: Visual<M>) => Visual<M>
  <M extends Mode>(self: Visual<M>, prefix: string): Visual<M>
}
export const localize: <M extends Mode>(self: Visual<M>) => Visual<M>
```

#### Atomic Primitives & Bulk Leaf Nodes (`Visual.marks`, P2-13)

```ts
export const empty: Visual<"sync">
export const rect: (options: RectOptions) => Visual<"sync">
export const circle: (options: CircleOptions) => Visual<"sync">
export const ellipse: (options: EllipseOptions) => Visual<"sync">
export const line: (from: Scene.Point, to: Scene.Point, options?: LineOptions) => Visual<"sync">
export const path: (outline: Scene.Outline, options?: ShapePaintOptions) => Visual<"sync">
export const polygon: (points: ReadonlyArray<Scene.Point>, options?: ShapePaintOptions) => Visual<"sync">
export const text: (content: string, options?: TextOptions) => Visual<"sync">
export const image: (href: string, options: ImageOptions) => Visual<"sync">
export const icon: (name: string, options?: IconOptions) => Visual<"sync">
export const fromScene: (scene: Scene.Scene, options?: { readonly id?: string | undefined }) => Visual<"sync">

/**
 * Plot-inspired bulk leaf node (P2-13): one `Visual` node + single relayout boundary holding
 * an array of data-encoded leaf marks (for charts, packets, gantt bars), preventing per-mark
 * Visual/Box allocation overhead on `bench/measure.ts` (`allocBytesPerDraw <= 1.5x` v1 baseline).
 */
export const marks: <A>(options: {
  readonly key: string
  readonly version: number
  readonly size: Scene.Size
  readonly data: ReadonlyArray<A>
  readonly encode: (datum: A, index: number) => Scene.Mark
}) => Visual<"sync">
```

#### Containers, Envelopes, Bluefish Relations (with Ownership), Fletcher Anchors & `customLayout`

```ts
// Box containers: primary payload (children) first, optional styling/layout trailing (`API-03`)
// Each acts as a relayout boundary when given fixed dimensions.
export const row: (children: ReadonlyArray<Visual>, options?: StackOptions) => Visual
export const column: (children: ReadonlyArray<Visual>, options?: StackOptions) => Visual
export const grid: (children: ReadonlyArray<Visual>, options?: GridOptions) => Visual
export const zStack: (children: ReadonlyArray<Visual>, options?: { readonly anchor?: Anchor | undefined }) => Visual
export const canvas: (children: ReadonlyArray<Visual>, options?: CanvasOptions) => Visual

// Pipeable `dual` visual modifiers (`API-04`: constructors construct; `with*` attaches cleanly with zero overload collisions)
export const pad: {
  (padding: Padding): <M extends Mode>(self: Visual<M>) => Visual<M>
  <M extends Mode>(self: Visual<M>, padding: Padding): Visual<M>
}
export const place: {
  (at: Scene.Point | AnchorExpr): <M extends Mode>(self: Visual<M>) => Visual<M>
  <M extends Mode>(self: Visual<M>, at: Scene.Point | AnchorExpr): Visual<M>
}
export const withId: {
  (id: string): <M extends Mode>(self: Visual<M>) => Visual<M>
  <M extends Mode>(self: Visual<M>, id: string): Visual<M>
}
export const withBackdrop: {
  (backdrop: Visual<"sync">): <M extends Mode>(self: Visual<M>) => Visual<M>
  <M extends Mode>(self: Visual<M>, backdrop: Visual<"sync">): Visual<M>
}
export const withOverlay: {
  (overlays: ReadonlyArray<Visual>): <M extends Mode>(self: Visual<M>) => Visual
  <M extends Mode>(self: Visual<M>, overlays: ReadonlyArray<Visual>): Visual
}
export const withRelations: {
  (relations: ReadonlyArray<Relation>): <M extends Mode>(self: Visual<M>) => Visual<M>
  <M extends Mode>(self: Visual<M>, relations: ReadonlyArray<Relation>): Visual<M>
}

/** `diagrams`' Envelope & `beside`: extent along `direction` and touching juxtaposition keeping `self`'s origin. */
export const envelope: { (direction: Scene.Point): (self: PreparedVisual) => number; (self: PreparedVisual, direction: Scene.Point): number }
export const beside: {
  (that: Visual, options: { readonly direction: Scene.Point; readonly gap?: number | undefined }): (self: Visual) => Visual
  (self: Visual, that: Visual, options: { readonly direction: Scene.Point; readonly gap?: number | undefined }): Visual
}

/**
 * Bluefish non-hierarchical relations (pure `Relation` constructors attached via `Visual.withRelations`)
 * with strict per-dimension ownership:
 * - Each relation declares its `Claim`s on `(node, Dimension)`.
 * - Writing a dimension already claimed by another relation or container fails `prepare` with
 *   `LayoutError({ reason: "Overconstrained", owners: [ownerA, ownerB] })` — NEVER silent warn-and-skip.
 * - Cross-subtree relations resolve on transformed AABBs in the participants' lowest common ancestor (LCA) frame.
 * - Tarjan's SCC detects dependency cycles and fails with `LayoutError({ reason: "Cycle", owners })`.
 * - Independent relations solve in deterministic topological + declaration order.
 */
export const align: (axis: AlignAxis, refs: ReadonlyArray<Ref>, options?: AlignOptions) => Relation
export const distribute: (axis: "horizontal" | "vertical", refs: ReadonlyArray<Ref>, options?: DistributeOptions) => Relation
export const surround: (refs: ReadonlyArray<Ref>, options?: SurroundOptions) => Relation
export const connect: (from: AnchorRef | AnchorExpr, to: AnchorRef | AnchorExpr, options?: ConnectOptions) => Visual<"sync">
export const callout: (target: AnchorRef | AnchorExpr, content: Visual<"sync">, options?: CalloutOptions) => Visual<"sync">

/** Fletcher/CeTZ composable Anchor algebra resolved live in Stage 2. */
export namespace Anchor {
  export const lerp: (a: AnchorRef | AnchorExpr, b: AnchorRef | AnchorExpr, t: number) => AnchorExpr
  export const hv: (a: AnchorRef | AnchorExpr, b: AnchorRef | AnchorExpr) => AnchorExpr // "-|"
  export const vh: (a: AnchorRef | AnchorExpr, b: AnchorRef | AnchorExpr) => AnchorExpr // "|-"
  export const offset: (a: AnchorRef | AnchorExpr, dx: number, dy: number) => AnchorExpr
}

/** Observable Plot / Vega-Lite inspired small-multiples faceting with `resolve` for shared/independent scales. */
export const facet: ...

/**
 * Public layout extension hook (`PAT-19`).
 * Every closure-valued `solve` MUST carry an explicit `(key, version)` pair so Stage-1 caching is sound
 * (dev-mode check asserts one `(key, version)` never maps to two function identities in a session).
 */
export const customLayout: <M extends Mode = "async">(options: {
  readonly key: string
  readonly version: number
  readonly mode?: M | undefined
  readonly children: ReadonlyArray<{ readonly id: string; readonly visual: Visual }>
  readonly solve: (
    measured: ReadonlyMap<string, Scene.Size>,
    constraints: BoxConstraints
  ) => M extends "sync"
    ? LayoutResult
    : Effect.Effect<LayoutResult, LayoutError>
}) => Visual<M>
```

#### Live Connectors (Stage-1 Route + Stage-2 Rubber-Band, P1-03) & Compilation

- **`Visual.connect` / `Visual.callout`:**
  - **Stage 1:** Full obstacle-avoiding route (including Fletcher-style `labelPos`, `labelSide: "auto" | "left" | "right" | "center"`, `labelSep`, `crossing` gaps, `snapTo`), cached with the prepared layout.
  - **Stage 2 (`< 0.05 ms`):** When endpoints move by $\delta_{\text{src}}, \delta_{\text{dst}}$, interior bends transform via the similarity map matching the old endpoint pair to the new one, and the two end segments repair in $O(\text{bends})$ with an orthogonal elbow (clamped onto each node's `Scene.trace`). Full obstacle re-routing runs on the next idle Stage-1 pass.
- **Stage-1 Cache Key Soundness (P1-01):**
  - Because `Hash.optimize` retains 31 bits (`Hash.js:231` — birthday collision probability ~90% at $10^5$ subtrees!), the Stage-1 cache bucket MUST key on `(structuralHash, constraints, envVersion)` AND verify **`Equal.equals` on every hit**!
  - Relayout boundaries (fixed-size containers, `Visual.marks`, `fromScene`) stop invalidation from climbing to the root, delivering true 5–20× speedup on speculative Dragology renders.
  - Text-wrap / track-sizing fixpoints iterate at most 5 rounds (cf. Typst) and fail or emit a `Problem({ code: "NotConverged" })` rather than silently returning an unconverged layout.
- **`compileSync` Typing (P1-03):**
  ```ts
  export const prepare: {
    (options?: CompileOptions): (visual: Visual) => Effect.Effect<PreparedVisual, LayoutError, Text.TextMetrics>
    (visual: Visual, options?: CompileOptions): Effect.Effect<PreparedVisual, LayoutError, Text.TextMetrics>
  }
  export const compile: {
    (options?: CompileOptions): (visual: Visual) => Effect.Effect<Scene.Scene, LayoutError, Text.TextMetrics>
    (visual: Visual, options?: CompileOptions): Effect.Effect<Scene.Scene, LayoutError, Text.TextMetrics>
  }
  /** Typed to accept strictly synchronous visuals (`Visual<"sync">`) — refuses async solvers at compile time! */
  export const compileSync: {
    (
      options: CompileOptions & { readonly measure: Text.Measure }
    ): (visual: Visual<"sync">) => Result.Result<Scene.Scene, LayoutError>
    (
      visual: Visual<"sync">,
      options: CompileOptions & { readonly measure: Text.Measure }
    ): Result.Result<Scene.Scene, LayoutError>
  }
  ```

### 3.3 Perceptual Color: Premultiplied OKLab + CSS Color 4 Gamut Mapping (`@effect-diagram/scene/Color`, P0-07)

To eliminate both the OKLCH↔OKLab discontinuity when a 3rd weight becomes non-zero AND dark alpha fringes when mixing with `transparent`:

```ts
/**
 * Premultiplied OKLab interpolation by default for every N (continuous across 2-way and N-way blends!).
 * Explicit `space: "oklch"` (`hue: "shorter" | "longer"`) is available ONLY on 2-way `mix`.
 */
export const mix: {
  (
    to: string,
    t: number,
    options?: { readonly space?: "oklab" | "oklch" | undefined; readonly hue?: "shorter" | "longer" | undefined }
  ): (from: string) => Option.Option<string>
  (
    from: string,
    to: string,
    t: number,
    options?: { readonly space?: "oklab" | "oklch" | undefined; readonly hue?: "shorter" | "longer" | undefined }
  ): Option.Option<string>
}

/** N-way barycentric premultiplied OKLab blend (weights normalized to sum 1). Exact agreement with 2-way OKLab `mix`. */
export const mixMany: (
  colors: Array.NonEmptyReadonlyArray<string>,
  weights: ReadonlyArray<number>
) => Option.Option<string>

/** CSS Color 4 gamut mapping: binary-search chroma reduction in OKLCH until ΔE_OK <= 0.02 of clipped target gamut. */
export const toGamut: (color: string, gamut?: "srgb" | "p3") => Option.Option<string>
```

### 3.4 Unified `Camera` (`@effect-diagram/scene/Camera` — Layer 0, P1-05)

Lives in `@effect-diagram/scene` so `Board`, `Stage`, `Render`, and `Motion` all share ONE camera without depending on `@effect-diagram/motion`:

```ts
export const TypeId = "~effect-diagram/scene/Camera" as const
export type TypeId = typeof TypeId

export interface Camera extends Equal.Equal {
  readonly [TypeId]: TypeId
  readonly x: number
  readonly y: number
  readonly zoom: number // strictly > 0
  readonly rotate: number // degrees
}

export const Schema: Schema.Codec<Camera>
export const isCamera: (u: unknown) => u is Camera
export const identity: Camera
export const fitBox: (box: Scene.Box, viewport: Scene.Size, options?: FitCameraOptions) => Camera
export const panBy: { (delta: Scene.Point): (self: Camera) => Camera; (self: Camera, delta: Scene.Point): Camera }
/** Anchored zoom keeping world point `a_w` under screen anchor `a_s`: `c(t) = a_w - (a_s - v_c) / z(t)`. */
export const zoomAt: {
  (factor: number, anchorScreen: Scene.Point, viewport: Scene.Size): (self: Camera) => Camera
  (self: Camera, factor: number, anchorScreen: Scene.Point, viewport: Scene.Size): Camera
}
/**
 * Smooth camera flight interpolation:
 * - `"van-wijk-nuij"` (default, ρ ≈ 1.4): optimal pan-and-zoom trajectory (InfoVis 2003).
 * - `"log-zoom"`: interpolates `log(zoom)` linearly so perceived zoom velocity is constant.
 */
export const interpolate: (
  from: Camera,
  to: Camera,
  t: number,
  options?: { readonly mode?: "van-wijk-nuij" | "log-zoom" | undefined; readonly rho?: number | undefined }
) => Camera
export const project: (camera: Camera, viewport: Scene.Size, world: Scene.Point) => Scene.Point
export const unproject: (camera: Camera, viewport: Scene.Size, screen: Scene.Point) => Option.Option<Scene.Point>
```

### 3.5 `Viewport` (`@effect-diagram/scene/Viewport`) & `Scene` IR Enhancements (`Scene.trace`, `Scene.index`, Multi-Contour `Outline`, Non-Scaling Strokes)

1. **`Viewport`:** Replaces `Scene.Frame` (`TypeId`, `Schema`, `Equal`, `landscape`/`vertical`/`square`/`slide`, `withFit`/`withSafe`/`withBackdrop`, `safeBox`).
2. **Multi-contour cubic Bézier `Scene.Outline` (P1-02, preserving `sceneTypes.ts:148` cubic segment encoding):**
   ```ts
   export interface Contour {
     readonly points: ReadonlyArray<number> // [x0, y0, c1x, c1y, c2x, c2y, x1, y1, ...]
     readonly closed: boolean
   }
   export interface Outline {
     readonly contours: ReadonlyArray<Contour>
     readonly fillRule: "nonzero" | "evenodd"
   }
   ```
   Supports donuts, ring charts, and glyph holes in `Scene.trace`, `Scene.hit`, and `Morph` (deleting mutating `Scene.lineTo` in favor of immutable `polyline` / `cubicOutline`).
3. **Non-scaling strokes (P1-02 + verified Appendix A #1):**
   - `Scene.Paint` gains `strokeScaling?: "scale" | "fixed" | undefined`.
   - `Svg.write` emits `vector-effect="non-scaling-stroke"` for `"fixed"`.
   - Because empirical testing proved `@resvg/resvg-wasm` ignores `vector-effect="non-scaling-stroke"`, `Png.write` / `Frames.stream` bake ancestor transforms into path coordinates before rasterization (Spec 06 `pngStrokeScalingParityLaw`).
4. **`Scene.trace` (P1-02):**
   ```ts
   export interface TraceOptions {
     readonly hit?: "outermost" | "first" | undefined // default "outermost" (diagrams' maxTraceV)
     readonly origin?: "anchor" | "polylabel" | Scene.Point | undefined // polylabel for non-convex outlines
     readonly stroke?: "path" | "outer" | undefined // "outer": t' = t + (sw/2) / max(|n·d|, 1/miterLimit)
     readonly setback?: number | undefined // arrowhead setback
   }
   /** Local-space ray-cast via A^-1 (t is affine-invariant); never NaN; bbox fallback for zero-area marks. */
   export const trace: {
     (direction: Scene.Point, options?: TraceOptions): (self: Scene.Mark) => Option.Option<Scene.Point>
     (self: Scene.Mark, direction: Scene.Point, options?: TraceOptions): Option.Option<Scene.Point>
   }
   ```
5. **`Scene.index` (Packed STR R-Tree, P2-03):**
   ```ts
   export interface SpatialIndex {
     readonly search: (box: Scene.Box) => ReadonlyArray<string>
     readonly kNearest: (point: Scene.Point, k: number, keep?: (id: string) => boolean) => ReadonlyArray<string>
   }
   export const index: (scene: Scene.Scene) => SpatialIndex
   ```
   Powers viewport culling (> 5k marks), O(log n) `Scene.hit`, and static drag candidate `kNearest` selection (replacing `TxPriorityQueue`).
6. **`Scene.boundsOf`, `Scene.unproject`, `Scene.hit`/`find` (`Option`), own-field `Scene.TypeId`, `Scene.modify`, `Scene.CombinerDefs`, and `Look.rule` + `Look.Style.effect`.**

## 4. Executable Laws (`SceneLaws` & `VisualLaws`)

1. **`ownershipLaw` & `cycleLaw`:** Two relations claiming the same `(node, Dimension)` fail `prepare` with `LayoutError("Overconstrained")` naming both; an unsolved dependency SCC fails with `LayoutError("Cycle")` listing its members.
2. **`prepareDeterminismLaw` & `localizeSealsLaw`:** Permuting independent relations produces an `Equal` `Scene`; `localize(qualify(v, p))` exposes zero internal names.
3. **`cacheSoundLaw`:** Preparing with `{ previous }` and cache enabled yields an `Equal` `Scene` to cold preparation across arbitrary generated edit sequences (verified with `Equal.equals` on hash hits).
4. **`connectAttachedLaw`:** After any Stage-2 evaluation with moved nodes, every `Visual.connect` endpoint lies on its node's `Scene.trace` within `0.5 px`, and every `orthogonal` route retains strictly axis-aligned segments.
5. **`traceOnBoundaryLaw`, `traceAffineLaw` & `traceTotalLaw`:** Hit lies on the outline within `1e-6` and is outermost; tracing a transformed mark equals transforming the trace of the untransformed mark; `trace` never returns `NaN` for any finite-bounds mark.
6. **`indexAgreesLaw`:** `Scene.index(scene).search` and `kNearest` agree exactly with brute force on generated scenes.
7. **`zoomAnchorLaw` & `projectUnprojectRoundTripLaw`:** `Camera.zoomAt` moves the anchor's screen position by `< 0.5 px`; `Camera.unproject(c, vp, Camera.project(c, vp, p)) === Option.some(p)` within `1e-6 px`.
8. **`mixContinuousLaw`, `mixOklabAgreesLaw` & `inGamutLaw`:** `‖mixMany(c, w) − mixMany(c, w′)‖_OKLab <= L · ‖w − w′‖₁`; 2-color `mixMany` equals `mix(..., { space: "oklab" })`; every gamut-mapped paint is strictly inside target gamut.
9. **`visualBoundsLaw`, `visualContiguousGroupsLaw`, `clipAwareHitLaw`, & `viewportSchemaRoundTripLaw`.**

## 5. Acceptance Criteria

- [x] `@effect-diagram/scene/Solver` & `@effect-diagram/scene/Camera` implemented in Layer 0 (zero `scene ↔ layout` cycle).
- [x] `@effect-diagram/scene/Visual` implemented with per-dimension ownership, Tarjan SCC, LCA frames, `BoxConstraints`, relayout boundaries, `qualify`/`localize`, `envelope`/`beside`, `Visual.marks`, Fletcher anchors, Stage-1/Stage-2 routing, verified cache key, and sync-typed `compileSync`.
- [x] `Scene.trace`, multi-contour `Outline`, `stroke.scaling`, `Scene.index` (STR R-tree), premultiplied OKLab `Color.mix`/`mixMany`/`toGamut`, `Look.rule` + `effect`, and `Viewport` implemented.
- [x] All 9 `SceneLaws` & `VisualLaws` pass under `@effect/vitest`.

### Landed (2026-12-13, branch `v2/phases`)

Phase 1 landed as three merges, `v2/p1-visual` (Solver, Visual, VisualLaws), `v2/p1-look` (Color, Viewport, Camera,
Look) and `v2/p1-scene` (multi-contour Outline, strokeScaling, trace, index, renames), with `bun run ready` green on the
merged tree and diagram output unchanged. Laws: 8 `VisualLaws` (`ownership`, `cycle`, `prepareDeterminism`,
`localizeSeals`, `cacheSound`, `connectAttached`, `bounds`, `contiguousGroups`) and 10 `SceneLaws` (`zoomAnchorLaw`,
`projectUnprojectRoundTripLaw`, `mixContinuous`, `mixOklabAgrees`, `inGamut`, `viewportSchemaRoundTrip`,
`traceOnBoundary`, `traceAffine`, `traceTotal`, `indexAgrees`), all passing. Where it differs from the text above:

- `Scene.camera` is still a `Matrix` (render, motion and lint read it); `Camera.toMatrix` bridges. Board, motion and
  stage use `Camera` for placement maths only, until Phases 2 and 4.
- `Scene.trace` follows curation/01: `Scene.trace(mark, direction, options?)`.
- PNG geometry-baking for `strokeScaling: "fixed"` is Phase 3's render work; SVG writes `vector-effect`.
- `mixMatrix` is gone from Scene's API; a private copy lives in motion until Phase 2's `Morph`. Morphs between outlines
  of different contour counts cross-fade until then.
- `Visual`: orthogonal routing picks the elbow route crossing the fewest obstacles (not a full router); a `surround`
  frame does not follow members an outer scope moves later; `localize` seals names without prefixing ids; no dev-mode
  check that a `customLayout` `(key, version)` always names one closure; async custom layouts re-run Stage 1 (at most
  64 times).
- `Viewport.vertical` has default safe margins (top 220, bottom 420); `Camera.InterpolateOptions` gains `span` (the
  screen width a flight is planned for); Color exports `outsideOf` and `toOklab` for the laws.
