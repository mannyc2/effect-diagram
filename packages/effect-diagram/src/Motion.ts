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
 * For whatever moves over a drawing (the docs character among them, r10's R-CHAR musts): springs that keep their
 * velocity, split and merge, any clock as a driver, a live timeline that can be interrupted and reports what it
 * did, and a reduced form of every transition and timeline.
 *
 * Sources: d2 (match by id then key, cross-type morph, keyframe channels with a Lerp), d3 (Transition, frames as a
 * stream, scenes as streams), d4 (Timeline as data, steps after another or on a word, live append; lay out a build
 * once), d1 (along and reveal for the character).
 *
 * @since 1.0.0
 */
import type * as Cause from "effect/Cause"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Queue from "effect/Queue"
import * as Stream from "effect/Stream"
import * as Diagram from "./Diagram.ts"
import * as Plain from "./internal/motion.ts"
import * as Scenes from "./internal/scene.ts"
import type * as Scene from "./Scene.ts"
import type * as Text from "./Text.ts"

/** How marks pair across two scenes; `near` pairs what is left by nearest position (R-CHAR-18). */
export type Match = "id" | "part" | "key" | "row" | "near"

export interface Transition {
  readonly from: Scene.Scene
  readonly to: Scene.Scene
  readonly duration: number
  /** The scene at time `t` in [0, duration]. Plain. */
  readonly at: (t: number) => Scene.Scene
}

export interface TransitionOptions {
  /** Pairing order; default `["id", "part", "key", "row"]`. */
  readonly match?: ReadonlyArray<Match> | undefined
  readonly duration?: number | undefined
  readonly easing?: "linear" | "ease" | "ease-in-out" | "spring" | undefined
  /** Delay between successive entering marks, in ms. */
  readonly stagger?: number | undefined
  /**
   * Split and merge (R-CHAR-18), by mark id or part key: a `whole` in `from` splits into its `pieces` in `to` (a
   * dot into a route's stops, a pie into its bars), or pieces in `from` merge into a whole in `to`. These pairs are
   * given, so they come before `match`.
   */
  readonly splits?: ReadonlyArray<{ readonly whole: string; readonly pieces: ReadonlyArray<string> }> | undefined
}

/** `a·(1 − t) + b·t`: exact at both ends, so `lerp(a, b, 1) === b` for every finite pair. Plain. */
export const lerp: (a: number, b: number, t: number) => number = Plain.lerp

export const between: (from: Scene.Scene, to: Scene.Scene, options?: TransitionOptions) => Transition = Plain.between

/**
 * A damped spring (R-CHAR-10): its value and velocity, the target it pulls toward, its natural frequency in Hz and
 * its damping ratio (1 is critical; under 1 overshoots). Retarget by setting `target`: the velocity carries over,
 * so an interrupted move redirects instead of restarting.
 */
export interface Spring {
  readonly value: number
  readonly velocity: number
  readonly target: number
  readonly frequency: number
  readonly damping: number
}

/**
 * The spring `dt` ms later, in closed form, so frame rate never changes its path; `settled` once it is within
 * `rest` of the target and moving slower than `rest` per second (default 0.01). Plain.
 */
export const spring: (state: Spring, dt: number, rest?: number) => Spring & { readonly settled: boolean } = Plain.spring

/** When a step starts: after the previous one (default), at a time, or on a word of the narration (a cue). */
export type Start =
  | { readonly _tag: "After" }
  | { readonly _tag: "At"; readonly time: number }
  | { readonly _tag: "Cue"; readonly word: string }

/** One step of a timeline. */
export type Step =
  & { readonly start?: Start | undefined }
  & (
    | { readonly _tag: "Show"; readonly scene: Scene.Scene; readonly transition?: TransitionOptions | undefined }
    /** Parts appear on the layout already drawn; lines grow from their start (`Scene.trim`). */
    | { readonly _tag: "Reveal"; readonly parts: ReadonlyArray<string>; readonly duration: number }
    | { readonly _tag: "Hold"; readonly duration: number }
    | { readonly _tag: "Camera"; readonly frame: ReadonlyArray<string>; readonly duration: number }
    /**
     * A mark (the character) moving at even speed (R-CHAR-08) through named scene points, along any outline (a drawn
     * line's, `Scene.outline`) or over `Scene.surfaces`; `from` and `to` trim the path to shares of its length.
     */
    | {
      readonly _tag: "Along"
      readonly mark: string
      readonly through: ReadonlyArray<string> | Scene.Outline
      readonly from?: number | undefined
      readonly to?: number | undefined
      readonly duration: number
    }
    /** Marks the caller draws over the scene; `reduced` is their form for less motion (R-CHAR-36). */
    | {
      readonly _tag: "Overlay"
      readonly id: string
      readonly at: (t: number) => ReadonlyArray<Scene.Mark>
      readonly reduced?: ((t: number) => ReadonlyArray<Scene.Mark>) | undefined
      readonly duration: number
    }
  )

export interface Timeline {
  readonly duration: number
  readonly steps: ReadonlyArray<Step>
  /** The scene at `time` in ms, with overlays drawn on top. Plain; seekable. */
  readonly at: (time: number) => Scene.Scene
}

/**
 * Steps on one time line. A camera frames the marks or parts it names (none: the whole scene) and keeps its frame
 * until the next; a mark sent along a path stays where it arrived; a part a reveal names is hidden until then.
 */
export const timeline = (
  steps: ReadonlyArray<Step>,
  options?: { readonly narration?: ReadonlyArray<{ readonly word: string; readonly time: number }> | undefined }
): Timeline => Plain.timeline(steps, options?.narration)

/** What a live timeline reports as it plays (R-CHAR-23): a step started, reached its target, or finished. */
export interface LiveEvent {
  readonly _tag: "Started" | "Arrived" | "Finished"
  /** The step's place in the order steps were appended. */
  readonly step: number
  readonly time: number
  /** On `Finished`: the step was cut short by `interrupt`. */
  readonly interrupted?: boolean | undefined
}

const FRAME = 1000 / 60
type Phase = "first" | "next" | "idle"

/**
 * A timeline that grows while it plays (an LLM streaming a diagram, R-CHAR-23): `append` queues steps at the end;
 * `interrupt` cuts the current step and starts these from the scene on screen, springs keeping their velocity;
 * `events` reports each step's start, arrival and finish as data.
 *
 * Pulling `frames` plays it, at 60 fps on the `Clock`; times in events count from the first frame. `interrupt`
 * drops queued steps not yet begun. After `close`, frames and events end once the steps queued so far finish.
 */
export const live = (first?: ReadonlyArray<Step>): Effect.Effect<{
  readonly append: (steps: ReadonlyArray<Step>) => Effect.Effect<void>
  readonly interrupt: (steps: ReadonlyArray<Step>) => Effect.Effect<void>
  readonly close: Effect.Effect<void>
  readonly frames: Stream.Stream<Scene.Scene>
  readonly events: Stream.Stream<LiveEvent>
}> =>
  Effect.gen(function*() {
    const [wake, events] = [yield* Queue.unbounded<void>(), yield* Queue.unbounded<LiveEvent, Cause.Done>()]
    const p = Plain.player(first ?? [])
    const tell = (f: (now: number) => ReadonlyArray<LiveEvent>) =>
      Effect.asVoid(Effect.flatMap(Clock.currentTimeMillis, (now) =>
        Queue.offerAll(events, f(now)).pipe(Effect.andThen(Queue.offer(wake, undefined)))))
    const next = (phase: Phase): Effect.Effect<readonly [Scene.Scene, Phase] | undefined> =>
      Effect.gen(function*() {
        const idle = phase === "idle" && p.finished(yield* Clock.currentTimeMillis)
        if (idle && p.closed()) {
          return yield* Effect.as(Queue.end(events), undefined)
        }
        if (idle) {
          return yield* Effect.andThen(Queue.take(wake), next(phase))
        }
        yield* (phase === "next" ? Effect.sleep(FRAME) : Effect.void)
        const f = p.frame(yield* Clock.currentTimeMillis)
        yield* Queue.offerAll(events, f.events)
        return [f.scene, f.finished ? "idle" : "next"] as const
      })
    return {
      append: (steps: ReadonlyArray<Step>) =>
        tell((now) => p.append(steps, now)),
      interrupt: (steps: ReadonlyArray<Step>) => tell((now) => p.interrupt(steps, now)),
      close: tell(p.close),
      frames: Stream.unfold<Phase, Scene.Scene, never, never>("first", next),
      events: Stream.fromQueue(events)
    }
  })

/**
 * Reveals a model part by part in reading order (or `order`), on one layout of the whole: each part takes `step`
 * ms (default 400), lines growing from their start. Drawing measures text, so it needs `Text.TextMetrics`.
 */
export const build = <M, E>(diagram: Diagram.Diagram<M, E>) =>
(
  model: M,
  options?: Diagram.DrawOptions & {
    readonly order?: ReadonlyArray<string> | undefined
    readonly step?: number | undefined
  }
): Effect.Effect<Timeline, never, Text.TextMetrics> => {
  const { order, step = 400, ...draw }: NonNullable<typeof options> = options ?? {}
  const reveal = (part: string): Step => ({ _tag: "Reveal", parts: [part], duration: step })
  return Effect.map(
    Diagram.draw(diagram)(model, draw),
    ({ scene }) =>
      Plain.timeline([{ _tag: "Show", scene }, ...(order ?? Scenes.parts(scene).map((p) => p.part)).map(reveal)])
  )
}

/**
 * Plays a timeline from any clock (R-CHAR-22). A timeline takes a time value only, so any stream of times in ms
 * drives it: `frames` below for real time and video, the presenter's scroll driver (progress times `duration`),
 * or the times a test chooses. Each time is a seek.
 */
export const play = <E, R>(timeline: Timeline, times: Stream.Stream<number, E, R>): Stream.Stream<Scene.Scene, E, R> =>
  Stream.map(times, (time) => timeline.at(time))

/**
 * Frames of a timeline at `fps` (R-CHAR-22): paced by Effect's `Clock`, which is real time on a page and a
 * `TestClock` in a test, or with `paced: false` every frame as fast as it is pulled: a video's frames at a fixed
 * rate.
 */
export const frames = (
  timeline: Timeline,
  options?: { readonly fps?: number | undefined; readonly paced?: boolean | undefined }
): Stream.Stream<Scene.Scene> => {
  // Frame i shows time i / fps; the last shows the end itself, the settled scene.
  const every = 1000 / Math.max(1, options?.fps ?? 60)
  const at = (i: number) => timeline.at(Math.min(i * every, timeline.duration))
  const indexes = Stream.range(0, Math.ceil(timeline.duration / every))
  if (options?.paced === false) return Stream.map(indexes, at)
  const pace = (start: number) => (i: number) =>
    Effect.flatMap(
      Clock.currentTimeMillis,
      (now) => Effect.as(Effect.sleep(Math.max(0, start + i * every - now)), at(i))
    )
  return Stream.unwrap(Effect.map(Clock.currentTimeMillis, (start) => Stream.mapEffect(indexes, pace(start))))
}

/**
 * The same motion for readers who ask for less (R-CHAR-36): end states unchanged; movement, large scaling and
 * camera moves become cuts or cross-fades of `fade` ms (default 150); opacity and colour changes stay; overlays
 * play their `reduced` form. Apply it when the platform asks (the presenter reads the preference), or force it
 * either way.
 */
export const reduced: {
  (transition: Transition, options?: { readonly fade?: number | undefined }): Transition
  (timeline: Timeline, options?: { readonly fade?: number | undefined }): Timeline
} = Plain.reduced
