/**
 * TestMotion: a motion played on the `TestClock` as a page plays it, frame by frame, with a driver that moves the
 * clock and reads the scene on screen, so `geometry` can check where a part is mid-animation (the test kits,
 * U-recommended). `it.effect` provides the TestClock; time moves only by `advance`.
 *
 * @stability unstable
 * @since 1.0.0
 */
import * as Transition from "@effect-diagram/morph/Transition"
import * as Motion from "@effect-diagram/motion/Motion"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Effect from "effect/Effect"
import type * as Scope from "effect/Scope"
import * as Stream from "effect/Stream"
import * as TestClock from "effect/testing/TestClock"

/** A motion playing, and the hand that moves its clock. */
export interface TestMotion {
  /** The frame on screen: the last one shown. */
  readonly scene: Effect.Effect<Scene.Scene>
  /** The clock moves `ms`: every frame due by then shows, in order, and the last is on screen. */
  readonly advance: (ms: number) => Effect.Effect<Scene.Scene>
  /** Whether the motion has shown its last frame. */
  readonly done: Effect.Effect<boolean>
  /** Every frame shown so far, oldest first. */
  readonly frames: Effect.Effect<ReadonlyArray<Scene.Scene>>
}

/**
 * Plays a timeline or a transition through `Motion.frames` at `fps` (default 60),
 * or any stream of scenes (a live timeline's `frames`), from the clock's time now. The first frame shows before
 * this returns when due immediately; the motion stops with the scope.
 */
export const make = (
  motion: Motion.Timeline | Transition.Transition | Stream.Stream<Scene.Scene>,
  options?: { readonly fps?: number | undefined }
): Effect.Effect<TestMotion, never, Scope.Scope> =>
  Effect.gen(function*() {
    const shown: Array<Scene.Scene> = []
    const frames = Stream.isStream(motion)
      ? motion
      : Motion.frames(
        "steps" in motion ? motion : { steps: [], duration: motion.durationMs, at: (t: number) => motion.sample(t) },
        options
      )
    const fiber = yield* Effect.forkScoped(Stream.runForEach(frames, (scene) => Effect.sync(() => shown.push(scene))))
    yield* TestClock.adjust(0)
    for (let i = 0; i < 8 && shown.length === 0 && fiber.pollUnsafe() === undefined; i++) yield* Effect.yieldNow
    const scene = Effect.suspend(() => {
      const last = shown.at(-1)
      return last === undefined ? Effect.die(new Error("TestMotion: no frame shown yet")) : Effect.succeed(last)
    })
    return {
      scene,
      advance: (ms) => Effect.andThen(TestClock.adjust(ms), scene),
      done: Effect.sync(() => fiber.pollUnsafe() !== undefined),
      frames: Effect.succeed(shown)
    }
  })
