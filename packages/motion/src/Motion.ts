/**
 * Motion: transitions between scenes and seekable timelines. Interpolation is plain (`Transition.at(t)` is a pure
 * function of time), so a timeline can be scrubbed, reversed, rendered to frames in a test, or played by the
 * board; only playback touches the clock.
 *
 * Marks pair across two scenes by id, then by part, then by key, then by data row: a flowchart edit moves what
 * moved, and a bar chart morphs into a pie because a bar and a slice of the same row share a key. Entering marks
 * fade or grow in, leaving ones out; outlines morph through `Scene.outline`.
 *
 * A build reveals a diagram part by part in reading order on a layout computed once, so nothing jumps (the docs'
 * explainer and the character use it).
 *
 * Motion with character, as data: curves by name or as springs, Beziers and steps (`Curve`); presets a target
 * enters and leaves by (`pop`, `slap`, `stamp`, `rise`, `wipe`... or a pose of one's own, `Preset`), registered by
 * name (`register`); keyframed animation, emphasis, staggered targets, and steps that start with the one before, after
 * it by an offset, in a `parallel` or a `sequence`. A timeline given a `Frame` holds every scene to its size and frames
 * its camera into the frame's safe box; `audit` says when a camera shrinks text past reading or pushes it out of the
 * safe area.
 *
 * For whatever moves over a drawing (the docs character among them, r10's R-CHAR musts): springs that keep their
 * velocity, split and merge, any clock as a driver, a scoped `player` that can be interrupted and reports what it
 * did, and a reduced form of every transition and timeline, where what moves becomes a cut or a short fade.
 *
 * Clips (spec 03 §3.5): motion with no place yet (`show`, `reveal`, `animate`, `passingFlash`, `camera`...), grouped
 * (`all`, `seq`, `stagger` by `each` or Manim's `lagRatio`) and added to a timeline at a `Position` (GSAP's grammar:
 * `Position.after`, `withPrev`, `atEnd`, `atLabel`, `at`, `percent`), or written as a generator (`gen`). Each clip
 * placed gets an id of its own; two `replace` clips writing one channel at once are a problem the timeline reports
 * unless the later says how it overwrites (WAAPI's `composite`, GSAP's `overwrite`). A timeline is a pure function of
 * time: `at` (a `Duration.Input`), `sample` (ms) and `atFrame` (a whole frame at an exact rate), its `manifest` the
 * fonts, images and grain its frames draw.
 *
 * A film (`Film`) plays as a timeline does (DESIGN-3 §16): `frames`, `play` and `audit` take one, each frame a seek
 * of every line; and a timeline plays in a film beside its lines (`Film.cast`).
 *
 * Sources: d2 (match by id then key, cross-type morph, keyframe channels with a Lerp), d3 (Transition, frames as a
 * stream, scenes as streams), d4 (Timeline as data, steps after another or on a word, live append; lay out a build
 * once), d1 (along and reveal for the character).
 *
 * @since 1.0.0
 */
import type * as Look from "@effect-diagram/scene/Look"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Units from "@effect-diagram/scene/Units"
import * as Visual from "@effect-diagram/scene/Visual"
import type * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Clock from "effect/Clock"
import type * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import { dual } from "effect/Function"
import * as Layer from "effect/Layer"
import * as Predicate from "effect/Predicate"
import type * as Scope from "effect/Scope"
import * as Stream from "effect/Stream"
import * as Audits from "./internal/motion/audit.ts"
import * as Clips from "./internal/motion/clip.ts"
import * as Curves from "./internal/motion/curve.ts"
import * as Films from "./internal/motion/film.ts"
import { auditFilm } from "./internal/motion/filmAudit.ts"
import type { Film } from "./internal/motion/filmTypes.ts"
import type {
  Curve,
  EmphasisName,
  Finding,
  Keyframe,
  Preset,
  Spring,
  Step,
  Timeline,
  TimelineOptions,
  Transition,
  TransitionOptions
} from "./internal/motion/motionTypes.ts"
import * as Built from "./internal/motion/presets.ts"
import { Presets } from "./internal/motion/registry.ts"
import * as Signals from "./internal/motion/signal.ts"
import * as Specs from "./internal/motion/spec.ts"
import * as Springs from "./internal/motion/spring.ts"
import * as Timelines from "./internal/motion/timeline.ts"
import * as Tweens from "./internal/motion/tween.ts"
import * as Players from "./Player.ts"
import type * as Position from "./Position.ts"

export type { AuditOptions } from "./internal/motion/audit.ts"
export type { Anchor, Clip, StaggerOptions, Target } from "./internal/motion/clip.ts"
export { ClipTypeId } from "./internal/motion/clip.ts"
export type {
  Composite,
  Curve,
  EmphasisName,
  Finding,
  Keyframe,
  Match,
  Overwrite,
  Preset,
  ResourceManifest,
  Spring,
  Stagger,
  Start,
  Step,
  Timeline,
  TimelineOptions,
  Transition,
  TransitionOptions
} from "./internal/motion/motionTypes.ts"
export { TimelineTypeId } from "./internal/motion/motionTypes.ts"
export type { Registry } from "./internal/motion/registry.ts"
export type { ClipSpec, KeyframeSpec, Spec, TargetSpec } from "./internal/motion/spec.ts"
export type { PlaybackState, Player, PlayerEvent } from "./Player.ts"

/** A preset as data (`Look.PosePreset`): where a target enters from, its opacity, blur, wipe and curve. */
export type PosePreset = Look.PosePreset

/** The built-in presets' names (`Look.PresetName`). */
export type PresetName = Look.PresetName

/** `a·(1 − t) + b·t`: exact at both ends, so `lerp(a, b, 1) === b` for every finite pair. Plain. */
export const lerp: (a: number, b: number, t: number) => number = Curves.lerp

/**
 * The function a curve names, from a share of the time to a share of the way (`ease-in-out` unless given): 0 at 0
 * and 1 at 1, and between them past either end when the curve overshoots or pulls back. A spring given in Hz runs
 * over `duration` ms (1000 unless given). Plain.
 */
export const curve = (c?: Curve, duration?: Duration.Input): (x: number) => number =>
  Curves.curveOf(c, duration === undefined ? 1000 : Units.millisUnsafe(duration))

export const between: (from: Scene.Scene, to: Scene.Scene, options?: TransitionOptions) => Transition = Tweens.between

/**
 * One mark's numbers blended across its peers, each `[mark, weight]`: its geometry from the peers of its own kind (a
 * path's from those with as many points), its transform from all of them unless `withTransform` is false. A number
 * no peer has stays the mark's. Paint is the mark's own. How `Drag.between` blends states. Plain.
 */
export const mixMarks: (
  base: Scene.Mark,
  peers: ReadonlyArray<readonly [Scene.Mark, number]>,
  withTransform?: boolean
) => Scene.Mark = Tweens.mixMarks

/**
 * The spring `dt` ms later, in closed form, so frame rate never changes its path; `settled` once it is within
 * `rest` of the target and moving slower than `rest` per second (default 0.01). Plain.
 */
export const spring: {
  (dt: number, rest?: number): (state: Spring) => Spring & { readonly settled: boolean }
  (state: Spring, dt: number, rest?: number): Spring & { readonly settled: boolean }
} = /*#__PURE__*/ dual((args) => isSpring(args[0]), Springs.spring)

/**
 * Whether a value is a spring's state: its value, velocity, target, frequency and damping, each a number. Total: any
 * value may be asked. A spring is plain data an author writes, so it carries no brand.
 */
export const isSpring = (u: unknown): u is Spring =>
  Predicate.hasProperty(u, "value") && Predicate.isNumber(u.value) &&
  Predicate.hasProperty(u, "velocity") && Predicate.isNumber(u.velocity) &&
  Predicate.hasProperty(u, "target") && Predicate.isNumber(u.target) &&
  Predicate.hasProperty(u, "frequency") && Predicate.isNumber(u.frequency) &&
  Predicate.hasProperty(u, "damping") && Predicate.isNumber(u.damping)

/** The presets every timeline knows, as data: a start for one's own (`{ ...Motion.builtinPresets.pop, fade: 1 }`). */
export const builtinPresets: Readonly<Record<PresetName, PosePreset>> = Built.BUILTIN

/** Presets a host offers by name: what `register` adds, for players and the timelines built with them. */
export { Presets }

/**
 * Offers presets by name to everything inside, merged over the outer `Presets`: an inner preset wins over an outer
 * one of the same name, and both over a built-in one. A plain timeline takes them as its `presets`
 * (`Motion.timeline(steps, { presets: (yield* Motion.Presets).presets })`); a `player` reads them itself.
 */
export const register = (presets: Readonly<Record<string, PosePreset>>): Layer.Layer<never> =>
  Layer.effect(Presets, Effect.map(Presets, (outer) => Presets.of({ presets: { ...outer.presets, ...presets } })))

/**
 * Steps on one time line, each after the one before it unless its `start` says otherwise. A camera frames the marks,
 * parts or groups it names (none: the whole scene) and keeps its frame until the next; a mark sent along a path stays
 * where it arrived; a target a reveal names is hidden until then, and one a hide names stays gone. With a `viewport`,
 * every scene is the viewport's size, a scene of another size takes it by the viewport's fit, and a camera frames into
 * the viewport's safe box.
 */
export const timeline = (steps: ReadonlyArray<Step>, options?: TimelineOptions): Timeline =>
  Timelines.timeline(steps, options ?? {})

/** Steps that start together, each with the parallel unless its `start` says otherwise; it ends with the last. */
export const parallel = (...steps: ReadonlyArray<Step>): Step => ({ _tag: "Parallel", steps })

/** Steps one after another from when the sequence starts; it ends with the last. */
export const sequence = (...steps: ReadonlyArray<Step>): Step => ({ _tag: "Sequence", steps })

/**
 * A timeline's problems with the times they show (`Finding`): text a camera shrinks under `minText` (11 px unless
 * given) or pushes outside the safe area (the timeline's frame's safe box unless given), from frames taken at `fps`
 * (10 unless given) and at every step's start and end; and presets, targets and cue words that name nothing. Plain.
 *
 * A film's (an Effect, as its frames are): the same checks on its frames, taken at `fps` and on every line's moments,
 * contacts and the ends of its moves, of the text a viewer sees (some of it in the frame), the safe area the whole
 * frame unless given; each problem at its line (`/cast/<i>`) and saying the frames it shows on. Unstable as `Film` is,
 * since it takes one; a timeline's audit is as it was.
 * @stability unstable
 */
export const audit: {
  (options?: Audits.AuditOptions): <A extends Timeline | Film<unknown>>(
    self: A
  ) => A extends Film<infer R> ? Effect.Effect<ReadonlyArray<Finding>, never, R> : ReadonlyArray<Finding>
  (timeline: Timeline, options?: Audits.AuditOptions): ReadonlyArray<Finding>
  <R>(film: Film<R>, options?: Audits.AuditOptions): Effect.Effect<ReadonlyArray<Finding>, never, R>
} = /*#__PURE__*/ dual(
  (args) => isSeekable(args[0]) || Films.isFilm(args[0]),
  <R>(self: Timeline | Film<R>, options?: Audits.AuditOptions) =>
    Films.isFilm(self) ? auditFilm(self, options) : Audits.audit(self, options)
)

/** A rate as given, or 60 for a number that isn't a positive rate (an exact rate is checked where it is read). */
const sanitizeFps = (fps: Signals.Fps | undefined): Signals.Fps =>
  fps === undefined ? 60 : Predicate.isNumber(fps) ? (Number.isFinite(fps) && fps > 0 ? Math.max(1, fps) : 60) : fps

/**
 * Reveals a drawn scene part by part in reading order (or `order`): the scene is one layout of the whole, so nothing
 * jumps. Each part takes `step` ms (default 400), lines growing from their start, or enters by `preset`. Plain.
 */
export const build: {
  (options?: BuildOptions): (self: Scene.Scene | Visual.PreparedVisual) => Timeline
  (self: Scene.Scene | Visual.PreparedVisual, options?: BuildOptions): Timeline
} = /*#__PURE__*/ dual(
  (args) => Scene.isScene(args[0]) || Visual.isPreparedVisual(args[0]),
  (self: Scene.Scene | Visual.PreparedVisual, options?: BuildOptions) => {
    const scene = Scene.isScene(self) ? self : self.scene
    const [duration, preset] = [options?.step === undefined ? 400 : Units.millisUnsafe(options.step), options?.preset]
    const reveal = (part: string): Step =>
      preset === undefined
        ? { _tag: "Reveal", targets: [part], duration }
        : { _tag: "Reveal", targets: [part], duration, preset }
    const parts = options?.order ?? Array.map(Scene.parts(scene), (p) => p.part)
    return Timelines.timeline([{ _tag: "Show", scene }, ...Array.map(parts, reveal)])
  }
)

/** How `build` reveals a scene. */
export interface BuildOptions {
  /** The parts in the order they appear; reading order unless given. */
  readonly order?: ReadonlyArray<string> | undefined
  /** Each part's time (a number is ms; 400 ms unless given). */
  readonly step?: Duration.Input | undefined
  /** How each part enters; a plain reveal, lines growing from their start, unless given. */
  readonly preset?: Preset | undefined
}

/**
 * Plays a timeline from any clock (R-CHAR-22). A timeline takes a time value only, so any stream of times in ms
 * drives it: `frames` below for real time and video, the presenter's scroll driver (progress times `duration`),
 * or the times a test chooses. Each time is a seek.
 *
 * A film plays the same way (DESIGN-3 §16): each time a seek of every line, drawn as `Film.frame` draws it, with the
 * film's requirements. Unstable as `Film` is, since it takes one; a timeline plays as it did.
 * @stability unstable
 */
export const play: {
  <E, R>(times: Stream.Stream<number, E, R>): <A extends Timeline | Film<unknown>>(
    self: A
  ) => Stream.Stream<Scene.Scene, E, R | (A extends Film<infer R2> ? R2 : never)>
  <E, R>(timeline: Timeline, times: Stream.Stream<number, E, R>): Stream.Stream<Scene.Scene, E, R>
  <R2, E, R>(film: Film<R2>, times: Stream.Stream<number, E, R>): Stream.Stream<Scene.Scene, E, R | R2>
} = /*#__PURE__*/ dual(
  2,
  <E, R, R2>(self: Timeline | Film<R2>, times: Stream.Stream<number, E, R>) =>
    Films.isFilm(self) ? Films.playOf(self, times) : Stream.map(times, (time) => self.sample(time))
)

/** A timeline's (or a transition's) frames at `fps`, paced on the `Clock` or pulled: what `frames` gives for one. */
const timelineFrames = (motion: Timeline | Transition, options?: FramesOptions) => {
  const timeline = isTimeline(motion) ? motion : { durationMs: motion.duration, sample: motion.at }
  // Frame i shows time i / fps (exactly, where that is a whole ms: 18 times 1000 / 60 is a hair past 300); the
  // last shows the end itself, the settled scene. Paced, it is due at that time to the whole ms, a clock's grain:
  // a fractional sleep rounds to whole ns (Duration), so a TestClock moved to 300 ms would miss a frame due then.
  // At an exact rate (`[30000, 1001]`) frame i is at `i × 1000 × den / num`, one division: nothing drifts.
  const fps = sanitizeFps(options?.fps)
  const duration = Number.isFinite(timeline.durationMs) && timeline.durationMs > 0 ? timeline.durationMs : 0
  const time = (i: number) => Signals.frameTime(i, fps)
  const at = (i: number) => timeline.sample(Math.min(time(i), duration))
  const indexes = Stream.range(0, Signals.frameCount(duration, fps) - 1)
  if (options?.paced === false) return Stream.map(indexes, at)
  const pace = (start: number) => (i: number) =>
    Effect.flatMap(
      Clock.currentTimeMillis,
      (now) => Effect.as(Effect.sleep(Math.max(0, start + Math.round(time(i)) - now)), at(i))
    )
  return Stream.unwrap(Effect.map(Clock.currentTimeMillis, (start) => Stream.mapEffect(indexes, pace(start))))
}

/**
 * Frames of a timeline at `fps` (R-CHAR-22): paced by Effect's `Clock`, which is real time on a page and a
 * `TestClock` in a test, or with `paced: false` every frame as fast as it is pulled: a video's frames at a fixed
 * rate.
 *
 * A film's frames are its own (DESIGN-3 §16): at its rate unless `fps` is given, frame `i` at `i / rate` up to the one
 * showing its end, as `Film.length` counts them and `Film.record` takes them; each a seek of every line, paced or
 * pulled the same way. Unstable as `Film` is, since it takes one; a timeline's frames are as they were.
 * @stability unstable
 */
export const frames: {
  (options?: FramesOptions): <A extends Timeline | Film<unknown>>(
    self: A
  ) => Stream.Stream<Scene.Scene, never, A extends Film<infer R> ? R : never>
  (timeline: Timeline | Transition, options?: FramesOptions): Stream.Stream<Scene.Scene>
  <R>(film: Film<R>, options?: FramesOptions): Stream.Stream<Scene.Scene, never, R>
} = /*#__PURE__*/ dual(
  (args) => isSeekable(args[0]) || Films.isFilm(args[0]),
  <R>(self: Timeline | Transition | Film<R>, options?: FramesOptions) =>
    Films.isFilm(self) ? Films.framesOf(self, options) : timelineFrames(self, options)
)

/** How `frames` plays a timeline or a film. */
export interface FramesOptions {
  /** Frames a second (exact as `[30000, 1001]`): 60 for a timeline, a film's own rate for a film. */
  readonly fps?: Signals.Fps | undefined
  /** Whether each frame waits for its time on the `Clock` (the default), or comes as fast as it is pulled. */
  readonly paced?: boolean | undefined
}

/** A reduced form's fade: a `Duration.Input`, parsed once here (`Units.millisUnsafe`), milliseconds inside. */
type Fade = { readonly fade?: Duration.Input | undefined }

const fadeMs = (options: Fade | undefined): { readonly fade?: number | undefined } | undefined =>
  options?.fade === undefined ? undefined : { fade: Units.millisUnsafe(options.fade) }

/**
 * The same motion for readers who ask for less (R-CHAR-36): end states unchanged; movement, large scaling and
 * camera moves become cuts or cross-fades of `fade` (a `Duration.Input`; a number is ms; default 150 ms); opacity and colour changes stay; overlays
 * play their `reduced` form. Apply it when the platform asks (the presenter reads the preference), or force it
 * either way. A page that reduces only transitions takes `reducedTransition`, which brings no timeline's builder.
 */
export const reduced: {
  (options?: { readonly fade?: Duration.Input | undefined }): <A extends Transition | Timeline>(
    self: A
  ) => A extends Timeline ? Timeline : Transition
  (transition: Transition, options?: { readonly fade?: Duration.Input | undefined }): Transition
  (timeline: Timeline, options?: { readonly fade?: Duration.Input | undefined }): Timeline
} = /*#__PURE__*/ dual(
  (args) => isSeekable(args[0]),
  (self: Transition | Timeline, options?: Fade) => {
    const fade = fadeMs(options)
    // One call per overload of `Timelines.reduced`: a union matches neither.
    return isTimeline(self) ? Timelines.reduced(self, fade) : Timelines.reduced(self, fade)
  }
)

/**
 * A transition in its reduced form, as `reduced` gives it (R-CHAR-36): the same ends and length, the marks that stay
 * put kept, everything else a cross-fade of `fade` ms (default 150); the transition's `match` and `splits` still pair
 * its marks. For transitions only: `reduced` also takes a timeline, so it brings the timeline's builder into a page
 * that only plays transitions (a board), and this one does not. Plain.
 * @stability unstable
 */
export const reducedTransition: {
  (options?: { readonly fade?: Duration.Input | undefined }): (self: Transition) => Transition
  (self: Transition, options?: { readonly fade?: Duration.Input | undefined }): Transition
} = /*#__PURE__*/ dual(
  (args) => isTransition(args[0]),
  (self: Transition, options?: Fade) => Tweens.reducedTransition(self, fadeMs(options))
)

/** Whether a value is a timeline: it carries the timeline brand. Total: any value may be asked. */
export const isTimeline: (u: unknown) => u is Timeline = Timelines.isTimeline

/**
 * Whether a value is a transition: the scenes it goes from and to, its duration in ms and the scene at a time (`at`).
 * Total: any value may be asked.
 */
export const isTransition = (u: unknown): u is Transition =>
  Predicate.hasProperty(u, "at") && Predicate.isFunction(u.at) && Predicate.hasProperty(u, "duration") &&
  Predicate.isNumber(u.duration) && Predicate.hasProperty(u, "from") && Scene.isScene(u.from) &&
  Predicate.hasProperty(u, "to") && Scene.isScene(u.to)

/** Whether a dual's first argument is the timeline or transition: options never hold a seek. */
const isSeekable = (u: unknown): u is Timeline | Transition => isTimeline(u) || isTransition(u)

// ── Clips, positions and timelines of clips (spec 03 §3.5) ─────────────────────────────────────────────────────────

/** The brand every player carries (`Player.TypeId`). */
export const PlayerTypeId: Players.TypeId = Players.TypeId

/** Whether a value is a clip. Total: any value may be asked. */
export const isClip: (u: unknown) => u is Clips.Clip = Clips.isClip

/**
 * A timeline as data, checked on decode: its clips by kind with their places, its viewport and narration (for a model
 * to write, a file to keep, a test to round-trip). `fromSpec` compiles one.
 */
export const SpecSchema = Specs.SpecSchema

/** A timeline from its spec (`SpecSchema`), compiled as the clip constructors compile. */
export const fromSpec: (spec: Specs.Spec) => Timeline = Specs.fromSpec

/** The timeline with nothing on it: what clips are added to. */
export const empty: Timeline = /*#__PURE__*/ Clips.compile({ entries: [], options: {} })

/** A scene (or a prepared visual's) shown, by `transition` from the scene before; a fresh camera unless `preserveCamera`. */
export const show: (
  scene: Scene.Scene | Visual.PreparedVisual,
  options?: {
    readonly duration?: Duration.Input | undefined
    readonly transition?: TransitionOptions | undefined
    readonly preserveCamera?: boolean | undefined
  }
) => Clips.Clip = Clips.show

/** One scene morphing into another: `from` shown, then `to` by a transition. */
export const morph: (
  from: Scene.Scene | Visual.PreparedVisual,
  to: Scene.Scene | Visual.PreparedVisual,
  options?: TransitionOptions
) => Clips.Clip = Clips.morph

/** Nothing for a while. */
export const hold: (duration: Duration.Input) => Clips.Clip = Clips.hold

/** Targets appear on the scene already drawn, hidden until then, by `preset`; `stagger` by ms or `lagRatio`. */
export const reveal: (
  target: Clips.Target,
  options: {
    readonly duration: Duration.Input
    readonly preset?: Preset | undefined
    readonly curve?: Curve | undefined
    readonly stagger?: Duration.Input | { readonly lagRatio: number } | undefined
  }
) => Clips.Clip = Clips.reveal

/** Targets leave by `preset`, and stay gone. */
export const hide: (
  target: Clips.Target,
  options: {
    readonly duration: Duration.Input
    readonly preset?: Preset | undefined
    readonly curve?: Curve | undefined
    readonly stagger?: Duration.Input | { readonly lagRatio: number } | undefined
  }
) => Clips.Clip = Clips.hide

/**
 * Targets moved, faded, blurred or drawn through keyframes; the last holds after. It replaces what earlier clips write
 * to the same channels from its start (`composite: "replace"`, the default) or lays over it (`add`, `accumulate`);
 * `overwrite` says it cuts them, so overlapping is meant (else overlapping `replace` clips are a problem).
 */
export const animate: (
  target: Clips.Target,
  keyframes: ReadonlyArray<Keyframe>,
  options: {
    readonly duration: Duration.Input
    readonly curve?: Curve | undefined
    readonly composite?: "replace" | "add" | "accumulate" | undefined
    readonly overwrite?: "none" | "auto" | "all" | undefined
  }
) => Clips.Clip = Clips.animate

/** Targets stressed and back. */
export const emphasis: (
  target: Clips.Target,
  preset: EmphasisName,
  options: { readonly duration: Duration.Input; readonly amount?: number | undefined }
) => Clips.Clip = Clips.emphasis

/** A flash travelling along each target's outline (Manim's `ShowPassingFlash`). */
export const passingFlash: (
  target: Clips.Target,
  options: {
    readonly duration: Duration.Input
    readonly width?: number | undefined
    readonly color?: string | undefined
  }
) => Clips.Clip = Clips.passingFlash

/** A frame drawn around the targets and taken away again (Manim's `Circumscribe`). */
export const circumscribe: (
  target: Clips.Target,
  options: {
    readonly duration: Duration.Input
    readonly color?: string | undefined
    readonly padding?: number | undefined
    readonly shape?: "rect" | "ellipse" | undefined
  }
) => Clips.Clip = Clips.circumscribe

/** The targets lifted and the rest dimmed to `dimOpacity`, and back. */
export const spotlight: (
  target: Clips.Target,
  options: { readonly duration: Duration.Input; readonly dimOpacity?: number | undefined }
) => Clips.Clip = Clips.spotlight

/** A camera onto `focus` (following `follow`'s targets as they move), or `"reset"` to the whole scene. */
export const camera: (
  target: "reset" | {
    readonly focus?: Clips.Target | Scene.Box | "all" | undefined
    readonly follow?: Clips.Target | undefined
    readonly zoom?: number | undefined
    readonly rotate?: number | undefined
    readonly padding?: number | undefined
    readonly curve?: Curve | undefined
    readonly duration: Duration.Input
  },
  resetOptions?: { readonly duration: Duration.Input; readonly curve?: Curve | undefined }
) => Clips.Clip = Clips.camera

/** Each target mark moved at even speed through named points or along an outline. */
export const along: (
  target: Clips.Target,
  path: ReadonlyArray<string> | Scene.Outline,
  options: { readonly duration: Duration.Input; readonly from?: number | undefined; readonly to?: number | undefined }
) => Clips.Clip = Clips.along

/** Marks drawn over the scene, ms into the clip; `reduced` their form for less motion. */
export const overlay: (
  options: {
    readonly duration: Duration.Input
    readonly at: (t: number) => ReadonlyArray<Scene.Mark>
    readonly reduced?: ((t: number) => ReadonlyArray<Scene.Mark>) | undefined
  }
) => Clips.Clip = Clips.overlay

/** A signal of scenes drawn over what shows, for its length. */
export const fromSignal: (signal: Signals.Signal<Scene.Scene>) => Clips.Clip = Clips.fromSignal

/**
 * A visual drawn from a signal's value. Paint-only (`props: "paint-only"`, or `auto` finding the value changes only
 * colour and opacity) lays the visual out once per timeline and repaints it each frame, its timeline's manifest still
 * static; otherwise it is laid out each frame.
 */
export const visualSignal: <A>(
  signal: Signals.Signal<A>,
  render: (value: A) => Visual.Visual<"sync">,
  options?: {
    readonly props?: "auto" | "paint-only" | "local-geometry" | "layout" | undefined
    readonly measure?: Text.Measure | undefined
  }
) => Clips.Clip = Clips.visualSignal

/** Clips that start together; it ends with the last. */
export const all: (clips: ReadonlyArray<Clips.Clip>) => Clips.Clip = Clips.all

/** Clips one after another; it ends with the last. */
export const seq: (clips: ReadonlyArray<Clips.Clip>) => Clips.Clip = Clips.seq

/**
 * Clips taking turns: `each` ms apart, or `lagRatio` of their length apart (Manim's `LaggedStart`), from the first,
 * the last, the centre, the edges or shuffled (per `seed`); `curve` spreads the delays. One of `each` and `lagRatio`.
 */
export const stagger: (clips: ReadonlyArray<Clips.Clip>, options: Clips.StaggerOptions) => Clips.Clip = Clips.stagger

const isTimelineArg = (args: IArguments | ReadonlyArray<unknown>) => Timelines.isTimeline(args[0])

/**
 * A clip added to a timeline at `position` (after the clip added before it unless given); `composite` and `overwrite`
 * override how its animations meet earlier ones.
 */
export const add: {
  (
    clip: Clips.Clip,
    position?: Position.Position,
    options?: {
      readonly composite?: "replace" | "add" | "accumulate" | undefined
      readonly overwrite?: "none" | "auto" | "all" | undefined
    }
  ): (self: Timeline) => Timeline
  (
    self: Timeline,
    clip: Clips.Clip,
    position?: Position.Position,
    options?: {
      readonly composite?: "replace" | "add" | "accumulate" | undefined
      readonly overwrite?: "none" | "auto" | "all" | undefined
    }
  ): Timeline
} = /*#__PURE__*/ dual(
  isTimelineArg,
  (
    self: Timeline,
    clip: Clips.Clip,
    position?: Position.Position,
    options?: {
      readonly composite?: "replace" | "add" | "accumulate" | undefined
      readonly overwrite?: "none" | "auto" | "all" | undefined
    }
  ): Timeline => {
    const spec = Clips.specOf(self)
    return Clips.compile({
      ...spec,
      entries: [...spec.entries, { clip, position, composite: options?.composite, overwrite: options?.overwrite }]
    })
  }
)

/**
 * Where each clip of a timeline was placed: its id (`<n>:<name>`, numbered in the order it was compiled) and the ms
 * it starts and ends at, in that order. A timeline of steps gives one window a step.
 */
export const windows = (
  timeline: Timeline
): ReadonlyArray<{ readonly id: string; readonly start: number; readonly end: number }> => Clips.clipsOf(timeline)

/** A label at `at` (the end unless given): a time `Position.atLabel` names. */
export const label: {
  (name: string, at?: Position.Position): (self: Timeline) => Timeline
  (self: Timeline, name: string, at?: Position.Position): Timeline
} = /*#__PURE__*/ dual(
  isTimelineArg,
  (self: Timeline, name: string, at?: Position.Position): Timeline =>
    add(self, Clips.labelClip(name), at ?? { _tag: "AtEnd", offsetMs: 0 })
)

/** The timeline in a fixed viewport: every scene takes its size, a camera frames into its safe box. */
export const inViewport: {
  (viewport: TimelineOptions["viewport"] & {}): (self: Timeline) => Timeline
  (self: Timeline, viewport: TimelineOptions["viewport"] & {}): Timeline
} = /*#__PURE__*/ dual(
  2,
  (self: Timeline, viewport: TimelineOptions["viewport"] & {}): Timeline =>
    Clips.compile(Clips.withOptions(Clips.specOf(self), { viewport }))
)

/** Words and when they are said, for clips placed on a cue (`m.onCue`). */
export interface NarrationCue {
  readonly word: string
  readonly at: Duration.Input
}

/** The timeline with its narration: clips placed on a word start when it is said. */
export const withNarration: {
  (cues: ReadonlyArray<NarrationCue>): (self: Timeline) => Timeline
  (self: Timeline, cues: ReadonlyArray<NarrationCue>): Timeline
} = /*#__PURE__*/ dual(
  2,
  (self: Timeline, cues: ReadonlyArray<NarrationCue>): Timeline =>
    Clips.compile(Clips.withOptions(Clips.specOf(self), {
      narration: Array.map(cues, (c) => ({ word: c.word, time: Units.millisUnsafe(c.at, "offset") }))
    }))
)

/** What a `gen` body places clips with: labels, places of their own, cues and groups. */
export interface GenCursor {
  /** A label where the clip before ends. */
  readonly label: (name: string) => Clips.Clip
  /** A clip `offset` after a label. */
  readonly at: (label: string, offset: Duration.Input, clip: Clips.Clip) => Clips.Clip
  /** A clip with the one before (`offset` after its start). */
  readonly withPrev: (clip: Clips.Clip, offset?: Duration.Input) => Clips.Clip
  /** A clip overlapping the end of the one before by `offset`. */
  readonly overlap: (offset: Duration.Input, clip: Clips.Clip) => Clips.Clip
  /** A clip on a narrated word (`withNarration`), `offset` after it. */
  readonly onCue: (word: string, clip: Clips.Clip, offset?: Duration.Input) => Clips.Clip
  readonly all: (clips: ReadonlyArray<Clips.Clip>) => Clips.Clip
  readonly seq: (clips: ReadonlyArray<Clips.Clip>) => Clips.Clip
  readonly stagger: typeof stagger
}

const offsetMs = (o: Duration.Input | undefined): number => (o === undefined ? 0 : Units.millisUnsafe(o, "offset"))

const cursor: GenCursor = {
  label: Clips.labelClip,
  at: (name, offset, clip) => Clips.anchored(clip, { _tag: "AtLabel", label: name, offsetMs: offsetMs(offset) }),
  withPrev: (clip, offset) => Clips.anchored(clip, { _tag: "WithPrevious", offsetMs: offsetMs(offset) }),
  overlap: (offset, clip) => Clips.anchored(clip, { _tag: "AfterPrevious", offsetMs: -offsetMs(offset) }),
  onCue: (word, clip, offset) => Clips.anchored(clip, { _tag: "Cue", word, offsetMs: offsetMs(offset) }),
  all: Clips.all,
  seq: Clips.seq,
  stagger: Clips.stagger
}

/**
 * A timeline written as a generator: each clip yielded goes after the one before, unless the cursor gave it a place
 * of its own (`m.withPrev`, `m.overlap`, `m.at`, `m.onCue`). Plain: it compiles straight to a timeline.
 */
export const gen = (body: (m: GenCursor) => Generator<Clips.Clip, void, unknown>): Timeline => {
  const entries: Array<Clips.Spec["entries"][number]> = []
  const it = body(cursor)
  for (let r = it.next(); r.done !== true; r = it.next()) entries.push({ clip: r.value, position: undefined })
  return Clips.compile({ entries, options: {} })
}

/**
 * A player for a clip or a timeline, in a scope (`Player.make`): playing from its start unless `autoplay` is false,
 * every scene in `viewport` when given. It replaces `Motion.live`.
 */
export const player: (
  initial?: Clips.Clip | Timeline,
  options?: { readonly viewport?: TimelineOptions["viewport"]; readonly autoplay?: boolean | undefined }
) => Effect.Effect<Players.Player, never, Scope.Scope> = Players.make
