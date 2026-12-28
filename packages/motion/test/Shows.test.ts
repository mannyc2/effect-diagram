/**
 * Scenes shown one after another: how long each change takes, what is there before the first and after the last, a scene
 * built up part by part, and the times a timeline is asked for. `a` is a box whose middle goes from 30 across to 130 and
 * 330, 40 down.
 */
import * as Transition from "@effect-diagram/morph/Transition"
import * as Motion from "@effect-diagram/motion/Motion"
import * as Position from "@effect-diagram/motion/Position"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Viewport from "@effect-diagram/scene/Viewport"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import { pipe } from "effect/Function"
import * as Stream from "effect/Stream"
import { box, drawnAs, lengthOf, middleOf, opacityOf } from "./boxes.ts"

const at = (x: number) => Scene.overlay(Scene.empty(400, 200), [box("a", x, 30, 40, 20)])
const left = at(10)
const middle = at(110)
const right = at(310)
const across = (tl: Motion.Timeline, ...times: ReadonlyArray<number>) =>
  Array.map(times, (t) => middleOf(tl.sample(t), "a")?.[0])
const windows = (tl: Motion.Timeline) => Array.map(Motion.windows(tl), (w) => [w.start, w.end])
const even = { curve: "linear" } as const

describe("a show", () => {
  it("is there at once when it is the first, and by its transition from the one before after that", () => {
    const tl = pipe(
      Motion.empty,
      Motion.add(Motion.show(left, { duration: 500 })),
      Motion.add(Motion.hold(100)),
      Motion.add(Motion.show(middle, { duration: 400, transition: even })),
      Motion.add(Motion.show(right, { transition: even }))
    )
    // The one that says nothing takes 200 ms.
    expect(windows(tl)).toEqual([[0, 0], [0, 100], [100, 500], [500, 700]])
    expect(across(tl, 0, 100, 200, 300, 500, 600, 700, 9000)).toEqual([30, 30, 55, 80, 130, 230, 330, 330])
  })

  it("is the transition its options say, and lasts as long as its own duration over its transition's", () => {
    const transition = { duration: 400, curve: "ease-in", stagger: 30 } as const
    const shown = (options: Parameters<typeof Motion.show>[1]) =>
      Motion.add(Motion.add(Motion.empty, Motion.show(left)), Motion.show(right, options))
    const between = Transition.between(left, right, transition)
    for (const time of [60, 250, 390]) expect(shown({ transition }).sample(time)).toEqual(between.sample(time))
    expect(shown({ transition }).durationMs).toBe(400)
    expect(shown({ duration: "0.1 seconds", transition }).durationMs).toBe(100)
  })

  it("cuts to its scene where its transition takes no time", () => {
    const tl = pipe(
      Motion.empty,
      Motion.add(Motion.show(left)),
      Motion.add(Motion.hold(100)),
      Motion.add(
        Motion.show(right, { duration: 0 })
      )
    )
    expect(across(tl, 99.9, 100)).toEqual([30, 330])
  })

  it("comes from the show before it in time, whatever the order they are given in", () => {
    const tl = Motion.timeline([
      { _tag: "Show", scene: left },
      { _tag: "Show", scene: right, transition: { duration: 100, ...even }, start: { _tag: "At", time: 500 } },
      { _tag: "Show", scene: middle, transition: { duration: 100, ...even }, start: { _tag: "At", time: 200 } }
    ])
    expect(across(tl, 100, 250, 400, 550, 600)).toEqual([30, 80, 130, 230, 330])
  })

  it("starts from where the change before it was going when it cuts in", () => {
    const tl = Motion.timeline([
      { _tag: "Show", scene: left },
      { _tag: "Show", scene: middle, transition: { duration: 400, ...even } },
      { _tag: "Show", scene: right, transition: { duration: 100, ...even }, start: { _tag: "At", time: 200 } }
    ])
    expect(across(tl, 100, 199.9999, 200, 250, 300)).toEqual([55, 80, 130, 230, 330])
  })

  it("morphs one scene into another: the first, then the second by the transition given", () => {
    const tl = Motion.add(
      Motion.add(Motion.empty, Motion.show(right)),
      Motion.morph(left, middle, { duration: 400, ...even })
    )
    expect(windows(tl)).toEqual([[0, 0], [0, 200], [200, 600]])
    expect(across(tl, 0, 200, 300, 600)).toEqual([330, 30, 55, 130])
  })
})

describe("where nothing is shown", () => {
  const late: ReadonlyArray<Motion.Step> = [{ _tag: "Show", scene: left, start: { _tag: "At", time: 100 } }]

  it("a timeline is empty until its first show starts, of its viewport's size or none", () => {
    const tl = Motion.timeline(late)
    expect([tl.sample(99).marks, tl.sample(99).width, tl.sample(99).height]).toEqual([[], 0, 0])
    expect(tl.sample(100)).toBe(left)
    const held = Motion.timeline(late, { viewport: Viewport.make({ width: 640, height: 360 }) }).sample(99)
    expect([held.marks, held.width, held.height]).toEqual([[], 640, 360])
  })

  it("a timeline of nothing lasts no time and draws nothing", () => {
    expect([Motion.empty.durationMs, Motion.empty.steps, Motion.empty.problems]).toEqual([0, [], []])
    expect([Motion.empty.sample(0).marks, Motion.empty.sample(50).width]).toEqual([[], 0])
    expect(Motion.windows(Motion.empty)).toEqual([])
  })
})

describe("a build", () => {
  // Given from the last to the first: it is the reading order that counts, across and then down.
  const parts = Scene.overlay(Scene.empty(400, 200), [
    { ...box("3", 10, 120, 40, 20), part: "nodes/c" },
    { ...box("2", 200, 10, 60, 30), part: "nodes/b" },
    { ...box("1", 10, 10, 40, 20), part: "nodes/a" },
    {
      _tag: "Path",
      id: "4",
      part: "edges/ab",
      role: "edge",
      outline: Scene.polyline([{ x: 50, y: 170 }, { x: 250, y: 170 }])
    }
  ])
  const shown = (tl: Motion.Timeline, time: number) =>
    Array.map(["1", "2", "3"], (id) => opacityOf(tl.sample(time), id) ?? 0)

  it("shows each part in reading order, 400 ms each, on the scene as it is drawn at the end", () => {
    const tl = Motion.build(parts, { order: undefined })
    expect(tl.durationMs).toBe(1600)
    expect(Array.map([0, 100, 400, 600, 900, 1200], (t) => shown(tl, t))).toEqual([
      [0, 0, 0],
      [0.25, 0, 0],
      [1, 0, 0],
      [1, 0.5, 0],
      [1, 1, 0.25],
      [1, 1, 1]
    ])
    expect(tl.sample(1600)).toEqual(parts)
    // Nothing jumps: what shows is where it ends.
    expect(drawnAs(tl.sample(100), "1")?.at).toEqual([30, 20])
    // Its line grows from its start.
    expect(lengthOf(tl.sample(1300), "4")).toBe(50)
  })

  it("in the order, at the pace and by the preset it is given; a part it does not name is there from the start", () => {
    const tl = pipe(parts, Motion.build({ order: ["nodes/c", "nodes/a"], step: "0.1 seconds", preset: "rise" }))
    expect(windows(tl)).toEqual([[0, 0], [0, 100], [100, 200]])
    expect(Array.map([50, 100, 150], (t) => shown(tl, t))).toEqual([[0, 1, 0.5], [0, 1, 1], [0.5, 1, 1]])
    // It comes from below.
    expect(drawnAs(tl.sample(0), "3")?.at).toEqual([30, 130 + 24])
  })
})

describe("a timeline is asked", () => {
  const tl = pipe(
    Motion.empty,
    Motion.add(Motion.show(left)),
    Motion.add(Motion.show(right, { duration: 300, transition: even }))
  )
  const where = (scene: Scene.Scene) => middleOf(scene, "a")?.[0]

  it("for a duration by at, for ms by sample, and for a whole frame at an exact rate by atFrame", () => {
    expect([where(tl.at(100)), where(tl.at("0.2 seconds")), where(tl.at(Duration.millis(150)))]).toEqual([
      130,
      230,
      180
    ])
    expect(where(tl.sample(75))).toBe(105)
    // Frame 6 at 30 a second is at 200 ms; at 30000/1001 it is at 200.2.
    expect(where(tl.atFrame(6, 30))).toBe(230)
    expect(where(tl.atFrame(6, [30000, 1001]))).toBe(230.2)
    expect([where(tl.atFrame(5.4, 50)), where(tl.atFrame(5.6, 50))]).toEqual([130, 150])
  })

  it("before its start and past its end for how it is there, and for a time that is none for its start", () => {
    expect(Array.map([-50, NaN, 300, 301, Infinity], (t) => where(tl.sample(t)))).toEqual([30, 30, 330, 330, 330])
    expect(() => tl.at(NaN)).toThrow("not a offset duration: NaN")
  })

  it("for its length and its viewport", () => {
    const wide = Viewport.make({ width: 800, height: 600 })
    expect([tl.durationMs, Duration.toMillis(tl.duration), tl.viewport]).toEqual([300, 300, undefined])
    expect(Motion.inViewport(tl, wide).viewport).toBe(wide)
    expect(pipe(tl, Motion.inViewport(wide)).sample(0)).toMatchObject({ width: 800, height: 600 })
  })

  it.effect("for frames at a rate, each at its own time up to the one that shows its end", () =>
    Effect.gen(function*() {
      const pulled = (options: Motion.FramesOptions) =>
        Effect.map(
          Stream.runCollect(Motion.frames(tl, { paced: false, ...options })),
          (scenes) => Array.map(scenes, where)
        )
      // Every 100 ms: 0, 100, 200, 300. Every 125: the last, at 375, is the first past its end.
      expect(yield* pulled({ fps: 10 })).toEqual([30, 130, 230, 330])
      expect(yield* pulled({ fps: [5, 0.5] })).toEqual([30, 130, 230, 330])
      expect(yield* pulled({ fps: 8 })).toEqual([30, 155, 280, 330])
      // Sixty a second unless told: 18 of them in 300 ms, and the first.
      expect((yield* pulled({})).length).toBe(19)
      // One a second, and no fewer for a rate under one.
      const slow = Motion.timeline([
        { _tag: "Show", scene: left },
        { _tag: "Show", scene: right, transition: { duration: 2000, ...even } }
      ])
      for (const fps of [1, 0.4]) {
        const seconds = yield* Stream.runCollect(Motion.frames(slow, { paced: false, fps }))
        expect(Array.map(seconds, where), `${fps} a second`).toEqual([30, 180, 330])
      }
    }))

  it.effect("for the times of any stream, in the order they come", () =>
    Effect.gen(function*() {
      const scenes = yield* Stream.runCollect(Motion.play(tl, Stream.make(300, 0, 150)))
      expect(Array.map(scenes, where)).toEqual([330, 30, 180])
      expect(yield* Stream.runCollect(pipe(tl, Motion.play(Stream.make(75))))).toEqual([tl.sample(75)])
    }))
})

describe("a timeline or a clip as a value", () => {
  const tl = pipe(
    Motion.empty,
    Motion.add(Motion.show(left)),
    Motion.add(Motion.hold(100)),
    Motion.label("then"),
    Motion.add(Motion.hold(50), Position.atLabel("nowhere"))
  )

  it("is told from anything else", () => {
    const others = [undefined, null, 1, "timeline", {}, [], left, { durationMs: 1, sample: () => left }]
    expect([Motion.isTimeline(tl), Motion.isClip(tl)]).toEqual([true, false])
    expect([Motion.isTimeline(Motion.hold(1)), Motion.isClip(Motion.hold(1))]).toEqual([false, true])
    for (const other of others) expect([Motion.isTimeline(other), Motion.isClip(other)]).toEqual([false, false])
  })

  it("is written in short: its length, its steps, its labels and how many problems it has", () => {
    const short = { _id: "Timeline", durationMs: 150, steps: 4, labels: { then: 100 }, problems: 1 }
    expect(JSON.parse(JSON.stringify(tl))).toEqual(short)
    expect(JSON.parse(tl.toString())).toEqual(short)
    expect(JSON.parse(JSON.stringify(Motion.hold(100)))).toEqual({ _id: "Clip", id: "hold", durationMs: 100 })
  })

  it("keeps its steps as they were given, and none added later to the list", () => {
    const steps: Array<Motion.Step> = [{ _tag: "Show", scene: left }, { _tag: "Hold", duration: 100 }]
    const made = Motion.timeline(steps)
    steps.push({ _tag: "Hold", duration: 400 })
    expect([made.steps.length, made.durationMs]).toEqual([2, 100])
  })

  it("is not changed by what is added to it", () => {
    const more = Motion.add(tl, Motion.hold(1000))
    expect([tl.durationMs, more.durationMs]).toEqual([150, 1150])
  })
})
