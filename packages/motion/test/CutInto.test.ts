/**
 * What an interrupt reads off the screen: a colour's speed with a place's, none for a mark that has only just come, and a
 * line drawn in part, which stays so and is what the next scene starts from. A mark goes on by its speed (per second)
 * times `0.1 · e^(−2.25)` s in the first 100 ms after a cut; ten frames a second on the `TestClock`.
 */
import * as FrameClock from "@effect-diagram/motion/FrameClock"
import * as Motion from "@effect-diagram/motion/Motion"
import * as Color from "@effect-diagram/scene/Color"
import * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Stream from "effect/Stream"
import * as TestClock from "effect/testing/TestClock"
import { box, drawnAs, lengthOf, line, markOf, uneven } from "./boxes.ts"

const share = 0.1 * Math.exp(-2.25)
const even = { curve: "linear" } as const

/** The frames of a player of these steps cut into at a time: the one at the cut, then those of the 400 ms after it. */
const cutInto = (steps: ReadonlyArray<Motion.Step>, at: number, next: Motion.Clip = Motion.hold(1000), fps = 10) =>
  Effect.gen(function*() {
    const player = yield* Motion.player(Motion.timeline(steps)).pipe(Effect.provide(FrameClock.layerFixed(fps)))
    yield* TestClock.adjust(at)
    yield* player.interrupt(next)
    const seen: Array<Scene.Scene> = []
    yield* Effect.forkScoped(Stream.runForEach(player.frames, (s) => Effect.sync(() => seen.push(s))))
    yield* Effect.yieldNow
    yield* TestClock.adjust(400)
    return seen
  })

describe("a change of colour cut into", () => {
  const filled = (x: number, fill: string) =>
    Scene.overlay(Scene.empty(400, 200), [
      { ...box("a", x, 30, 40, 20), paint: { fill } },
      { ...box("b", 100, 70, 60, 30), paint: { fill: Color.fromOklab(0.6, 0.03, 0.02) } }
    ])
  const fillOf = (scene: Scene.Scene, id: string) => markOf(scene, id)?.paint?.fill ?? ""

  it.effect("goes on in each part of the colour as the screen saw it go, and so does the place", () =>
    Effect.gen(function*() {
      // In 20 ms: 10 px, 0.5 lighter, 0.16 less red and 0.16 more yellow. A colour is written in 255 steps, so what is
      // read of it 4 ms apart is right to a tenth or so of that.
      const [cut = uneven, ...after] = yield* cutInto(
        [
          { _tag: "Show", scene: filled(10, Color.fromOklab(0.3, 0.08, -0.07)) },
          { _tag: "Show", scene: filled(20, Color.fromOklab(0.8, -0.08, 0.09)), transition: { duration: 20, ...even } }
        ],
        10,
        Motion.hold(1000),
        100
      )
      const later = after[9] ?? uneven
      const [l = 0, a = 0, b = 0] = Option.getOrElse(Color.toOklab(fillOf(later, "a")), (): ReadonlyArray<number> => [])
      expect(Math.abs(l - (0.55 + 25 * share))).toBeLessThan(0.03)
      expect(Math.abs(a - -8 * share)).toBeLessThan(0.03)
      expect(Math.abs(b - (0.01 + 8 * share))).toBeLessThan(0.03)
      expect(drawnAs(cut, "a")?.at).toEqual([35, 40])
      expect(drawnAs(later, "a")?.at[0]).toBeCloseTo(35 + 500 * share, 2)
      expect(fillOf(later, "b")).toBe(fillOf(cut, "b"))
    }))
})

describe("a mark that was not there a moment before a cut", () => {
  it.effect("stands where it is, and so does one that has only just been given its colour", () =>
    Effect.gen(function*() {
      // The second scene is there from 98 ms on; a speed is read from 4 ms before the cut, at 100.
      const next = Scene.overlay(Scene.empty(400, 200), [
        box("a", 10, 30, 40, 20),
        { ...box("b", 100, 70, 60, 30), paint: { fill: Color.fromOklab(0.6, 0.03, 0.02) } },
        box("d", 300, 100, 30, 10)
      ])
      const seen = yield* cutInto([
        { _tag: "Show", scene: uneven },
        { _tag: "Show", scene: next, transition: { duration: 0 }, start: { _tag: "At", time: 98 } },
        { _tag: "Hold", duration: 1000 }
      ], 100)
      expect(seen).toHaveLength(5)
      for (const frame of seen) expect(frame).toEqual(next)
    }))
})

describe("a mark that a scene shown at once has just moved", () => {
  const at = (x: number) => Scene.overlay(Scene.empty(400, 200), [box("a", x, 30, 40, 20)])
  const placesOf = (seen: ReadonlyArray<Scene.Scene>) => Array.map(seen, (s) => drawnAs(s, "a")?.at[0])
  const shownAt = (time: number): ReadonlyArray<Motion.Step> => [
    { _tag: "Show", scene: at(10) },
    { _tag: "Show", scene: at(110), transition: { duration: 0 }, start: { _tag: "At", time } }
  ]

  it.effect.each([98, 100])(
    "stands where it is when it is cut into at 100 ms: shown at %d ms",
    (time) =>
      Effect.gen(function*() {
        const seen = yield* cutInto([...shownAt(time), { _tag: "Hold", duration: 1000 }], 100)
        expect(placesOf(seen)).toEqual([130, 130, 130, 130, 130])
      })
  )

  it.effect("goes on by the speed it has had since", () =>
    Effect.gen(function*() {
      // From 98 ms on it goes 100 px in 100 ms: 2 px by the cut, and 1000 px a second.
      const [cut = uneven, next = uneven] = yield* cutInto(
        [...shownAt(98), { _tag: "Show", scene: at(210), transition: { duration: 100, ...even } }],
        100
      )
      expect(drawnAs(cut, "a")?.at[0]).toBeCloseTo(132, 6)
      expect(drawnAs(next, "a")?.at[0]).toBeCloseTo(132 + 1000 * share, 2)
    }))
})

describe("two scenes shown one after the other where a clip is cut", () => {
  it.effect("the second comes from the first, not from what was cut", () =>
    Effect.gen(function*() {
      const at = (x: number) => Scene.overlay(Scene.empty(400, 200), [box("a", x, 30, 40, 20)])
      const next = Motion.seq([
        Motion.show(at(110), { transition: { duration: 0 } }),
        Motion.show(at(310), { transition: { duration: 400, ...even } })
      ])
      const seen = yield* cutInto([{ _tag: "Show", scene: at(10) }, { _tag: "Hold", duration: 1000 }], 100, next)
      expect(Array.map(seen, (s) => drawnAs(s, "a")?.at[0])).toEqual([130, 180, 230, 280, 330])
    }))
})

describe("a line drawn in part when it is cut into", () => {
  // Of its 300 px half are left by 400 ms, and it is still from then on.
  const halved: ReadonlyArray<Motion.Step> = [
    { _tag: "Show", scene: Scene.overlay(uneven, [line]) },
    { _tag: "Animate", targets: ["line"], duration: 400, keyframes: [{ trim: 0.5 }], ...even },
    { _tag: "Hold", duration: 1000 }
  ]
  const lengths = (seen: ReadonlyArray<Scene.Scene>) => Array.map(seen, (s) => lengthOf(s, "line"))

  it.effect("stays as it is", () =>
    Effect.gen(function*() {
      expect(lengths(yield* cutInto(halved, 800))).toEqual([150, 150, 150, 150, 150])
    }))

  it.effect("is what the next scene's line starts from", () =>
    Effect.gen(function*() {
      const next = Motion.show(Scene.overlay(uneven, [line]), { transition: { duration: 400, ...even } })
      expect(lengths(yield* cutInto(halved, 800, next))).toEqual([150, 187.5, 225, 262.5, 300])
    }))
})
