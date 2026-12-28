# Module Curation Sheet 02: Layer 2 `@effect-diagram/morph` (`Curve`, `Spring`, `Morph`, `Transition`) & Layer 3a `@effect-diagram/motion` (`Signal`, `Target`, `Motion`, `FrameClock`, `Preferences`, `Player`)

- **Governs:** Phase 2 ([specs/03-motion-algebra.md](../03-motion-algebra.md)) — Layer 2 & Layer 3a public API contract
- **Audits:** [packages/motion/etc/motion.api.md](../../packages/motion/etc/motion.api.md) (all 40 v1 exports)
- **Conforms to:** [docs/api-design.md](../../docs/api-design.md) (`API-01`–`API-10`) &
  [docs/patterns.md](../../docs/patterns.md) (`PAT-01`–`PAT-20`)
- **Status:** Ready for Review & Type-First Stubbing (`packages/effect-diagram/test/types/morph-motion.type.test.ts`)

---

## 1. Mental Model & Non-Goals

Phase 2 splits v1's monolithic `@effect-diagram/motion` cleanly into two strictly acyclic layers (`PAT-19`):

- **Layer 2 — `@effect-diagram/morph` (Stateless Interpolation & Physics):**
  - Owns `Curve` (easing + Bezier + smoothstep-residual `sprung` + Remotion `Extrapolate`), `Spring` (non-snapping
    closed-form per-channel stepping + separate unit-aware `isSettled` + $C^1$ retargeting), `Morph` (N-way union-mark
    blending + polar $R(\theta)\cdot S$ transforms + premultiplied OKLab + corner-preserving winding-normalized outline
    morphing + WCAG contrast guard + zero-alloc `blendInto`), and `Transition` (`TransitionOptions` + pure 2-scene
    `Transition` + `Transition.reduced`).
  - Imported publicly by **BOTH** Layer 3a (`@effect-diagram/motion`) and Layer 3b (`@effect-diagram/drag`) — zero
    sideways `drag → motion` dependency!
- **Layer 3a — `@effect-diagram/motion` (Temporal State-Space Algebra):**
  - Owns `Signal<out A>` (`Duration.Input` boundary + `sample(ms)` and integer-`Tick` / rational-`Fps` `atFrame` kernel
    twins + lazy cycle detection), `Target` (`Visual.Ref | Part.Ref | Part.Select | string`), `Position` (GSAP
    constructors), `Clip` & `Timeline` (WAAPI `composite`/`overwrite`, Manim `lagRatio`/`passingFlash`/`circumscribe`/
    `spotlight`, prop-classified `visualSignal`, `Motion.gen`, `Motion.SpecSchema`, static `ResourceManifest`),
    `FrameClock` (`Context.Reference`), `Preferences` (`Context.Service` holding `SubscriptionRef<boolean>`), and scoped
    `Player` (per-channel velocity carryover on `interrupt`, `PubSub` events, zero leaks).
- **Explicit Non-Goals:**
  - Zero camera math ownership (uses Layer 0 `@effect-diagram/scene/Camera`).
  - Zero rasterization, pixel buffers, or FFmpeg encoding (owned by Layer 4 `@effect-diagram/render`).
  - Zero pointer input or spatial state-space search (owned by symmetric peer Layer 3b `@effect-diagram/drag`).

---

## 2. Complete Diff Audit Against `packages/motion/etc/motion.api.md` (40 v1 Exports)

Every single symbol in [packages/motion/etc/motion.api.md](../../packages/motion/etc/motion.api.md) is classified below:

| v1 Export (`Motion.*`)                                                                                                                                                         | Cross-Repo Usage                                     | Disposition                                                       | v2 Module & Contract                                                                                                                                                                                                                                                           |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `lerp`                                                                                                                                                                         | `apps/docs`, `effect-diagram`                        | **Delete**                                                        | Redundant scalar helper (`API-01`); use `Signal.number` or `Morph.between`.                                                                                                                                                                                                    |
| `mixMarks`                                                                                                                                                                     | `drag`                                               | **Delete (Replaced by Layer 2 `Morph`)**                          | Was the sole sideways `drag → motion` coupling and skipped paint; replaced by `@effect-diagram/morph/Morph.blend` / `blendInto`.                                                                                                                                               |
| `Curve`, `curve`                                                                                                                                                               | `effect-diagram`                                     | **Move & Upgrade → `@effect-diagram/morph/Curve`**                | Data spec lives in `Look.CurveSpec`; executable `Curve` object (`TypeId`, `sample` with `Extrapolate`, smoothstep-residual `sprung`) lives in Layer 2.                                                                                                                         |
| `Spring`, `spring`                                                                                                                                                             | `apps/docs`, `effect-diagram`                        | **Move & Upgrade → `@effect-diagram/morph/Spring`**               | Split into non-snapping `Spring.step(channel, dtMs)` (exact semigroup!) + separate unit-aware `Spring.isSettled(channel)` + `Spring.retarget`.                                                                                                                                 |
| `between`, `Match`                                                                                                                                                             | `board`, `drag`, `testing`, `docs`                   | **Move & Upgrade → `@effect-diagram/morph/Morph` & `Transition`** | Pure scene blend is `Morph.between` / `Morph.blend`; timed transition is `Transition.between` (`TransitionOptions`).                                                                                                                                                           |
| `Transition`, `TransitionOptions`, `reducedTransition`                                                                                                                         | `board`, `drag`, `testing`, `docs`                   | **Move & Upgrade → `@effect-diagram/morph/Transition`**           | Shared cleanly by `Motion`, `Drag`, and `Board`; uses `Duration.Input`, `Curve.SpringConfig`, and `Morph.MorphOptions`.                                                                                                                                                        |
| `Step`, `Start`, `Stagger`, `Keyframe`, `parallel`, `sequence`, `timeline`, `Timeline`, `TimelineOptions`                                                                      | `board`, `render`, `scene`, `testing`, `reel.ts`     | **Upgrade → `Clip` + `Position` + `Timeline` + `Motion.gen`**     | Composable `Pipeable` `Clip` & `Timeline` (`TypeId`), readable `Position.*` builders, `Motion.stagger` (`each` or `lagRatio`), `Motion.all`/`seq`, `Motion.SpecSchema`, `ResourceManifest`.                                                                                    |
| `live`, `LiveTimeline`, `LiveEvent`                                                                                                                                            | `apps/docs`, `effect-diagram`                        | **Replace → Scoped `Player` (`Player.make`)**                     | Scoped lifecycle (no manual `.close`), `SubscriptionRef<PlaybackState>`, multi-subscriber `frames`, `PubSub` `events`, `play`/`pause`/`seek`/`setRate`/`append`/`interrupt` (per-channel velocity), `awaitSettled`.                                                            |
| `EmphasisName`, `build`, `BuildOptions`, `audit`, `AuditOptions`, `Finding`, `play`, `frames`, `FramesOptions`, `reduced`, `builtinPresets`, `Presets`, `Registry`, `register` | `board`, `cli`, `render`, `scene`, `testing`, `docs` | **Keep & Upgrade (in `@effect-diagram/motion`)**                  | Upgrade raw ms numbers to `Duration.Input`, `fps` to rational `Units.Fps`, `Frame` to `Viewport`, and wire `Preferences` (`SubscriptionRef<boolean>`) + `FrameClock`.                                                                                                          |
| `Preset`, `PresetName`, `PosePreset`                                                                                                                                           | `effect-diagram`                                     | **Keep as Type Re-Exports of `Look`**                             | Canonical source remains `@effect-diagram/scene/Look`; no duplicate definitions.                                                                                                                                                                                               |
| _(new)_                                                                                                                                                                        | —                                                    | **Add**                                                           | `@effect-diagram/morph` (`Curve`, `Spring`, `Morph`, `Transition`); `@effect-diagram/motion/Signal`, `FrameClock`, `Preferences`, `Player`, `Position`, `Motion.gen`, `Motion.SpecSchema`, `passingFlash`, `circumscribe`, `spotlight`, `visualSignal`, `onCue`, `inViewport`. |

---

## 3. Complete Public Surface — Layer 2 `@effect-diagram/morph` (Zero Ellipses)

### 3.1 `@effect-diagram/morph/Curve`

```ts
import type * as Look from "@effect-diagram/scene/Look"
import type * as Inspectable from "effect/Inspectable"
import type * as Pipeable from "effect/Pipeable"
import type * as Schema from "effect/Schema"

// ── 1. Model, Identity & Schema ──────────────────────────────────────────────

export const TypeId = "~effect-diagram/morph/Curve" as const
export type TypeId = typeof TypeId

/** Remotion-style out-of-range extrapolation modes for `Curve.sample` and `Signal`. */
export type Extrapolate = "extend" | "clamp" | "identity" | "wrap"

/** Spring configuration in frequency/damping-ratio OR physical stiffness/damping/mass form. */
export type SpringConfig =
  | { readonly frequency: number; readonly damping: number; readonly velocity?: number | undefined }
  | {
    readonly stiffness: number
    readonly damping: number
    readonly mass?: number | undefined
    readonly velocity?: number | undefined
  }

/** Serializable curve specification (identical to `Look.CurveSpec`). */
export type CurveSpec = Look.CurveSpec

/** Normalized physical spring parameters `(frequency, damping, velocity)` converted from either `SpringConfig` form. */
export interface NormalizedSpring {
  readonly frequency: number
  readonly damping: number
  readonly velocity: number
}

/** Executable easing curve (`Pipeable`, `Inspectable`). */
export interface Curve extends Pipeable.Pipeable, Inspectable.Inspectable {
  readonly [TypeId]: TypeId
  /** Underlying serializable spec when representable. */
  readonly spec: CurveSpec | { readonly _tag: "Custom" }
  /** Evaluate curve at normalized progress `x` with optional `durationMs` (for springs) and extrapolation modes. */
  readonly sample: (
    x: number,
    durationMs?: number,
    extrapolate?: { readonly left?: Extrapolate | undefined; readonly right?: Extrapolate | undefined }
  ) => number
}

export const isCurve: (u: unknown) => u is Curve
export const SpecSchema: Schema.Codec<CurveSpec>

// ── 2. Constructors ──────────────────────────────────────────────────────────

export const linear: Curve
export const ease: Curve
export const easeIn: Curve
export const easeOut: Curve
export const easeInOut: Curve
export const fromSpec: (spec: CurveSpec) => Curve
export const bezier: (x1: number, y1: number, x2: number, y2: number) => Curve
/**
 * Smoothstep-residual sprung curve: `y(x) = 1 + s(x * T) - rest * (3x^2 - 2x^3)`.
 * Preserves exact initial velocity `y'(0) = T * v0` (zero start kink) and exact endpoint `y(1) = 1`.
 */
export const spring: (config: SpringConfig) => Curve
export const steps: (count: number, jump?: "start" | "end" | "none" | "both") => Curve
export const custom: (sample: (x: number) => number) => Curve
/** Exact physics conversion `{ stiffness: k, damping: c, mass: m = 1 } -> { frequency, damping, velocity }`. */
export const normalizeSpring: (config: SpringConfig) => NormalizedSpring

// ── 3. Combinators (`dual`) ──────────────────────────────────────────────────

/** Reverse a curve symmetrically: `1 - c(1 - x)` (`dual`). */
export const reverse: (self: Curve) => Curve
/** Mirror a curve out-and-back over `[0, 1]` (`dual`). */
export const mirror: (self: Curve) => Curve
```

### 3.2 `@effect-diagram/morph/Spring`

```ts
import type * as Equal from "effect/Equal"
import type * as Curve from "./Curve.ts"

// ── 1. Model & Per-Unit Rest Thresholds ──────────────────────────────────────

/** Channel physical unit determining rest thresholds (never one unit-blind `0.01`). */
export type Unit = "px" | "rad" | "opacity" | "scale" | "oklab"

/** Rest thresholds for both value distance and velocity magnitude. */
export interface Rest extends Equal.Equal {
  readonly value: number
  readonly velocity: number
}

/** Per-unit default settling thresholds (`px`: 0.05/5, `rad`: 1e-3/1e-2, `opacity`: 1/512 / 1e-2, `scale`: 1e-4/1e-3, `oklab`: 1e-3/1e-2). */
export const rest: Readonly<Record<Unit, Rest>>

/** Multi-dimensional spring channel (`value`, `velocity`, `target` share equal dimension). */
export interface Channel {
  readonly key: string
  readonly unit: Unit
  readonly config: Curve.NormalizedSpring
  readonly value: ReadonlyArray<number>
  readonly velocity: ReadonlyArray<number>
  readonly target: ReadonlyArray<number>
}

// ── 2. Constructors ──────────────────────────────────────────────────────────

/** Create a spring channel at initial `value` heading toward `target` (defaults `velocity` to zeros). */
export const channel: (options: {
  readonly key: string
  readonly unit: Unit
  readonly config: Curve.SpringConfig
  readonly value: ReadonlyArray<number>
  readonly target: ReadonlyArray<number>
  readonly velocity?: ReadonlyArray<number> | undefined
}) => Channel

// ── 3 & 5. Non-Snapping Kernel Step, Retarget & Separate Settle Predicate ────

/** Closed-form analytical step in ms (`PAT-04` kernel, `dual`). NEVER snaps — obeys exact semigroup within `1e-9`. */
export const step: { (dtMs: number): (self: Channel) => Channel; (self: Channel, dtMs: number): Channel }

/** Retarget channel keeping exact `(value, velocity)` — $C^1$ continuous by construction across all units (`dual`). */
export const retarget: {
  (target: ReadonlyArray<number>): (self: Channel) => Channel
  (self: Channel, target: ReadonlyArray<number>): Channel
}

/** Separate unit-aware settling predicate (`dual`). Caller commits target once settled without breaking `step`. */
export const isSettled: { (threshold?: Rest): (self: Channel) => boolean; (self: Channel, threshold?: Rest): boolean }

/** Snap a settled channel cleanly to exact `target` with zero velocity (`dual`). */
export const snap: (self: Channel) => Channel
```

### 3.3 `@effect-diagram/morph/Morph`

```ts
import type * as Scene from "@effect-diagram/scene/Scene"
import type * as Visual from "@effect-diagram/scene/Visual"

// ── 1. Model & Options ───────────────────────────────────────────────────────

/** Options controlling N-way union-mark blending, polar transform decomposition, contour morphs, and contrast guard. */
export interface MorphOptions {
  /** Paint interpolation space: premultiplied `"oklab"` (default for all N); OKLCH allowed ONLY on 2-way `between`. */
  readonly space?: "oklab" | "oklch-shorter" | "oklch-longer" | undefined
  /** Mark correspondence strategy (`"id"` default, `"part"`, `"shape"` Manim hash, or custom key function). */
  readonly match?: "id" | "part" | "shape" | ((mark: Scene.Mark) => string) | undefined
  /** Explicit 1-to-N split/merge correspondences (e.g., splitting one box into two). */
  readonly splits?: ReadonlyArray<{ readonly whole: string; readonly pieces: ReadonlyArray<string> }> | undefined
  /** `"polar"` (default: $R(\theta)\cdot S$ with anchor-unwrapped angles — zero 180° collapse) or `"matrix"`. */
  readonly transform?: "polar" | "matrix" | undefined
  /** Angle unwrapping strategy (default `"shortest"`: 350° -> 10° rotates +20°). */
  readonly rotation?: "shortest" | "literal" | undefined
  /** Index of state anchoring angle unwrapping (default `0`, or drag start state). */
  readonly anchor?: number | undefined
  /** Arc-length contour resampling floor in world px (default `2`); preserves both shapes' corners & normalizes winding. */
  readonly resample?: number | undefined
  /** Mid-morph WCAG legibility guard keeping text/fill contrast `>= min` across 64 samples. */
  readonly contrast?: { readonly min: number; readonly policy: "hold" | "crossfade" } | undefined
  /** Stage-2 pinned poses (e.g., held dragged part) keeping `Visual.connect` edges attached throughout the blend. */
  readonly pinnedPoses?: ReadonlyMap<string, Scene.Pose> | undefined
}

// ── 4 & 5. N-Way Union Blender & PAT-04 Kernel Twin ──────────────────────────

/**
 * Unified N-way blend over the UNION of keyed marks:
 * - Every mark's opacity equals `Σ_{i : key ∈ S_i} w_i` (zero 0.5-crossover popping).
 * - Geometry interpolates directly (no FLIP border-radius/stroke distortion).
 * - Multi-contour outlines pad missing holes with zero-area centroid contours.
 */
export const blend: (
  states: ReadonlyArray<Scene.Scene | Visual.PreparedVisual>,
  weights: ReadonlyArray<number>,
  options?: MorphOptions
) => Scene.Scene

/** Zero-allocation `PAT-04` kernel twin writing blended marks into a preallocated `Scene.Scene` buffer. */
export const blendInto: (
  out: Scene.Scene,
  states: ReadonlyArray<Scene.Scene>,
  weights: ReadonlyArray<number>,
  options?: MorphOptions
) => Scene.Scene

/** Exact 2-state specialization: `between(a, b, t) === blend([a, b], [1 - t, t])`. */
export const between: (
  from: Scene.Scene | Visual.PreparedVisual,
  to: Scene.Scene | Visual.PreparedVisual,
  progress: number,
  options?: MorphOptions
) => Scene.Scene
```

### 3.4 `@effect-diagram/morph/Transition`

```ts
import type * as Scene from "@effect-diagram/scene/Scene"
import type * as Visual from "@effect-diagram/scene/Visual"
import type * as Duration from "effect/Duration"
import type * as Inspectable from "effect/Inspectable"
import type * as Pipeable from "effect/Pipeable"
import type * as Curve from "./Curve.ts"
import type * as Morph from "./Morph.ts"

// ── 1. Model & Identity ──────────────────────────────────────────────────────

export const TypeId = "~effect-diagram/morph/Transition" as const
export type TypeId = typeof TypeId

/** Declarative transition options shared identically by `Motion`, `Drag`, and `Board`. */
export interface TransitionOptions extends Morph.MorphOptions {
  /** Transition duration (validated finite `>= 0`, default `"400 millis"`). */
  readonly duration?: Duration.Input | undefined
  /** Explicit easing curve (ignored if `spring` is provided). */
  readonly curve?: Curve.Curve | Curve.CurveSpec | undefined
  /** Spring physics curve driving the transition (uses smoothstep-residual `Curve.spring`). */
  readonly spring?: Curve.SpringConfig | undefined
  /** Per-element stagger delay across entering/moving marks. */
  readonly stagger?: Duration.Input | undefined
}

/** Pure seekable 2-scene transition (`Pipeable`, `Inspectable`). */
export interface Transition extends Pipeable.Pipeable, Inspectable.Inspectable {
  readonly [TypeId]: TypeId
  readonly from: Scene.Scene | Visual.PreparedVisual
  readonly to: Scene.Scene | Visual.PreparedVisual
  readonly durationMs: number
  readonly duration: Duration.Duration
  /** Sample transition at `Duration.Input` (boundary validated). */
  readonly at: (time: Duration.Input) => Scene.Scene
  /** `PAT-04` zero-parse kernel twin taking milliseconds. */
  readonly sample: (ms: number) => Scene.Scene
}

export const isTransition: (u: unknown) => u is Transition

// ── 2 & 3. Constructors & Reduced-Motion Combinator ──────────────────────────

/** Create a pure timed `Transition` between two scenes or prepared visuals. */
export const between: (
  from: Scene.Scene | Visual.PreparedVisual,
  to: Scene.Scene | Visual.PreparedVisual,
  options?: TransitionOptions
) => Transition

/** Replace spatial movement with a gentle crossfade honoring `prefers-reduced-motion` (`dual`). */
export const reduced: {
  (options?: { readonly fade?: Duration.Input | undefined }): (self: Transition) => Transition
  (self: Transition, options?: { readonly fade?: Duration.Input | undefined }): Transition
}
```

---

## 4. Complete Public Surface — Layer 3a `@effect-diagram/motion` (Zero Ellipses)

### 4.1 `@effect-diagram/motion/Signal`

```ts
import type * as Curve from "@effect-diagram/morph/Curve"
import type * as Scene from "@effect-diagram/scene/Scene"
import type * as Duration from "effect/Duration"
import type * as Inspectable from "effect/Inspectable"
import type * as Pipeable from "effect/Pipeable"
import type * as Schema from "effect/Schema"

// ── 1. Model, Rational FPS & Errors ──────────────────────────────────────────

export const TypeId = "~effect-diagram/motion/Signal" as const
export type TypeId = typeof TypeId

/**
 * The frame rate is Layer 0's (as built): `Units.Fps` (`@effect-diagram/scene/Units`), an integer or an exact ratio
 * (`30`, `60`, or `[30000, 1001]` for exact 29.97 fps), beside `Units.frameCount` and `Units.frameTime`, so
 * `Frames` and `Video` take a rate without depending on motion. `Signal` exports no `Fps` of its own.
 */

/** Typed error for cyclic `Signal.computed` dependency graphs or invalid durations. */
export class SignalError extends /*#__PURE__*/ Schema.TaggedError<SignalError>()("SignalError", {
  reason: /*#__PURE__*/ Schema.Literals(["Cycle", "InvalidDuration", "InvalidFps"]),
  detail: /*#__PURE__*/ Schema.optionalKey(Schema.String)
}) {}

/** Pure time-indexed value stream (`out A`, `Pipeable`, `Inspectable`). */
export interface Signal<out A> extends Pipeable.Pipeable, Inspectable.Inspectable {
  readonly [TypeId]: TypeId
  readonly durationMs: number
  readonly duration: Duration.Duration
  /** Public adapter accepting validated `Duration.Input`. */
  readonly at: (time: Duration.Input) => A
  /** `PAT-04` zero-parse hot-path kernel twin taking plain ms. */
  readonly sample: (ms: number) => A
}

export const isSignal: (u: unknown) => u is Signal<unknown>

// ── 2. Constructors ──────────────────────────────────────────────────────────

export const constant: <A>(value: A, duration?: Duration.Input) => Signal<A>
export const number: (
  from: number,
  to: number,
  options: { readonly duration: Duration.Input; readonly curve?: Curve.Curve | Curve.CurveSpec | undefined }
) => Signal<number>
export const point: (
  from: Scene.Point,
  to: Scene.Point,
  options: { readonly duration: Duration.Input; readonly curve?: Curve.Curve | Curve.CurveSpec | undefined }
) => Signal<Scene.Point>
export const color: (
  from: string,
  to: string,
  options: {
    readonly duration: Duration.Input
    readonly curve?: Curve.Curve | Curve.CurveSpec | undefined
    readonly space?: "oklab" | "oklch" | undefined
  }
) => Signal<string>
export const colorRamp: (
  stops: ReadonlyArray<{ readonly at: number; readonly color: string }>,
  duration: Duration.Input
) => Signal<string>
export const pose: (
  from: Scene.Pose,
  to: Scene.Pose,
  options: { readonly duration: Duration.Input; readonly curve?: Curve.Curve | Curve.CurveSpec | undefined }
) => Signal<Scene.Pose>
export const keyframes: <A>(
  frames: ReadonlyArray<
    { readonly at: number; readonly value: A; readonly curve?: Curve.Curve | Curve.CurveSpec | undefined }
  >,
  options: { readonly duration: Duration.Input; readonly interpolate: (a: A, b: A, t: number) => A }
) => Signal<A>
export const wave: (
  options: {
    readonly period: Duration.Input
    readonly amplitude?: number | undefined
    readonly phase?: number | undefined
    readonly duration?: Duration.Input | undefined
  }
) => Signal<number>
export const along: (
  outline: Scene.Outline,
  options: {
    readonly duration: Duration.Input
    readonly from?: number | undefined
    readonly to?: number | undefined
    readonly curve?: Curve.Curve | Curve.CurveSpec | undefined
  }
) => Signal<{ readonly point: Scene.Point; readonly tangent: Scene.Point; readonly angle: number }>
/** Lazy derived signal with deterministic cycle detection (`SignalError("Cycle")`). */
export const computed: <A>(duration: Duration.Input, read: (ms: number) => A) => Signal<A>

// ── 3 & 5. Combinators & Integer-Frame Kernel (`dual`) ───────────────────────

export const map: {
  <A, B>(f: (a: A) => B): (self: Signal<A>) => Signal<B>
  <A, B>(self: Signal<A>, f: (a: A) => B): Signal<B>
}
export const zip: {
  <B>(that: Signal<B>): <A>(self: Signal<A>) => Signal<readonly [A, B]>
  <A, B>(self: Signal<A>, that: Signal<B>): Signal<readonly [A, B]>
}
export const zipWith: {
  <A, B, C>(that: Signal<B>, f: (a: A, b: B) => C): (self: Signal<A>) => Signal<C>
  <A, B, C>(self: Signal<A>, that: Signal<B>, f: (a: A, b: B) => C): Signal<C>
}
export const delay: {
  (by: Duration.Input): <A>(self: Signal<A>) => Signal<A>
  <A>(self: Signal<A>, by: Duration.Input): Signal<A>
}
export const stretch: {
  (factor: number): <A>(self: Signal<A>) => Signal<A>
  <A>(self: Signal<A>, factor: number): Signal<A>
}
export const reverse: <A>(self: Signal<A>) => Signal<A>
export const loop: {
  (count?: number | "infinite"): <A>(self: Signal<A>) => Signal<A>
  <A>(self: Signal<A>, count?: number | "infinite"): Signal<A>
}
export const slice: {
  (from: Duration.Input, to: Duration.Input): <A>(self: Signal<A>) => Signal<A>
  <A>(self: Signal<A>, from: Duration.Input, to: Duration.Input): Signal<A>
}
export const extrapolate: {
  (
    options: { readonly left?: Curve.Extrapolate | undefined; readonly right?: Curve.Extrapolate | undefined }
  ): <A>(self: Signal<A>) => Signal<A>
  <A>(
    self: Signal<A>,
    options: { readonly left?: Curve.Extrapolate | undefined; readonly right?: Curve.Extrapolate | undefined }
  ): Signal<A>
}

/** Integer frame sampling (`PAT-04` kernel, `dual`): zero float drift, exact half-open quantised boundaries. */
export const atFrame: {
  (frame: number, fps: Units.Fps): <A>(self: Signal<A>) => A
  <A>(self: Signal<A>, frame: number, fps: Units.Fps): A
}
```

### 4.2 `@effect-diagram/motion/Motion`, `FrameClock`, `Preferences` & `Player`

```ts
import type * as Part from "@effect-diagram/doc/Part"
import type * as Problem from "@effect-diagram/doc/Problem"
import type * as Curve from "@effect-diagram/morph/Curve"
import type * as Transition from "@effect-diagram/morph/Transition"
import type * as Camera from "@effect-diagram/scene/Camera"
import type * as Look from "@effect-diagram/scene/Look"
import type * as Scene from "@effect-diagram/scene/Scene"
import type * as Viewport from "@effect-diagram/scene/Viewport"
import type * as Visual from "@effect-diagram/scene/Visual"
import type * as Context from "effect/Context"
import type * as Duration from "effect/Duration"
import type * as Effect from "effect/Effect"
import type * as Inspectable from "effect/Inspectable"
import type * as Layer from "effect/Layer"
import type * as Pipeable from "effect/Pipeable"
import type * as Schema from "effect/Schema"
import type * as Scope from "effect/Scope"
import type * as Stream from "effect/Stream"
import type * as SubscriptionRef from "effect/SubscriptionRef"
import type * as Signal from "./Signal.ts"

// ── 1. Target, Position, Composite, Overwrite, Clip, Timeline & Manifest ─────

export const ClipTypeId = "~effect-diagram/motion/Clip" as const
export type ClipTypeId = typeof ClipTypeId
export const TimelineTypeId = "~effect-diagram/motion/Timeline" as const
export type TimelineTypeId = typeof TimelineTypeId
export const PlayerTypeId = "~effect-diagram/motion/Player" as const
export type PlayerTypeId = typeof PlayerTypeId

/** Universal target selector across `Visual`, `Diagram`, and raw `Scene` ids. */
export type Target =
  | Visual.Ref
  | Part.Ref
  | Part.Select
  | string
  | ReadonlyArray<Visual.Ref | Part.Ref | string>

export type EmphasisName = "pulse" | "shake" | "float" | "tilt" | "highlight"
export type Composite = "replace" | "add" | "accumulate"
export type Overwrite = "none" | "auto" | "all"

/**
 * A clip's place and its readable GSAP-style constructors (`S3` / `API-04`) are a module of their own, as built:
 * `Position` (`import * as Position from "effect-diagram/Position"`), so `Position.after()` reads as it did.
 */
export declare namespace Position {
  export type Position =
    | { readonly _tag: "After"; readonly offset?: number | undefined }
    | { readonly _tag: "With"; readonly offset?: number | undefined }
    | { readonly _tag: "AtEnd"; readonly offset?: number | undefined }
    | { readonly _tag: "AtLabel"; readonly label: string; readonly offset?: number | undefined }
    | { readonly _tag: "At"; readonly time: number }
    | { readonly _tag: "Percent"; readonly of: "previous" | "self"; readonly percent: number }
    | { readonly _tag: "Cue"; readonly word: string; readonly offset?: number | undefined }
  export const after: (offset?: Duration.Input) => Position
  export const withPrev: (offset?: Duration.Input) => Position
  export const atEnd: (offset?: Duration.Input) => Position
  export const atLabel: (label: string, offset?: Duration.Input) => Position
  export const at: (time: Duration.Input) => Position
  export const percent: (of: "previous" | "self", percent: number) => Position
  export const isPosition: (u: unknown) => u is Position
  export const PositionSchema: Schema.Codec<Position>
  export type Cue =
    | string
    | { readonly line?: string | undefined; readonly word: string; readonly nth?: number | undefined }
  export const CueSchema: Schema.Codec<Cue>
}

export interface Keyframe {
  readonly at?: number | undefined
  readonly pose?: Scene.Pose | undefined
  readonly opacity?: number | undefined
  readonly blur?: number | undefined
  readonly trim?: number | undefined
  readonly curve?: Curve.Curve | Curve.CurveSpec | undefined
}

export interface NarrationCue {
  readonly line?: string | undefined
  readonly word: string
  readonly at: Duration.Input
}

/**
 * Static pre-render resource manifest allowing single-pass `Frames.stream` and sharp max-zoom image decoding
 * (`Spec 06`). As built it is Layer 0's `Scene.Manifest` (`@effect-diagram/scene/Scene`, with `Scene.manifestOf`),
 * which `Frames` reads without depending on motion; motion exports no `ResourceManifest` of its own. Its shape:
 * `{ fonts: ReadonlyArray<Text.Font>; images: ReadonlyMap<href, { width; height }> (each picture's largest decode size);
 * grains: ReadonlyArray<readonly [size, seed]>; dynamic: boolean }`, `dynamic` false when every frame's fonts and
 * pictures are known without drawing it.
 */

export interface AuditOptions {
  readonly fps?: Units.Fps | undefined
  readonly minText?: number | undefined
  readonly safeArea?: Scene.Box | undefined
}

export interface Finding {
  readonly startMs: number
  readonly endMs: number
  readonly clipId?: string | undefined
  readonly problem: Problem.Problem
}

export interface BuildOptions {
  readonly order?: ReadonlyArray<string> | undefined
  readonly preset?: Look.Preset | undefined
  readonly step?: Duration.Input | undefined
}

export interface FramesOptions {
  readonly fps?: Units.Fps | undefined
  readonly paced?: boolean | undefined
}

/** Composable temporal clip (`Pipeable`, `Inspectable`). */
export interface Clip extends Pipeable.Pipeable, Inspectable.Inspectable {
  readonly [ClipTypeId]: ClipTypeId
  readonly id: string
  readonly durationMs: number
}

/** Compiled pure seekable timeline (`Pipeable`, `Inspectable`, implements `Frames.Seekable`). */
export interface Timeline extends Pipeable.Pipeable, Inspectable.Inspectable {
  readonly [TimelineTypeId]: TimelineTypeId
  readonly durationMs: number
  readonly duration: Duration.Duration
  readonly viewport?: Viewport.Viewport | undefined
  readonly labels: ReadonlyMap<string, number>
  /** Overlap / channel-conflict diagnostics emitted during compilation (`noSilentOverlap`). */
  readonly problems: ReadonlyArray<Problem.Problem>
  readonly manifest: () => Scene.Manifest
  readonly at: (time: Duration.Input) => Scene.Scene
  readonly sample: (ms: number) => Scene.Scene
  readonly atFrame: (frame: number, fps: Units.Fps) => Scene.Scene
}

export const isClip: (u: unknown) => u is Clip
export const isTimeline: (u: unknown) => u is Timeline
/** Serializable declarative animation spec Schema (for LLM authoring, storage, and round-trip tests). */
export const SpecSchema: Schema.Codec<unknown>

// ── 2. Atomic Clip & Timeline Constructors ───────────────────────────────────

export const empty: Timeline
export const show: (
  scene: Scene.Scene | Visual.PreparedVisual,
  options?: {
    readonly duration?: Duration.Input | undefined
    readonly transition?: Transition.TransitionOptions | undefined
    readonly preserveCamera?: boolean | undefined
  }
) => Clip
export const morph: (
  from: Scene.Scene | Visual.PreparedVisual,
  to: Scene.Scene | Visual.PreparedVisual,
  options?: Transition.TransitionOptions
) => Clip
export const hold: (duration: Duration.Input) => Clip
export const reveal: (
  target: Target,
  options: {
    readonly duration: Duration.Input
    readonly preset?: Look.Preset | undefined
    readonly curve?: Curve.Curve | Curve.CurveSpec | undefined
    readonly stagger?: Duration.Input | { readonly lagRatio: number } | undefined
  }
) => Clip
export const hide: (
  target: Target,
  options: {
    readonly duration: Duration.Input
    readonly preset?: Look.Preset | undefined
    readonly curve?: Curve.Curve | Curve.CurveSpec | undefined
    readonly stagger?: Duration.Input | { readonly lagRatio: number } | undefined
  }
) => Clip
export const animate: (
  target: Target,
  keyframes: ReadonlyArray<Keyframe>,
  options: {
    readonly duration: Duration.Input
    readonly curve?: Curve.Curve | Curve.CurveSpec | undefined
    readonly composite?: Composite | undefined
    readonly overwrite?: Overwrite | undefined
  }
) => Clip
export const emphasis: (
  target: Target,
  preset: EmphasisName,
  options: { readonly duration: Duration.Input; readonly amount?: number | undefined }
) => Clip
/** Manim-inspired travel flash along an edge/outline. */
export const passingFlash: (
  target: Target,
  options: {
    readonly duration: Duration.Input
    readonly width?: number | undefined
    readonly color?: string | undefined
  }
) => Clip
/** Manim-inspired animated highlight frame drawn around `target`. */
export const circumscribe: (
  target: Target,
  options: {
    readonly duration: Duration.Input
    readonly color?: string | undefined
    readonly padding?: number | undefined
    readonly shape?: "rect" | "ellipse" | undefined
  }
) => Clip
/** Dim everything outside `target` smoothly. */
export const spotlight: (
  target: Target,
  options: { readonly duration: Duration.Input; readonly dimOpacity?: number | undefined }
) => Clip
export const camera: (
  target: "reset" | {
    readonly focus?: Target | Scene.Box | "all" | undefined
    readonly follow?: Target | undefined
    readonly zoom?: number | undefined
    readonly rotate?: number | undefined
    readonly padding?: number | undefined
    readonly mode?: Camera.InterpolateOptions["mode"] | undefined
    readonly rho?: number | undefined
    readonly curve?: Curve.Curve | Curve.CurveSpec | undefined
    readonly duration: Duration.Input
  },
  resetOptions?: { readonly duration: Duration.Input; readonly curve?: Curve.Curve | Curve.CurveSpec | undefined }
) => Clip
export const along: (
  target: Target,
  path: ReadonlyArray<string> | Scene.Outline,
  options: {
    readonly duration: Duration.Input
    readonly from?: number | undefined
    readonly to?: number | undefined
    readonly curve?: Curve.Curve | Curve.CurveSpec | undefined
  }
) => Clip
export const overlay: (
  options: {
    readonly duration: Duration.Input
    readonly at: (t: number) => ReadonlyArray<Scene.Mark>
    readonly reduced?: ((t: number) => ReadonlyArray<Scene.Mark>) | undefined
  }
) => Clip
export const fromSignal: (signal: Signal.Signal<Scene.Scene>) => Clip
/** Reactive visual driven by `Signal<A>`: Stage 1 up front, once a run of frames that change only paint. */
export const visualSignal: <A>(
  signal: Signal.Signal<A>,
  render: (value: A) => Visual.Visual,
  options?: {
    readonly props?: "auto" | "paint-only" | "local-geometry" | "layout" | undefined
    readonly measure?: Text.Measure | undefined
  }
) => Effect.Effect<Clip, Solver.LayoutError>

export const all: (clips: ReadonlyArray<Clip>) => Clip
export const seq: (clips: ReadonlyArray<Clip>) => Clip
export const stagger: (
  clips: ReadonlyArray<Clip>,
  options: ({ readonly each: Duration.Input } | { readonly lagRatio: number }) & {
    readonly from?: "first" | "last" | "center" | "edges" | "random" | undefined
    readonly curve?: Curve.Curve | Curve.CurveSpec | undefined
    readonly seed?: number | undefined
  }
) => Clip

/** Cursor helper passed into `Motion.gen(function*(m) { ... })`. */
export interface GenCursor {
  readonly label: (name: string) => Clip
  readonly at: (label: string, offset: Duration.Input, clip: Clip) => Clip
  readonly withPrev: (clip: Clip, offset?: Duration.Input) => Clip
  readonly overlap: (offset: Duration.Input, clip: Clip) => Clip
  readonly onCue: (word: Position.Cue, clip: Clip, offset?: Duration.Input) => Clip
  readonly all: (clips: ReadonlyArray<Clip>) => Clip
  readonly seq: (clips: ReadonlyArray<Clip>) => Clip
  readonly stagger: typeof stagger
}

/** Ergonomic generator builder compiling straight to a pure `Timeline`. */
export const gen: (body: (m: GenCursor) => Generator<Clip, void, unknown>) => Timeline

/** Auto-build a reveal timeline for any `Scene` or `PreparedVisual` (`dual`). */
export const build: {
  (options?: BuildOptions): (self: Scene.Scene | Visual.PreparedVisual) => Timeline
  (self: Scene.Scene | Visual.PreparedVisual, options?: BuildOptions): Timeline
}

// ── 3. Timeline Combinators (`dual`) ─────────────────────────────────────────

export const add: {
  (
    clip: Clip,
    position?: Position,
    options?: { readonly composite?: Composite | undefined; readonly overwrite?: Overwrite | undefined }
  ): (self: Timeline) => Timeline
  (
    self: Timeline,
    clip: Clip,
    position?: Position,
    options?: { readonly composite?: Composite | undefined; readonly overwrite?: Overwrite | undefined }
  ): Timeline
}
export const label: {
  (name: string, at?: Position): (self: Timeline) => Timeline
  (self: Timeline, name: string, at?: Position): Timeline
}
export const inViewport: {
  (viewport: Viewport.Viewport): (self: Timeline) => Timeline
  (self: Timeline, viewport: Viewport.Viewport): Timeline
}
export const withNarration: {
  (cues: ReadonlyArray<NarrationCue>): (self: Timeline) => Timeline
  (self: Timeline, cues: ReadonlyArray<NarrationCue>): Timeline
}
export const reduced: {
  (options?: { readonly fade?: Duration.Input | undefined }): (self: Timeline) => Timeline
  (self: Timeline, options?: { readonly fade?: Duration.Input | undefined }): Timeline
}

// ── 4. Streams, Playback & Audits (`dual`) ───────────────────────────────────

export const audit: {
  (options?: AuditOptions): (self: Timeline) => ReadonlyArray<Finding>
  (self: Timeline, options?: AuditOptions): ReadonlyArray<Finding>
}
export const play: {
  <E, R>(times: Stream.Stream<number, E, R>): (self: Timeline) => Stream.Stream<Scene.Scene, E, R>
  <E, R>(self: Timeline, times: Stream.Stream<number, E, R>): Stream.Stream<Scene.Scene, E, R>
}
export const frames: {
  (options?: FramesOptions): (self: Timeline) => Stream.Stream<Scene.Scene>
  (self: Timeline, options?: FramesOptions): Stream.Stream<Scene.Scene>
}

// ── 6. Services, References, Presets & Scoped Player ─────────────────────────

export interface Registry {
  readonly presets: Readonly<Record<string, Look.PosePreset>>
}
export const builtinPresets: Readonly<Record<Look.PresetName, Look.PosePreset>>
export class Presets extends /*#__PURE__*/ Context.Reference<Registry>("~effect-diagram/motion/Presets", {
  defaultValue: () => ({ presets: builtinPresets })
}) {}
export const register: (presets: Readonly<Record<string, Look.PosePreset>>) => Layer.Layer<never>

export interface FrameClockService {
  readonly ticks: Stream.Stream<number>
}
export class FrameClock extends /*#__PURE__*/ Context.Reference<FrameClockService>(
  "~effect-diagram/motion/FrameClock",
  { defaultValue: () => ({ ticks: Stream.empty }) } // clock-paced 60 fps in runtime implementation
) {}
/** `FrameClock.layerFixed` and `FrameClock.paced` as built: the module's name says "clock". */
export const layerFixed: (fps: Units.Fps) => Layer.Layer<never>
export const paced: (fps: Units.Fps) => FrameClockService
// No `layerRafClock`: a clock on `requestAnimationFrame` is platform code, which motion holds none of; the page's
// host provides one (`Layers.browser`).

/** Reactive motion preferences (fed by `HtmlSubscription.MediaQueries.listen` in `effect/ui`; static in headless/tests). */
export class Preferences extends /*#__PURE__*/ Context.Service<Preferences, {
  readonly reducedMotion: SubscriptionRef.SubscriptionRef<boolean>
}>()("~effect-diagram/motion/Preferences") {}
/** `Preferences.layerStatic` as built. */
export const layerStatic: (reducedMotion: boolean) => Layer.Layer<Preferences>

export interface PlaybackState {
  readonly status: "idle" | "playing" | "paused" | "settled"
  readonly timeMs: number
  readonly durationMs: number
  readonly rate: number
}

export type PlayerEvent =
  | { readonly _tag: "Started"; readonly clipId: string; readonly timeMs: number }
  | { readonly _tag: "LabelReached"; readonly label: string; readonly timeMs: number }
  | { readonly _tag: "Interrupted"; readonly timeMs: number }
  | { readonly _tag: "Settled"; readonly timeMs: number }

/** Scoped, multi-subscriber live animation player with per-channel $C^1$ velocity `interrupt` (`Spec 03 §3.6`). */
export interface Player extends Pipeable.Pipeable, Inspectable.Inspectable {
  readonly [PlayerTypeId]: PlayerTypeId
  readonly state: SubscriptionRef.SubscriptionRef<PlaybackState>
  readonly frames: Stream.Stream<Scene.Scene>
  readonly events: Stream.Stream<PlayerEvent>
  readonly play: Effect.Effect<void>
  readonly pause: Effect.Effect<void>
  readonly seek: (time: Duration.Input) => Effect.Effect<void>
  readonly setRate: (rate: number) => Effect.Effect<void>
  readonly append: (clip: Clip | Timeline) => Effect.Effect<void>
  readonly interrupt: (
    clip: Clip | Timeline,
    options?: { readonly initialVelocity?: ReadonlyMap<string, ReadonlyArray<number>> | undefined }
  ) => Effect.Effect<void>
  readonly awaitSettled: Effect.Effect<void>
}

export const player: (
  initial?: Clip | Timeline,
  options?: { readonly viewport?: Viewport.Viewport | undefined; readonly autoplay?: boolean | undefined }
) => Effect.Effect<Player, never, Scope.Scope>
```

---

## 5. Progressive Disclosure & Compile-Time Bad-Usage Matrix (`*.type.test.ts`)

### Tier 1 (Auto-Reveal or 6-Line `Motion.gen`)

```ts
const tl = Motion.gen(function*(m) {
  yield* Motion.show(before, { duration: "600 millis" })
  yield* m.withPrev(Motion.passingFlash(edgeRef, { duration: "600 millis" }))
  yield* Motion.morph(before, after, { duration: "800 millis" })
}).pipe(Motion.inViewport(Viewport.landscape()))
```

### Tier 2 (Explicit `Timeline` + GSAP `Position` + WAAPI `composite` + Scoped `Player`)

```ts
const tl = Motion.empty.pipe(
  Motion.add(Motion.show(scene, { duration: "500 millis" })),
  Motion.label("beat"),
  Motion.add(
    Motion.animate(nodeRef, [{ pose: { scale: 1.1 } }], { duration: "300 millis" }),
    Motion.Position.atLabel("beat", "-100 millis"),
    { composite: "add", overwrite: "auto" }
  )
)
const p = yield * Motion.player(tl, { autoplay: true })
yield * p.awaitSettled
```

### Tier 3 (Zero-Alloc `Morph.blendInto`, Non-Snapping `Spring.step`, Exact 29.97 FPS `Signal.atFrame`)

```ts
const next = Spring.step(channel, 16.6667)
const frameScene = Signal.atFrame(sceneSignal, 42, [30000, 1001])
```

### Compile-Time Bad-Usage Matrix (`packages/effect-diagram/test/types/morph-motion.type.test.ts`)

| #      | Assertion (`@ts-expect-error` / `expectTypeOf`)                                     | Proves                                                                                               |
| ------ | ----------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| **M1** | `Morph.blend([a, b, c], [0.3, 0.3, 0.4], { space: "oklch" })`                       | 3-way OKLCH is disallowed at the type level (prevents OKLCH↔OKLab discontinuity).                    |
| **M2** | `Spring.channel({ key: "x", unit: "meters", ... })`                                 | Only calibrated physical `Spring.Unit` literals (`px`, `rad`, `opacity`, `scale`, `oklab`) accepted. |
| **M3** | `Motion.player(tl)` run without `Effect.scoped`                                     | `Player` requires `Scope.Scope` in `R` (zero leaked fibers).                                         |
| **M4** | `Motion.stagger(clips, { each: "100 millis", lagRatio: 0.2 })`                      | Union enforces mutually exclusive `each` vs `lagRatio` timing modes.                                 |
| **M5** | `Signal.map(sig, (n) => n.toFixed())` vs `sig.pipe(Signal.map((n) => n.toFixed()))` | `expectTypeOf` proves identical `Signal<string>` inference on `dual` calls.                          |
| **M6** | `Motion.lerp(0, 1, 0.5)` / `Motion.mixMarks(...)` / `Motion.live(...)`              | Deleted/moved v1 exports do not exist on `@effect-diagram/motion/Motion`.                            |

---

## 6. Four-Lens Adversarial Review Checklist

- [x] **Effect Maintainer:** Clean Layer 2 extraction (`@effect-diagram/morph`) eliminates sideways `drag → motion`
      imports (`PAT-19`); `Signal<out A>`, `Curve`, `Transition`, `Clip`, `Timeline`, `Player` all carry `TypeId`, `Pipeable`,
      and `Inspectable`; `Player` uses `Scope.Scope` + `SubscriptionRef` + `PubSub`; `Preferences` uses `Context.Service`
      with `SubscriptionRef<boolean>` instead of mutating a `Context.Reference`.
- [x] **First-Time Author:** `Motion.gen` reads like prose; `Position.*` builders remove raw `_tag` objects; `Duration.Input`
      strings (`"600 millis"`) work everywhere; `Motion.show`/`morph` accept `PreparedVisual` directly.
- [x] **Extender / Provider Author:** `Morph` and `Spring` work standalone with zero `Timeline`/`Player` dependency;
      `FrameClock` and `Preferences` swap via single-line `Layer`s; `Signal.sample`/`atFrame` and `Morph.blendInto` provide
      zero-alloc `PAT-04` kernel twins.
- [x] **AI Agent / LLM Author:** `Motion.SpecSchema` is self-describing JSON; `Timeline.problems` surfaces silent channel
      overlaps deterministically (`noSilentOverlap`); `Motion.audit` returns timed `Finding`s (`startMs`, `endMs`, `clipId`,
      `Problem`) ready for automated repair.

## 7. Recorded export differences (M6)

Names the packages export that §3's and §4's blocks do not list, found by `bench/audit/curation-diff.ts` (FINISH.md goal 1) and
recorded here as built, so that the script fails only on a difference nobody has written down. A row "named in the
sheets" holds names a sheet already names outside the blocks (as `Module.name`, or in §2's audit of v1's exports); a
row "in no sheet" holds names built in M0–M5 that no sheet mentions: each is documented in its module's source, and
none has been reviewed against this sheet's design. A name a block lists and nothing exports is not recorded here: it
stays a failure until it is built or the user strikes it.

| Module          | Names                                                                                                                            | Why                                         |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| `morph/Curve`   | `ExtrapolateOptions`                                                                                                             | In no sheet: as built (M0–M5), not reviewed |
| `morph/Morph`   | `Match`                                                                                                                          | Named in the sheets outside the blocks      |
| `morph/Morph`   | `BlendOptions`, `State`, `blendTransforms`, `poses`                                                                              | In no sheet: as built (M0–M5), not reviewed |
| `motion/Motion` | `Curve`, `PosePreset`, `Preset`, `PresetName`, `Stagger`, `Start`, `Step`, `TimelineOptions`, `parallel`, `sequence`, `timeline` | Named in the sheets outside the blocks      |
| `motion/Motion` | `KeyframeSpec`, `Spec`, `StaggerOptions`, `fromSpec`, `windows`                                                                  | In no sheet: as built (M0–M5), not reviewed |
| `motion/Motion` | `StepSpec`                                                                                                                       | One language for timelines                  |
| `motion/Player` | `TypeId`, `make`                                                                                                                 | Named in the sheets outside the blocks      |
| `motion/Player` | `isPlayer`                                                                                                                       | In no sheet: as built (M0–M5), not reviewed |
| `motion/Signal` | `Extrapolate`                                                                                                                    | Named in the sheets outside the blocks      |
| `motion/Signal` | `CurveInput`                                                                                                                     | In no sheet: as built (M0–M5), not reviewed |
