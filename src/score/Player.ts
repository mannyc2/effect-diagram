/**
 * A score played: its frames as a Stream, with no clock, and its stills as a host renders them; the schedule they are
 * worth showing on, which waits `Score.wait`; and `play`, which shows each frame as Effect's clock comes to it, for a
 * preview with no browser. A play is an Effect, so a page runs it in a FiberHandle: a seek is a run from another time,
 * which interrupts the one before, and a pause is a clear.
 *
 * @since 0.1.0
 */
import { Cause, Duration, Effect, Number as Num, Schedule, Stream } from "effect"
import * as Score from "./Score.ts"

/**
 * How a score plays: from what time, in milliseconds from its start, 0 where none is given, and at how many frames a
 * second while a change plays, 60 where none is given.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Options = Readonly<{ from?: number | undefined; fps?: number | undefined }>

/** A display's rate. */
const FPS = 60

/**
 * The schedule a score's frames are worth showing on: from the time of the frame shown, its input, the time of the
 * next, its output, after the wait `Score.wait` gives, a frame's length while a change plays and from a rest the
 * time to the next point; done at the score's end. So frames land on each change's start and end.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const schedule = (timeline: Score.Timeline, fps: number = FPS): Schedule.Schedule<number, number> =>
  Schedule.fromStepWithMetadata(Effect.succeed((meta: Schedule.InputMetadata<number>) => {
    const gap = Score.wait(timeline, meta.input, fps)
    if (gap === undefined) return Cause.done(meta.input)
    const step: [number, Duration.Duration] = [meta.input + gap, Duration.millis(gap)]
    return Effect.succeed(step)
  }))

/**
 * A score's frames worth showing at a rate of frames a second, each `Score.frame`'s at a time `Score.times` gives,
 * drawn as the stream is read and read by no clock.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const frames = (timeline: Score.Timeline, fps: number = FPS): Stream.Stream<Score.Frame> =>
  Stream.fromIterable(Score.times(timeline, fps)).pipe(Stream.map((ms) => Score.frame(timeline, ms)))

/**
 * How a score's stills are rendered: at how many frames a second while a change plays, 60 where none is given, and
 * how many at once, 4 where none is given.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Stills = Readonly<{ fps?: number | undefined; concurrency?: number | undefined }>

/**
 * A score's stills: each frame worth showing, at a time `Score.times` gives, as the host renders it, such as an SVG
 * drawn as a PNG by effect-diagram/png, with its time, in time order however long each takes, at most `concurrency`
 * rendering at once. Read by no clock.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const stills = <A, E = never, R = never>(
  timeline: Score.Timeline,
  render: (frame: Score.Frame) => Effect.Effect<A, E, R>,
  options: Stills = {}
): Stream.Stream<readonly [ms: number, still: A], E, R> =>
  Stream.fromIterable(Score.times(timeline, options.fps ?? FPS)).pipe(
    Stream.mapEffect((ms) => Effect.map(render(Score.frame(timeline, ms)), (still) => [ms, still] as const), { concurrency: options.concurrency ?? 4 })
  )

/**
 * Plays a score: shows the frame at the time it plays from at once, held to the score's start and end, and each
 * frame after it as Effect's clock comes to its time, on `schedule`, until the frame at the score's end. Each frame
 * waits for the one before it to be shown.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const play = <E = never, R = never>(
  timeline: Score.Timeline,
  present: (frame: Score.Frame) => Effect.Effect<void, E, R>,
  options: Options = {}
): Effect.Effect<void, E, R> => {
  const fps = options.fps ?? FPS
  return Effect.suspend(() => {
    let ms: number | undefined = Num.clamp(options.from ?? 0, { minimum: 0, maximum: timeline.duration })
    return Effect.whileLoop({
      while: () => ms !== undefined,
      body: () => {
        const at = ms ?? 0
        const gap = Score.wait(timeline, at, fps)
        const shown = present(Score.frame(timeline, at))
        return gap === undefined ? Effect.as(shown, undefined) : shown.pipe(Effect.andThen(Effect.sleep(Duration.millis(gap))), Effect.as(at + gap))
      },
      step: (next) => {
        ms = next
      }
    })
  })
}
