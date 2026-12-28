/**
 * A timeline or a transition as one of a film's cast: how long it lasts there, and that a film, which has a camera of its
 * own, draws it as the timeline's camera framed it. The camera comes onto `c`, 50 by 70 about (265, 55), which fits a
 * frame of 400 by 200 at 200 / 70 px to one.
 */
import * as Transition from "@effect-diagram/morph/Transition"
import * as Film from "@effect-diagram/motion/Film"
import * as Motion from "@effect-diagram/motion/Motion"
import * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import { box, drawnAs, rounded, uneven } from "./boxes.ts"

const film = (source: Motion.Timeline | Transition.Transition) =>
  Film.make({ cast: [Film.cast(source, "t")], width: 400, height: 200 })

/** Where a film draws `b`, 60 by 30 about (130, 85) in the scene, once its timeline's camera is on `c`. */
const framed = (scene: Scene.Scene, id = "b") => {
  const near = Motion.add(
    Motion.add(Motion.empty, Motion.show(scene)),
    Motion.camera({ focus: "c", padding: 0, duration: 100 })
  )
  return Effect.map(Film.frame(film(near), near.durationMs), (frame) => drawnAs(frame.scene, `t/${id}`))
}

/** At this many px to one, this far from the middle of the frame. */
const drawn = (zoom: number, dx: number, dy: number) => ({
  at: [rounded(200 + dx * zoom), rounded(100 + dy * zoom)],
  size: [rounded(60 * zoom), rounded(30 * zoom)],
  turn: 0,
  opacity: 1
})

describe("a timeline's camera in a film", () => {
  const near = 200 / 70
  const c = box("c", 240, 20, 50, 70)
  const b = box("b", 100, 70, 60, 30)
  const over = (group: Omit<Scene.Group, "id">) =>
    Scene.group(Scene.overlay(Scene.empty(400, 200), [c]), { id: "g", ...group }, [b])

  it.effect("frames marks in no group", () =>
    Effect.gen(function*() {
      expect(yield* framed(uneven)).toEqual(drawn(near, -135, 30))
      expect((yield* framed(uneven, "c"))?.at).toEqual([200, 100])
    }))

  it.effect("frames a group that says nothing of it, with what the group does itself", () =>
    Effect.gen(function*() {
      expect(yield* framed(over({}))).toEqual(drawn(near, -135, 30))
      expect(yield* framed(over({ transform: [1, 0, 0, 1, 20, -5] }))).toEqual(drawn(near, -115, 25))
    }))

  it.effect("leaves a group on the screen, or one that takes none of it, where it is", () =>
    Effect.gen(function*() {
      const still = { at: [130, 85], size: [60, 30], turn: 0, opacity: 1 }
      expect(yield* framed(over({ space: "viewport" }))).toEqual(still)
      expect(yield* framed(over({ parallax: 0 }))).toEqual(still)
    }))

  it.effect("frames a group inside another by what the outer one takes of it", () =>
    Effect.gen(function*() {
      const nested = (outer: Omit<Scene.Group, "id">) => {
        const scene = Scene.group(over({}), { id: "outer", ...outer }, [])
        return {
          ...scene,
          groups: Array.map(scene.groups ?? [], (g) => g.id === "g" ? { ...g, parent: "outer", parallax: 3 } : g)
        }
      }
      expect(yield* framed(nested({}))).toEqual(drawn(near, -135, 30))
      expect((yield* framed(nested({ space: "viewport" })))?.at).toEqual([130, 85])
    }))
})

describe("in a film, a timeline", () => {
  const long = (ms: number) => Motion.add(Motion.empty, Motion.show(uneven)).pipe(Motion.add(Motion.hold(ms)))

  it("lasts as long as it does itself, down to none", () => {
    const lasts = (source: Motion.Timeline | Transition.Transition) =>
      Duration.toMillis(film(source).cast[0]?.duration ?? Duration.infinity)
    const moved = (duration: number) =>
      Transition.between(uneven, Scene.translate(uneven, { x: 9, y: 4 }), { duration })
    expect([lasts(Motion.empty), lasts(long(1)), lasts(long(250)), lasts(moved(1)), lasts(moved(70))]).toEqual([
      0,
      1,
      250,
      1,
      70
    ])
  })
})
