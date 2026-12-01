import { describe, expect, it } from "@effect/vitest"
import { Duration, Effect, Fiber, FiberHandle, Option, Schedule, Stream } from "effect"
import { TestClock } from "effect/testing"
import { Type } from "effect-diagram"
import { Player, Score } from "effect-diagram/score"
import { Flowchart } from "effect-diagram/types"

// A score plays on Effect's clock (REWRITE.md at f57f40e5a, step 7): `play(timeline, present, { from })` shows a frame, waits
// `Score.wait` and shows the next, so its frames land on each change's start and end and a rest is one frame. It is
// run in a FiberHandle, so a seek is a run from another time and a pause is a clear: no player type holds either.

const FLOW: Flowchart.Model = {
  title: "Paying for postage",
  nodes: [{ id: "maya", label: "Maya" }, { id: "usps", label: "Postal Service" }],
  edges: [{ from: "maya", to: "usps" }],
  steps: [{ nodes: ["maya"], note: "Maya pays." }, { nodes: ["usps"], note: "The Postal Service takes it." }]
}

/** Three seconds with two changes of 600 ms: an Edit at 500 and a Step at 2000. */
const timeline = Score.resolve(Flowchart, Score.make("flowchart", FLOW, [
  { _tag: "Edit", at: { ms: 500 }, patch: [{ op: "add", path: "/nodes/-", value: { id: "box", label: "Box" } }] },
  { _tag: "Step", at: { ms: 2000 }, duration: 600, step: 1 }
], { duration: 3000 }))

const TIMES = Score.times(timeline, 30)

describe("a score's frames", () => {
  it("are a Stream of the frames worth showing, at the times Score.times gives, each Score.frame's: 40 at 30 fps, not 91", () =>
    Effect.gen(function* () {
      const frames = yield* Stream.runCollect(Player.frames(timeline, 30))
      expect(timeline.problems).toEqual([])
      expect(frames).toHaveLength(40)
      expect(frames.map((each) => each.ms)).toEqual(TIMES)
      expect(frames[20]).toEqual(Score.frame(timeline, TIMES[20] ?? 0))
    }).pipe(Effect.runSync))
})

describe("a score's stills", () => {
  it.effect("are each frame worth showing as the host renders it, in time order, at most `concurrency` rendering at once", () =>
    Effect.gen(function* () {
      let rendering = 0
      let most = 0
      // A render that takes longer for an earlier frame, so stills done out of order come back in it.
      const render = (frame: Score.Frame) =>
        Effect.gen(function* () {
          rendering++
          most = Math.max(most, rendering)
          yield* Effect.sleep(Duration.millis(3000 - frame.ms))
          rendering--
          return frame.ms
        })
      const fiber = yield* Effect.forkChild(Stream.runCollect(Player.stills(timeline, render, { fps: 30, concurrency: 3 })))
      yield* TestClock.adjust(3001 * TIMES.length)
      const stills = yield* Fiber.join(fiber)
      expect(stills.map(([ms]) => ms)).toEqual(TIMES)
      expect(stills.map(([, still]) => still)).toEqual(TIMES)
      expect(most).toBe(3)
    }))

  it("draws a change's frames from what it drew once: an Edit's and a Step's draw nothing of their own, and a Vary's once each", () => {
    let draws = 0
    const draw = (model: Flowchart.Model) => (draws++, Type.still(Flowchart.type, model))
    const counted = Score.resolve(Flowchart, Score.make("flowchart", FLOW, [
      { _tag: "Edit", at: { ms: 0 }, duration: 600, patch: [{ op: "add", path: "/nodes/-", value: { id: "box", label: "Box" } }] },
      { _tag: "Step", at: { ms: 1000 }, duration: 600, step: 1 },
      { _tag: "Vary", at: { ms: 2000 }, duration: 600, patch: [{ op: "replace", path: "/nodes/0/label", value: "Maya pays" }] }
    ], { duration: 3000 }), { draw })
    const resolved = draws
    const at = (from: number, to: number) => {
      const before = draws
      for (let ms = from; ms < to; ms += 50) Score.frame(counted, ms)
      return draws - before
    }
    // Each moment drawn once when the score is resolved: the first, and after the Edit and the Vary.
    expect(resolved).toBe(3)
    expect([at(0, 600), at(1000, 1600), at(2050, 2600)]).toEqual([0, 0, 11])
  })
})

describe("a score played", () => {
  it("paces its frames by a schedule of Score.wait: from the time shown, the next time, after the wait, and done at the end", () =>
    Effect.gen(function* () {
      const step = yield* Schedule.toStep(Player.schedule(timeline, 30))
      expect(yield* step(0, 0)).toEqual([500, expect.anything()])
      const [next, delay] = yield* step(0, 500)
      expect(next).toBe(500 + 1000 / 30)
      // A Duration keeps whole nanoseconds.
      expect(Duration.toMillis(delay)).toBeCloseTo(1000 / 30, 5)
      expect(yield* Effect.exit(step(0, 3000))).toMatchObject({ _tag: "Failure" })
    }).pipe(Effect.runSync))
  it.effect("shows a frame as the clock comes to each time, seeks by running from another time, and pauses by a clear", () =>
    Effect.gen(function* () {
      const shown: Array<number> = []
      const present = (frame: Score.Frame) => Effect.sync(() => void shown.push(frame.ms))
      const handle = yield* FiberHandle.make<void>()

      // Played from the start: the first frame at once, then each as the clock comes to it.
      yield* FiberHandle.run(handle, Player.play(timeline, present, { fps: 30 }))
      expect(shown).toEqual([0])
      yield* TestClock.adjust(499)
      expect(shown).toEqual([0])
      yield* TestClock.adjust(511)
      expect(shown).toEqual(TIMES.filter((ms) => ms <= 1010))

      // A seek is a run from another time: the run before is interrupted, and the frame there shows at once.
      shown.length = 0
      yield* FiberHandle.run(handle, Player.play(timeline, present, { from: 2000, fps: 30 }))
      expect(shown).toEqual([2000])
      yield* TestClock.adjust(310)
      expect(shown).toEqual(TIMES.filter((ms) => ms >= 2000 && ms <= 2310))

      // A pause is a clear: no frame shows however long the clock runs, and a run from the last frame goes on.
      yield* FiberHandle.clear(handle)
      const paused = shown.length
      yield* TestClock.adjust(10_000)
      expect(shown).toHaveLength(paused)
      const last = shown[shown.length - 1] ?? 0
      yield* FiberHandle.run(handle, Player.play(timeline, present, { from: last, fps: 30 }))
      yield* TestClock.adjust(1000)
      expect(shown.slice(paused)).toEqual(TIMES.filter((ms) => ms >= last - Score.TIE))
      expect(shown[shown.length - 1]).toBe(3000)

      // At the score's end the run is done, and the handle holds no fiber.
      expect(Option.isNone(yield* FiberHandle.get(handle))).toBe(true)
    }).pipe(Effect.scoped))

  it.effect("holds a time it plays from to the score's start and end", () =>
    Effect.gen(function* () {
      const shown: Array<number> = []
      yield* Player.play(timeline, (frame) => Effect.sync(() => void shown.push(frame.ms)), { from: 5000 })
      expect(shown).toEqual([3000])
    }))
})
