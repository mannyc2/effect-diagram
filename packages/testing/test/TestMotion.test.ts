/**
 * `TestMotion`: a motion on the test's clock. The one played is a box that goes from x 0 to x 200 in 400 ms at one pace,
 * shown ten times a second, so where it is at each frame is counted: 0, 50, 100, 150, 200.
 */
import * as Transition from "@effect-diagram/morph/Transition"
import * as Motion from "@effect-diagram/motion/Motion"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Testing from "@effect-diagram/testing/testing"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Cause from "effect/Cause"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Scope from "effect/Scope"
import * as Stream from "effect/Stream"

const { TestMotion } = Testing

const at = (x: number): Scene.Scene => ({
  ...Scene.empty(300, 100),
  marks: [{ _tag: "Rect", id: "box", role: "node", part: "nodes/a", x, y: 10, width: 40, height: 20 }]
})
const AFTER = at(200)
const MOVE = Transition.between(at(0), AFTER, { duration: 400, curve: "linear" })
const xs = (scenes: ReadonlyArray<Scene.Scene>) =>
  Array.flatMap(scenes, (s) => Array.map(s.marks, (m) => Scene.bounds([m]).x))

describe("TestMotion", () => {
  it.effect("shows the first frame at once, then each as its time comes", () =>
    Effect.gen(function*() {
      const motion = yield* TestMotion.make(MOVE, { fps: 10 })
      expect(xs([yield* motion.scene])).toEqual([0])
      expect(xs([yield* motion.advance(99)])).toEqual([0])
      expect(xs([yield* motion.advance(1)])).toEqual([50])
      expect(xs([yield* motion.scene])).toEqual([50])
    }))

  it.effect("shows every frame due by then, in order, and says when it has shown the last", () =>
    Effect.gen(function*() {
      const motion = yield* TestMotion.make(MOVE, { fps: 10 })
      expect(xs([yield* motion.advance(300)])).toEqual([150])
      expect(yield* motion.done).toBe(false)
      expect(yield* motion.advance(100)).toBe(AFTER)
      expect(yield* motion.done).toBe(true)
      expect(xs(yield* motion.frames)).toEqual([0, 50, 100, 150, 200])
      // There is no more to show.
      expect(yield* motion.advance(1000)).toBe(AFTER)
      expect(yield* motion.frames).toHaveLength(5)
    }))

  it.effect("shows sixty frames a second unless told otherwise", () =>
    Effect.gen(function*() {
      const motion = yield* TestMotion.make(MOVE)
      yield* motion.advance(400)
      // The first, and one for each 60th of 0.4 s.
      expect(yield* motion.frames).toHaveLength(25)
    }))

  it.effect("plays a timeline too", () =>
    Effect.gen(function*() {
      const timeline = Motion.timeline([
        { _tag: "Show", scene: at(0) },
        { _tag: "Show", scene: AFTER, transition: { duration: 400, curve: "linear" } }
      ])
      const motion = yield* TestMotion.make(timeline, { fps: 10 })
      yield* motion.advance(200)
      expect(xs(yield* motion.frames)).toEqual([0, 50, 100])
    }))

  it.effect("plays any stream of scenes, and has none to show before the first comes", () =>
    Effect.gen(function*() {
      const motion = yield* TestMotion.make(Stream.fromEffect(Effect.as(Effect.sleep(50), AFTER)))
      expect(yield* motion.frames).toEqual([])
      const early = yield* Effect.exit(motion.scene)
      expect(Exit.isFailure(early) ? Cause.pretty(early.cause) : "").toContain("TestMotion: no frame shown yet")
      expect(yield* motion.done).toBe(false)
      expect(yield* motion.advance(50)).toBe(AFTER)
      expect(yield* motion.done).toBe(true)
    }))

  it.effect("waits a few turns for a first frame that is not yet there though it is due", () =>
    Effect.gen(function*() {
      const late = Stream.fromEffect(Effect.as(Effect.repeat(Effect.yieldNow, { times: 5 }), AFTER))
      const motion = yield* TestMotion.make(late)
      expect(yield* motion.frames).toEqual([AFTER])
    }))

  it.effect("stops with its scope", () =>
    Effect.gen(function*() {
      const scope = yield* Scope.make()
      const motion = yield* Scope.provide(TestMotion.make(MOVE, { fps: 10 }), scope)
      yield* motion.advance(100)
      yield* Scope.close(scope, Exit.void)
      expect(yield* motion.done).toBe(true)
      yield* motion.advance(300)
      expect(xs(yield* motion.frames)).toEqual([0, 50])
    }))
})
