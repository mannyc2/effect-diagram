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
 * velocity, split and merge, any clock as a driver, a live timeline that can be interrupted and reports what it
 * did, and a reduced form of every transition and timeline, where what moves becomes a cut or a short fade.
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
import * as Array from "effect/Array"
import type * as Cause from "effect/Cause"
import * as Clock from "effect/Clock"
import * as Context from "effect/Context"
import type * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import { dual } from "effect/Function"
import * as Layer from "effect/Layer"
import * as Predicate from "effect/Predicate"
import * as Queue from "effect/Queue"
import * as Stream from "effect/Stream"
import * as Audits from "./internal/motion/audit.ts"
import * as Curves from "./internal/motion/curve.ts"
import * as Films from "./internal/motion/film.ts"
import { auditFilm } from "./internal/motion/filmAudit.ts"
import type { Film } from "./internal/motion/filmTypes.ts"
import * as Live from "./internal/motion/live.ts"
import type {
  Curve,
  Finding,
  LiveEvent,
  LiveTimeline,
  Preset,
  Spring,
  Step,
  Timeline,
  TimelineOptions,
  Transition,
  TransitionOptions
} from "./internal/motion/motionTypes.ts"
import * as Built from "./internal/motion/presets.ts"
import * as Springs from "./internal/motion/spring.ts"
import * as Timelines from "./internal/motion/timeline.ts"
import * as Tweens from "./internal/motion/tween.ts"

export type { AuditOptions } from "./internal/motion/audit.ts"
export type {
  Curve,
  EmphasisName,
  Finding,
  Keyframe,
  LiveEvent,
  LiveTimeline,
  Match,
  Preset,
  Spring,
  Stagger,
  Start,
  Step,
  Timeline,
  TimelineOptions,
  Transition,
  TransitionOptions
} from "./internal/motion/motionTypes.ts"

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

/** Presets a host offers by name: what `register` adds, for timelines `live` makes and those built with them. */
export interface Registry {
  readonly presets: Readonly<Record<string, PosePreset>>
}

/** Empty by default: the built-in presets need no registry. */
export class Presets extends /*#__PURE__*/ Context.Reference<Registry>("effect-diagram/Motion/Presets", {
  defaultValue: () => ({ presets: {} })
}) {}

/**
 * Offers presets by name to everything inside, merged over the outer `Presets`: an inner preset wins over an outer
 * one of the same name, and both over a built-in one. A plain timeline takes them as its `presets`
 * (`Motion.timeline(steps, { presets: (yield* Motion.Presets).presets })`); `live` reads them itself.
 */
export const register = (presets: Readonly<Record<string, PosePreset>>): Layer.Layer<never> =>
  Layer.effect(Presets, Effect.map(Presets, (outer) => Presets.of({ presets: { ...outer.presets, ...presets } })))

/**
 * Steps on one time line, each after the one before it unless its `start` says otherwise. A camera frames the marks,
 * parts or groups it names (none: the whole scene) and keeps its frame until the next; a mark sent along a path stays
 * where it arrived; a target a reveal names is hidden until then, and one a hide names stays gone. With a `frame`,
 * every scene is the frame's size, a scene of another size takes it by the frame's fit, and a camera frames into the
 * frame's safe box.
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

const sanitizeFps = (fps: number | undefined): number =>
  fps !== undefined && Number.isFinite(fps) && fps > 0 ? Math.max(1, fps) : 60

type Phase =
  | { readonly _tag: "First" }
  | { readonly _tag: "Next"; readonly start: number; readonly index: number }
  | { readonly _tag: "Idle" }

/**
 * A timeline that grows while it plays (an LLM streaming a diagram, R-CHAR-23): `append` queues steps at the end;
 * `interrupt` cuts the current step and starts these from the scene on screen, springs keeping their velocity;
 * `events` reports each step's start, arrival and finish as data.
 *
 * Pulling `frames` plays it, deadline-paced at `fps` (default 60) on the `Clock`; times in events count from the
 * first frame. `interrupt` drops queued steps not yet begun. After `close`, `append` and `interrupt` are ignored,
 * and frames and events end once the steps queued so far finish. Its steps take the presets `register` offers, and
 * `frame` and `reveal` as `timeline` does.
 */
export const live: (
  first?: ReadonlyArray<Step>,
  options?: {
    readonly fps?: number | undefined
    readonly frame?: TimelineOptions["frame"]
    readonly reveal?: Preset | undefined
  }
) => Effect.Effect<LiveTimeline> = /*#__PURE__*/ Effect.fn("effect-diagram/Motion/live")(function*(first, options) {
  const fps = sanitizeFps(options?.fps)
  const [wake, events] = [yield* Queue.dropping<void>(1), yield* Queue.unbounded<LiveEvent, Cause.Done>()]
  const { presets } = yield* Presets
  const p = Live.player(first ?? [], { presets, frame: options?.frame, reveal: options?.reveal })
  const tell = (f: (now: number) => ReadonlyArray<LiveEvent> | void, allowClosed = false) =>
    Effect.suspend(() =>
      !allowClosed && p.closed()
        ? Effect.void
        : Effect.asVoid(Effect.flatMap(Clock.currentTimeMillis, (now) => {
          const emitted = f(now) ?? []
          return (emitted.length > 0 ? Queue.offerAll(events, emitted) : Effect.void).pipe(
            Effect.andThen(Queue.offer(wake, undefined))
          )
        }))
    )
  const next = (phase: Phase): Effect.Effect<readonly [Scene.Scene, Phase] | undefined> =>
    Effect.gen(function*() {
      const now = yield* Clock.currentTimeMillis
      if (phase._tag === "Idle" && p.finished(now)) {
        return yield* (p.closed()
          ? Effect.as(Queue.end(events), undefined)
          : Effect.andThen(Queue.take(wake), next(phase)))
      }
      let start = now
      let index = 0
      if (phase._tag === "Next") {
        start = phase.start
        index = phase.index + 1
        const target = start + Math.round((index * 1000) / fps)
        const wait = Math.max(0, target - now)
        if (wait > 0) yield* Effect.sleep(wait)
      }
      const t = phase._tag === "Next" ? yield* Clock.currentTimeMillis : now
      const f = p.frame(t)
      if (f.events.length > 0) yield* Queue.offerAll(events, f.events)
      const nextPhase: Phase = f.finished ? { _tag: "Idle" } : { _tag: "Next", start, index }
      return [f.scene, nextPhase] as const
    })
  return {
    append: (steps) => tell((now) => p.append(steps, now)),
    interrupt: (steps) => tell((now) => p.interrupt(steps, now)),
    close: tell(p.close, true),
    frames: Stream.unfold<Phase, Scene.Scene, never, never>({ _tag: "First" }, next),
    events: Stream.fromQueue(events)
  }
})

/**
 * Reveals a drawn scene part by part in reading order (or `order`): the scene is one layout of the whole, so nothing
 * jumps. Each part takes `step` ms (default 400), lines growing from their start, or enters by `preset`. Plain.
 */
export const build: {
  (options?: BuildOptions): (scene: Scene.Scene) => Timeline
  (scene: Scene.Scene, options?: BuildOptions): Timeline
} = /*#__PURE__*/ dual(
  (args) => Scene.isScene(args[0]),
  (scene: Scene.Scene, options?: BuildOptions) => {
    const [duration, preset] = [options?.step ?? 400, options?.preset]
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
  /** Each part's ms (400). */
  readonly step?: number | undefined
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
    Films.isFilm(self) ? Films.playOf(self, times) : Stream.map(times, (time) => self.at(time))
)

/** A timeline's frames at `fps`, paced on the `Clock` or pulled: what `frames` gives for a timeline. */
const timelineFrames = (timeline: Timeline, options?: FramesOptions) => {
  // Frame i shows time i / fps (exactly, where that is a whole ms: 18 times 1000 / 60 is a hair past 300); the
  // last shows the end itself, the settled scene. Paced, it is due at that time to the whole ms, a clock's grain:
  // a fractional sleep rounds to whole ns (Duration), so a TestClock moved to 300 ms would miss a frame due then.
  const fps = sanitizeFps(options?.fps)
  const duration = Number.isFinite(timeline.duration) && timeline.duration > 0 ? timeline.duration : 0
  const time = (i: number) => (i * 1000) / fps
  const at = (i: number) => timeline.at(Math.min(time(i), duration))
  const indexes = Stream.range(0, Math.ceil((duration * fps) / 1000))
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
  (timeline: Timeline, options?: FramesOptions): Stream.Stream<Scene.Scene>
  <R>(film: Film<R>, options?: FramesOptions): Stream.Stream<Scene.Scene, never, R>
} = /*#__PURE__*/ dual(
  (args) => isSeekable(args[0]) || Films.isFilm(args[0]),
  <R>(self: Timeline | Film<R>, options?: FramesOptions) =>
    Films.isFilm(self) ? Films.framesOf(self, options) : timelineFrames(self, options)
)

/** How `frames` plays a timeline or a film. */
export interface FramesOptions {
  /** Frames a second: 60 for a timeline, a film's own rate for a film. */
  readonly fps?: number | undefined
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

/**
 * Whether a value is a timeline: its steps, its duration in ms and the scene at a time (`at`). Total: any value may be
 * asked; options never hold steps and a seek.
 */
export const isTimeline = (u: unknown): u is Timeline =>
  Predicate.hasProperty(u, "at") && Predicate.isFunction(u.at) && Predicate.hasProperty(u, "duration") &&
  Predicate.isNumber(u.duration) && Predicate.hasProperty(u, "steps") && Array.isArray(u.steps)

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
