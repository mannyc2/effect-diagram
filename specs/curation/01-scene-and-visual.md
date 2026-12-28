# Module Curation Sheet 01: `@effect-diagram/scene` (`Solver`, `Color`, `Viewport`, `Camera`, `Look`, `Scene`, `Visual`)

- **Governs:** Phase 1 (`specs/02-scene-and-graphics.md`) — Layer 0–1a public API contract
- **Audits:** [packages/scene/etc/scene.api.md](../../packages/scene/etc/scene.api.md) (all 139 v1 exports: 10 `Color`, 7
  `Frame`, 43 `Look`, 79 `Scene`)
- **Conforms to:** [docs/api-design.md](../../docs/api-design.md) (`API-01`–`API-10`) &
  [docs/patterns.md](../../docs/patterns.md) (`PAT-01`–`PAT-20`)
- **Status:** Ready for Review & Type-First Stubbing (`packages/effect-diagram/test/types/scene-visual.type.test.ts`)

---

## 1. Mental Model & Non-Goals

`@effect-diagram/scene` is the **pure 2D graphics, color, camera, theming, and declarative visual-tree engine** of
`effect-diagram` (Layer 0–1a). Anyone building custom infographics, vector posters, charts, or UI canvases can install
`@effect-diagram/scene` alone with zero dependency on diagrams, graph solvers, animation timelines, or drag engines.

- **What it owns:**
  - **Layer 0 (Value & Contract Foundation):** `Solver` (layout solver service contract + `Capabilities` +
    `LayoutError`), `Color` (perceptual premultiplied OKLab / OKLCH + CSS Color 4 gamut mapping), `Viewport`
    (aspect/safe-area/fit framing), `Camera` (anchored zoom, van Wijk–Nuij / log-zoom flight, projection), `Look`
    (composable theme IR, rules, `Look.Current` reference, `Look.ThemeService`), and `Scene` (own-field `TypeId` vector
    IR, multi-contour cubic Bézier `Outline`, `Scene.trace`, `Scene.index`, `Scene.lint`).
  - **Layer 1a (Declarative 2D Visual Algebra):** `Visual` (composable 2D tree unifying atomic marks, `Visual.marks` bulk
    nodes, box containers, `Envelope`/`beside`, per-dimension Bluefish relations with Tarjan SCC + LCA frames, Fletcher
    anchors, `Visual.connect`/`callout`, `Visual.customLayout`, and the 2-stage incremental compiler `prepare` →
    `evaluate`).
- **Explicit Non-Goals (Strictly Owned by Other Layers):**
  - Zero graph/track solver implementations (owned by Layer 1b `@effect-diagram/layout`, which imports `@effect-diagram/scene`).
  - Zero temporal interpolation, springs, or N-way scene morphing (owned by Layer 2 `@effect-diagram/morph` and Layer 3a
    `@effect-diagram/motion`).
  - Zero SVG/PNG/video serialization or IO (owned by Layer 4 `@effect-diagram/render`).
  - Zero diagram schemas, catalogs, or Mermaid parsers (owned by Layer 4 `@effect-diagram/core`).

---

## 2. Complete Diff Audit Against `packages/scene/etc/scene.api.md` (139 v1 Exports)

Every single symbol in [packages/scene/etc/scene.api.md](../../packages/scene/etc/scene.api.md) is accounted for below
against cross-repo usage.

### 2.1 `Color` (10 v1 exports → 14 curated exports)

| v1 Export                                                                                 | Cross-Repo Usage                             | Disposition | v2 Contract / Rationale                                                                                                                                                                                   |
| ----------------------------------------------------------------------------------------- | -------------------------------------------- | ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Rgba`, `rgba`, `hex`, `over`, `ratio`, `oklch`, `fromOklch`, `distance`, `wash`, `names` | `core`, `testing`, `types`, `effect-diagram` | **Keep**    | Preserve all 10; ensure full TSDoc on every export (`API-01`).                                                                                                                                            |
| _(new)_                                                                                   | —                                            | **Add**     | `Oklab` tuple type, `oklab`, `fromOklab`, `mix` (premultiplied OKLab default; explicit 2-way OKLCH), `mixMany` (barycentric premultiplied OKLab), `toGamut` (CSS Color 4 binary-search chroma reduction). |

### 2.2 `Frame` → `Viewport` (7 v1 exports → 13 curated exports)

| v1 Export                            | Cross-Repo Usage                               | Disposition              | v2 Contract / Rationale                                                                                                                               |
| ------------------------------------ | ---------------------------------------------- | ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Frame` (module & interface)         | `bench/reel.ts`, `motion`, `render`            | **Rename → `Viewport`**  | Reserves `Frame` exclusively for animation/video frames (`Frames.Frame`, `Spec 01`). Adds own-field `TypeId`, `isViewport`, `Schema`, `Equal`/`Hash`. |
| `Margins`, `safeBox`, `square`, `og` | `apps/docs`, `motion`, `effect-diagram`        | **Keep (in `Viewport`)** | `safeBox` becomes `dual` on `Viewport`; `Margins` fully documented.                                                                                   |
| `reel`                               | `apps/docs`, `bench/reel.ts`, `effect-diagram` | **Rename → `vertical`**  | Parameterized `Viewport.vertical(options?)` (default `1080 × 1920`, safe margins) alongside `landscape` (replaces `video`), `square`, `slide`, `og`.  |
| `video`                              | `effect-diagram`                               | **Rename → `landscape`** | `Viewport.landscape(options?)` (default `1920 × 1080`); avoids collision with `Video` module.                                                         |
| _(new)_                              | —                                              | **Add**                  | `TypeId`, `isViewport`, `Schema`, `make`, `slide`, `withFit`, `withSafe`, `withBackdrop` (`dual` + `Pipeable`).                                       |

### 2.3 `Look` (43 v1 exports → 48 curated exports, strictly tiered)

| v1 Export                                                                                                                                                                                                | Cross-Repo Usage                                      | Disposition                                  | v2 Contract / Rationale                                                                                                                                                                                               |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- | -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Look`                                                                                                                                                                                                   | 8 packages                                            | **Upgrade**                                  | Adds own-field `TypeId`, `isLook`, `Equal`/`Hash`.                                                                                                                                                                    |
| `schema`, `override`                                                                                                                                                                                     | `agent`, `board`, `cli`, `core`, `testing`            | **Rename → `Schema`, `OverrideSchema`**      | Uniform PascalCase Schema naming alongside `Rule`, `Style`, `MarkerDef`, `ShapeDef` (`API-01`).                                                                                                                       |
| `Curve` (type + Schema)                                                                                                                                                                                  | `motion`, `effect-diagram`                            | **Rename → `CurveSpec` + `CurveSpecSchema`** | Eliminates collision with Layer 2 executable `Curve.Curve`; adds `{ _tag: "SpringPhysics", stiffness, damping, mass?, velocity? }` variant (`Spec 03`).                                                               |
| `colorOf`, `widthOf`                                                                                                                                                                                     | `core`, `effect-diagram`                              | **Upgrade → `Option`**                       | Return `Option.Option<string>` and `Option.Option<number>` instead of `\| undefined` (`API-06`), predicate-form `dual`.                                                                                               |
| `standard`, `print`, `contrast`, `mermaid`, `merge`, `derive`, `audit`, `tint`, `affects`, `forType`, `ReducerOverride`, `CombinerOverride`                                                              | `core`, `board`, `agent`, `render`, `testing`, `docs` | **Keep (Tier 1–2)**                          | Fully TSDoc every property on `Look`, `Override`, `Palette`, `Metrics`, `TypeStep`, `Brand`, `Motion`; `merge` gains `dual` overload.                                                                                 |
| `MarkerDef`, `ShapeDef`, `Rule`, `Style`, `Scheme`, `Shaping`, `Styles`, `Resolved`, `Palette`, `Metrics`, `Motion`, `TypeStep`, `Brand`, `CurveName`, `Preset`, `PresetName`, `PosePreset`, `Direction` | `core`, `motion`, `types`, `render`, `board`          | **Keep (Tier 2)**                            | `Style` already includes `effect`; ensure zero `// (undocumented)` properties.                                                                                                                                        |
| `NATIVE_SHAPES`, `schemesOf`, `styler`, `stylesOf`, `paint`, `unhonored`                                                                                                                                 | `core`, `testing`                                     | **Keep (Tier 3 Kit/Renderer Seam)**          | Documented explicitly as Tier-3 renderer/kit integration helpers (`PAT-19`).                                                                                                                                          |
| _(new)_                                                                                                                                                                                                  | —                                                     | **Add**                                      | `TypeId`, `isLook`, `rule(when, set)` builder, `Current` (`Context.Reference`), `layer(look)`, `withOverride(override)` (`Effect.updateService`), `ThemeService` (`Context.Service` holding `SubscriptionRef<Look>`). |

### 2.4 `Scene` (79 v1 exports → 77 curated exports, 5 deleted, 2 renamed, 7 upgraded, 8 added)

| v1 Export                                                                                                                                                                                                                                                                                                                                     | Cross-Repo Usage                                                | Disposition                    | v2 Contract / Rationale                                                                                                                                                              |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- | ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `lineTo`                                                                                                                                                                                                                                                                                                                                      | `core`, `types`                                                 | **Delete**                     | Mutating `Array<number>` helper for v1 single-contour `Outline`; replaced by immutable `polyline`/`cubicOutline`.                                                                    |
| `mixMatrix`                                                                                                                                                                                                                                                                                                                                   | `motion`, `effect-diagram`                                      | **Delete**                     | Linear matrix averaging collapses $180^\circ$ rotations (`specs/99`); replaced by Layer 2 `Morph` polar $R(\theta)\cdot S$.                                                          |
| `Placement`, `compose`, `toSpace`, `fromSpace`                                                                                                                                                                                                                                                                                                | `board`, `apps/docs`, `effect-diagram`                          | **Move & Unify → `Camera`**    | `Placement` `{ x, y, scale, rotate }` was a duplicate 2D similarity camera; unified into Layer 0 `Camera` (`Spec 02 §3.4`).                                                          |
| `frame`                                                                                                                                                                                                                                                                                                                                       | `motion`, `effect-diagram`                                      | **Rename → `boundsOf`**        | Eliminates the 5th meaning of "frame" (`Spec 01`).                                                                                                                                   |
| `schema`                                                                                                                                                                                                                                                                                                                                      | `agent`, `effect-diagram`                                       | **Rename → `Schema`**          | Uniform PascalCase Schema naming (`API-01`).                                                                                                                                         |
| `Scene`                                                                                                                                                                                                                                                                                                                                       | 12 packages                                                     | **Upgrade**                    | Own-field `readonly [TypeId]: TypeId`, `camera?: Camera.Camera \| undefined` (replaces raw `Matrix`), `modify` (`dual`), `isScene`.                                                  |
| `Outline`                                                                                                                                                                                                                                                                                                                                     | 6 packages                                                      | **Upgrade (Multi-Contour)**    | `{ readonly contours: ReadonlyArray<Contour>; readonly fillRule: "nonzero" \| "evenodd" }` supporting holes, rings, and glyph contours (`Spec 02 §3.5`).                             |
| `Paint`                                                                                                                                                                                                                                                                                                                                       | 9 packages                                                      | **Upgrade**                    | Adds `readonly strokeScaling?: "scale" \| "fixed" \| undefined` (Appendix A #1).                                                                                                     |
| `find`, `hit`, `safeImageHref`                                                                                                                                                                                                                                                                                                                | `board`, `render`, `testing`, `effect-diagram`                  | **Upgrade → `Option`**         | Return `Option.Option<Mark>` / `Option.Option<string>` instead of `\| undefined` (`API-06`); `hit` accelerated by `SpatialIndex`.                                                    |
| `Point`, `Box`, `Pose`                                                                                                                                                                                                                                                                                                                        | 10 packages                                                     | **Upgrade (`Equal` + `Hash`)** | Value constructors `point(x, y)`, `box(x, y, w, h)`, `size(w, h)` attach `Equal.symbol` & `Hash.symbol` for Stage-1 cache verification.                                              |
| `Mark`, `Rect`, `Ellipse`, `Path`, `Text`, `Icon`, `Image`, `ImageFit`, `Role`, `Group`, `BlendMode`, `ClipShape`, `Origin`, `Matrix`, `Defs`, `FillDef`, `Stop`, `PatternKind`, `EffectDef`, `Shadow`, `Sticker`, `Glow`, `Blur`, `Grain`, `Swatch`, `Fit`, `Placed`, `LintOptions`, `Deform`, `PageBox`, `Nested`, `Posed`                  | `core`, `render`, `board`, `motion`, `drag`, `types`, `testing` | **Keep**                       | Rename internal `Base` → exported `MarkBase`; add missing TSDoc to every single property (`zero // (undocumented)`).                                                                 |
| `empty`, `bounds`, `groupBounds`, `near`, `distance`, `ofPart`, `anchor`, `outline`, `pointAt`, `length`, `trim`, `polyline`, `fromPage`, `parts`, `surfaces`, `deform`, `repaint`, `lint`, `legible`, `overlaps`, `overlay`, `translate`, `worldTransform`, `effectiveOpacity`, `project`, `group`, `nested`, `placeImage`, `move`, `filter` | `core`, `render`, `board`, `motion`, `drag`, `types`, `testing` | **Keep**                       | Ensure predicate-form `dual` (`API-05`) on all subject-first functions; clarify `anchor` (cardinal bbox convenience) vs `trace` (exact outline ray-cast).                            |
| _(new)_                                                                                                                                                                                                                                                                                                                                       | —                                                               | **Add**                        | `TypeId`, `isScene`, `Size`, `Contour`, `MarkBase`, `SpatialIndex`, `TraceOptions`, `point`, `box`, `size`, `cubicOutline`, `modify`, `trace`, `index`, `unproject`, `CombinerDefs`. |

### 2.5 New Modules in `@effect-diagram/scene` (Zero v1 Exports)

- **`@effect-diagram/scene/Solver`** (Layer 0): `Capabilities`, `PortSpec`, `LayoutNode`, `LayoutEdge`, `LayoutRule`,
  `LayoutRequest`, `PlacedNode`, `PlacedEdge`, `Placed`, `LayoutError`, `Solver` (`Context.Service`), `solve`
  (module-level accessor).
- **`@effect-diagram/scene/Camera`** (Layer 0): `TypeId`, `Camera`, `FitCameraOptions`, `InterpolateOptions`, `Schema`,
  `isCamera`, `identity`, `make`, `fitBox`, `panBy`, `zoomAt`, `compose`, `interpolate`, `project`, `unproject`,
  `toMatrix`.
- **`@effect-diagram/scene/Visual`** (Layer 1a): Full zero-ellipsis public algebra specified in §3.7 below.

---

## 3. Complete Public Surface (Zero `...` Ellipses, `API-01` Sections 1–6)

Every signature below is normative and ready to copy directly into type-first `.ts` stubs.

### 3.1 `@effect-diagram/scene/Solver` (Layer 0)

```ts
import type * as Context from "effect/Context"
import type * as Effect from "effect/Effect"
import type * as Option from "effect/Option"
import type * as Schema from "effect/Schema"
import type * as Scene from "./Scene.ts"

// ── 1. Model, Capabilities & Errors ──────────────────────────────────────────

/** Honest declaration of what a layout solver supports (`PAT-20`). */
export interface Capabilities {
  /** `LayoutRule` `_tag` names this solver genuinely respects (e.g., `"Pin"`, `"Order"`, `"Rank"`, `"PortConstraint"`). */
  readonly honours: ReadonlySet<string>
  /** True when the solver seeds layering/placement from `request.previous` for mental-map stability. */
  readonly interactive: boolean
  /** True when the solver reuses partial results across small graph edits. */
  readonly incremental: boolean
  /** True when identical requests always yield `Equal` placements. */
  readonly deterministic: boolean
  /** Optional node-count ceiling above which routers should select another solver. */
  readonly maxNodes?: number | undefined
}

/** Port attachment specification on a graph node. */
export interface PortSpec {
  /** Stable port identifier unique within its owning node. */
  readonly id: string
  /** Preferred side of the node box (`"auto"` lets the solver pick). */
  readonly side?: "top" | "right" | "bottom" | "left" | "auto" | undefined
  /** Fixed offset along the chosen side in world px (used with `"FIXED_POS"` port constraints). */
  readonly offset?: number | undefined
}

/** Input node for a `LayoutRequest`. */
export interface LayoutNode {
  /** Stable node identifier. */
  readonly id: string
  /** Measured outer box width in world px. */
  readonly width: number
  /** Measured outer box height in world px. */
  readonly height: number
  /** Optional enclosing compound-node parent id. */
  readonly parent?: string | undefined
  /** Optional ports exposed on this node's boundary. */
  readonly ports?: ReadonlyArray<PortSpec> | undefined
}

/** Input directed edge for a `LayoutRequest`. */
export interface LayoutEdge {
  /** Stable edge identifier. */
  readonly id: string
  /** Source node identifier. */
  readonly from: string
  /** Target node identifier. */
  readonly to: string
  /** Optional source port identifier on `from`. */
  readonly fromPort?: string | undefined
  /** Optional target port identifier on `to`. */
  readonly toPort?: string | undefined
  /** Optional measured edge label size in world px. */
  readonly labelSize?: Scene.Size | undefined
  /** Edge weight influencing ranking/crossing priority (default `1`). */
  readonly weight?: number | undefined
}

/** Declarative layout constraint honored by capable solvers or reported as `unhonored`. */
export type LayoutRule =
  | { readonly _tag: "Pin"; readonly node: string; readonly at: Scene.Point }
  | { readonly _tag: "Order"; readonly nodes: ReadonlyArray<string> }
  | { readonly _tag: "Rank"; readonly nodes: ReadonlyArray<string>; readonly relation: "same" | "min" | "max" }
  | {
    readonly _tag: "PortConstraint"
    readonly node: string
    readonly mode: "FREE" | "FIXED_SIDE" | "FIXED_ORDER" | "FIXED_RATIO" | "FIXED_POS"
  }

/** Normalized layout problem passed to any `Solver` implementation. */
export interface LayoutRequest {
  /** Layout family hint (e.g., `"layered"`, `"stress"`, `"tree"`, `"track"`, `"grid"`). */
  readonly kind: string
  /** Primary flow direction (default `"TB"`). */
  readonly direction?: "TB" | "BT" | "LR" | "RL" | undefined
  /** Nodes to place. */
  readonly nodes: ReadonlyArray<LayoutNode>
  /** Edges to route. */
  readonly edges: ReadonlyArray<LayoutEdge>
  /** Optional declarative constraints checked against `capabilities.honours`. */
  readonly rules?: ReadonlyArray<LayoutRule> | undefined
  /** Minimum spacing between nodes in world px (default `32`). */
  readonly nodeSpacing?: number | undefined
  /** Minimum spacing between ranks/layers in world px (default `48`). */
  readonly rankSpacing?: number | undefined
  /** Previous placement for interactive seeding and mental-map stability. */
  readonly previous?: Option.Option<Placed> | undefined
}

/** Solved bounding box of a single node in world coordinates. */
export interface PlacedNode {
  /** Node identifier matching `LayoutNode.id`. */
  readonly id: string
  /** Placed bounding box in world coordinates. */
  readonly box: Scene.Box
  /** Resolved world positions of declared ports keyed by `PortSpec.id`. */
  readonly ports?: Readonly<Record<string, Scene.Point>> | undefined
}

/** Solved polyline route of a single edge in world coordinates. */
export interface PlacedEdge {
  /** Edge identifier matching `LayoutEdge.id`. */
  readonly id: string
  /** Ordered polyline vertices from source boundary to target boundary. */
  readonly points: ReadonlyArray<Scene.Point>
  /** Optional solved center point for the edge label. */
  readonly labelAt?: Scene.Point | undefined
}

/** Complete output of a `Solver.solve` run. */
export interface Placed {
  /** Placed nodes keyed by node id. */
  readonly nodes: Readonly<Record<string, PlacedNode>>
  /** Routed edges keyed by edge id. */
  readonly edges: Readonly<Record<string, PlacedEdge>>
  /** The content's far edges in world px, from 0, 0: its size when nothing passes the top or left edge (`frame`). */
  readonly size: Scene.Size
  /**
   * The content's box in world px: from its near edges (0, unless something placed passes the top or left edge and
   * stays there, as a box pinned there does under a solver that honours `Pin`) to its far ones, `size`'s. Absent, the
   * box from 0, 0 to `size` (M2).
   */
  readonly frame?: Scene.Box | undefined
  /** Rule `_tag` values from `request.rules` that this solver could not honor. */
  readonly unhonored: ReadonlyArray<string>
}

/** Typed failure emitted by `Visual.prepare` or any `Solver` implementation. */
export class LayoutError extends /*#__PURE__*/ Schema.TaggedError<LayoutError>()("LayoutError", {
  /** Machine-readable failure reason. */
  reason: /*#__PURE__*/ Schema.Literals(["Overconstrained", "Cycle", "Unresolved", "NotConverged", "SolverFailed"]),
  /** Primary node or ref id where the failure was detected. */
  node: Schema.String,
  /** Dimensions involved (e.g., `["centerX"]`, `["left", "width"]`). */
  dimensions: /*#__PURE__*/ Schema.Array(Schema.String),
  /** Relation ids claiming the same dimension (`Overconstrained`) or forming a cycle (`Cycle`). */
  owners: /*#__PURE__*/ Schema.Array(Schema.String),
  /** Optional human- and agent-readable diagnostic detail. */
  detail: /*#__PURE__*/ Schema.optionalKey(Schema.String)
}) {}

// ── 6. Service & Module Accessor ─────────────────────────────────────────────

/** Swappable layout solver contract (`PAT-20`, lives in Layer 0 to keep `scene` and `layout` acyclic). */
export class Solver extends /*#__PURE__*/ Context.Service<Solver, {
  readonly capabilities: Capabilities
  readonly solve: (request: LayoutRequest) => Effect.Effect<Placed, LayoutError>
}>()("~effect-diagram/scene/Solver") {}

/** Module-level convenience accessor invoking the active `Solver` from Context (`API-06`). */
export const solve: (request: LayoutRequest) => Effect.Effect<Placed, LayoutError, Solver>
```

---

### 3.2 `@effect-diagram/scene/Color` (Layer 0)

```ts
import type * as Array from "effect/Array"
import type * as Option from "effect/Option"

// ── 1. Model ─────────────────────────────────────────────────────────────────

/** Normalized sRGBA tuple with channels in `[0, 1]`. */
export type Rgba = readonly [r: number, g: number, b: number, a: number]

/** Perceptual OKLab tuple (`L` in `[0, 1]`, signed `a`/`b`, alpha `alpha` in `[0, 1]`). */
export type Oklab = readonly [L: number, a: number, b: number, alpha: number]

/** Options controlling 2-color perceptual interpolation (`mix`). */
export interface MixOptions {
  /** Interpolation color space (default `"oklab"` premultiplied; `"oklch"` allowed on explicit 2-way `mix`). */
  readonly space?: "oklab" | "oklch" | undefined
  /** Hue arc when `space: "oklch"` (default `"shorter"`). */
  readonly hue?: "shorter" | "longer" | undefined
  /** Target gamut for CSS Color 4 chroma-reduction mapping (default `"srgb"`). */
  readonly gamut?: "srgb" | "p3" | undefined
}

// ── 2. Parsing & Conversions ─────────────────────────────────────────────────

/** Parse any CSS color string (hex, rgb/rgba, hsl, oklch, oklab, named) into `Rgba`. */
export const rgba: (css: string) => Option.Option<Rgba>
/** Format sRGB channels (`0..1`) as lowercase `#rrggbb`. */
export const hex: (r: number, g: number, b: number) => string
/** Convert `Rgba` to perceptual `Oklab`. */
export const oklab: (c: Rgba) => Oklab
/** Convert `Oklab` to gamut-mapped CSS color string (`#rrggbb` or `rgba(...)`). */
export const fromOklab: (L: number, a: number, b: number, alpha?: number) => string
/** Convert `Rgba` to `[L, C, H]` in OKLCH (degrees). */
export const oklch: (c: Rgba) => readonly [lightness: number, chroma: number, hue: number]
/** Convert `[L, C, H]` in OKLCH to gamut-mapped `#rrggbb`. */
export const fromOklch: (L: number, C: number, H: number) => string
/** Return all CSS named colors supported by `rgba`. */
export const names: () => ReadonlyArray<string>

// ── 3. Perceptual Blending, Gamut Mapping & Contrast ─────────────────────────

/** Alpha-composite `fg` over `bg` (optionally scaling foreground alpha). */
export const over: (fg: string, bg: string, alpha?: number) => string

/**
 * Premultiplied perceptual 2-way color blend (`dual`).
 * Defaults to premultiplied OKLab so 2-way and N-way (`mixMany`) blends are strictly continuous.
 */
export const mix: {
  (to: string, t: number, options?: MixOptions): (from: string) => Option.Option<string>
  (from: string, to: string, t: number, options?: MixOptions): Option.Option<string>
}

/** N-way barycentric premultiplied OKLab blend (weights normalized to sum 1). Exact match with 2-way OKLab `mix`. */
export const mixMany: (
  colors: Array.NonEmptyReadonlyArray<string>,
  weights: ReadonlyArray<number>,
  options?: { readonly gamut?: "srgb" | "p3" | undefined }
) => Option.Option<string>

/** CSS Color 4 gamut mapping: binary-search OKLCH chroma reduction until `ΔE_OK <= 0.02` of clipped target gamut. */
export const toGamut: (color: string, gamut?: "srgb" | "p3") => Option.Option<string>

/** WCAG 2.1 relative-luminance contrast ratio in `[1, 21]`. */
export const ratio: (a: string, b: string) => Option.Option<number>

/** Euclidean perceptual distance in OKLab between two CSS colors. */
export const distance: (a: string, b: string) => Option.Option<number>

/** Derive a legible tinted surface fill from `color` against `canvas`, `lines`, and `words` contrast floors. */
export const wash: (
  color: Rgba,
  canvas: string,
  lines: ReadonlyArray<string>,
  words: ReadonlyArray<string>,
  most: number
) => string
```

---

### 3.3 `@effect-diagram/scene/Viewport` (Layer 0, Replaces `Frame`)

```ts
import type * as Equal from "effect/Equal"
import type * as Schema from "effect/Schema"
import type * as Scene from "./Scene.ts"

// ── 1. Model, Identity & Schema ──────────────────────────────────────────────

export const TypeId = "~effect-diagram/scene/Viewport" as const
export type TypeId = typeof TypeId

/** Inset margins defining the title-safe / UI-safe box inside a viewport (px). */
export interface Margins {
  /** Top inset in px (default `0`). */
  readonly top?: number | undefined
  /** Right inset in px (default `0`). */
  readonly right?: number | undefined
  /** Bottom inset in px (default `0`). */
  readonly bottom?: number | undefined
  /** Left inset in px (default `0`). */
  readonly left?: number | undefined
}

/** Fit policy placing scene content inside the viewport's safe box. */
export type FitMode = "contain" | "cover" | "none"

/** Serializable output viewport geometry, safe area, fit policy, and backdrop (own-field `TypeId`). */
export interface Viewport extends Equal.Equal {
  readonly [TypeId]: TypeId
  /** Output width in CSS px (strictly `> 0`). */
  readonly width: number
  /** Output height in CSS px (strictly `> 0`). */
  readonly height: number
  /** Safe-area margins reserved for platform chrome or subtitles. */
  readonly safe?: Margins | undefined
  /** How scene bounds fit inside `safeBox(viewport)` (default `"contain"`). */
  readonly fit?: FitMode | undefined
  /** Optional backdrop token or CSS color filling the viewport behind scene marks. */
  readonly backdrop?: string | undefined
}

/** Options accepted by viewport constructors and presets. */
export interface ViewportOptions {
  /** Width in CSS px. */
  readonly width?: number | undefined
  /** Height in CSS px. */
  readonly height?: number | undefined
  /** Optional safe-area margins. */
  readonly safe?: Margins | undefined
  /** Fit policy (default `"contain"`). */
  readonly fit?: FitMode | undefined
  /** Optional backdrop color or palette token. */
  readonly backdrop?: string | undefined
}

/** Total type guard checking own-field `Viewport.TypeId`. */
export const isViewport: (u: unknown) => u is Viewport

/** Round-trip Effect Schema codec (omits own-field `TypeId` on encode). */
export const Schema: Schema.Codec<Viewport>

// ── 2. Constructors & Presets ────────────────────────────────────────────────

/** Construct a validated `Viewport` with explicit `width` and `height`. */
export const make: (options: ViewportOptions & { readonly width: number; readonly height: number }) => Viewport
/** 9:16 vertical reel preset (default `1080 × 1920`, top/bottom safe chrome margins). */
export const vertical: (options?: ViewportOptions) => Viewport
/** 16:9 landscape video preset (default `1920 × 1080`). */
export const landscape: (options?: ViewportOptions) => Viewport
/** 1:1 square social preset (default `1080 × 1080`). */
export const square: (options?: ViewportOptions) => Viewport
/** 16:9 presentation slide preset (default `1600 × 900`, generous safe padding). */
export const slide: (options?: ViewportOptions) => Viewport
/** Open Graph social preview card preset (default `1200 × 630`). */
export const og: (options?: ViewportOptions) => Viewport

// ── 3. Combinators (`dual`) ──────────────────────────────────────────────────

/** Set the viewport's fit policy (`dual`). */
export const withFit: { (fit: FitMode): (self: Viewport) => Viewport; (self: Viewport, fit: FitMode): Viewport }
/** Set or replace the viewport's safe-area margins (`dual`). */
export const withSafe: { (safe: Margins): (self: Viewport) => Viewport; (self: Viewport, safe: Margins): Viewport }
/** Set the viewport's backdrop token or CSS color (`dual`). */
export const withBackdrop: {
  (backdrop: string): (self: Viewport) => Viewport
  (self: Viewport, backdrop: string): Viewport
}

// ── 4. Eliminators ───────────────────────────────────────────────────────────

/** Compute the usable inner `Scene.Box` after applying `viewport.safe` insets (`dual`). */
export const safeBox: (self: Viewport) => Scene.Box
```

---

### 3.4 `@effect-diagram/scene/Camera` (Layer 0, Unified Across `Scene`, `Motion`, `Stage`, `Board`)

```ts
import type * as Equal from "effect/Equal"
import type * as Option from "effect/Option"
import type * as Schema from "effect/Schema"
import type * as Scene from "./Scene.ts"

// ── 1. Model, Identity & Schema ──────────────────────────────────────────────

export const TypeId = "~effect-diagram/scene/Camera" as const
export type TypeId = typeof TypeId

/** Unified 2D camera state (world center `(x, y)`, positive `zoom`, clockwise `rotate` in degrees). */
export interface Camera extends Equal.Equal {
  readonly [TypeId]: TypeId
  /** World X coordinate centered in the viewport. */
  readonly x: number
  /** World Y coordinate centered in the viewport. */
  readonly y: number
  /** Zoom factor (`screenPx / worldPx`, strictly `> 0`). */
  readonly zoom: number
  /** Clockwise rotation in degrees. */
  readonly rotate: number
}

/** Options for fitting a world bounding box inside a viewport size. */
export interface FitCameraOptions {
  /** Uniform padding around `box` in screen px (default `24`). */
  readonly padding?: number | undefined
  /** Minimum allowed zoom factor (default `0.1`). */
  readonly minZoom?: number | undefined
  /** Maximum allowed zoom factor (default `8`). */
  readonly maxZoom?: number | undefined
  /** Fit policy: `"contain"` shows the whole box; `"cover"` fills the viewport (default `"contain"`). */
  readonly fit?: "contain" | "cover" | undefined
}

/** Options controlling smooth camera flight interpolation. */
export interface InterpolateOptions {
  /** `"van-wijk-nuij"` (default, optimal zoom-out-then-in arc) or `"log-zoom"` (constant perceived zoom speed). */
  readonly mode?: "van-wijk-nuij" | "log-zoom" | undefined
  /** Curvature factor `ρ` for van Wijk–Nuij flights (default `1.42`). */
  readonly rho?: number | undefined
}

/** Total type guard checking own-field `Camera.TypeId`. */
export const isCamera: (u: unknown) => u is Camera

/** Round-trip Effect Schema codec (validates `zoom > 0`, omits `TypeId` on encode). */
export const Schema: Schema.Codec<Camera>

// ── 2. Constructors ──────────────────────────────────────────────────────────

/** Identity camera centered at `(0, 0)` with `zoom = 1`, `rotate = 0`. */
export const identity: Camera

/** Construct a validated `Camera` (defaults: `x = 0`, `y = 0`, `zoom = 1`, `rotate = 0`). */
export const make: (options?: {
  readonly x?: number | undefined
  readonly y?: number | undefined
  readonly zoom?: number | undefined
  readonly rotate?: number | undefined
}) => Camera

/** Compute a `Camera` framing world `box` cleanly within `viewport` dimensions. */
export const fitBox: (box: Scene.Box, viewport: Scene.Size, options?: FitCameraOptions) => Camera

// ── 3. Combinators (`dual`) ──────────────────────────────────────────────────

/** Pan the camera by a world-space delta (`dual`). */
export const panBy: { (delta: Scene.Point): (self: Camera) => Camera; (self: Camera, delta: Scene.Point): Camera }

/** Anchored zoom keeping the world point under `anchorScreen` fixed to `< 0.5 px` (`dual`). */
export const zoomAt: {
  (factor: number, anchorScreen: Scene.Point, viewport: Scene.Size): (self: Camera) => Camera
  (self: Camera, factor: number, anchorScreen: Scene.Point, viewport: Scene.Size): Camera
}

/** Compose an outer camera transform with an inner camera transform (`dual`). */
export const compose: { (inner: Camera): (outer: Camera) => Camera; (outer: Camera, inner: Camera): Camera }

/** Interpolate smoothly between two cameras at `t ∈ [0, 1]` using van Wijk–Nuij or log-zoom trajectories. */
export const interpolate: (from: Camera, to: Camera, t: number, options?: InterpolateOptions) => Camera

// ── 4. Projection & Matrix Eliminators ───────────────────────────────────────

/** Project a world-space point into screen-space viewport coordinates. */
export const project: (camera: Camera, viewport: Scene.Size, world: Scene.Point) => Scene.Point

/** Unproject a screen-space point back to world coordinates (`Option.none()` if matrix is degenerate). */
export const unproject: (camera: Camera, viewport: Scene.Size, screen: Scene.Point) => Option.Option<Scene.Point>

/** Convert a `Camera` and `viewport` size into an SVG 2D affine `Scene.Matrix`. */
export const toMatrix: (camera: Camera, viewport: Scene.Size) => Scene.Matrix
```

---

### 3.5 `@effect-diagram/scene/Look` (Layer 0)

```ts
import type * as Combiner from "effect/Combiner"
import type * as Context from "effect/Context"
import type * as Effect from "effect/Effect"
import type * as Equal from "effect/Equal"
import type * as Layer from "effect/Layer"
import type * as Option from "effect/Option"
import type * as Reducer from "effect/Reducer"
import type * as Schema from "effect/Schema"
import type * as SubscriptionRef from "effect/SubscriptionRef"
import type * as Part from "@effect-diagram/doc/Part"
import type * as Problem from "@effect-diagram/doc/Problem"
import type * as Text from "@effect-diagram/text/Text"
import type * as Scene from "./Scene.ts"

// ── 1. Model, Identity & Schemas ─────────────────────────────────────────────

export const TypeId = "~effect-diagram/scene/Look" as const
export type TypeId = typeof TypeId

export type Scheme = "light" | "dark" | "attribute" | "auto"
export type Direction = "left" | "right" | "up" | "down"
export type CurveName =
  | "linear" | "ease" | "ease-in" | "ease-out" | "ease-in-out"
  | "spring" | "snappy" | "bouncy" | "gentle" | "overshoot" | "anticipate"
export type PresetName =
  | "fade" | "draw" | "pop" | "slap" | "stamp"
  | "rise" | "drop" | "slide" | "flip" | "wipe" | "unroll"
export type Shaping = "size" | "weight" | "font" | "shape" | "icon" | "head" | "tail"

/** Serializable curve specification shared as theme data (executed by Layer 2 `@effect-diagram/morph/Curve`). */
export type CurveSpec =
  | CurveName
  | { readonly _tag: "Bezier"; readonly points: readonly [x1: number, y1: number, x2: number, y2: number] }
  | { readonly _tag: "Spring"; readonly frequency: number; readonly damping: number; readonly velocity?: number | undefined }
  | {
    readonly _tag: "SpringPhysics"
    readonly stiffness: number
    readonly damping: number
    readonly mass?: number | undefined
    readonly velocity?: number | undefined
  }
  | { readonly _tag: "Steps"; readonly count: number; readonly jump?: "start" | "end" | "none" | "both" | undefined }

export interface PosePreset {
  readonly _tag: "Pose"
  readonly from?: Scene.Pose | undefined
  readonly opacity?: number | undefined
  readonly blur?: number | undefined
  readonly draw?: boolean | undefined
  readonly wipe?: Direction | undefined
  readonly fade?: number | undefined
  readonly alternate?: boolean | undefined
  readonly easing?: CurveSpec | undefined
}
export type Preset = PresetName | (string & {}) | PosePreset

export interface Motion {
  /** Default clip/transition duration in ms. */
  readonly duration: number
  /** Default curve specification. */
  readonly easing: CurveSpec
  /** Optional default reveal preset. */
  readonly reveal?: Preset | undefined
}

export interface TypeStep {
  /** Font size in px. */
  readonly size: number
  /** Line height in px. */
  readonly line: number
  /** CSS numeric weight (`400`–`700`). */
  readonly weight: number
}

export interface Palette {
  readonly accent: string
  readonly accentLine: string
  readonly accentText: string
  readonly accentTint: string
  readonly border: string
  readonly canvas: string
  readonly categorical: ReadonlyArray<string>
  readonly danger: string
  readonly dangerTint: string
  readonly dash: { readonly reply: string; readonly deadEnd: string }
  readonly diverging: ReadonlyArray<string>
  readonly edge: string
  readonly grid: string
  readonly muted: string
  readonly sequential: ReadonlyArray<string>
  readonly strong: string
  readonly subtle: string
  readonly success: string
  readonly surface: string
  readonly text: string
  readonly text2: string
  readonly textOnAccent: string
  readonly warning: string
}

export interface Metrics {
  readonly arrowhead: { readonly lengthPerStroke: number; readonly halfWidthPerStroke: number }
  readonly curve: "curved" | "orthogonal" | "straight"
  readonly density: "compact" | "regular" | "airy" // scales `space` and a graph's default spacing: 0.75×, 1×, 1.3×
  readonly font: Text.Font
  readonly mono: Text.Font
  readonly label: { readonly wrap: number; readonly maxLines: number }
  readonly maxWidth: Readonly<Record<string, number>>
  readonly minText: number
  readonly readingWidth: number
  readonly radius: { readonly node: number; readonly group: number; readonly bar: number }
  readonly space: {
    readonly grid: number
    readonly nodePadding: readonly [block: number, inline: number]
    readonly groupPadding: number
    readonly margin: { readonly wide: number; readonly narrow: number }
  }
  readonly stroke: { readonly grid: number; readonly border: number; readonly edge: number; readonly emphasis: number }
  readonly type: {
    readonly caption: TypeStep
    readonly body: TypeStep
    readonly label: TypeStep
    readonly heading: TypeStep
    readonly title: TypeStep
  }
}

export interface MarkerDef { readonly path: string; readonly size?: number | undefined; readonly filled?: boolean | undefined }
export interface ShapeDef { readonly path: string; readonly filled?: boolean | undefined }

export interface Style {
  readonly fill?: string | undefined
  readonly stroke?: string | undefined
  readonly strokeWidth?: "grid" | "border" | "edge" | "emphasis" | number | undefined
  readonly dash?: ReadonlyArray<number> | undefined
  readonly opacity?: number | undefined
  readonly shape?: string | undefined
  readonly head?: string | undefined
  readonly tail?: string | undefined
  readonly icon?: string | undefined
  readonly hidden?: boolean | undefined
  readonly color?: string | undefined
  readonly effect?: string | ReadonlyArray<string> | undefined
  readonly blend?: Scene.BlendMode | undefined
  readonly size?: "caption" | "body" | "label" | "heading" | "title" | undefined
  readonly weight?: 400 | 500 | 600 | 700 | undefined
  readonly font?: "body" | "mono" | undefined
}

export interface Rule { readonly when: Part.Select; readonly set: Style }

export interface Brand {
  readonly accent: string
  readonly background?: string | undefined
  readonly density?: Metrics["density"] | undefined
  readonly font?: Text.Font | undefined
  readonly name?: string | undefined
  readonly rules?: ReadonlyArray<Rule> | undefined
}

export interface Override {
  readonly name?: string | undefined
  readonly light?: Partial<Palette> | undefined
  readonly dark?: Partial<Palette> | undefined
  readonly palette?: Partial<Palette> | undefined // sugar applied to active scheme(s)
  readonly density?: Metrics["density"] | undefined // sugar for `metrics.density`; not built in 2.0
  readonly defs?: Scene.Defs | undefined
  readonly markers?: Readonly<Record<string, MarkerDef>> | undefined
  readonly shapes?: Readonly<Record<string, ShapeDef>> | undefined
  readonly metrics?: { readonly [K in keyof Metrics]?: K extends "maxWidth" ? Metrics[K] : Partial<Metrics[K]> } | undefined
  readonly motion?: Partial<Motion> | undefined
  readonly rules?: ReadonlyArray<Rule> | undefined
  readonly types?: Readonly<Record<string, Override>> | undefined
}

/** Complete theme IR (own-field `TypeId`, structural `Equal`). */
export interface Look extends Equal.Equal {
  readonly [TypeId]: TypeId
  readonly name: string
  readonly light: Palette
  readonly dark?: Palette | undefined
  readonly defs?: Scene.Defs | undefined
  readonly markers: Readonly<Record<string, MarkerDef>>
  readonly shapes: Readonly<Record<string, ShapeDef>>
  readonly metrics: Metrics
  readonly motion: Motion
  readonly rules: ReadonlyArray<Rule>
  readonly types?: Readonly<Record<string, Override>> | undefined
}

export const isLook: (u: unknown) => u is Look
export const Schema: Schema.Codec<Look, unknown>
export const OverrideSchema: Schema.Codec<Override, unknown>
export const CurveSpecSchema: Schema.Codec<CurveSpec>
export const PresetSchema: Schema.Codec<Preset>
export const RuleSchema: Schema.Codec<Rule>
export const StyleSchema: Schema.Codec<Style>
export const MarkerDefSchema: Schema.Codec<MarkerDef>
export const ShapeDefSchema: Schema.Codec<ShapeDef>

// ── 2. Built-in Looks & Constructors ─────────────────────────────────────────

export const standard: Look
export const print: Look
export const contrast: Look
export const mermaid: Look
/** Derive a full WCAG-audited `Look` from a minimal `Brand` seed. */
export const derive: (from: Brand) => Look
/** Ergonomic builder for a selector-driven styling `Rule`. */
export const rule: (when: Part.Select, set: Style) => Rule

// ── 3. Combinators & Algebra ─────────────────────────────────────────────────

/** Deep-merge one or more `Override`s onto a `Look` (`dual`). */
export const merge: {
  (...overrides: ReadonlyArray<Override | undefined>): (self: Look) => Look
  (self: Look, ...overrides: ReadonlyArray<Override | undefined>): Look
}
export const CombinerOverride: Combiner.Combiner<Override>
export const ReducerOverride: Reducer.Reducer<Override>
/** Scope a `Look` with its type-specific override for diagram `type` (`dual`). */
export const forType: { (type: string): (self: Look) => Look; (self: Look, type: string): Look }

// ── 4. Inspection, Lookups (`Option`) & Tier-3 Kit Helpers ───────────────────

/** Audit contrast floors, font sizes, and rule integrity on a `Look`. */
export const audit: (self: Look) => ReadonlyArray<Problem.Problem>
/** Classify what work changing `before` to `after` requires (`"none" | "paint" | "redraw" | "layout"`). */
export const affects: (before: Look, after: Look) => "layout" | "redraw" | "paint" | "none"
/** Derive a light/dark swatch from a single CSS accent color with contrast diagnostics (`dual`). */
export const tint: {
  (css: string): (self: Look) => { readonly swatch: Scene.Swatch; readonly problems: ReadonlyArray<Problem.Problem> }
  (self: Look, css: string): { readonly swatch: Scene.Swatch; readonly problems: ReadonlyArray<Problem.Problem> }
}
/** Resolve a palette token to its CSS color string (`Option`, `dual`). */
export const colorOf: {
  (token: string): (palette: Palette | undefined) => Option.Option<string>
  (palette: Palette | undefined, token: string): Option.Option<string>
}
/** Resolve a named or numeric stroke width against `metrics` (`Option`, `dual`). */
export const widthOf: {
  (width: Style["strokeWidth"]): (metrics: Metrics) => Option.Option<number>
  (metrics: Metrics, width: Style["strokeWidth"]): Option.Option<number>
}

// Tier 3 (Kit & Renderer integration)
export interface Styles { (part: string | undefined, role: string): Style; readonly rules: ReadonlyArray<Rule> }
export interface Resolved extends Styles { readonly owned: boolean; readonly parted: boolean; readonly picks: (rule: Rule) => boolean }
export const NATIVE_SHAPES: ReadonlyArray<string>
export const schemesOf: (self: Look) => ReadonlyArray<readonly ["light" | "dark", Palette]>
export const styler: {
  (type: string): (self: Look) => (collection: string, key: string, element: unknown, role: string) => Style
  (self: Look, type: string): (collection: string, key: string, element: unknown, role: string) => Style
}
export const stylesOf: (
  self: Look,
  type: string,
  keyings: ReadonlyArray<Part.Keying>,
  model: unknown,
  own?: Iterable<readonly [part: string, style: Style]>
) => Resolved
export const paint: (scene: Scene.Scene, styles: Resolved, look: Look, draws: ReadonlyArray<keyof Style>) => Scene.Scene
export const unhonored: (
  styles: Resolved,
  type: string,
  draws: ReadonlyArray<keyof Style>,
  own: ReadonlyArray<readonly [rule: Rule, at: string]>,
  scoped?: ReadonlyArray<Rule>,
  marks?: ReadonlyArray<Scene.Mark>
) => ReadonlyArray<Problem.Problem>

// ── 6. Services, References & Layers ─────────────────────────────────────────

/** Pure process-safe active `Look` reference (defaults to `Look.standard`). */
export class Current extends /*#__PURE__*/ Context.Reference<Look>(
  "~effect-diagram/scene/Look/Current",
  { defaultValue: () => standard }
) {}

/** Provide an explicit `Look` via Layer (`/*#__PURE__*/`). */
export const layer: (look: Look) => Layer.Layer<never>

/**
 * Lexically compose a partial `Override` over the outer `Look.Current` via `Effect.updateService` (`dual`).
 * Satisfies `withOverride(f) ∘ withOverride(g) ≡ withOverride(f ∘ g)` with zero Layer-sibling drops.
 */
export const withOverride: {
  (override: Override): <A, E, R>(self: Effect.Effect<A, E, R>) => Effect.Effect<A, E, R>
  <A, E, R>(self: Effect.Effect<A, E, R>, override: Override): Effect.Effect<A, E, R>
}

/** Reactive live-theme service for long-lived `Board`/`Stage` hosts (`Spec 07 §2.4`). */
export class ThemeService extends /*#__PURE__*/ Context.Service<ThemeService, {
  readonly current: SubscriptionRef.SubscriptionRef<Look>
}>()("~effect-diagram/scene/Look/ThemeService") {}
```

---

### 3.6 `@effect-diagram/scene/Scene` (Layer 0)

```ts
import type * as Part from "@effect-diagram/doc/Part"
import type * as Patch from "@effect-diagram/doc/Patch"
import type * as Problem from "@effect-diagram/doc/Problem"
import type * as Text from "@effect-diagram/text/Text"
import type * as Combiner from "effect/Combiner"
import type * as Equal from "effect/Equal"
import type * as Option from "effect/Option"
import type * as Schema from "effect/Schema"
import type * as Camera from "./Camera.ts"
import type * as Look from "./Look.ts"

// ── 1. Model, Identity & Schema ──────────────────────────────────────────────

export const TypeId = "~effect-diagram/scene/Scene" as const
export type TypeId = typeof TypeId

export type Role = (typeof Part.MARK_ROLES)[number]
export type Matrix = readonly [a: number, b: number, c: number, d: number, e: number, f: number]
export type BlendMode = "normal" | "multiply" | "screen" | "overlay" | "soft-light"
export type PatternKind = "dots" | "grid" | "hatch" | "cross" | "stripes" | "custom"
export type ImageFit = "cover" | "contain" | "fill"
export type Origin =
  | "center"
  | "top-left"
  | "top"
  | "top-right"
  | "left"
  | "right"
  | "bottom-left"
  | "bottom"
  | "bottom-right"
  | readonly [u: number, v: number]
  | Point

/** Structural 2D point (`Equal` + `Hash`). */
export interface Point extends Equal.Equal {
  readonly x: number
  readonly y: number
}
/** Structural 2D size (`Equal` + `Hash`). */
export interface Size extends Equal.Equal {
  readonly width: number
  readonly height: number
}
/** Structural axis-aligned bounding box (`Equal` + `Hash`). */
export interface Box extends Equal.Equal {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

/** One cubic Bézier contour: flat `[x0, y0, c1x, c1y, c2x, c2y, x1, y1, ...]` coordinates + `closed` flag. */
export interface Contour {
  readonly points: ReadonlyArray<number>
  readonly closed: boolean
}

/** Multi-contour cubic Bézier outline supporting rings, donuts, and glyph holes (`Spec 02 §3.5`). */
export interface Outline {
  readonly contours: ReadonlyArray<Contour>
  readonly fillRule: "nonzero" | "evenodd"
}

export interface Paint {
  readonly fill?: string | undefined
  readonly stroke?: string | undefined
  readonly strokeWidth?: number | undefined
  /** `"scale"` scales stroke width with ancestor transforms (default); `"fixed"` keeps screen-px stroke width (`vector-effect` in SVG, geometry-baked in PNG). */
  readonly strokeScaling?: "scale" | "fixed" | undefined
  readonly dash?: ReadonlyArray<number> | undefined
  readonly opacity?: number | undefined
  readonly head?: string | undefined
  readonly tail?: string | undefined
  readonly effect?: string | ReadonlyArray<string> | undefined
  readonly blend?: BlendMode | undefined
}

export interface Stop {
  readonly offset: number
  readonly color: string
  readonly opacity?: number | undefined
}
export type FillDef =
  | { readonly _tag: "LinearGradient"; readonly angle: number; readonly stops: ReadonlyArray<Stop> }
  | {
    readonly _tag: "RadialGradient"
    readonly cx?: number | undefined
    readonly cy?: number | undefined
    readonly r?: number | undefined
    readonly stops: ReadonlyArray<Stop>
  }
  | {
    readonly _tag: "Pattern"
    readonly kind: PatternKind
    readonly size: number
    readonly color: string
    readonly background?: string | undefined
    readonly strokeWidth?: number | undefined
    readonly angle?: number | undefined
    readonly opacity?: number | undefined
    readonly path?: string | undefined
  }

export interface Shadow {
  readonly _tag: "Shadow"
  readonly dx: number
  readonly dy: number
  readonly blur: number
  readonly spread?: number | undefined
  readonly color: string
  readonly opacity?: number | undefined
}
export interface Sticker {
  readonly _tag: "Sticker"
  readonly width: number
  readonly color: string
  readonly shadow?: Omit<Shadow, "_tag"> | undefined
}
export interface Glow {
  readonly _tag: "Glow"
  readonly blur: number
  readonly color: string
  readonly opacity?: number | undefined
  readonly inner?: boolean | undefined
}
export interface Blur {
  readonly _tag: "Blur"
  readonly radius: number
}
export interface Grain {
  readonly _tag: "Grain"
  readonly amount: number
  readonly size?: number | undefined
  readonly color?: string | undefined
  readonly monochrome?: boolean | undefined
  readonly seed?: number | undefined
}
export type EffectDef = Shadow | Sticker | Glow | Blur | Grain
export interface Defs {
  readonly fills?: Readonly<Record<string, FillDef>> | undefined
  readonly effects?: Readonly<Record<string, EffectDef>> | undefined
}

export type ClipShape =
  | {
    readonly _tag: "Rect"
    readonly x: number
    readonly y: number
    readonly width: number
    readonly height: number
    readonly radius?: number | undefined
  }
  | { readonly _tag: "Ellipse"; readonly cx: number; readonly cy: number; readonly rx: number; readonly ry: number }
  | { readonly _tag: "Outline"; readonly outline: Outline }

export interface Pose extends Equal.Equal {
  readonly x?: number | undefined
  readonly y?: number | undefined
  readonly scale?: number | readonly [sx: number, sy: number] | undefined
  readonly rotate?: number | undefined
  readonly skew?: readonly [kx: number, ky: number] | undefined
  readonly origin?: Origin | undefined
}

export interface Group {
  readonly id: string
  readonly parent?: string | undefined
  readonly space?: "world" | "viewport" | undefined
  readonly parallax?: number | undefined
  readonly pose?: Pose | undefined
  readonly transform?: Matrix | undefined
  readonly opacity?: number | undefined
  readonly clip?: ClipShape | undefined
  readonly effect?: string | ReadonlyArray<string> | undefined
  readonly blend?: BlendMode | undefined
}

export interface MarkBase {
  readonly id: string
  readonly role: Role
  readonly part?: string | undefined
  readonly group?: string | undefined
  readonly paint?: Paint | undefined
  readonly pose?: Pose | undefined
  readonly transform?: Matrix | undefined
  readonly clip?: ClipShape | undefined
  readonly ariaLabel?: string | undefined
}

export interface Rect extends MarkBase {
  readonly _tag: "Rect"
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
  readonly radius?: number | undefined
}
export interface Ellipse extends MarkBase {
  readonly _tag: "Ellipse"
  readonly cx: number
  readonly cy: number
  readonly rx: number
  readonly ry: number
}
export interface Path extends MarkBase {
  readonly _tag: "Path"
  readonly outline: Outline
}
export interface Text extends MarkBase {
  readonly _tag: "Text"
  readonly x: number
  readonly y: number
  readonly lines: ReadonlyArray<string>
  readonly widths: ReadonlyArray<number>
  readonly font: Text.Font
  readonly anchor: "start" | "middle" | "end"
}
export interface Icon extends MarkBase {
  readonly _tag: "Icon"
  readonly name: string
  readonly x: number
  readonly y: number
  readonly size: number
}
export interface Image extends MarkBase {
  readonly _tag: "Image"
  readonly href: string
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
  readonly alt?: string | undefined
  readonly fit?: ImageFit | undefined
  readonly focus?: readonly [u: number, v: number] | undefined
  readonly natural?: Size | undefined
  readonly radius?: number | undefined
}
export type Mark = Rect | Ellipse | Path | Text | Icon | Image

export interface Swatch {
  readonly light: string
  readonly dark?: string | undefined
}
export interface Fit {
  readonly form: string
  readonly given: number | undefined
  readonly needed: number
  readonly scale: number
  readonly smallestText: number
  readonly changes: Patch.Patch
  readonly problems: ReadonlyArray<Problem.Problem>
  readonly tried: ReadonlyArray<{ readonly form: string; readonly needed: number; readonly smallestText: number }>
}

/** Method-free vector IR carrying an own-field `TypeId` (spread-safe, omitted on `Schema.encode`). */
export interface Scene {
  readonly [TypeId]: TypeId
  readonly width: number
  readonly height: number
  readonly marks: ReadonlyArray<Mark>
  readonly groups?: ReadonlyArray<Group> | undefined
  readonly defs?: Defs | undefined
  readonly camera?: Camera.Camera | undefined
  readonly palette: Readonly<Record<string, Swatch>>
  readonly points: Readonly<Record<string, Point>>
  readonly look: string
  readonly type: string
  readonly engine: string
  readonly title: string
  readonly description: string
  readonly fit: Fit
  readonly layout: ReadonlyArray<Problem.Problem>
  readonly provisional: boolean
}

export interface TraceOptions {
  /** `"outermost"` (default, diagrams' `maxTraceV`) or `"first"` boundary intersection. */
  readonly hit?: "outermost" | "first" | undefined
  /** Ray origin: `"anchor"`, `"polylabel"` (for concave shapes), or explicit local/world `Point`. */
  readonly origin?: "anchor" | "polylabel" | Point | undefined
  /** `"path"` (centerline) or `"outer"` (offset by `(strokeWidth / 2) / max(|n·d|, 1/miterLimit)`). */
  readonly stroke?: "path" | "outer" | undefined
  /** Extra setback distance in world px (e.g., for arrowheads). */
  readonly setback?: number | undefined
}

/** A `Scene`'s marks by their boxes where they are drawn (`Scene.index`). */
export interface SpatialIndex {
  /** Return mark ids whose world bounds intersect `box`. */
  readonly search: (box: Box) => ReadonlyArray<string>
  /** Return up to `k` nearest mark ids to `point`, optionally filtered by `keep`. */
  readonly kNearest: (point: Point, k: number, keep?: (id: string) => boolean) => ReadonlyArray<string>
}

export interface LintOptions {
  readonly minText?: number | undefined
  readonly safeArea?: Box | undefined
}
export interface Deform {
  readonly origin: Point
  readonly scale: number
  readonly angle: number
  readonly keep: number
  readonly skew?: number | undefined
}
export interface Placed {
  readonly rect: Box
  readonly aspect: string
  readonly clip: { readonly box: Box; readonly radius: number } | undefined
}
export interface PageBox {
  readonly id: string
  readonly document: Box
  readonly viewport: Box
  readonly name?: string | undefined
  readonly role?: string | undefined
  readonly text?: string | undefined
}
export interface Posed {
  readonly _tag: "Posed"
  readonly mark: Mark
  readonly transform: Matrix
}
export type Nested = Mark | Posed | (Group & { readonly _tag: "Group"; readonly children: ReadonlyArray<Nested> })

export const isScene: (u: unknown) => u is Scene
export const Schema: Schema.Codec<Scene, unknown>
export const CombinerDefs: Combiner.Combiner<Defs>

// ── 2. Constructors ──────────────────────────────────────────────────────────

export const point: (x: number, y: number) => Point
export const size: (width: number, height: number) => Size
export const box: (x: number, y: number, width: number, height: number) => Box
export const empty: (width: number, height: number) => Scene
export const polyline: (points: ReadonlyArray<Point>, options?: { readonly closed?: boolean | undefined }) => Outline
export const cubicOutline: (contours: ReadonlyArray<Contour>, fillRule?: "nonzero" | "evenodd") => Outline
export const fromPage: (boxes: ReadonlyArray<PageBox>, space: "viewport" | "document") => Scene

// ── 3. Combinators & Safe Updates (`dual`) ───────────────────────────────────

/** Safely derive a modified `Scene` preserving own-field `TypeId` (replaces external `{ ...scene }` spreads). */
export const modify: {
  (f: (scene: Scene) => Partial<Omit<Scene, TypeId>>): (self: Scene) => Scene
  (self: Scene, f: (scene: Scene) => Partial<Omit<Scene, TypeId>>): Scene
}
export const overlay: {
  (marks: ReadonlyArray<Mark>): (self: Scene) => Scene
  (self: Scene, marks: ReadonlyArray<Mark>): Scene
}
export const group: {
  (group: Group, marks: ReadonlyArray<Mark>): (self: Scene) => Scene
  (self: Scene, group: Group, marks: ReadonlyArray<Mark>): Scene
}
export const filter: {
  (keep: (mark: Mark) => boolean): (self: Scene) => Scene
  (self: Scene, keep: (mark: Mark) => boolean): Scene
}
export const translate: { (by: Point): (self: Scene) => Scene; (self: Scene, by: Point): Scene }
export const move: { (by: Point): (self: Mark) => Mark; (self: Mark, by: Point): Mark }
export const deform: {
  (ids: ReadonlyArray<string>, by: Deform): (self: Scene) => Scene
  (self: Scene, ids: ReadonlyArray<string>, by: Deform): Scene
}
export const repaint: { (look: Look.Look): (self: Scene) => Scene; (self: Scene, look: Look.Look): Scene }
export const trim: {
  (from: number, to: number): (self: Outline) => Outline
  (self: Outline, from: number, to: number): Outline
}

// ── 4. Queries, Tracing (`Option`), Spatial Index & Audits ───────────────────

export const index: (self: Scene) => SpatialIndex
export const find: {
  (id: string): (self: Scene) => Option.Option<Mark>
  (self: Scene, id: string): Option.Option<Mark>
}
export const hit: {
  (at: Point, slop?: number): (self: Scene) => Option.Option<Mark>
  (self: Scene, at: Point, slop?: number): Option.Option<Mark>
}
export const trace: {
  (direction: Point, options?: TraceOptions): (self: Mark) => Option.Option<Point>
  (self: Mark, direction: Point, options?: TraceOptions): Option.Option<Point>
}
export const safeImageHref: (href: string) => Option.Option<string>
export const project: { (point: Point): (self: Scene) => Point; (self: Scene, point: Point): Point }
export const unproject: {
  (point: Point): (self: Scene) => Option.Option<Point>
  (self: Scene, point: Point): Option.Option<Point>
}

export const bounds: (marks: ReadonlyArray<Mark>) => Box
export const boundsOf: {
  (ids?: ReadonlyArray<string>, padding?: number): (self: Scene) => Box
  (self: Scene, ids?: ReadonlyArray<string>, padding?: number): Box
}
export const groupBounds: { (id: string): (self: Scene) => Box; (self: Scene, id: string): Box }
export const ofPart: {
  (part: string): (self: Scene) => ReadonlyArray<Mark>
  (self: Scene, part: string): ReadonlyArray<Mark>
}
export const near: {
  (at: Point, radius: number): (self: Scene) => ReadonlyArray<{ readonly mark: Mark; readonly distance: number }>
  (self: Scene, at: Point, radius: number): ReadonlyArray<{ readonly mark: Mark; readonly distance: number }>
}
export const distance: { (at: Point): (self: Mark) => number; (self: Mark, at: Point): number }
export const anchor: {
  (toward: Point | "top" | "right" | "bottom" | "left"): (self: Mark) => Point
  (self: Mark, toward: Point | "top" | "right" | "bottom" | "left"): Point
}
export const outline: { (segments?: number): (self: Mark) => Outline; (self: Mark, segments?: number): Outline }
export const length: (self: Outline) => number
export const pointAt: {
  (
    at: { readonly distance: number } | { readonly share: number }
  ): (self: Outline) => { readonly point: Point; readonly tangent: Point; readonly angle: number }
  (
    self: Outline,
    at: { readonly distance: number } | { readonly share: number }
  ): { readonly point: Point; readonly tangent: Point; readonly angle: number }
}
export const worldTransform: { (mark: Mark): (self: Scene) => Matrix; (self: Scene, mark: Mark): Matrix }
export const effectiveOpacity: { (mark: Mark): (self: Scene) => number; (self: Scene, mark: Mark): number }
export const parts: (
  self: Scene
) => ReadonlyArray<{ readonly part: string; readonly role: Role; readonly label: string; readonly box: Box }>
export const surfaces: (self: Scene) => ReadonlyArray<{ readonly id: string; readonly from: Point; readonly to: Point }>
export const nested: (self: Scene) => ReadonlyArray<Nested>
export const placeImage: (image: Image) => Placed
export const lint: {
  (options?: LintOptions): (self: Scene) => ReadonlyArray<Problem.Problem>
  (self: Scene, options?: LintOptions): ReadonlyArray<Problem.Problem>
}
export const legible: {
  (look: Look.Look): (self: Scene) => readonly [Scene, ReadonlyArray<Problem.Problem>]
  (self: Scene, look: Look.Look): readonly [Scene, ReadonlyArray<Problem.Problem>]
}
export const overlaps: (self: Scene) => ReadonlyArray<Problem.Problem>
```

---

### 3.7 `@effect-diagram/scene/Visual` (Layer 1a — Flagship Primitive #1)

```ts
import type * as Text from "@effect-diagram/text/Text"
import type * as Effect from "effect/Effect"
import type * as Inspectable from "effect/Inspectable"
import type * as Option from "effect/Option"
import type * as Pipeable from "effect/Pipeable"
import type * as Result from "effect/Result"
import type * as Camera from "./Camera.ts"
import type * as Look from "./Look.ts"
import type * as Scene from "./Scene.ts"
import type * as Solver from "./Solver.ts"

// ── 1. Model, Refs, Anchors & Relations ──────────────────────────────────────

export const TypeId = "~effect-diagram/scene/Visual" as const
export type TypeId = typeof TypeId
export const RefTypeId = "~effect-diagram/scene/VisualRef" as const
export type RefTypeId = typeof RefTypeId
export const RelationTypeId = "~effect-diagram/scene/VisualRelation" as const
export type RelationTypeId = typeof RelationTypeId
export const PreparedTypeId = "~effect-diagram/scene/PreparedVisual" as const
export type PreparedTypeId = typeof PreparedTypeId

/** Individual spatial degrees of freedom owned by containers or Bluefish relations. */
export type Dimension = "left" | "centerX" | "right" | "width" | "top" | "centerY" | "bottom" | "height"

/** Named anchor spot on a box. */
export type BoxAnchor =
  | "topLeft"
  | "top"
  | "topRight"
  | "left"
  | "center"
  | "right"
  | "bottomLeft"
  | "bottom"
  | "bottomRight"

/** Top-down Flutter-style size constraints threaded through Stage 1 (`BoxConstraints`). */
export interface BoxConstraints {
  readonly minW: number
  readonly maxW: number
  readonly minH: number
  readonly maxH: number
}

/** Uniform, axial, or per-side padding in world px. */
export type Padding =
  | number
  | { readonly x?: number | undefined; readonly y?: number | undefined }
  | {
    readonly top?: number | undefined
    readonly right?: number | undefined
    readonly bottom?: number | undefined
    readonly left?: number | undefined
  }

/** Ownership claim registered by a relation on `(node, dimension)` for `Overconstrained` detection. */
export interface Claim {
  readonly relation: string
  readonly node: Ref
  readonly dimension: Dimension
}

/** Reference to a specific named anchor point on a bound `Ref`. */
export interface AnchorRef {
  readonly _tag: "AnchorRef"
  readonly ref: Ref
  readonly spot: BoxAnchor
}

/** Composable Fletcher/CeTZ anchor expression resolved in Stage 2. */
export type AnchorExpr =
  | AnchorRef
  | { readonly _tag: "Angle"; readonly ref: Ref; readonly deg: number }
  | { readonly _tag: "Lerp"; readonly a: AnchorExpr; readonly b: AnchorExpr; readonly t: number }
  | { readonly _tag: "Hv"; readonly a: AnchorExpr; readonly b: AnchorExpr }
  | { readonly _tag: "Vh"; readonly a: AnchorExpr; readonly b: AnchorExpr }
  | { readonly _tag: "Offset"; readonly base: AnchorExpr; readonly dx: number; readonly dy: number }

/** Bluefish reference handle allowing one visual node to participate in multiple cross-subtree relations. */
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
  /** Exact boundary point at clockwise angle `deg` via `Scene.trace`. */
  readonly angle: (deg: number) => AnchorExpr
}

/** Declarative non-hierarchical relation with explicit per-dimension `Claim`s. */
export interface Relation extends Inspectable.Inspectable {
  readonly [RelationTypeId]: typeof RelationTypeId
  readonly id: string
  readonly _tag: string
  readonly claims: ReadonlyArray<Claim>
}

/** Declarative 2D visual tree (`Pipeable`, `Inspectable`). */
export interface Visual extends Pipeable.Pipeable, Inspectable.Inspectable {
  readonly [TypeId]: TypeId
  readonly _tag: string
}

/** Stage-1 prepared visual ready for sub-0.05 ms Stage-2 evaluation, live rubber-band edges, and incremental diffing. */
export interface PreparedVisual extends Inspectable.Inspectable {
  readonly [PreparedTypeId]: typeof PreparedTypeId
  /** Evaluated default scene at rest (zero live pose overrides). */
  readonly scene: Scene.Scene
  /** Overall laid-out size in world px. */
  readonly size: Scene.Size
  /** Lookup resolved world bounding box for any bound `Ref` or id; none for a link (a connector or a callout) or what is inside one, whose box is `Scene.boundsOf`'s (M7). */
  readonly boxOf: (ref: Ref | string) => Option.Option<Scene.Box>
}

export const isVisual: (u: unknown) => u is Visual
export const isRef: (u: unknown) => u is Ref
export const isPreparedVisual: (u: unknown) => u is PreparedVisual

// ── Atomic & Container Option Interfaces (Zero Ellipses!) ────────────────────

export interface ShapePaintOptions {
  readonly fill?: string | undefined
  readonly stroke?: string | undefined
  readonly strokeWidth?: number | undefined
  readonly strokeScaling?: "scale" | "fixed" | undefined
  readonly dash?: ReadonlyArray<number> | undefined
  readonly opacity?: number | undefined
  readonly effect?: string | ReadonlyArray<string> | undefined
  readonly blend?: Scene.BlendMode | undefined
  readonly role?: Scene.Role | undefined
  readonly ariaLabel?: string | undefined
}

export interface RectOptions extends ShapePaintOptions {
  /** Fixed width in world px (omit inside `withBackdrop` / flexible slots to inherit host size). */
  readonly width?: number | undefined
  /** Fixed height in world px (omit inside `withBackdrop` / flexible slots to inherit host size). */
  readonly height?: number | undefined
  readonly minWidth?: number | undefined
  readonly minHeight?: number | undefined
  /** Corner radius in world px (default `0`). */
  readonly radius?: number | undefined
}

export interface CircleOptions extends ShapePaintOptions {
  /** Circle radius in world px (strictly `>= 0`). */
  readonly radius: number
}

export interface EllipseOptions extends ShapePaintOptions {
  /** Horizontal semi-axis in world px. */
  readonly rx: number
  /** Vertical semi-axis in world px. */
  readonly ry: number
}

export interface LineOptions extends ShapePaintOptions {
  readonly head?: string | undefined
  readonly tail?: string | undefined
}

export interface TextOptions {
  readonly size?: number | "caption" | "body" | "label" | "heading" | "title" | undefined
  readonly weight?: 400 | 500 | 600 | 700 | undefined
  readonly font?: "body" | "mono" | Text.Font | undefined
  readonly fill?: string | undefined
  readonly align?: "start" | "middle" | "end" | undefined
  /** Maximum wrapping width in world px (default: inherit parent `BoxConstraints.maxW`). */
  readonly maxWidth?: number | undefined
  readonly maxLines?: number | undefined
  readonly opacity?: number | undefined
  readonly role?: Scene.Role | undefined
}

export interface ImageOptions {
  readonly width: number
  readonly height: number
  readonly alt?: string | undefined
  readonly fit?: Scene.ImageFit | undefined
  readonly focus?: readonly [u: number, v: number] | undefined
  readonly radius?: number | undefined
  readonly opacity?: number | undefined
}

export interface IconOptions {
  /** Square icon box side in world px (default `20`). */
  readonly size?: number | undefined
  readonly color?: string | undefined
  readonly opacity?: number | undefined
}

export interface MarksOptions<A> {
  /** Cache key identifying this bulk encoder. */
  readonly key: string
  /** Explicit bumpable version for sound Stage-1 caching. */
  readonly version: number
  /** Declared bounding box size (acts as a relayout boundary!). */
  readonly size: Scene.Size
  /** Data array encoded into leaf `Scene.Mark`s without per-mark Visual nodes. */
  readonly data: ReadonlyArray<A>
  /** Pure datum-to-mark encoder. */
  readonly encode: (datum: A, index: number) => Scene.Mark
}

export interface StackOptions {
  /** Gap between adjacent children in world px (default `0`). */
  readonly gap?: number | undefined
  /** Cross-axis alignment (default `"start"`). */
  readonly align?: "start" | "center" | "end" | "stretch" | undefined
  /** Optional fixed width creating a Stage-1 relayout boundary. */
  readonly width?: number | undefined
  /** Optional fixed height creating a Stage-1 relayout boundary. */
  readonly height?: number | undefined
}

export interface GridOptions {
  /** Number of columns (strictly `>= 1`). */
  readonly columns: number
  /** Uniform gap or `[columnGap, rowGap]` in world px (default `0`). */
  readonly gap?: number | readonly [column: number, row: number] | undefined
  readonly align?: "start" | "center" | "end" | "stretch" | undefined
}

export interface CanvasOptions {
  readonly width?: number | undefined
  readonly height?: number | undefined
}

export type AlignAxis = "left" | "centerX" | "right" | "top" | "centerY" | "bottom"

export interface AlignOptions {
  /** Optional explicit relation id for diagnostics. */
  readonly id?: string | undefined
  /** Reference anchor (`"first"` default, or `"min"` / `"max"` / `"mean"`). */
  readonly guide?: "first" | "min" | "max" | "mean" | undefined
}

export interface DistributeOptions {
  readonly id?: string | undefined
  /** Fixed gap between adjacent items, or `"even"` across total span. */
  readonly spacing: number | "even"
}

export interface SurroundOptions extends ShapePaintOptions {
  readonly id?: string | undefined
  readonly padding?: Padding | undefined
  readonly radius?: number | undefined
  readonly label?: string | Visual | undefined
  readonly labelPosition?: "topLeft" | "top" | "bottomLeft" | "bottom" | undefined
}

export interface ConnectOptions extends ShapePaintOptions {
  readonly id?: string | undefined
  /** Routing geometry (default `"curved"`). */
  readonly route?: "straight" | "curved" | "orthogonal" | undefined
  readonly arrow?: "none" | "start" | "end" | "both" | undefined
  readonly head?: string | undefined
  readonly tail?: string | undefined
  readonly label?: string | Visual | undefined
  /** Label share along path in `[0, 1]` (default `0.5`). */
  readonly labelPos?: number | undefined
  /** Label side offset (default `"auto"`). */
  readonly labelSide?: "auto" | "left" | "right" | "center" | undefined
  /** Label perpendicular separation in world px (default `6`). */
  readonly labelSep?: number | undefined
  /** Draw a crossing gap when intersecting other edges. */
  readonly crossing?: "none" | "gap" | undefined
  /** Endpoint boundary snapping via `Scene.trace` (default `"outline"`). */
  readonly snapTo?: "outline" | "box" | "exact" | undefined
}

export interface CalloutOptions extends ShapePaintOptions {
  readonly id?: string | undefined
  /** Where to place the callout content (defaults to offset above target). */
  readonly anchor?: AnchorExpr | Scene.Point | undefined
  readonly leader?: "straight" | "elbow" | "curved" | "none" | undefined
  readonly arrow?: "none" | "target" | undefined
}

export interface FacetOptions<A> {
  readonly data: ReadonlyArray<A>
  readonly columns?: number | undefined
  readonly gap?: number | readonly [column: number, row: number] | undefined
  /** Vega-Lite cross-sibling scale sharing policy. */
  readonly resolve?: {
    readonly scale?: {
      readonly x?: "shared" | "independent" | undefined
      readonly y?: "shared" | "independent" | undefined
    } | undefined
  } | undefined
  readonly render: (datum: A, index: number) => Visual
}

export interface LayoutResult {
  readonly size: Scene.Size
  readonly positions: ReadonlyMap<string, Scene.Point>
  readonly routes?: ReadonlyMap<string, ReadonlyArray<Scene.Point>> | undefined
  readonly extraMarks?: ReadonlyArray<Scene.Mark> | undefined
}

export interface CustomLayoutOptions {
  readonly key: string
  readonly version: number
  readonly children: ReadonlyArray<{ readonly id: string; readonly visual: Visual }>
  readonly solve: (
    measured: ReadonlyMap<string, Scene.Size>,
    constraints: BoxConstraints
  ) => LayoutResult | Effect.Effect<LayoutResult, Solver.LayoutError>
}

export interface CompileOptions {
  /** Top-level width constraint in world px (default: unconstrained). */
  readonly width?: number | undefined
  /** Top-level height constraint in world px (default: unconstrained). */
  readonly height?: number | undefined
  /** Explicit `Look` overriding `Look.Current`. */
  readonly look?: Look.Look | undefined
  /** Previous `PreparedVisual` enabling Stage-1 incremental subtree reuse. */
  readonly previous?: Option.Option<PreparedVisual> | PreparedVisual | undefined
  /** The text measure when the caller has one: no font is prepared again and `Text.TextMetrics` is not needed. */
  readonly measure?: Text.Measure | undefined
}

export interface EvaluateOptions {
  /** Live pose overrides keyed by bound `Ref.id` or mark/group id (Stage 2 `< 0.05 ms`). */
  readonly poses?: ReadonlyMap<string, Scene.Pose> | undefined
  /** Live opacity overrides keyed by id. */
  readonly opacities?: ReadonlyMap<string, number> | undefined
  /** Live paint overrides keyed by id. */
  readonly paints?: ReadonlyMap<string, Partial<Scene.Paint>> | undefined
  /** Active Layer 0 `Camera` (preserves `space: "viewport"` groups). */
  readonly camera?: Camera.Camera | undefined
}

// ── 2. Constructors (API-03: Primary Payload First, Trailing `options?`) ─────

export const empty: Visual
export const ref: (name: string, options?: { readonly select?: (prepared: PreparedVisual) => Scene.Box }) => Ref
export const rect: (options: RectOptions) => Visual
export const circle: (options: CircleOptions) => Visual
export const ellipse: (options: EllipseOptions) => Visual
export const line: (from: Scene.Point, to: Scene.Point, options?: LineOptions) => Visual
export const path: (outline: Scene.Outline, options?: ShapePaintOptions) => Visual
export const polygon: (points: ReadonlyArray<Scene.Point>, options?: ShapePaintOptions) => Visual
export const text: (content: string, options?: TextOptions) => Visual
export const image: (href: string, options: ImageOptions) => Visual
export const icon: (name: string, options?: IconOptions) => Visual
export const fromScene: (scene: Scene.Scene, options?: { readonly id?: string | undefined }) => Visual
export const marks: <A>(options: MarksOptions<A>) => Visual

export const row: (
  children: ReadonlyArray<Visual>,
  options?: StackOptions
) => Visual
export const column: (
  children: ReadonlyArray<Visual>,
  options?: StackOptions
) => Visual
export const grid: (
  children: ReadonlyArray<Visual>,
  options: GridOptions
) => Visual
export const zStack: (
  children: ReadonlyArray<Visual>,
  options?: { readonly anchor?: BoxAnchor | undefined }
) => Visual
export const canvas: (
  children: ReadonlyArray<Visual>,
  options?: CanvasOptions
) => Visual
export const facet: <A>(options: FacetOptions<A>) => Visual

/** Pure connector & callout constructors (attach to layouts via `Visual.withOverlay`, `S2`). */
export const connect: (
  from: AnchorRef | AnchorExpr,
  to: AnchorRef | AnchorExpr,
  options?: ConnectOptions
) => Visual
export const callout: (
  target: AnchorRef | AnchorExpr,
  content: Visual,
  options?: CalloutOptions
) => Visual

/** Pure Bluefish relation constructors (attach via `Visual.withRelations`, `S2`). */
export const align: (axis: AlignAxis, refs: ReadonlyArray<Ref>, options?: AlignOptions) => Relation
export const distribute: (
  axis: "horizontal" | "vertical",
  refs: ReadonlyArray<Ref>,
  options: DistributeOptions
) => Relation
export const surround: (refs: ReadonlyArray<Ref>, options?: SurroundOptions) => Relation

/** Composable Fletcher/CeTZ anchor algebra resolved live in Stage 2. */
export namespace Anchor {
  export const lerp: (a: AnchorRef | AnchorExpr, b: AnchorRef | AnchorExpr, t: number) => AnchorExpr
  export const hv: (a: AnchorRef | AnchorExpr, b: AnchorRef | AnchorExpr) => AnchorExpr
  export const vh: (a: AnchorRef | AnchorExpr, b: AnchorRef | AnchorExpr) => AnchorExpr
  export const offset: (a: AnchorRef | AnchorExpr, dx: number, dy: number) => AnchorExpr
}

/** Public Tier-3 layout extension hook (`PAT-19`, explicit `(key, version)` cache soundness). */
export const customLayout: (options: CustomLayoutOptions) => Visual

// ── 3. Combinators & Modifiers (All Predicate-Form `dual`) ───────────────────

export const bind: {
  (ref: Ref): (self: Visual) => Visual
  (self: Visual, ref: Ref): Visual
}
export const qualify: {
  (prefix: string): (self: Visual) => Visual
  (self: Visual, prefix: string): Visual
}
export const localize: (self: Visual) => Visual
export const pad: {
  (padding: Padding): (self: Visual) => Visual
  (self: Visual, padding: Padding): Visual
}
export const place: {
  (at: Scene.Point | AnchorExpr): (self: Visual) => Visual
  (self: Visual, at: Scene.Point | AnchorExpr): Visual
}
export const withId: {
  (id: string): (self: Visual) => Visual
  (self: Visual, id: string): Visual
}
export const withOpacity: {
  (opacity: number): (self: Visual) => Visual
  (self: Visual, opacity: number): Visual
}
export const withPose: {
  (pose: Scene.Pose): (self: Visual) => Visual
  (self: Visual, pose: Scene.Pose): Visual
}
export const withBackdrop: {
  (backdrop: Visual): (self: Visual) => Visual
  (self: Visual, backdrop: Visual): Visual
}
export const withOverlay: {
  (
    overlays: ReadonlyArray<Visual>
  ): (self: Visual) => Visual
  (
    self: Visual,
    overlays: ReadonlyArray<Visual>
  ): Visual
}
export const withRelations: {
  (relations: ReadonlyArray<Relation>): (self: Visual) => Visual
  (self: Visual, relations: ReadonlyArray<Relation>): Visual
}
export const beside: {
  (
    that: Visual,
    options: { readonly direction: Scene.Point; readonly gap?: number | undefined }
  ): (self: Visual) => Visual
  (
    self: Visual,
    that: Visual,
    options: { readonly direction: Scene.Point; readonly gap?: number | undefined }
  ): Visual
}

// ── 4. Eliminators & 2-Stage Incremental Compiler (`dual`) ───────────────────

/** Stage 1: Measure, verify claims/SCC, solve layouts, cache obstacle-avoiding routes (`R = Text.TextMetrics`). */
export const prepare: {
  (
    options: CompileOptions & { readonly measure: Text.Measure }
  ): (self: Visual) => Effect.Effect<PreparedVisual, Solver.LayoutError>
  (
    self: Visual,
    options: CompileOptions & { readonly measure: Text.Measure }
  ): Effect.Effect<PreparedVisual, Solver.LayoutError>
  (options?: CompileOptions): (self: Visual) => Effect.Effect<PreparedVisual, Solver.LayoutError, Text.TextMetrics>
  (self: Visual, options?: CompileOptions): Effect.Effect<PreparedVisual, Solver.LayoutError, Text.TextMetrics>
}

/** Stage 2 (`PAT-04` kernel twin, pure `< 0.05 ms`): apply live poses/paints/camera & rubber-band connectors. */
export const evaluate: {
  (options?: EvaluateOptions): (self: PreparedVisual) => Scene.Scene
  (self: PreparedVisual, options?: EvaluateOptions): Scene.Scene
}

/** Whether two visuals lay out alike (equal up to paint values), so one can `repaint` from the other's preparation. */
export const sameLayout: {
  (that: Visual): (self: Visual) => boolean
  (self: Visual, that: Visual): boolean
}

/** Stage 2 repaint for a visual with the same layout (`sameLayout`) as the prepared visual (`None` if layout differs). */
export const repaint: {
  (next: Visual): (self: PreparedVisual) => Option.Option<Scene.Scene>
  (self: PreparedVisual, next: Visual): Option.Option<Scene.Scene>
}

/** One-shot Stage 1 + Stage 2 convenience (`R = Text.TextMetrics`). */
export const compile: {
  (
    options: CompileOptions & { readonly measure: Text.Measure }
  ): (self: Visual) => Effect.Effect<Scene.Scene, Solver.LayoutError>
  (
    self: Visual,
    options: CompileOptions & { readonly measure: Text.Measure }
  ): Effect.Effect<Scene.Scene, Solver.LayoutError>
  (options?: CompileOptions): (self: Visual) => Effect.Effect<Scene.Scene, Solver.LayoutError, Text.TextMetrics>
  (self: Visual, options?: CompileOptions): Effect.Effect<Scene.Scene, Solver.LayoutError, Text.TextMetrics>
}

/** `diagrams` envelope extent of a `PreparedVisual` along unit `direction` (`dual`). */
export const envelope: {
  (direction: Scene.Point): (self: PreparedVisual) => number
  (self: PreparedVisual, direction: Scene.Point): number
}
```

### 3.8 `@effect-diagram/doc/Observe` (Layer 0)

What the library says of its own work. The surface Phase 3 built is in `docs/observability-adr.md` §3 and recorded in §6;
this block holds what was added to it, or changed, when the items that ADR's §3.8 deferred were built. `Observe` is a
module of `@effect-diagram/doc`, mirrored whole at `effect-diagram/Observe`; every new field of a bundle is optional, so
a bundle written before reads as it did.

```ts
// ── 1. Tail triggers: what freezes a recorder, and why ───────────────────────

/** What freezes a recorder once it has kept the event: any one of these, the first in this order giving the reason. */
export interface TailTriggers {
  readonly freezeOn?: ReadonlyArray<Tag> | undefined
  /** A scene's lint that finds a problem (`scene/lint`, `scene/overlaps`, `scene/legible`). */
  readonly freezeOnLintError?: boolean | undefined
  /** A kernel slice, a motion frame or a drag's renders (their moving average) longer than this. */
  readonly freezeOnJankMs?: number | undefined
  /** An event log sync's clock skew past this, ahead or behind. */
  readonly freezeOnSkewMs?: number | undefined
  /** A wide event, a board commit, an event log sync or the wait for a pool's lease longer than this. */
  readonly freezeOnLatencyMs?: number | undefined
  /** A wide event past its unit's 99th percentile (of its last 1024, once it has timed 100). */
  readonly freezeOnP99?: boolean | undefined
  readonly freezeWhen?: ((entry: Entry) => boolean) | undefined
}

/** Changed: extends `TailTriggers`; `onFreeze` is told the reason. */
export interface RingOptions extends TailTriggers {
  readonly capacity?: number | undefined
  readonly mask?: number | undefined
  readonly now?: (() => number) | undefined
  readonly onFreeze?: ((recorder: FlightRecorder, entry: Entry, reason: string) => void) | undefined
}

/** Changed: `triggerReason`, why it is frozen (also `FlightRecorder.triggerReason`). */
export interface RecorderStats {
  readonly capacity: number
  readonly size: number
  readonly written: number
  readonly dropped: number
  readonly overwritten: number
  readonly rejected: number
  readonly frozen: boolean
  readonly mask: number
  readonly triggerReason?: string
}

/** Changed: `freeze` takes a reason. */
export interface Sink {
  readonly mask: number
  readonly emit: (event: Event, link?: Link) => void
  readonly now?: (() => number) | undefined
  readonly freeze?: ((reason?: string) => void) | undefined
}

// ── 2. The tracer's guard ────────────────────────────────────────────────────

/** Whether `tracer` is Effect's own default, which keeps its spans nowhere. */
export const isNativeTracer: (tracer: Tracer.Tracer) => boolean
/** Whether the spans `fiber` makes are kept anywhere: tracing on, and a host's tracer in effect. */
export const isTraced: (fiber: Fiber.Fiber<unknown, unknown>) => boolean

// ── 3. What a capture keeps of a run that has not ended ──────────────────────

/** A metric's value at a moment, an exemplar with `traceId` and `spanId`. */
export const MetricRecord: Schema.Codec<MetricRecord>
export interface MetricRecord {
  readonly name: string
  readonly kind: "counter" | "gauge" | "histogram" | "summary" | "frequency"
  readonly value: number
  readonly tags: { readonly [key: string]: string }
  readonly timestampMs: number
  readonly traceId?: string
  readonly spanId?: string
}

/** Changed: optional `breadcrumbs` (the spans begun and not ended) and `metrics`. */
export const TraceBundle: Schema.Codec<TraceBundle>
/** Changed: `Breadcrumb` and `Metric` lines, beside `Header`, `Span`, `Entry` and `Footer`. */
export const BundleLine: Schema.Codec<BundleLine>
/** Changed: a link's `attrs`, what it was given. */
export const SpanData: Schema.Codec<SpanData>

/** The open spans, and the metric readings, a capture keeps unless told: 4096 of each. */
export const BREADCRUMBS: number
export const METRICS: number

/** Changed: extends `TailTriggers`; `breadcrumbs` and `metrics` bound what is kept. */
export interface CaptureOptions extends TailTriggers {
  readonly service: string
  readonly run?: string | undefined
  readonly mask?: number | undefined
  readonly capacity?: number | undefined
  readonly spans?: number | undefined
  readonly breadcrumbs?: number | undefined
  readonly metrics?: number | undefined
  readonly meta?: Attrs | undefined
}

/** Changed: `breadcrumbs()`, `recordMetric(record)` and `metrics()`; `tracer` gives back one it made as it is. */
export declare class Capture {
  breadcrumbs(): ReadonlyArray<SpanData>
  recordMetric(record: MetricRecord): void
  metrics(): ReadonlyArray<MetricRecord>
  tracer(inner: Tracer.Tracer): Tracer.Tracer
  bundle(meta?: Attrs): TraceBundle
}

/** Changed: `ranOn`, the fiber that began the span, when it has no `fiber` attribute. */
export const spanDataOf: (span: Tracer.Span, endTime: bigint, told: ReadonlyArray<Told>, ranOn?: string) => SpanData

// ── 4. Which part of the library ─────────────────────────────────────────────

/** The part a span's name says: `effect-diagram/drag/render` is `drag`, `effect-diagram/Png/write` is `render`. */
export const subsystemOf: (name: string) => string | undefined

/** Changed: `subsystem`, the line's annotation of that name, else its span's part. */
export interface CorrelatedLine {
  readonly level: string
  readonly timestamp: string
  readonly message: unknown
  readonly cause: string | undefined
  readonly annotations: Record<string, unknown>
  readonly spans: Record<string, number>
  readonly fiberId: string
  readonly trace_id?: string
  readonly span_id?: string
  readonly trace_flags?: "00" | "01"
  readonly subsystem?: string | undefined
}

/**
 * Changed: a process for each part of the library and a thread for each fiber, all named and sorted; a flow arrow for
 * every span link, named by its `ed.link`; an instant for each open span, a counter for each metric reading.
 */
export const toPerfetto: (bundle: TraceBundle, options?: ExportOptions) => PerfettoTrace

// ── 5. Geometry and the seed ─────────────────────────────────────────────────

/** Boxes to compare: a list, or a pass that holds one. */
export type GeometrySource = ReadonlyArray<Box> | { readonly boxes: ReadonlyArray<Box> }

/** A box moved or resized: where it was and is, and how far it went. */
export const MovedBox: Schema.Codec<MovedBox>
export interface MovedBox {
  readonly id: string
  readonly part?: string
  readonly before: Box
  readonly after: Box
  readonly dx: number
  readonly dy: number
  readonly dw: number
  readonly dh: number
  readonly distance: number
}

/** Changed: `moved` holds `MovedBox`es; `unchangedCount`, `maxDeltaPx` and `summary`. */
export const GeometryDiff: Schema.Codec<GeometryDiff>
/** Changed: takes passes too, and reads a change up to 0.001 px as none (0.01 px before). */
export const geometryDiff: (before: GeometrySource, after: GeometrySource) => GeometryDiff

/** What is sliced: a recording's entries alone, or its bundle, whose spans say a draw's seed best. */
export type Recording = ReadonlyArray<Entry> | TraceBundle

/** Changed: `seed`, a slice's first cause where a law, a soak or the run's `meta` says one. */
export const StepKind: Schema.Codec<StepKind>
/** Changed: take a `Recording`. */
export const causalIndex: (from: Recording) => CausalIndex
export const slice: (from: Recording | CausalIndex, target: string, limit?: number) => CausalSlice
```

---

## 4. Progressive Disclosure & Compile-Time Bad-Usage Matrix (`*.type.test.ts`)

### Tier 1 (5-Line Happy Path)

```ts
const card = Visual.column([Visual.text("Hello"), Visual.text("World", { fill: "muted" })], { gap: 6 }).pipe(
  Visual.pad(16),
  Visual.withBackdrop(Visual.rect({ radius: 8, fill: "surface", stroke: "border" }))
)
const scene = yield * Visual.compile(card) // R = Text.TextMetrics, E = Solver.LayoutError
```

### Tier 2 (Relations, Anchors, Live Connectors, Lexical `Look.withOverride`)

```ts
const a = Visual.ref("a")
const b = Visual.ref("b")
const v = Visual.row([node("A").pipe(Visual.bind(a)), node("B").pipe(Visual.bind(b))], { gap: 48 }).pipe(
  Visual.withOverlay([Visual.connect(a.right, b.left, { arrow: "end", label: "RPC" })]),
  Visual.withRelations([Visual.surround([a, b], { padding: 14, label: "Cluster" })])
)
const prepared = yield * Visual.prepare(v).pipe(Look.withOverride({ palette: { accent: "#2563eb" } }))
const liveScene = Visual.evaluate(prepared, { poses: new Map([["a", { x: 12, y: 0 }]]) })
```

### Tier 3 (Bulk `Visual.marks`, `customLayout`, Swappable `Solver`)

```ts
const scatter = Visual.marks({
  key: "scatter-points",
  version: 1,
  size: Scene.size(640, 360),
  data: rows,
  encode: (d, i) => ({ _tag: "Ellipse", id: `p-${i}`, role: "point", cx: d.x, cy: d.y, rx: 3, ry: 3 })
})
```

### Compile-Time Bad-Usage Matrix (`packages/effect-diagram/test/types/scene-visual.type.test.ts`)

| #       | Assertion (MUST Fail Compilation with `@ts-expect-error`)                                  | Proves                                                                                   |
| ------- | ------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| **V3**  | `Effect.runSync(Visual.compile(Visual.text("hi")))` (without providing `Text.TextMetrics`) | Explicit `Text.TextMetrics` Service prevents silent wrong-font defaults (`P0-09`).       |
| **V4**  | `Visual.row({ gap: 8 }, [Visual.empty])`                                                   | `API-03` children-first order caught at compile time.                                    |
| **V5**  | `Visual.rect(120, 60)` / `Visual.circle(24)`                                               | Named dimension bags prevent width/height or radius/diameter mix-ups (`API-03`).         |
| **V6**  | `Scene.find(scene, "a").id` (treating `Option<Mark>` as `Mark`)                            | `Option` return contract enforced (`API-06`).                                            |
| **V7**  | `Look.colorOf(palette, "accent").toUpperCase()`                                            | `Option<string>` enforced on `Look` lookups (`API-06`).                                  |
| **V8**  | `Visual.withRelations([Visual.connect(a.right, b.left)])`                                  | `Visual` connectors cannot be passed where `Relation` is expected (`API-04` / `S2`).     |
| **V9**  | `Camera.zoomAt(cam, 2, pt, size)` vs `cam.pipe(Camera.zoomAt(2, pt, size))`                | `expectTypeOf` asserts identical inferred types for data-first & data-last `dual` calls. |
| **V10** | `Scene.mixMatrix(...)` / `Scene.lineTo(...)` / `Scene.frame(...)`                          | Deleted/renamed v1 exports are absent from `@effect-diagram/scene/Scene`.                |

---

## 5. Four-Lens Adversarial Review Checklist

- [x] **Effect Maintainer:** Every module follows the 6-section `API-01` anatomy; `TypeId` own-fields on plain IR
      (`Scene`, `Look`, `Viewport`, `Camera`); `Pipeable` + `Inspectable` on `Visual`; `Equal` + `Hash` on `Point`, `Size`,
      `Box`, `Pose`, `Viewport`, `Camera`, `Look`; PascalCase `Schema` exports (`Scene.Schema`, `Look.Schema`,
      `Camera.Schema`, `Viewport.Schema`); predicate-form `dual` everywhere; `/*#__PURE__*/` on all `Context.Service` /
      `Context.Reference` / `Layer` declarations; zero `undefined`-returning lookups.
- [x] **First-Time Author:** `Visual.row([a, b])` requires zero `{}`; `Visual.withBackdrop(Visual.rect({ radius: 8 }))`
      inherits size automatically; `Look.withOverride({ palette: { accent } })` works in one piped line; `Layers.headless`
      satisfies `Text.TextMetrics` in one line; no duplicate `Frame` vs `Viewport` or `Placement` vs `Camera` confusion.
- [x] **Extender / Provider Author:** `Solver` lives cleanly in Layer 0 (zero `scene ↔ layout` cycle); `Visual.customLayout`
      and `Visual.marks` provide public Tier-3 seams (`PAT-19`) with sound `(key, version)` caching; `Look.ThemeService`
      exposes reactive `SubscriptionRef<Look>` without mutating `Look.Current`; zero private `WeakMap`/`WeakSet` channels.
- [x] **AI Agent / LLM Author:** Compact orthogonal vocabulary (`row`/`column`/`grid`/`withBackdrop`/`withOverlay`/`withRelations`);
      `LayoutError` names exact `reason`, `node`, `dimensions`, and conflicting `owners`; `Scene.lint` and `Look.audit`
      return structured `Problem`s; `Look.Schema` and `Scene.Schema` are self-describing Effect Schemas.

## 6. Recorded export differences (M6)

Names the packages export that §3's blocks do not list, found by `bench/audit/curation-diff.ts` (FINISH.md goal 1) and
recorded here as built, so that the script fails only on a difference nobody has written down. A row "named in the
sheets" holds names a sheet already names outside the blocks (as `Module.name`, or in §2's audit of v1's exports); a
row "in no sheet" holds names built in M0–M5 that no sheet mentions: each is documented in its module's source, and
none has been reviewed against this sheet's design. A name a block lists and nothing exports is not recorded here: it
stays a failure until it is built or the user strikes it.

| Module         | Names                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Why                                                                                |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| `scene/Camera` | `Placement`, `fromSpace`, `toSpace`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Named in the sheets outside the blocks                                             |
| `scene/Color`  | `toOklab`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | In no sheet: as built (M0–M5), not reviewed                                        |
| `scene/Look`   | `ThemeService`, `layer`, `withOverride`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Named in the sheets outside the blocks                                             |
| `scene/Look`   | `layerTheme`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | In no sheet: as built (M0–M5), not reviewed                                        |
| `scene/Scene`  | `Manifest`, `manifestOf`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Named in the sheets outside the blocks                                             |
| `scene/Scene`  | `PlaceOptions`, `PlacementOptions`, `Spanning`, `extent`, `isMark`, `matrixOf`, `place`, `placementOf`, `surfaceUnder`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | In no sheet: as built (M0–M5), not reviewed                                        |
| `scene/Scene`  | `Numbers`, `Redrawn`, `alike`, `drawnBy`, `fillOf`, `inkOf`, `isEllipse`, `isIcon`, `isImage`, `isLine`, `isPath`, `isRect`, `isShape`, `isText`, `leading`, `matchClip`, `matchEffect`, `matchFill`, `matchMark`, `numbersOf`, `placed`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | What a mark is, where it is drawn and in which colour, said once for every package |
| `scene/Solver` | `Size`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Named in the sheets outside the blocks                                             |
| `scene/Solver` | `isLayoutError`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | In no sheet: as built (M0–M5), not reviewed                                        |
| `scene/Visual` | `audit`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Named in the sheets outside the blocks                                             |
| `scene/Visual` | `Audit`, `BesideOptions`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | In no sheet: as built (M0–M5), not reviewed                                        |
| `doc/Observe`  | `ALL`, `assertTrace`, `Attrs`, `bind`, `bound`, `boundIn`, `Box`, `bucketOf`, `BundleLineJson`, `bundleOfLines`, `CACHE`, `CacheRow`, `CAPACITY`, `captureClock`, `Captures`, `CARDINALITY`, `CardinalityGuard`, `cardinalityGuard`, `CATEGORIES`, `CATEGORY_OF`, `CategoryName`, `CausalIndex`, `CausalSlice`, `clockOf`, `correlatedJson`, `correlatedLogFmt`, `correlatedLogger`, `correlatedPretty`, `count`, `Current`, `emit`, `enabled`, `ENTRIES`, `Entry`, `EntryJson`, `Event`, `Exemplar`, `ExemplarHistogram`, `exemplarHistogram`, `ExemplarRow`, `ExportOptions`, `FIBER`, `FLIGHT`, `FlightRecorder`, `flightRecorderErrorReporter`, `fromSpanEvent`, `INTERACTIVE`, `KERNEL`, `labelKey`, `Labels`, `lanesOf`, `layer`, `layerCapture`, `layerRecorder`, `linesOf`, `Link`, `LOG`, `make`, `makeCapture`, `maskOf`, `MATCH`, `MatchStats`, `matchStats`, `metricName`, `Moved`, `namesOf`, `narrow`, `NONE`, `openMetrics`, `OpenScope`, `openScopes`, `OTHER`, `OtlpAttribute`, `otlpJson`, `PASS`, `PassFrame`, `passFrames`, `PatchOp`, `PerfettoEvent`, `PerfettoTrace`, `Recorder`, `recordLogs`, `RecordOptions`, `ringBuffer`, `Route`, `RuleRow`, `select`, `SLICE_STEPS`, `SliceEdge`, `SOLVER`, `SPAN_EVENT_PREFIX`, `SpanEvent`, `SpanEventForm`, `SPANS`, `SpeedscopeFile`, `Step`, `Tag`, `tee`, `toSpanEvent`, `toSpeedscope`, `TraceBundleJson`, `TraceRule`, `trackScope`, `WIDE`, `wide`, `withMask`, `without`, `withSink` | Built in Phase 3: `docs/observability-adr.md` §3                                   |
| `doc/Observe`  | `Said`, `linkOf`, `nowOf`, `taking`, `told`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | One way to tell and time work                                                      |
| `doc/Observe`  | `cache`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | A cache that tells its hits and misses                                             |
