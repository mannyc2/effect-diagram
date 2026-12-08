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
import * as Array from "effect/Array"
import type * as Cause from "effect/Cause"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Queue from "effect/Queue"
import * as Stream from "effect/Stream"
import * as Curves from "./internal/motion/curve.ts"
import * as Live from "./internal/motion/live.ts"
import type {
  LiveEvent,
  LiveTimeline,
  Spring,
  Step,
  Timeline,
  Transition,
  TransitionOptions
} from "./internal/motion/motionTypes.ts"
import * as Springs from "./internal/motion/spring.ts"
import * as Timelines from "./internal/motion/timeline.ts"
import * as Tweens from "./internal/motion/tween.ts"
import * as Scene from "./Scene.ts"

export type {
  LiveEvent,
  LiveTimeline,
  Match,
  Spring,
  Start,
  Step,
  Timeline,
  Transition,
  TransitionOptions
} from "./internal/motion/motionTypes.ts"

/** `a·(1 − t) + b·t`: exact at both ends, so `lerp(a, b, 1) === b` for every finite pair. Plain. */
export const lerp: (a: number, b: number, t: number) => number = Curves.lerp

export const between: (from: Scene.Scene, to: Scene.Scene, options?: TransitionOptions) => Transition = Tweens.between

/**
 * The spring `dt` ms later, in closed form, so frame rate never changes its path; `settled` once it is within
 * `rest` of the target and moving slower than `rest` per second (default 0.01). Plain.
 */
export const spring: (state: Spring, dt: number, rest?: number) => Spring & { readonly settled: boolean } =
  Springs.spring

/**
 * Steps on one time line. A camera frames the marks or parts it names (none: the whole scene) and keeps its frame
 * until the next; a mark sent along a path stays where it arrived; a part a reveal names is hidden until then.
 */
export const timeline = (
  steps: ReadonlyArray<Step>,
  options?: { readonly narration?: ReadonlyArray<{ readonly word: string; readonly time: number }> | undefined }
): Timeline => Timelines.timeline(steps, options?.narration)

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
 * and frames and events end once the steps queued so far finish.
 */
export const live: (
  first?: ReadonlyArray<Step>,
  options?: { readonly fps?: number | undefined }
) => Effect.Effect<LiveTimeline> = /*#__PURE__*/ Effect.fn("effect-diagram/Motion/live")(function*(first, options) {
  const fps = sanitizeFps(options?.fps)
  const [wake, events] = [yield* Queue.dropping<void>(1), yield* Queue.unbounded<LiveEvent, Cause.Done>()]
  const p = Live.player(first ?? [])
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
 * jumps. Each part takes `step` ms (default 400), lines growing from their start. Plain.
 */
export const build = (
  scene: Scene.Scene,
  options?: { readonly order?: ReadonlyArray<string> | undefined; readonly step?: number | undefined }
): Timeline => {
  const reveal = (part: string): Step => ({ _tag: "Reveal", parts: [part], duration: options?.step ?? 400 })
  const parts = options?.order ?? Array.map(Scene.parts(scene), (p) => p.part)
  return Timelines.timeline([{ _tag: "Show", scene }, ...Array.map(parts, reveal)])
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
 * The same motion for readers who ask for less (R-CHAR-36): end states unchanged; movement, large scaling and
 * camera moves become cuts or cross-fades of `fade` ms (default 150); opacity and colour changes stay; overlays
 * play their `reduced` form. Apply it when the platform asks (the presenter reads the preference), or force it
 * either way.
 */
export const reduced: {
  (transition: Transition, options?: { readonly fade?: number | undefined }): Transition
  (timeline: Timeline, options?: { readonly fade?: number | undefined }): Timeline
} = Timelines.reduced
