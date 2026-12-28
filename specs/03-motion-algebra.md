# Spec 03: Layer 2 `@effect-diagram/morph` (`Morph`, `Spring`, `Curve`) & Layer 3a Temporal `Motion` (`Signal<A>`, `Position`, `Clip`, `Motion.gen`, `Player`, `Preferences`)

- **Phase:** 2
- **Governs:** `@effect-diagram/morph` (`Morph`, `Spring`, `Curve`, `TransitionOptions`), `@effect-diagram/motion` (`Signal`, `Target`, `Motion`, `FrameClock`, `Preferences`, `Player`), `@effect-diagram/testing` (`MorphLaws`, `MotionLaws`, `TestMotion`)
- **Module Curation Sheet:** [curation/02-morph-and-motion.md](curation/02-morph-and-motion.md) (40-export audit & zero-ellipsis signatures)
- **Status:** Ready (updated with all audit findings + Golden Program seam refinement `S3`)

## 1. Motivation & Baseline Defects

The current `@effect-diagram/motion` package mixes low-level interpolation with a non-composable `Step[]` array and contains concrete geometric, physical, and architectural bugs:

1. **Affine matrix averaging collapses rotations (`tween.ts:62-66`):** Component-wise matrix averaging shrinks marks by $\cos(\Delta/2)$ and collapses a $180^\circ$ rotation to the zero matrix.
2. **Contour bow-ties & corner rounding (`tween.ts:26, 135-147`):** Resampling everything to `SEGMENTS = 24` destroys rounded corners and glyphs, and `bestTurn` searches cyclic shifts without normalizing winding or testing reversals.
3. **Popping marks in `Drag.between` (`view.ts:22-34`) & color ghosting (`tween.ts:189-192`):** `between` draws only the heaviest state's marks so entering/leaving marks pop at the 0.5 crossover, while `mixMarks` skips paint entirely and `tween.ts` emits duplicate `~from` ghost marks.
4. **Unit-blind spring settle snap & `sprung` velocity kink (`spring.ts:22-23`, `curve.ts:48-56`):** One `rest = 0.01` breaks the spring semigroup law and snaps differently per unit (px vs rad vs opacity); linear residual subtraction corrupts initial spring velocity by up to 25%.
5. **Float time drift & ambiguous overlap/offset semantics:** Raw float frame accumulation drifts at 29.97 fps; negative offsets break naive `then` associativity; concurrent clips writing the same channel have undefined conflict semantics; synthetic group IDs collide (`timeline.ts:233`); camera bleeds across `Show` steps (`timeline.ts:302-341`).
6. **Sideways `drag → motion` coupling:** Placing `Morph`/`Spring`/`TransitionOptions` inside `@effect-diagram/motion` forces `drag` to import `motion` sideways instead of both building cleanly on Layer 2.
7. **Unscoped `Motion.live` & 2D-only velocity carryover:** Leaks unbounded `Queue`s, corrupts multi-subscribers, lacks `pause`/`seek`/`setRate`, and drops velocity on opacity/rotation/scale/color channels.

## 2. Two-Layer Architecture: Layer 2 `@effect-diagram/morph` + Layer 3a `@effect-diagram/motion`

Per `PAT-19`, **Layer 2 (`@effect-diagram/morph`)** is a dedicated standalone package that BOTH **Layer 3a (`@effect-diagram/motion`)** and **Layer 3b (`@effect-diagram/drag`)** import — zero sideways dependency between `Motion` and `Drag`! `Camera` lives in Layer 0 (`@effect-diagram/scene/Camera`).

```text
Layer 2: @effect-diagram/morph (shared publicly by BOTH Motion and Drag)
  ├─ Curve       (easing, Bezier, smoothstep-residual sprung curves, steps, Remotion Extrapolate)
  ├─ Spring      (closed-form non-snapping per-channel step + separate unit-aware isSettled + C¹ retarget)
  ├─ Morph       (N-way union-mark blend + polar R(θ)·S transforms + premultiplied OKLab + corner-preserving winding-normalized outline morph + contrast guard + blendInto kernel twin)
  └─ Transition  (TransitionOptions & pure Transition over Morph + Curve/Spring)

Layer 3a: @effect-diagram/motion (Temporal State-Space Algebra)
  ├─ Signal<A>   (Signal.sample(ms) kernel twin + integer Tick / rational Fps atFrame + Extrapolate + lazy cycle detection)
  ├─ Target      (Visual.Ref, Part.Ref, string, Part.Select set algebra)
  ├─ Clip        (GSAP Position grammar + WAAPI composite + overwrite + Manim lagRatio/passingFlash/circumscribe/spotlight + Motion.gen + prop-classified visualSignal + Motion.SpecSchema)
  ├─ Timeline    (compiled pure seekable function + static ResourceManifest + audit)
  └─ Runtime     (FrameClock Context.Reference + Motion.Preferences Service [SubscriptionRef<boolean>] + scoped Player with per-channel velocity interrupt)
```

## 3. Normative Public API

### 3.1 `Curve` (`@effect-diagram/morph/Curve`, P0-08 & P1-04)

```ts
export const TypeId = "~effect-diagram/morph/Curve" as const
export type TypeId = typeof TypeId

export type Extrapolate = "extend" | "clamp" | "identity" | "wrap" // Remotion

export type SpringConfig =
  | { readonly frequency: number; readonly damping: number; readonly velocity?: number | undefined }
  | {
    readonly stiffness: number
    readonly damping: number
    readonly mass?: number | undefined
    readonly velocity?: number | undefined
  }

export type CurveSpec =
  | Look.CurveName
  | { readonly _tag: "Bezier"; readonly points: readonly [number, number, number, number] }
  | {
    readonly _tag: "Spring"
    readonly frequency: number
    readonly damping: number
    readonly velocity?: number | undefined
  }
  | {
    readonly _tag: "SpringPhysics"
    readonly stiffness: number
    readonly damping: number
    readonly mass?: number | undefined
    readonly velocity?: number | undefined
  }
  | { readonly _tag: "Steps"; readonly count: number; readonly jump?: "start" | "end" | "none" | "both" | undefined }

export const SpecSchema: Schema.Codec<CurveSpec>

export interface Curve extends Pipeable.Pipeable, Inspectable.Inspectable {
  readonly [TypeId]: TypeId
  readonly sample: (
    x: number,
    durationMs?: number,
    extrapolate?: { readonly left?: Extrapolate; readonly right?: Extrapolate }
  ) => number
}
```

- **Smoothstep residual in `sprung` curves (P0-08):** Use $y(x) = 1 + s(x\cdot T) - \text{rest}\cdot h(x)$ with $h(x) = 3x^2 - 2x^3$ ($h(0)=0, h(1)=1, h'(0)=h'(1)=0$). Then $y'(0) = T\cdot v_0$ **exact** and $y(1) = 1$ with true spring end velocity $T\cdot v(T)$ (zero start kink!).
- **Spring physics equivalence:** `{ stiffness: k, damping: c, mass: m = 1 }` converts exactly via $\omega_0 = \sqrt{k/m}$, $f = \omega_0/(2\pi)$, $\zeta = c/(2\sqrt{km})$.

### 3.2 Per-Channel Non-Snapping `Spring` (`@effect-diagram/morph/Spring`, P0-08 & P1-06)

```ts
export type Unit = "px" | "rad" | "opacity" | "scale" | "oklab"

export interface Rest {
  readonly value: number
  readonly velocity: number
}

/** Per-unit rest thresholds (never one unit-blind 0.01!). */
export const rest: Readonly<Record<Unit, Rest>> // px: 0.05/5, rad: 1e-3/1e-2, opacity: 1/512 / 1e-2, scale: 1e-4/1e-3, oklab: 1e-3/1e-2

export interface Channel {
  readonly key: string
  readonly unit: Unit
  readonly value: ReadonlyArray<number>
  readonly velocity: ReadonlyArray<number>
  readonly target: ReadonlyArray<number>
}

/** Closed-form analytical step: NEVER snaps (exact semigroup within 1e-9). */
export const step: { (dtMs: number): (self: Channel) => Channel; (self: Channel, dtMs: number): Channel }
/** Separate settling predicate using unit-appropriate `Rest` thresholds; Player commits target as one logged event once settled. */
export const isSettled: { (threshold?: Rest): (self: Channel) => boolean; (self: Channel, threshold?: Rest): boolean }
/** Retarget keeping exact (value, velocity): C¹ continuous by construction across all channels. */
export const retarget: {
  (target: ReadonlyArray<number>): (self: Channel) => Channel
  (self: Channel, target: ReadonlyArray<number>): Channel
}
```

### 3.3 Shared N-Way `Morph` Core (`@effect-diagram/morph/Morph`, P0-07 & P2-02)

```ts
export interface MorphOptions {
  /** Paint: premultiplied OKLab (default for every N). OKLCH hue interpolation allowed ONLY on explicit 2-way requests. */
  readonly space?: "oklab" | "oklch-shorter" | "oklch-longer" | undefined
  /** Mark correspondence: id (default), Manim shape hash, or custom key function. */
  readonly match?: "id" | "shape" | ((mark: Scene.Mark) => string) | undefined
  /** `polar` (default): R(θ)·S decomposition with anchor-unwrapped angles (prevents 180° collapse & shrinkage!). */
  readonly transform?: "polar" | "matrix" | undefined
  readonly rotation?: "shortest" | "literal" | undefined // default "shortest" (350° -> 10° turns +20°)
  /** Index of input anchoring angle unwrapping (default 0, or drag's start state). */
  readonly anchor?: number | undefined
  /** Arc-length resampling floor in px (default 2 px); corners of both shapes are inserted & preserved; winding normalized + 2n reversal search! */
  readonly resample?: number | undefined
  /** Mid-morph legibility guard: keeps text/fill WCAG contrast >= `min` across 64 samples. */
  readonly contrast?: { readonly min: number; readonly policy: "hold" | "crossfade" } | undefined
  /** Live Stage-2 pinned poses (for held dragged parts so Visual.connect edges stay attached!). */
  readonly pinnedPoses?: ReadonlyMap<string, Scene.Pose> | undefined
}

/**
 * Unified N-way blend over the UNION of keyed marks:
 * - Every mark's opacity equals Σ_{i : key ∈ S_i} w_i (zero popping at 0.5 crossovers!).
 * - Geometry is interpolated directly (never FLIP scale transforms that distort border-radius/strokes).
 * - Multi-contour outlines align contours cleanly, padding missing holes with zero-area centroid contours.
 */
export const blend: (
  states: ReadonlyArray<Scene.Scene | Visual.PreparedVisual>,
  weights: ReadonlyArray<number>,
  options?: MorphOptions
) => Scene.Scene

/** Zero-allocation PAT-04 kernel twin writing into a preallocated output buffer. */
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

### 3.4 `Signal<A>` with Number-ms & Integer-Frame Kernels (`@effect-diagram/motion/Signal`, P1-04)

```ts
export const TypeId = "~effect-diagram/motion/Signal" as const
export type TypeId = typeof TypeId

export type Fps = number | readonly [num: number, den: number] // supports exact 29.97 as [30000, 1001]

export interface Signal<out A> extends Pipeable.Pipeable, Inspectable.Inspectable {
  readonly [TypeId]: TypeId
  readonly durationMs: number
  readonly duration: Duration.Duration
  /** Public adapter accepting `Duration.Input` (validated at boundary). */
  readonly at: (time: Duration.Input) => A
  /** PAT-04 zero-parse hot-path kernel twin! */
  readonly sample: (ms: number) => A
}

/** Integer frame sampling: zero float drift, exact half-open quantised boundaries. */
export const atFrame: {
  (frame: number, fps: Fps): <A>(self: Signal<A>) => A
  <A>(self: Signal<A>, frame: number, fps: Fps): A
}

// Constructors (constant, number, point, color [OKLab], colorRamp, pose, keyframes, wave, along, computed [lazy + SignalError.Cycle])
// Combinators (map, zip, zipWith, delay, stretch, reverse, loop, slice, extrapolate)
```

### 3.5 `Target`, `Position`, `Composite`, `Clip`, `Motion.gen` & `Timeline` (`@effect-diagram/motion`)

#### GSAP Position Grammar & WAAPI Composite / Overwrite (P0-08 & P2-01)

```ts
export type Position =
  | { readonly _tag: "After"; readonly offset?: number | undefined } // GSAP ">": associative!
  | { readonly _tag: "With"; readonly offset?: number | undefined } // GSAP "<"
  | { readonly _tag: "AtEnd"; readonly offset?: number | undefined } // GSAP "+=" relative to timeline end
  | { readonly _tag: "AtLabel"; readonly label: string; readonly offset?: number | undefined }
  | { readonly _tag: "At"; readonly time: number } // from the start of the timeline, or of the group the step is in
  | { readonly _tag: "Percent"; readonly of: "previous" | "self"; readonly percent: number } // GSAP "<25%"
  | { readonly _tag: "Cue"; readonly word: string; readonly offset?: number | undefined } // a word of the narration

/** Readable `Position` constructors (`API-04` — callers never hand-write raw `_tag` objects at Tier 1–2). */
export namespace Position {
  export const after: (offset?: Duration.Input) => Position
  export const withPrev: (offset?: Duration.Input) => Position
  export const atEnd: (offset?: Duration.Input) => Position
  export const atLabel: (label: string, offset?: Duration.Input) => Position
  export const at: (time: Duration.Input) => Position
  export const percent: (of: "previous" | "self", percent: number) => Position
}

export type Composite = "replace" | "add" | "accumulate" // WAAPI
export type Overwrite = "none" | "auto" | "all" // GSAP

export const add: {
  (
    clip: Clip,
    position?: Position,
    options?: { readonly composite?: Composite; readonly overwrite?: Overwrite }
  ): (self: Timeline) => Timeline
  (
    self: Timeline,
    clip: Clip,
    position?: Position,
    options?: { readonly composite?: Composite; readonly overwrite?: Overwrite }
  ): Timeline
}

/** Manim LaggedStart support (`lagRatio` in [0, 1]) alongside fixed `each: Duration.Input`. */
export const stagger: (
  clips: ReadonlyArray<Clip>,
  options: ({ readonly each: Duration.Input } | { readonly lagRatio: number }) & {
    readonly from?: "first" | "last" | "center" | "edges" | "random" | undefined
    readonly curve?: Curve.Curve | Curve.CurveSpec | undefined
    readonly seed?: number | undefined
  }
) => Clip
```

- **Two overlapping `replace` clips on one channel** emit a `Problem` (`noSilentOverlap` law) unless one declares `overwrite: "auto" | "all"`.
- **Prop classification on `visualSignal` (P1-04 / §2.3.3):** Classify bound props as `"paint-only"` (color, opacity, unreferenced leaf transform), `"local-geometry"`, or `"layout"`. Paint-only reactive visuals run Stage 1 **exactly once per timeline** (`paintOnlySignalsPrepareOnce` law) and keep `manifest.dynamic === false`! Since 3.0 `visualSignal` is an `Effect` that runs every Stage 1 before the clip plays (at 60 frames a second, once a run of frames that change only paint), so playing stays pure Stage 2.
- **Atomic clips & `Motion.gen`:** `show` (fresh camera scope unless `preserveCamera: true`), `morph`, `hold`, `reveal`, `hide`, `animate`, `emphasis`, `passingFlash`, `circumscribe`, `spotlight`, `camera` (using Layer 0 `Scene.Camera` van Wijk–Nuij / log-zoom + `follow` + `"reset"`), `along`, `overlay`, `fromSignal`, `visualSignal`, `label`, `atLabel`, `onCue`, `inViewport`, `Motion.gen` (`m.label`, `m.at`, `m.withPrev`, `m.overlap`, `m.all`, `m.seq`, `m.stagger`), monotonic unique `clipId`s, `Motion.SpecSchema`, `ResourceManifest` (including max camera zoom per visible image tick for sharp decoding in Spec 06!).

### 3.6 `FrameClock`, `Motion.Preferences` Service & Scoped `Player` (P1-06 & P1-10)

Because a `Context.Reference` cannot be mutated/auto-synced at runtime across fibers, reduced motion is modeled cleanly as reactive state inside **`Motion.Preferences` (`Context.Service`)**, fed by `HtmlSubscription.MediaQueries.listen` in `effect/ui` (and `Preferences.layerStatic` in tests/headless):

```ts
export class FrameClock extends /*#__PURE__*/ Context.Reference<FrameClockService>(
  "~effect-diagram/motion/FrameClock",
  { defaultValue: () => clockFrameClock(60) }
) {}

/** Reactive user preferences (fed by `HtmlSubscription.MediaQueries.listen` in browsers; static in headless/tests). */
export class Preferences extends /*#__PURE__*/ Context.Service<Preferences, {
  readonly reducedMotion: SubscriptionRef.SubscriptionRef<boolean>
}>()("~effect-diagram/motion/Preferences") {}

export interface Player extends Pipeable.Pipeable, Inspectable.Inspectable {
  readonly [PlayerTypeId]: PlayerTypeId
  readonly state: SubscriptionRef.SubscriptionRef<PlaybackState>
  readonly frames: Stream.Stream<Scene.Scene> // multi-subscriber safe
  readonly events: Stream.Stream<PlayerEvent> // PubSub-backed: zero leak when unobserved
  readonly play: Effect.Effect<void>
  readonly pause: Effect.Effect<void>
  readonly seek: (time: Duration.Input) => Effect.Effect<void>
  readonly setRate: (rate: number) => Effect.Effect<void>
  readonly append: (clip: Clip | Timeline) => Effect.Effect<void>
  /** Cuts playback cleanly carrying per-channel velocity vectors (`OKLab` 3-vec, pose `(tx,ty,θ,sx,sy)`, scalar opacity)! */
  readonly interrupt: (
    clip: Clip | Timeline,
    options?: { readonly initialVelocity?: ReadonlyMap<string, ReadonlyArray<number>> | undefined }
  ) => Effect.Effect<void>
  readonly awaitSettled: Effect.Effect<void>
}
```

## 4. Executable Laws (`MorphLaws` & `MotionLaws`)

1. **`noCollapseLaw`, `unionContinuityLaw`, `noBowTieLaw` & `contrastNeverBelowLaw`:** Blending a mark with its own rotation by any angle (including $180^\circ$) preserves area within `1e-9`; every mark's opacity is continuous in weights across the union; 2-way morph of star-shaped simple polygons never self-intersects across 64 samples; contrast guard keeps WCAG contrast $\ge \text{min}$ across 64 samples.
2. **`stepSemigroupLaw`, `retargetC1Law` & `curveStartVelocityLaw`:** Non-snapping `Spring.step(Spring.step(s, a), b)` equals `Spring.step(s, a + b)` within `1e-9`; `retarget` preserves exact `(value, velocity)` across all channels; `sprung` curve satisfies $|y'(0) - T\cdot v_0| < 10^{-9}$ and `y(1) === 1`.
3. **`afterPreviousAssociativeLaw`, `noSilentOverlapLaw` & `frameExactBoundariesLaw`:** `AfterPrevious` sequencing is associative (including negative offsets); two overlapping `replace` clips without `overwrite` report a `Problem`; integer `atFrame` quantises half-open boundaries identically across platforms.
4. **`signalFunctorAndExtrapolationLaw` & `paintOnlySignalsPrepareOnceLaw`:** `Signal` obeys functor/reverse laws and all 4 Remotion extrapolation modes; paint-only `visualSignal` runs Stage 1 exactly once per timeline.
5. **`cameraScopeAndFollowLaw` & `concurrentTargetClipLaw`:** Zero camera bleed across `show` steps unless `preserveCamera: true`; `camera({ follow })` tracks moving bounds; identical-start clips compose cleanly via unique `clipId`.
6. **`specSchemaRoundTripLaw`:** `Motion.SpecSchema` round-trips generated specs via `TestSchema`.
7. **`playerLifecycleAndZeroLeakLaw`:** Under `TestClock` + `FiberDiagnostics`, `play`/`pause`/`seek`/`setRate`/`interrupt` (with per-channel C¹ velocity) and dynamic `Preferences.reducedMotion` toggles work cleanly across concurrent subscribers with zero leaked fibers on `Scope` close.

## 5. Acceptance Criteria

- [x] `@effect-diagram/morph` (Layer 2) extracted with `Curve` (smoothstep residual + `Extrapolate`), non-snapping per-channel `Spring` + `isSettled`, and `Morph` (`blend`/`blendInto`/`between` with union marks, polar transforms, premultiplied OKLab, winding-normalized corner-preserving `bestTurn`, contrast guard).
  - **Proved (M6).** Tests are under `packages/morph/test/` and, where they need more than morph,
    `packages/effect-diagram/test/`; the laws are `MorphLaws`
    (`packages/testing/src/testing/morphLaws.ts`), run by [`laws/morph.test.ts`](../packages/effect-diagram/test/laws/morph.test.ts).
  - **Layer 2, and nothing sideways (§1.6, §2):** [`architecture/layers.test.ts`](../packages/effect-diagram/test/architecture/layers.test.ts)
    holds `morph` to doc, text and scene, `motion` to those and `morph`, and `drag` to scene and `morph` alone. Since M6
    drag's clock helpers fail with drag's own `Drag.Unreachable` ([`DragClock.test.ts`](../packages/effect-diagram/test/DragClock.test.ts)),
    and `@effect-diagram/drag` no longer lists motion. [`motion.type.test.ts`](../packages/motion/test/motion.type.test.ts)
    holds that motion keeps none of v1's blending helpers.
  - **`Curve` (§3.1):** `curveStartVelocityLaw` (the smoothstep residual: `y'(0) = T·v0`, `y(1) === 1`);
    [`MotionSteps.test.ts`](../packages/motion/test/MotionSteps.test.ts) (names, Beziers, steps, springs, and
    `SpecSchema`); [`Curve.test.ts`](../packages/morph/test/Curve.test.ts) (the four `Extrapolate` modes either side, and a spring as
    physics read as the same spring in Hz).
  - **`Spring` (§3.2):** `stepSemigroupLaw`, `retargetC1Law`; [`Spring.test.ts`](../packages/morph/test/Spring.test.ts)
    (closed form, the five rests, `isSettled` by its unit's rest with no snap, `retarget`).
  - **`Morph` (§3.3):** `unionContinuityLaw` (union marks), `noCollapseLaw` (polar transforms), `noBowTieLaw`
    (windings and corners), `contrastNeverBelowLaw` (the guard); [`Morph.test.ts`](../packages/morph/test/Morph.test.ts) (groups, tokens,
    `match`, `blendInto`'s buffer, `between` as `blend` of two, `rotation`, `transform`, `anchor`, `pinnedPoses`, the
    `resample` floor, OKLCH two-way); [`TextAndContrast.test.ts`](../packages/morph/test/TextAndContrast.test.ts) (texts, and the guard
    reads tokens); [`Transition.test.ts`](../packages/morph/test/Transition.test.ts) (a transition's token colours blended in one mark).
    Premultiplied OKLab is `Color.mixMany`, held by spec 02's `mixOklabAgrees` and `mixContinuous`.
  - **Deferred to v2.1:** what "Landed" below records as differing (`match: "shape"`, a zero-alloc `blendInto`, N-way
    OKLCH, `pinnedPoses` blended toward).
- [x] `@effect-diagram/motion` (Layer 3a) implemented with `Signal.sample`/integer `Tick`/`atFrame`, GSAP `Position` grammar, WAAPI `composite`/`overwrite`, Manim `lagRatio`/`passingFlash`/`circumscribe`/`spotlight`, prop-classified `visualSignal`, `Motion.gen`, `Motion.Preferences`, and scoped `Player` with per-channel velocity `interrupt`.
  - **Proved (M6).** The laws are `MotionLaws` (`packages/testing/src/testing/motionLaws.ts`), run by
    [`laws/motion.test.ts`](../packages/effect-diagram/test/laws/motion.test.ts).
  - **`Signal` (§3.4):** `frameExactBoundaries` (`atFrame`, whole frames at an exact rate), `extrapolationModes` (the
    functor and reverse laws, the four modes, combinators carried on); [`Signal.test.ts`](../packages/motion/test/Signal.test.ts)
    (curved signals carried on, loops; `at`, `sample`, `atFrame`; `constant`, `colorRamp`, `wave`, `zip`, `zipWith`,
    `delay`, `stretch`, `slice`, `computed` and its `SignalError("Cycle")`);
    [`MotionCurves.test.ts`](../packages/motion/test/MotionCurves.test.ts) (a `Curve` itself wherever a signal takes a curve).
  - **`Position`, `composite`, `overwrite` (§3.5):** `afterPreviousAssociative`, `noSilentOverlap`,
    `concurrentTargetClip` (unique clip ids); [`Position.test.ts`](../packages/motion/test/Position.test.ts) (each of
    `after`, `withPrev`, `atEnd`, `atLabel`, `at` and `percent`, a label nothing has, and a clip on a narrated word).
  - **Clips and `Motion.gen` (§3.5):** `cameraScopeAndFollow` (a fresh camera per `show`, `preserveCamera`, `follow`),
    `paintOnlySignalsPrepareOnce` (prop-classified `visualSignal`), `specSchemaRoundTrip` (`Motion.SpecSchema`);
    [`Motion.test.ts`](../packages/motion/test/Motion.test.ts), [`MotionSteps.test.ts`](../packages/motion/test/MotionSteps.test.ts),
    [`MotionFaults.test.ts`](../packages/effect-diagram/test/MotionFaults.test.ts) and, for whole diagrams,
    [`MotionOfDiagrams.test.ts`](../packages/effect-diagram/test/MotionOfDiagrams.test.ts) (show, morph, reveal, hide,
    animate, emphasis, stagger, camera, along, overlay, `visualSignal`, audit); [`motion.type.test.ts`](../packages/motion/test/motion.type.test.ts)
    (`lagRatio` or `each`, never both); [`MotionClips.test.ts`](../packages/motion/test/MotionClips.test.ts) (`passingFlash`,
    `circumscribe`, `spotlight`, the `emphasis` and `fromSignal` clips, the manifest's picture at the most px a camera
    shows it); [`MotionAlong.test.ts`](../packages/motion/test/MotionAlong.test.ts) (`along`); `MotionCurves.test.ts` (a
    `Curve` itself in every clip that takes one); [`MotionGen.test.ts`](../packages/motion/test/MotionGen.test.ts)
    (`Motion.gen` taking `yield*` with `m.label`, `m.at`, `m.withPrev`, `m.onCue`, `m.all`, `m.seq`);
    `afterPreviousAssociative` reads `m.overlap`. G2 ([`golden/g2.test.ts`](../packages/effect-diagram/test/golden/g2.test.ts))
    runs the whole of it.
  - **`FrameClock`, `Preferences`, `Player` (§3.6):** `playerLifecycleAndZeroLeak` (two subscribers, `play`, `pause`,
    `seek`, `setRate`, `append`, reduced motion turned on and off, an interrupt with reduced motion off whose carried
    velocity is asserted, `awaitSettled` ended by its scope's close, no fiber left); `Motion.test.ts` (events, an
    interrupt from the scene on screen); `MotionFaults.test.ts` and [`PlayerInterrupt.test.ts`](../packages/motion/test/PlayerInterrupt.test.ts)
    (position and opacity carried through holder groups, at a rate; turn, scale and colour carried);
    [`stage/browser.test.ts`](../packages/effect-diagram/test/stage/browser.test.ts) (`Preferences` fed by a media
    query, a `FrameClock` on animation frames).
  - **Deferred to v2.1:** what "Landed" below records as differing (`composite: "accumulate"` as `"add"`,
    `props: "local-geometry"` as `"layout"`, a `Part.Select`'s `where` and `type` in clips, `along` with no `curve`),
    and the two contrast calls under "Open".
- [x] All 7 `MorphLaws` & `MotionLaws` suites pass under `@effect/vitest` + `TestClock` + `FiberDiagnostics`.

### Open (found 2026-12-14, closed or deferred in M6)

Items 1 and 2 were ticked when the lanes landed, then unticked by a survey of the code on 2026-12-14 that found the
gaps below, none of them recorded under "Landed". Item 3 held as worded. Two of its laws couldn't fail for what they
name till M5 (`v2/m5-morph-motion`): `retargetC1Law` now reads the path's derivatives either side of a retarget, and
`playerLifecycleAndZeroLeak` interrupts with reduced motion off and checks the carried velocity. M6
(`v2/m6-phase24`) walked every MUST above, fixed what follows as "Fixed in M6", and ticked items 1 and 2 with the
tests that prove them. What is left is deferred to v2.1, each with its reason.

- Fixed in M6: every signal and clip that takes a curve takes a `Curve.Curve` itself as well as its spec
  (`Signal.CurveInput`, `Motion.Curve`). A timeline's spec (`Motion.SpecSchema`) still holds data alone.
- Fixed in M6: a `Clip` is iterable, so `Motion.gen` takes `yield*` as `Effect.gen` does. A plain `yield`
  still works.
- Fixed in M6: drag no longer depends on motion. `Drag.solve` and `Drag.targetOf` fail with drag's own
  `Drag.Unreachable`, the same tag and shape as `Script.Unreachable`.
- Fixed in M6: a `Transition` colour that changes to or from a palette token is blended in one mark. The frame's
  palette gains a `mix-…` token whose light and dark colours are mixed apart, as `Morph.between` does, and the
  contrast guard now holds such a text. A gradient still fades as two copies; since 4.0 a colour that appears where
  there was none fades in on the one mark.
- Closed in 3.0: one morph engine. `Transition.between` and `Morph.between` read a key's marks into the same slot
  (`internal/morph/engine.ts`) and draw it by the same arithmetic, so at one share they draw a pair alike
  ([`Transition.test.ts`](../packages/morph/test/Transition.test.ts)). A transition's texts whose words
  change are now laid in the box the two mix to, as a blend's are. A transition still pairs marks its own way.
- Closed in 4.0: one blend. A transition is `internal/morph/blend.ts` over the pairs its marks make, at the weights `1 − p`
  and `p`. Marks of a key that no blend turns into one another (other words, a dash, a head, an effect, a gradient, a clip,
  a picture) are its kinds, each drawn at its own presence, in a blend as in a transition; a copy takes a name no mark has
  (`id~1`, not `id~from`), so no part's id can meet it. A blend draws them in the colours they mix to, for the
  heaviest has the key's name and two of them trade it half way; a transition, where the later has the name throughout,
  draws each in its own. A mark that leaves goes with its group, or stays in it as it was (`g~1`) where the later scene
  gives the group another clip, effect or parent. A line keeps its direction, and one that becomes another line is run
  the way round that moves it least; a blend turns none that has a head or a tail. What looks different is in
  [MIGRATING, "Transitions and blends"](../docs/MIGRATING.md#transitions-and-blends).
- Closed in 3.0: `Morph.blend` and `Transition` blend a mark's and a group's `pose`, number by number, by weight
  ([`Morph.test.ts`](../packages/morph/test/Morph.test.ts)). A turn goes as it is written, so a spin
  past a half turn stays one; a pose one side lacks goes from or to none; the origin moves with it, between two shares
  of the box or two points (a share and a point have no middle without the box: the base's). A pinned pose still
  replaces the blend, in a transition too since 4.0, reduced or not. Since 4.0 a transition blends a group's `transform`
  and opacity as well, which were the later scene's from the first frame. A reduced transition slides neither, and a mark
  whose pose or group changes place cross-fades.
- Closed in 3.0: motion blends partial poses (`Pose.blend`, its fields read off the Schema once): a field one pose
  leaves unset goes from or to the rest's, an additive one from or to adding nothing. A clip's keyframes and
  `Signal.pose` move the origin too, where it changed at once
  ([`pose.test.ts`](../packages/effect-diagram/test/motion/pose.test.ts)). An `animate` that replaces an earlier
  one's pose still starts from the target as drawn, as documented.
- Closed in 3.0: `"crossfade"` draws its texts one over another at shares that stand at the floor together, as opaque as
  the one text is, where it could reach 1:1 before. `"hold"` takes a text toward the extreme on its own side of the
  fill while that one can stand at the floor, so it turns only where its colour must cross the fill. A text that goes
  from darker than its fill to lighter still turns once, at one moment, under either policy: any colour between would
  read at 1:1 on the way. The guard also reads a text that names no fill in its palette's ink, and a token the two
  scenes define apart.
- Decided 2026-12-17 (`v2/lane-g2-green`): a text that fades in or out is held to the contrast floor at its steady
  state, not at the opacity it ramps through, for a text nearly transparent can stand at no floor. The guard
  (`Morph.blend`/`between` and `Transition`, `contrast: { min, policy }`) reads an entering or leaving text, and each
  of a key's cross-fading texts in a blend, whole: its colour against the fill under it in the frame, at its drawn
  opacity over its presence. It holds the colour there when the fill under it turns too dark or light on the way, and
  never touches the opacity. Its floor is `min`, or its one end's own contrast when that is under it, so a text never
  pops at its end. A text that ends under 4.5:1 is not hidden by this: `Scene.lint` reports it, and G2's check reads
  it whole on every frame ([`TextAndContrast.test.ts`](../packages/morph/test/TextAndContrast.test.ts),
  [`golden/g2.test.ts`](../packages/effect-diagram/test/golden/g2.test.ts)). A text on both ends is still read as
  drawn, at its opacity (`contrastNeverBelowLaw`). Since 3.0 a `Transition` text drawn as two copies (a change no blend
  makes) has each copy read whole too.
- Decided 2026-12-17 (`v2/lane-g2-green`): `Motion.audit` leaves out of the safe-area check the text off a subject
  that a camera zooms in on. The rule applies while a camera framing names (`focus`) rests at or flies to a zoom over
  1, from its start till the next camera, or till a show's fresh camera has eased it home. The subject's own text (it
  answers to a name, or sits in a named group) is still checked. So is every text for `small-text`, and every text
  under a camera at home, framing a box (a reset's), framing `"all"`, or framing names at a zoom of 1 or less
  ([`MotionFocusAudit.test.ts`](../packages/motion/test/MotionFocusAudit.test.ts)).
- Found 2026-12-17, deferred to v2.1: a camera's ease home after a show is not continuous. A second show while the
  first is still easing home starts again from the subject's framing. G2's camera scale is 2.69 at 990 ms and jumps
  to 4.13 at 1000 ms (home is 2.50). The ease is also held to the pin's zoom only at its start, so it first zooms in
  past the pin (4.76 at 1100 ms) before it leaves. Both are in `timeline.ts`'s `seek` (`resetIn`/`shoot`).
- Closed in 3.0 ([`signals.test.ts`](../packages/motion/test/signals.test.ts)): a curve carried on
  (`extend`) goes at its own end slopes: a Bezier's and a line's exactly, flat past a step, where a step's last jump
  was read as a slope and sent a signal off by a million. A loop, a loop of a loop and `wrap` start each pass on its
  first frame at every rate, where a frame's time a float short of the pass read the end of the one before; a counted
  loop carried on plays on. `Camera.interpolate` was checked against the closed form worked to 80 digits, between zooms
  1e-4 to 1e4 apart, and needed no change.
- Closed in 3.0: a `Finding` carries `clipId`, as `Motion.windows` numbers the clips. A preset, a target or a word
  that nothing has is the clip's whose step names it. A problem the frames show spans a run of them, and is the clip's
  at work as it first shows: of the clips acting on the mark or drawing it then, the last to start; else the camera's,
  which moves every mark; else the show's. The timeline's own default preset is no clip's, and a film's findings name
  their line (`/cast/<i>`), so both leave it out ([`MotionFinding.test.ts`](../packages/motion/test/MotionFinding.test.ts)).
- Fixed in M4 (`v2/m4-motion`): `Player.interrupt` reads each mark's velocity as drawn, through the holder groups
  that `animate`, emphasis, reveal and hide clips move, and lays it back in the mark's own space. `visualSignal` lays
  out any frame that changes more than paint (`auto` checks every frame at 60 a second for its manifest), repaints a
  node's opacity (a group's when it draws one), numbers children as layout does (a backdrop before its host), draws
  its groups, palette and defs with its marks (an `Overlay` step's `scene`), and throws a `LayoutError`. The last
  filmed frame shows the end itself, its overlays on. `Player.awaitSettled` ends once its scope closes.
- Fixed in M5: `extrapolate("extend")` carries curved signals and combinators on along their end slope. The contrast
  guard reads a text whose ends are both tokens, a token background, a `Transition` text that keeps its token, and the
  text's opacity (a token and its mix with a written colour since M2).

### Landed (2026-12-13, branch `v2/phases`)

Phase 2 landed as three merges: `v2/p2-morph` (the new `@effect-diagram/morph` with `Curve`, `Spring`, `Morph` and
`Transition`, and `MorphLaws`), `v2/p2-motion` (`Signal`, `Position`, clips, `Motion.gen`, timelines, `FrameClock`,
`Preferences`, the scoped `Player`, and `MotionLaws`) and `v2/p2-seam` (render films a timeline as it is, one `Fps` and
one manifest in scene, the last three motion laws, the camera's `mode`/`rho`). `bun run ready` is green on the merged
tree. Laws: 7 `MorphLaws` (`noCollapseLaw`, `unionContinuityLaw`, `noBowTieLaw`, `contrastNeverBelowLaw`,
`stepSemigroupLaw`, `retargetC1Law`, `curveStartVelocityLaw`) and 9 `MotionLaws` for the algebra
(`afterPreviousAssociative`, `frameExactBoundaries`, `noSilentOverlap`, `extrapolationModes`,
`paintOnlySignalsPrepareOnce`, `playerLifecycleAndZeroLeak`, `cameraScopeAndFollow`, `concurrentTargetClip`,
`specSchemaRoundTrip`), all passing, beside the older `cameraText` and `reducedCuts`. Where it differs from the text
above:

- `Transition`'s default length is 200 ms, not 400: 400 would change every diagram's edit animation.
- `match` has no `"shape"` (Manim's hash) strategy. It takes `"id"`, `"part"`, `"key"` and `"row"`, a list of them, or a
  function.
- `Morph.blend` (N-way) blends paint in premultiplied OKLab only. OKLCH (`"oklch-shorter"`/`"oklch-longer"`) is for the
  two-way `between` and `Transition`, because a hue has no N-way "shorter way".
- `Morph.blendInto` writes into the caller's mark array but still builds each mark, so it is not zero-alloc.
- `splits` work in a transition and, since 4.0, in a blend of any number of scenes: each that draws the whole draws it
  for every piece it does not draw itself. A scene that alone weighs is drawn as it is, so a translucent whole grows more
  opaque at the first step away from it, where it is drawn once for each piece.
- `pinnedPoses` replace a mark's pose rather than blend toward it.
- The contrast guard holds its floor over the guard's own 64 samples. It does not prove a floor between samples.
- `Script.live` keeps its own film clock (frames paced on `Clock`). It is not built on `Player`: a live line has to
  re-plan from the page as it reads, which a timeline of fixed clips cannot do.
- `FrameClock` offers `paced` and `layerFixed`. A clock on the browser's animation frames is platform code, so it
  lives with the views in `@effect-diagram/board/ui` and reaches a page through `Layers.browser` (M2).
- `composite: "accumulate"` behaves as `"add"`. `visualSignal`'s `props: "local-geometry"` is treated as `"layout"`.
- `along` takes no `curve`: a mark moves along its path at even speed.
- A `Part.Select` target's `where` and `type` are ignored in clips, because they need the model and clips see only the
  scene. Ids, role, class and collection are matched.
- `Motion.SpecSchema`'s encoded side is `unknown`: it checks on decode, and a spec's scenes go through `Scene.Schema`.
- The camera mixes the two boxes by default. `mode: "van-wijk-nuij"` (with `rho`, 1.42) or `"log-zoom"` flies
  `Camera.interpolate`'s path, planned for the frame's width. Making a flight the default would change every filmed
  camera move.
- `ResourceManifest` is `Scene.Manifest`, made by `Scene.manifestOf`: render's `Frames.Manifest` and motion's manifest
  were one shape (fonts, image sizes, grains, and whether a signal draws more), so it lives in scene, which both use.
- `Fps` is `Units.Fps`, with `Units.fpsRatio`, `Units.frameTime` and `Units.frameCount`. `Signal.Fps`,
  `Signal.frameTime`, `Signal.frameCount` and `Frames.Fps` are gone. Render's frame times now follow the same exact-length
  rule as motion's.
- `Frames.Seekable` takes the timeline's names (`durationMs`, `viewport`, `sample`, `atFrame`, `manifest`), so a
  `Motion.Timeline` and a `Transition` are filmed as they are (spec 06 D6: `Frames.stream(timeline)`). The old
  `duration`/`at` shape and its adapters are gone, the CLI's and the bench reel's too.
- `specSchemaRoundTrip` found that motion wrote a pose's `origin` as an `undefined` key, which `Scene.Schema` refuses.
  A pose with no origin now has no key.
