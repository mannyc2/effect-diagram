/**
 * What `Motion.animate` has a target at: its keyframes' places in the time, what each says and leaves out, the curve
 * between two, and how a second animation meets the first. `a` is 40 by 20 about (30, 40); an animation lasts 400 ms
 * along an even curve unless told otherwise, so half the way to a keyframe is half its value.
 */
import * as Curve from "@effect-diagram/morph/Curve"
import * as Motion from "@effect-diagram/motion/Motion"
import * as Position from "@effect-diagram/motion/Position"
import * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import { pipe } from "effect/Function"
import * as Struct from "effect/Struct"
import { drawnAs, holderOf, lengthOf, line, middleOf, rounded, uneven } from "./boxes.ts"

const scene = Scene.overlay(uneven, [line])
const shown = pipe(Motion.empty, Motion.add(Motion.show(scene)))
type Options = Partial<Parameters<typeof Motion.animate>[2]>

const animated = (keyframes: ReadonlyArray<Motion.Keyframe>, options: Options = {}, target = "a") =>
  Motion.add(shown, Motion.animate(target, keyframes, { duration: 400, curve: "linear", ...options }))

/** How far right of its place `a` is at each time. */
const across = (tl: Motion.Timeline, ...times: ReadonlyArray<number>) =>
  Array.map(times, (t) => rounded((middleOf(tl.sample(t), "a")?.[0] ?? NaN) - 30))
const x = (by: number, more: Omit<Motion.Keyframe, "pose"> = {}): Motion.Keyframe => ({ pose: { x: by }, ...more })

describe("a keyframe's time", () => {
  const cases: ReadonlyArray<
    readonly [name: string, ReadonlyArray<Motion.Keyframe>, times: ReadonlyArray<number>, across: ReadonlyArray<number>]
  > = [
    ["is the end, for one that gives none", [x(80)], [0, 100, 400, 900], [0, 20, 80, 80]],
    ["is spread evenly, each after a like stretch from the start", [x(40), x(100)], [100, 200, 300, 400], [
      20,
      40,
      70,
      100
    ]],
    ["is spread from the start on where the first is at 0", [x(10, { at: 0 }), x(50), x(20)], [0, 100, 200, 300, 400], [
      10,
      30,
      50,
      35,
      20
    ]],
    ["is its share of the clip", [x(40, { at: 0.25 }), x(100, { at: 1 })], [50, 100, 250, 400], [20, 40, 70, 100]],
    ["holds what it says from the last on", [x(40, { at: 0.5 })], [100, 200, 300, 400], [20, 40, 40, 40]],
    ["is the start for one alone at 0", [x(40, { at: 0 })], [0, 100, 400], [40, 40, 40]],
    // The second is told for before the first: it comes with it, at once.
    ["is never before the one before it", [x(60, { at: 0.75 }), x(100, { at: 0.5 })], [150, 300, 301], [30, 60, 100]],
    ["is kept inside the clip", [x(40, { at: -1 }), x(80, { at: 3 })], [0, 200, 400], [40, 60, 80]]
  ]
  for (const [name, keyframes, times, expected] of cases) {
    it(name, () => {
      expect(across(animated(keyframes), ...times)).toEqual(expected)
    })
  }

  it("is its clip's start for a clip of no length", () => {
    expect(across(animated([x(40), x(80)], { duration: 0 }), 0, 1)).toEqual([80, 80])
  })
})

describe("what a keyframe says", () => {
  it("poses its target about the middle of its box: moved, sized and turned", () => {
    const tl = animated([{ pose: { x: 20, y: -10, scale: [3, 2], rotate: 90 } }])
    expect(drawnAs(tl.sample(200), "a")).toEqual({ at: [40, 35], size: [80, 30], turn: 45, opacity: 1 })
    // The others stay.
    expect(middleOf(tl.sample(200), "b")).toEqual([130, 85])
  })

  it("poses it about another point where it names one", () => {
    // Half as large about its left edge, 20 px from its middle.
    expect(middleOf(animated([{ pose: { scale: 0.5, origin: "left" } }]).sample(400), "a")).toEqual([20, 40])
  })

  it("is carried on by the ones after that leave it out, a pose number by number", () => {
    const tl = animated([{ pose: { x: 40 }, opacity: 0.5 }, { pose: { y: -20 } }, { pose: { rotate: 8 } }, {
      opacity: 1
    }])
    expect(drawnAs(tl.sample(300), "a")).toEqual({ at: [70, 20], size: [40, 20], turn: 8, opacity: 0.5 })
    expect(drawnAs(tl.sample(350), "a")).toEqual({ at: [70, 20], size: [40, 20], turn: 8, opacity: 0.75 })
  })

  it("comes from how the target is drawn where none before says it", () => {
    const tl = animated([x(40), { opacity: 0 }])
    expect(Array.map([100, 200, 300, 400], (t) => drawnAs(tl.sample(t), "a")?.opacity)).toEqual([1, 1, 0.5, 0])
  })

  it("draws a line to a share of its length, from its start", () => {
    // 300 px long.
    const tl = animated([{ trim: 0.5 }, { trim: 0.1 }], {}, "line")
    expect(Array.map([0, 100, 200, 300, 400], (t) => lengthOf(tl.sample(t), "line"))).toEqual([300, 225, 150, 90, 30])
  })

  it("is kept to what can be drawn", () => {
    const at = (keyframe: Motion.Keyframe, target = "a") => animated([keyframe], {}, target).sample(400)
    expect(drawnAs(at({ opacity: 2 }), "a")?.opacity).toBe(1)
    expect(drawnAs(at({ opacity: -1 }), "a")?.opacity).toBe(0)
    expect(holderOf(at({ blur: -4 }), "a")?.effect).toBeUndefined()
    expect(lengthOf(at({ trim: -1 }, "line"), "line")).toBe(0)
    expect(lengthOf(at({ trim: 4 }, "line"), "line")).toBe(300)
  })

  it("moves all a group holds as one, about the middle of what it holds", () => {
    // `a` and `b` lie from (10, 30) to (160, 100), so about (85, 65).
    const grouped = {
      ...scene,
      groups: [{ id: "both" }],
      marks: Array.map(scene.marks, (m) => (m.id === "a" || m.id === "b" ? { ...m, group: "both" } : m))
    }
    const tl = Motion.add(
      Motion.add(Motion.empty, Motion.show(grouped)),
      Motion.animate("both", [{ pose: { scale: 0.5 } }], { duration: 400 })
    ).sample(400)
    expect(Array.map(["a", "b", "c"], (id) => middleOf(tl, id))).toEqual([[57.5, 52.5], [107.5, 75], [265, 55]])
  })
})

describe("the way to a keyframe", () => {
  it("is its own curve's, else the clip's, else ease-in-out", () => {
    // In two steps: nothing, then half the way from the middle on, then all of it.
    const twoSteps: Motion.Curve = { _tag: "Steps", count: 2 }
    const own = animated([x(100, { curve: twoSteps }), x(200)])
    expect(across(own, 80, 150, 200, 250, 300)).toEqual([0, 50, 100, 125, 150])
    expect(across(animated([x(100)], { curve: twoSteps }), 199, 200, 399, 400)).toEqual([0, 50, 50, 100])
    const plain = animated([x(100)], { curve: undefined })
    expect(across(plain, 100, 300)).toEqual(Array.map([0.25, 0.75], (s) => rounded(100 * Curve.easeInOut.sample(s))))
  })

  it("is past it and back along a curve that overshoots, for a place but not for an opacity", () => {
    const over: Motion.Curve = Curve.custom((s) => (s < 1 ? 1.5 : 1))
    const tl = animated([{ pose: { x: 100 }, opacity: 0.5 }], { curve: over })
    expect(across(tl, 200, 400)).toEqual([150, 100])
    expect(drawnAs(tl.sample(200), "a")?.opacity).toBe(0.5)
  })
})

/** `a` 100 px to the right and half as opaque by 400 ms, and a second animation from 200 ms on, 200 long. */
const meeting = (second: ReadonlyArray<Motion.Keyframe>, how: Options = {}, first: Motion.Keyframe = {}) =>
  Motion.add(
    animated([{ pose: { x: 100 }, opacity: 0.5, ...first }]),
    Motion.animate("a", second, { duration: 200, curve: "linear", ...how }),
    Position.at(200)
  )
const opacities = (tl: Motion.Timeline, ...times: ReadonlyArray<number>) =>
  Array.map(times, (t) => drawnAs(tl.sample(t), "a")?.opacity)

describe("a second animation of a target", () => {
  it("goes on from where the first has it, and ends where it says itself", () => {
    // At 300 the first would have it at 75; half the way from there to 20.
    expect(across(meeting([x(20)]), 100, 200, 300, 400, 900)).toEqual([25, 50, 47.5, 20, 20])
  })

  it("begins where it says itself when its first keyframe is at 0", () => {
    expect(across(meeting([x(10, { at: 0 }), x(20)]), 199.999, 200, 300, 400)).toEqual([50, 10, 15, 20])
  })

  it("leaves the first what it does not write", () => {
    const tl = meeting([x(20)])
    expect(opacities(tl, 200, 300, 400)).toEqual([0.75, 0.625, 0.5])
    const faded = meeting([{ opacity: 1 }])
    expect(across(faded, 200, 300, 400)).toEqual([50, 75, 100])
    expect(opacities(faded, 200, 400)).toEqual([0.75, 1])
  })

  it("lays its change over the first's when it adds: moves added, sizes and opacities multiplied, blurs as squares", () => {
    for (const composite of ["add", "accumulate"] as const) {
      const tl = meeting([{ pose: { x: 20, scale: 3 }, opacity: 0.5, blur: 4 }], { composite }, {
        pose: { x: 100, scale: 0.5 },
        blur: 3
      })
      expect(across(tl, 300, 400)).toEqual([85, 120])
      expect(drawnAs(tl.sample(400), "a"), composite).toMatchObject({ size: [60, 30], opacity: 0.25 })
    }
    // Two lines drawn in part: half of the first's half.
    const drawn = Motion.add(
      animated([{ trim: 0.5 }], {}, "line"),
      Motion.animate("line", [{ trim: 0.5 }], { duration: 200, composite: "add" })
    )
    expect(lengthOf(drawn.sample(600), "line")).toBe(75)
  })

  it("meets the first as it is told where it is added, over what it says itself, alone or in a clip of several", () => {
    const own = { duration: 200, curve: "linear", composite: "replace", overwrite: "none" } as const
    const second = Motion.animate("a", [{ pose: { x: 20 }, opacity: 0.8 }], own)
    for (const clip of [second, Motion.all([Motion.hold(10), Motion.seq([second])])]) {
      const added = (how: Parameters<typeof Motion.add>[3]) =>
        Motion.add(animated([{ pose: { x: 100 }, opacity: 0.5 }]), clip, Position.at(200), how)
      const adds = added({ composite: "add" })
      expect([across(adds, 300, 400), opacities(adds, 400), adds.problems]).toEqual([[85, 120], [0.4], []])
      // What it takes over it goes on from: at 300 half the way from 75 to 20.
      const over = added({ composite: "add", overwrite: "all" })
      expect([across(over, 300, 400), opacities(over, 400), over.problems]).toEqual([[47.5, 20], [0.8], []])
      expect(added({ overwrite: "auto" }).problems).toEqual([])
      expect(added({})).toMatchObject({ problems: [{ code: "motion/overlap" }] })
    }
  })

  it("takes from the first what it writes by `auto`, and all the first wrote by `all`", () => {
    const auto = meeting([{ opacity: 1 }], { composite: "add", overwrite: "auto" })
    expect([across(auto, 300, 400), opacities(auto, 400)]).toEqual([[75, 100], [1]])
    const all = meeting([{ opacity: 1 }], { composite: "add", overwrite: "all" })
    expect([across(all, 199, 300, 400), opacities(all, 400)]).toEqual([[49.75, 0, 0], [1]])
  })

  it("is told as a problem only where both write one thing at one time and none says how they meet", () => {
    const told = (tl: Motion.Timeline) => Array.map(tl.problems, Struct.get("message"))
    const [one, ...others] = meeting([x(20)]).problems
    expect(others).toEqual([])
    // At the later one, which is the one to say how: the third step given.
    expect([one?.code, one?.at]).toEqual(["motion/overlap", "/steps/2"])
    expect(one?.message).toContain("both replace the pose of a from 200 to 400 ms")
    expect(told(meeting([{ opacity: 1, pose: { y: 4 } }]))[0]).toContain("replace the pose and opacity of a from 200")
    // A thing of its own; said how; another target; one after the other.
    expect(told(meeting([{ blur: 4 }]))).toEqual([])
    expect(told(meeting([x(20)], { overwrite: "auto" }))).toEqual([])
    expect(told(meeting([x(20)], { overwrite: "all" }))).toEqual([])
    expect(told(meeting([x(20)], { composite: "add" }))).toEqual([])
    const next = (target: string, at: number) =>
      Motion.add(animated([x(100)]), Motion.animate(target, [x(20)], { duration: 200 }), Position.at(at))
    expect(told(next("b", 200))).toEqual([])
    expect(told(next("a", 400))).toEqual([])
    expect(told(next("a", 399))[0]).toContain("from 399 to 400 ms")
  })
})

describe("two animations written as steps that say nothing of how they meet", () => {
  const step = (by: number, time: number, duration: number): Motion.Step => ({
    _tag: "Animate",
    targets: ["a"],
    duration,
    curve: "linear",
    keyframes: [x(by)],
    start: { _tag: "At", time }
  })
  const steps = (...list: ReadonlyArray<Motion.Step>) => Motion.timeline([{ _tag: "Show", scene }, ...list])

  it("add up when one is over before the other starts", () => {
    const tl = steps(step(100, 0, 200), step(20, 200, 200))
    expect(across(tl, 200, 300, 400)).toEqual([100, 110, 120])
    expect(tl.problems).toEqual([])
  })

  it("have the later win, and the timeline say so, when they play at once", () => {
    const tl = steps(step(100, 0, 400), step(20, 200, 200))
    expect(across(tl, 200, 400)).toEqual([50, 20])
    expect(Array.map(tl.problems, Struct.get("code"))).toEqual(["motion/overlap"])
  })
})
