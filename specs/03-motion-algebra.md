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
  | { readonly _tag: "AfterPrevious"; readonly offsetMs: number } // GSAP ">": associative!
  | { readonly _tag: "WithPrevious"; readonly offsetMs: number } // GSAP "<"
  | { readonly _tag: "AtEnd"; readonly offsetMs: number } // GSAP "+=" relative to timeline end
  | { readonly _tag: "AtLabel"; readonly label: string; readonly offsetMs: number }
  | { readonly _tag: "Absolute"; readonly atMs: number }
  | { readonly _tag: "Percent"; readonly of: "previous" | "self"; readonly percent: number } // GSAP "<25%"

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
- **Prop classification on `visualSignal` (P1-04 / §2.3.3):** Classify bound props as `"paint-only"` (color, opacity, unreferenced leaf transform), `"local-geometry"`, or `"layout"`. Paint-only reactive visuals run Stage 1 **exactly once per timeline** (`paintOnlySignalsPrepareOnce` law) and keep `manifest.dynamic === false`!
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

- [ ] `@effect-diagram/morph` (Layer 2) extracted with `Curve` (smoothstep residual + `Extrapolate`), non-snapping per-channel `Spring` + `isSettled`, and `Morph` (`blend`/`blendInto`/`between` with union marks, polar transforms, premultiplied OKLab, winding-normalized corner-preserving `bestTurn`, contrast guard).
- [ ] `@effect-diagram/motion` (Layer 3a) implemented with `Signal.sample`/integer `Tick`/`atFrame`, GSAP `Position` grammar, WAAPI `composite`/`overwrite`, Manim `lagRatio`/`passingFlash`/`circumscribe`/`spotlight`, prop-classified `visualSignal`, `Motion.gen`, `Motion.Preferences`, and scoped `Player` with per-channel velocity `interrupt`.
- [x] All 7 `MorphLaws` & `MotionLaws` suites pass under `@effect/vitest` + `TestClock` + `FiberDiagnostics`.

### Open (found 2026-12-14)

Items 1 and 2 were ticked when the lanes landed. A survey of the code on 2026-12-14 found the gaps below, none of them
recorded under "Landed". Item 3 holds as worded. Two of its laws couldn't fail for what they name till M5
(`v2/m5-morph-motion`): `retargetC1Law` now reads the path's derivatives either side of a retarget, and
`playerLifecycleAndZeroLeak` interrupts with reduced motion off and checks the carried velocity. Each gap has a
milestone in [FINISH.md](FINISH.md).

- `Transition.between` runs its own engine (`tween.ts`), not `Morph.between`, and still leaves `~from` ghost
  marks (§1.3). (M5)
- The contrast guard reads a palette token, and a mix of one with a written colour, at its light and dark colours
  (M2); since M5 it also reads a text whose ends are both tokens, a token background, a `Transition` text that keeps
  its token, and the text's opacity. A `Transition` text whose fill changes to or from a token is drawn as two copies
  fading, which the guard does not hold. `"crossfade"` can reach zero contrast, and `"hold"` jumps where the text turns
  from darker than its fill to lighter; neither can keep 4.5:1 all the way there, so each needs a design call. (M6)
- Fixed in M4 (`v2/m4-motion`): `Player.interrupt` reads each mark's velocity as drawn, through the holder groups
  that `animate`, emphasis, reveal and hide clips move, and lays it back in the mark's own space. `visualSignal` lays
  out any frame that changes more than paint (`auto` checks every frame at 60 a second for its manifest), repaints a
  node's opacity (a group's when it draws one), numbers children as layout does (a backdrop before its host), draws
  its groups, palette and defs with its marks (an `Overlay` step's `scene`), and throws a `LayoutError`. The last
  filmed frame shows the end itself, its overlays on. `Player.awaitSettled` ends once its scope closes.
- `Signal` and `Motion` reject `Curve.Curve`. (M6) `extrapolate("extend")` carries curved signals and combinators on
  along their end slope since M5.
- Drag still depends on motion, and `Finding` has no `clipId`. (M6)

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
- `splits` work only in two-way transitions. `pinnedPoses` replace a mark's pose rather than blend toward it.
- The contrast guard holds its floor over the guard's own 64 samples. It does not prove a floor between samples.
- `Script.live` keeps its own film clock (frames paced on `Clock`). It is not built on `Player`: a live line has to
  re-plan from the page as it reads, which a timeline of fixed clips cannot do.
- `FrameClock` offers `paced` and `layerFixed`. A clock on the browser's animation frames is platform code, so it
  lives with the views in `@effect-diagram/board/ui` and reaches a page through `Layers.browser` (M2).
- `composite: "accumulate"` behaves as `"add"`. `visualSignal`'s `props: "local-geometry"` is treated as `"layout"`.
- `along` takes no `curve`: a mark moves along its path at even speed (R-CHAR-08).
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
