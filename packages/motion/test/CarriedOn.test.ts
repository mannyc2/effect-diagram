/**
 * What moves on after an interrupt: a mark goes on by `v · t · e^(−9t / settle)`, `v` its speed at the cut (per second),
 * `t` the seconds since, `settle` the new clip's length from 0.15 to 0.4 s, and stands where the new clip has it once
 * that is over. `v` is given here, so each channel is on its own; ten frames a second on the `TestClock`.
 */
import * as FrameClock from "@effect-diagram/motion/FrameClock"
import * as Motion from "@effect-diagram/motion/Motion"
import * as Preferences from "@effect-diagram/motion/Preferences"
import * as Color from "@effect-diagram/scene/Color"
import * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import { pipe } from "effect/Function"
import * as Option from "effect/Option"
import * as Stream from "effect/Stream"
import * as TestClock from "effect/testing/TestClock"
import { box, drawnAs, markOf, opacityOf, uneven } from "./boxes.ts"

/** How far a mark goes for each unit of its speed, `ms` after a cut. */
const share = (ms: number, settle: number) => (ms / 1000) * Math.exp((-9 * ms) / settle)

type Clip = Motion.Clip | Motion.Timeline

/** The frames `ms` after a paused player of `scene` is cut into, one each 100 ms, the cut's own the first. */
const cut = (
  scene: Scene.Scene,
  velocity: ReadonlyArray<readonly [id: string, ReadonlyArray<number>]>,
  ms = 400,
  next: Clip = Motion.hold(1000)
) =>
  Effect.gen(function*() {
    const player = yield* Motion.player(Motion.show(scene), { autoplay: false }).pipe(
      Effect.provide(FrameClock.layerFixed(10))
    )
    yield* player.interrupt(next, { initialVelocity: new Map(velocity) })
    const seen: Array<Scene.Scene> = []
    yield* Effect.forkScoped(Stream.runForEach(player.frames, (s) => Effect.sync(() => seen.push(s))))
    yield* Effect.yieldNow
    yield* TestClock.adjust(ms)
    return seen
  })
const at = (frames: ReadonlyArray<Scene.Scene>, i: number) => frames[i] ?? Scene.empty(0, 0)

describe("a speed given at a cut", () => {
  it.effect("moves its mark on from where it stands, fast at first and back to rest by the settle time", () =>
    Effect.gen(function*() {
      const frames = yield* cut(uneven, [["a", [1000, -500]]])
      const middles = Array.map(frames, (s) => drawnAs(s, "a")?.at)
      const by = Array.map([0, 100, 200, 300], (t) => share(t, 400))
      expect(middles.length).toBe(5)
      for (const [i, k] of by.entries()) {
        expect(middles[i]?.[0]).toBeCloseTo(30 + 1000 * k, 2)
        expect(middles[i]?.[1]).toBeCloseTo(40 - 500 * k, 2)
      }
      // At 100 ms it is 10.5 px on; at 400 it is where it stood, exactly.
      expect(at(frames, 1).marks[0]).toMatchObject({ x: expect.closeTo(20.54, 2) })
      expect(at(frames, 4)).toEqual(uneven)
      // The others stay.
      expect(drawnAs(at(frames, 1), "b")?.at).toEqual([130, 85])
    }))

  it.effect("fades, turns and sizes it, each by its own number", () =>
    Effect.gen(function*() {
      const faint = { ...uneven, marks: Array.map(uneven.marks, (m) => ({ ...m, paint: { opacity: 0.5 } })) }
      const frames = yield* cut(faint, [
        ["a", [0, 0, 2, 0, 0]],
        ["b", [0, 0, 0, 900, 0]],
        ["c", [0, 0, 0, 0, 10]]
      ])
      const k = share(100, 400)
      const now = at(frames, 1)
      expect(drawnAs(now, "a")).toMatchObject({ at: [30, 40], size: [40, 20], turn: 0 })
      expect(opacityOf(now, "a")).toBeCloseTo(0.5 + 2 * k, 6)
      expect(drawnAs(now, "b")).toMatchObject({ at: [130, 85], size: [60, 30], opacity: 0.5 })
      expect(drawnAs(now, "b")?.turn).toBeCloseTo(900 * k, 2)
      expect(drawnAs(now, "c")).toMatchObject({ at: [265, 55], turn: 0, opacity: 0.5 })
      expect(drawnAs(now, "c")?.size[0]).toBeCloseTo(50 * (1 + 10 * k), 2)
      expect(drawnAs(now, "c")?.size[1]).toBeCloseTo(70 * (1 + 10 * k), 2)
    }))

  it.effect("never fades a mark past nothing or past all of it", () =>
    Effect.gen(function*() {
      const frames = yield* cut(uneven, [["a", [0, 0, -500]], ["b", [0, 0, 500]]])
      expect([opacityOf(at(frames, 1), "a"), opacityOf(at(frames, 1), "b")]).toEqual([0, 1])
    }))

  it.effect("leaves the group its mark is in, and what else that holds, as they were", () =>
    Effect.gen(function*() {
      const faint: Scene.Scene = {
        ...uneven,
        groups: [{ id: "g", opacity: 0.5 }],
        marks: Array.map(uneven.marks, (m) => (m.id === "c" ? m : { ...m, group: "g" }))
      }
      const now = at(yield* cut(faint, [["a", [1000, 0]]]), 1)
      expect(Array.map(["a", "b", "c"], (id) => opacityOf(now, id))).toEqual([0.5, 0.5, 1])
      expect(drawnAs(now, "a")?.at[0]).toBeCloseTo(30 + 1000 * share(100, 400), 2)
    }))

  it.effect("fades a group in where its mark is whole already, and no other group", () =>
    Effect.gen(function*() {
      const faint: Scene.Scene = {
        ...uneven,
        groups: [{ id: "g", opacity: 0.5 }, { id: "h", opacity: 0.8 }],
        marks: Array.map(uneven.marks, (m) => (m.id === "c" ? m : { ...m, group: m.id === "a" ? "g" : "h" }))
      }
      const now = at(yield* cut(faint, [["a", [0, 0, 20]]]), 1)
      expect(opacityOf(now, "a")).toBeCloseTo(0.5 + 20 * share(100, 400), 2)
      expect(Array.map(["b", "c"], (id) => opacityOf(now, id))).toEqual([0.8, 1])
    }))

  it.effect("colours it on in OKLab: lightness and both axes, each by its own", () =>
    Effect.gen(function*() {
      const grey = Color.fromOklab(0.5, 0.02, 0.03, 1)
      const painted = { ...uneven, marks: Array.map(uneven.marks, (m) => ({ ...m, paint: { fill: grey } })) }
      const lab = (s: Scene.Scene) =>
        pipe(Color.toOklab(markOf(s, "a")?.paint?.fill ?? ""), Option.getOrElse((): ReadonlyArray<number> => []))
      const frames = yield* cut(painted, [["a", [0, 0, 0, 0, 0, 10, 5, -5]]])
      const k = share(100, 400)
      const [l = 0, a = 0, b = 0] = lab(at(frames, 0))
      const now = lab(at(frames, 1))
      expect(now[0]).toBeCloseTo(l + 10 * k, 2)
      expect(now[1]).toBeCloseTo(a + 5 * k, 2)
      expect(now[2]).toBeCloseTo(b - 5 * k, 2)
      expect(at(frames, 4)).toEqual(painted)
    }))
})

describe("a mark in a group that is turned and sized", () => {
  // Its groups' map turns it a quarter clockwise and draws it twice as large.
  const turned: Scene.Scene = {
    ...Scene.empty(400, 200),
    groups: [{ id: "g", transform: [0, 2, -2, 0, 300, 20], opacity: 0.5 }],
    marks: [{ ...box("a", 10, 30, 40, 20), group: "g" }]
  }

  it.effect("goes on as the screen saw it go: the way, the fade and the growth are the screen's", () =>
    Effect.gen(function*() {
      const frames = yield* cut(turned, [["a", [1000, -500, -2, 0, 10]]])
      const from = drawnAs(at(frames, 0), "a")
      const now = drawnAs(at(frames, 1), "a")
      const k = share(100, 400)
      // Its middle, (30, 40), is drawn at (300 − 2 · 40, 20 + 2 · 30).
      expect(from).toEqual({ at: [220, 80], size: [80, 40], turn: 90, opacity: 0.5 })
      expect(now?.at[0]).toBeCloseTo(220 + 1000 * k, 2)
      expect(now?.at[1]).toBeCloseTo(80 - 500 * k, 2)
      expect(now?.opacity).toBeCloseTo(0.5 - 2 * k, 2)
      expect((now?.size[0] ?? 0) / 40).toBeCloseTo(2 + 10 * k, 2)
    }))
})

describe("how long a cut is felt", () => {
  it.effect("is the new clip's length, but no less than 150 ms and no more than 400", () =>
    Effect.gen(function*() {
      const moved = (length: number, i: number) =>
        Effect.map(cut(uneven, [["a", [1000, 0]]], 400, Motion.hold(length)), (frames) =>
          (drawnAs(at(frames, i), "a")?.at[0] ?? NaN) - 30)
      expect(yield* moved(250, 1)).toBeCloseTo(1000 * share(100, 250), 2)
      expect(yield* moved(100, 1)).toBeCloseTo(1000 * share(100, 150), 2)
      expect(yield* moved(5000, 1)).toBeCloseTo(1000 * share(100, 400), 2)
      expect(yield* moved(5000, 4)).toBe(0)
    }))
})

/** `a` 100 px to the right in a second at an even pace. */
const moving = Motion.timeline([{ _tag: "Show", scene: uneven }, {
  _tag: "Animate",
  targets: ["a"],
  duration: 1000,
  curve: "linear",
  keyframes: [{ pose: { x: 100 } }]
}])

describe("a scene shown where a clip is cut", () => {
  it.effect("begins with its marks where they were seen to be, and ends with them in their places", () =>
    Effect.gen(function*() {
      // Half-way through its move `a` is seen at (80, 40); its new place is (200, 100), 400 ms on, and `b` stays.
      const next = Scene.overlay(Scene.empty(400, 200), [box("a", 180, 90, 40, 20), box("b", 100, 70, 60, 30)])
      const player = yield* Motion.player(moving, { autoplay: false }).pipe(Effect.provide(FrameClock.layerFixed(10)))
      yield* player.seek(500)
      yield* player.interrupt(Motion.show(next, { transition: { duration: 400, curve: "linear" } }))
      const seen: Array<Scene.Scene> = []
      yield* Effect.forkScoped(Stream.runForEach(player.frames, (s) => Effect.sync(() => seen.push(s))))
      yield* Effect.yieldNow
      yield* TestClock.adjust(400)
      const middles = (id: string) => Array.map(seen, (s) => drawnAs(s, id)?.at)
      const a = middles("a")
      expect([a.length, a[0], a[4]]).toEqual([5, [80, 40], [200, 100]])
      expect(middles("b")).toEqual(Array.makeBy(5, () => [130, 85]))
    }))
})

describe("a speed that is not given", () => {
  /** How far on `a` is 100 ms after its move is cut into at 500 ms by a hold. */
  const after = (before: (player: Motion.Player) => Effect.Effect<void>) =>
    Effect.gen(function*() {
      const player = yield* Motion.player(moving)
      yield* TestClock.adjust(500)
      yield* before(player)
      const across = Effect.map(Stream.runHead(player.frames), (s) =>
        drawnAs(Option.getOrElse(s, () => uneven), "a")?.at[0] ?? NaN)
      const from = yield* across
      yield* player.interrupt(Motion.hold(1000))
      yield* TestClock.adjust(100)
      return (yield* across) - from
    }).pipe(Effect.provide(FrameClock.layerFixed(10)))

  it.effect("is what the screen saw as it was cut", () =>
    Effect.gen(function*() {
      // 100 px a second.
      expect(yield* after(() => Effect.void)).toBeCloseTo(100 * share(100, 400), 2)
    }))

  it.effect("is none for a player that stood still, and none where less motion is asked for", () =>
    Effect.gen(function*() {
      expect(yield* after((player) => player.pause)).toBe(0)
      expect(yield* after(() => Effect.void).pipe(Effect.provide(Preferences.layerStatic(true)))).toBe(0)
    }))
})
