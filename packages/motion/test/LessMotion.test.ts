/**
 * What a timeline keeps in its reduced form: every clip has its window and its end, what moves is there at once or fades
 * in 150 ms (or as long as it is told), and what only fades stays as it was. `a` is 40 by 20 about (30, 40).
 */
import * as Transition from "@effect-diagram/morph/Transition"
import * as Motion from "@effect-diagram/motion/Motion"
import * as Position from "@effect-diagram/motion/Position"
import * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import type * as Duration from "effect/Duration"
import { pipe } from "effect/Function"
import { box, drawnAs, lengthOf, line, middleOf, opacityOf, rounded, uneven } from "./boxes.ts"

const scene = Scene.overlay(uneven, [line])
const played = (clip: Motion.Clip) => Motion.add(Motion.add(Motion.empty, Motion.show(scene)), clip)
const calm = (clip: Motion.Clip, options?: { readonly fade?: Duration.Input | undefined }) =>
  Motion.reduced(played(clip), options)
const whole = { at: [30, 40], size: [40, 20], turn: 0, opacity: 1 }
/** How much of a mark shows at each time, none where it is not there. */
const shown = (tl: Motion.Timeline, id: string, ...times: ReadonlyArray<number>) =>
  Array.map(times, (t) => {
    const opacity = opacityOf(tl.sample(t), id)
    return opacity === undefined ? undefined : rounded(opacity)
  })

describe("for less motion a target", () => {
  it("that would come moving fades in where it stands, in 150 ms from its start", () => {
    const tl = calm(Motion.reveal("a", { duration: 400, preset: "slap" }))
    expect(drawnAs(tl.sample(75), "a")).toEqual({ ...whole, opacity: 0.5 })
    expect(shown(tl, "a", 0, 15, 150, 400)).toEqual([0, 0.1, 1, 1])
  })

  it("does so in the time it is told, and in no more than its clip has", () => {
    const rise = (duration: number, fade?: Duration.Input) =>
      calm(Motion.reveal("a", { duration, preset: "rise" }), { fade })
    expect(shown(rise(400, 40), "a", 10, 40)).toEqual([0.25, 1])
    expect(shown(rise(400, "0.2 seconds"), "a", 50, 200)).toEqual([0.25, 1])
    expect(shown(rise(100), "a", 25, 100)).toEqual([0.25, 1])
    expect(shown(rise(400, 0), "a", 0)).toEqual([1])
    // One that starts at 300 ms and has 100.
    const reveal = Motion.reveal("a", { duration: 100, preset: "rise" })
    const late = Motion.reduced(Motion.add(Motion.add(Motion.empty, Motion.show(scene)), reveal, Position.at(300)))
    expect(shown(late, "a", 325, 400)).toEqual([0.25, 1])
  })

  it("that would leave moving fades out where it stands", () => {
    const tl = calm(Motion.hide("a", { duration: 400, preset: "drop" }))
    expect(drawnAs(tl.sample(30), "a")).toEqual({ ...whole, opacity: 0.8 })
    expect(shown(tl, "a", 0, 75, 150, 400)).toEqual([1, 0.5, undefined, undefined])
  })

  it("that only fades does so as it did, and a line does in place of being drawn", () => {
    expect(shown(calm(Motion.reveal("a", { duration: 400, preset: "fade" })), "a", 100, 200)).toEqual([0.25, 0.5])
    const drawn = calm(Motion.reveal("line", { duration: 400, preset: "draw" })).sample(100)
    expect([lengthOf(drawn, "line"), opacityOf(drawn, "line")]).toEqual([300, 0.25])
  })

  it("that is animated is where it ends at once, and its opacity goes on as it did", () => {
    const tl = calm(
      Motion.animate("a", [{ pose: { x: 50, scale: 2 }, opacity: 0.5 }, { pose: { y: 10 } }], {
        duration: 400,
        curve: "linear"
      })
    )
    const there = { at: [80, 50], size: [80, 40], turn: 0 }
    expect(drawnAs(tl.sample(0), "a")).toEqual({ ...there, opacity: 1 })
    expect(drawnAs(tl.sample(100), "a")).toEqual({ ...there, opacity: 0.75 })
    expect(drawnAs(tl.sample(400), "a")).toEqual({ ...there, opacity: 0.5 })
  })

  it("that is stressed is left as it is; a highlight still dims the rest", () => {
    for (const preset of ["pulse", "shake", "float", "tilt"] as const) {
      const at = calm(Motion.emphasis("a", preset, { duration: 400 })).sample(130)
      expect(at, preset).toEqual(scene)
    }
    const lit = calm(Motion.emphasis("a", "highlight", { duration: 400 })).sample(200)
    expect(drawnAs(lit, "a")).toEqual(whole)
    expect(rounded(opacityOf(lit, "b") ?? 0)).toBe(0.3)
  })

  it("that is sent along a path is at its end at once", () => {
    const tl = Motion.reduced(
      Motion.add(played(Motion.hold(100)), Motion.along("a", line.outline, { duration: 400 }))
    )
    expect(Array.map([99, 100, 500], (t) => middleOf(tl.sample(t), "a"))).toEqual([[30, 40], [320, 150], [320, 150]])
  })
})

describe("for less motion a camera", () => {
  it("is where it goes from its start, and home as soon as a show takes it there", () => {
    const next = Scene.overlay(Scene.empty(400, 200), [box("a", 10, 30, 40, 20)])
    const tl = Motion.reduced(pipe(
      played(Motion.hold(100)),
      Motion.add(Motion.camera({ focus: "a", zoom: 2, duration: 400 })),
      Motion.add(Motion.show(next, { duration: 300 }))
    ))
    expect(tl.sample(99).camera).toBeUndefined()
    // `a` in the middle, twice as large.
    for (const time of [100, 200, 499]) {
      expect(drawnAs(tl.sample(time), "a")).toEqual({ ...whole, at: [200, 100], size: [80, 40] })
    }
    expect(tl.sample(500).camera).toBeUndefined()
  })
})

describe("for less motion a show", () => {
  const moved = Scene.overlay(Scene.empty(400, 200), [box("a", 210, 30, 40, 20), line])

  it("is its transition's own reduced form, by the same fade", () => {
    const full = played(Motion.show(moved, { duration: 400 }))
    const own = Transition.between(scene, moved, { duration: 400 })
    for (const time of [50, 100, 149, 300]) {
      expect(Motion.reduced(full).sample(time)).toEqual(Transition.reduced(own, { fade: 150 }).sample(time))
      expect(Motion.reduced(full, { fade: 60 }).sample(time)).toEqual(
        Transition.reduced(own, { fade: 60 }).sample(time)
      )
    }
  })
})

describe("for less motion what is drawn over the scene", () => {
  const tick = (id: string) => () => [box(id, 0, 0, 10, 10)]
  const ids = (tl: Motion.Timeline, time: number) => Array.map(tl.sample(time).marks.slice(4), (m) => m.id)

  it("is its reduced form where it has one, else as it was; a flash and a frame round it are left out", () => {
    expect(ids(calm(Motion.overlay({ at: tick("full"), reduced: tick("still"), duration: 100 })), 50)).toEqual([
      "still"
    ])
    expect(ids(calm(Motion.overlay({ at: tick("full"), duration: 100 })), 50)).toEqual(["full"])
    expect(ids(played(Motion.passingFlash("a", { duration: 100 })), 50)).toHaveLength(1)
    expect(ids(calm(Motion.passingFlash("a", { duration: 100 })), 50)).toEqual([])
    expect(ids(calm(Motion.circumscribe("a", { duration: 100 })), 50)).toEqual([])
  })
})

describe("the reduced form of a timeline", () => {
  const full = pipe(
    played(Motion.reveal(["b", "c"], { duration: 200, preset: "pop", stagger: 50 })),
    Motion.label("in"),
    Motion.add(Motion.animate("a", [{ pose: { x: 40 }, opacity: 0.6 }], { duration: 300 }), Position.withPrev(20)),
    Motion.add(Motion.camera({ focus: ["a", "b"], duration: 100 })),
    Motion.add(Motion.hide("line", { duration: 100 })),
    Motion.add(Motion.hold(50))
  )

  it("has every clip and label where it was, and ends as the whole one does", () => {
    const tl = pipe(full, Motion.reduced())
    expect(Motion.windows(tl)).toEqual(Motion.windows(full))
    expect([...tl.labels]).toEqual([...full.labels])
    expect(tl.durationMs).toBe(full.durationMs)
    expect(tl.sample(full.durationMs)).toEqual(full.sample(full.durationMs))
  })

  it("stays reduced with what is added to it", () => {
    const tl = Motion.add(Motion.reduced(full), Motion.reveal("line", { duration: 400, preset: "rise" }))
    const start = full.durationMs
    expect(rounded(opacityOf(tl.sample(start + 75), "line") ?? 0)).toBe(0.5)
  })
})
