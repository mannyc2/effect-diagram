/**
 * How targets enter and leave: the pose, the opacity, the cut and the blur each preset has a target in part way, read
 * from the frame. A reveal of 400 ms along an even curve is a tenth of its way at 40 ms, so of a pose it starts from
 * nine tenths are left, and of a fade that takes a share `s` of the time `0.1 / s` is done.
 */
import * as Curve from "@effect-diagram/morph/Curve"
import * as Motion from "@effect-diagram/motion/Motion"
import * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import { box, drawnAs, holderOf, lengthOf, line, markOf, middleOf, opacityOf, uneven } from "./boxes.ts"

type Entering = Partial<Omit<Extract<Motion.Step, { readonly _tag: "Reveal" }>, "_tag">>

/** `uneven` and a line, `a` revealed over the first 400 ms unless told otherwise. */
const entering = (more: Entering, options?: Motion.TimelineOptions) =>
  Motion.timeline([
    { _tag: "Show", scene: Scene.overlay(uneven, [line]) },
    { _tag: "Reveal", targets: ["a"], duration: 400, ...more }
  ], options)

/** The same, its targets leaving. */
const leaving = (more: Entering) =>
  Motion.timeline([
    { _tag: "Show", scene: Scene.overlay(uneven, [line]) },
    { _tag: "Hide", targets: ["a"], duration: 400, ...more }
  ])

const whole = { at: [30, 40], size: [40, 20], turn: 0, opacity: 1 }

describe("a tenth of the way in", () => {
  // `a` is 40 by 20 about (30, 40).
  const cases: ReadonlyArray<readonly [Motion.PresetName, drawn: Partial<typeof whole>]> = [
    ["fade", { opacity: 0.1 }],
    // Only a line is drawn; a box fades.
    ["draw", { opacity: 0.1 }],
    // From 0.6 of its size, 0.64 by now; shown in 0.35 of the time.
    ["pop", { size: [25.6, 12.8], opacity: 0.286 }],
    // From 1.45 of its size, 24 px up, turned 8 degrees; shown in a fifth of the time.
    ["slap", { at: [30, 18.4], size: [56.2, 28.1], turn: 7.2, opacity: 0.5 }],
    // From 1.6 of its size; shown in 0.15 of the time.
    ["stamp", { size: [61.6, 30.8], opacity: 0.667 }],
    // From 24 px below, from 24 above, from 40 to the left.
    ["rise", { at: [30, 61.6], opacity: 0.1 }],
    ["drop", { at: [30, 18.4], opacity: 0.1 }],
    ["slide", { at: [-6, 40], opacity: 0.1 }],
    // From no width, and from no height under its top edge at 30; shown in 0.3 of the time.
    ["flip", { size: [4, 20], opacity: 0.333 }],
    ["unroll", { at: [30, 31], size: [40, 2], opacity: 0.333 }],
    // Uncovered, not faded.
    ["wipe", {}]
  ]
  for (const [preset, drawn] of cases) {
    it(`${preset} has its target on the way from where it starts to how it is drawn`, () => {
      const tl = entering({ preset, curve: "linear" })
      expect(drawnAs(tl.sample(40), "a")).toEqual({ ...whole, ...drawn })
      expect(drawnAs(tl.sample(400), "a")).toEqual(whole)
      // The others are as drawn throughout.
      expect(drawnAs(tl.sample(40), "b")).toEqual({ at: [130, 85], size: [60, 30], turn: 0, opacity: 1 })
      // A hide has it there when a tenth is left.
      expect(drawnAs(leaving({ preset, curve: "linear" }).sample(360), "a")).toEqual({ ...whole, ...drawn })
    })
  }
})

describe("a preset goes along its own curve", () => {
  // Where a step names no curve: the way out by then of what starts 24 px off, or of the width it starts without.
  const cases: ReadonlyArray<readonly [Motion.PresetName, Curve.CurveSpec, out: (s: Scene.Scene) => number]> = [
    ["pop", "bouncy", (s) => ((drawnAs(s, "a")?.size[0] ?? 0) / 40 - 0.6) / 0.4],
    [
      "slap",
      { _tag: "Spring", frequency: 3.5, damping: 0.42, velocity: 4 },
      (s) => 1 + ((middleOf(s, "a")?.[1] ?? 0) - 40) / 24
    ],
    // The curve CSS sheets call "back in and out".
    [
      "stamp",
      { _tag: "Bezier", points: [0.68, -0.55, 0.265, 1.55] },
      (s) => (1.6 - (drawnAs(s, "a")?.size[0] ?? 0) / 40) / 0.6
    ],
    ["rise", "ease-out", (s) => 1 - ((middleOf(s, "a")?.[1] ?? 0) - 40) / 24],
    ["drop", "ease-out", (s) => 1 + ((middleOf(s, "a")?.[1] ?? 0) - 40) / 24],
    ["slide", "ease-out", (s) => 1 + ((middleOf(s, "a")?.[0] ?? 0) - 30) / 40],
    ["flip", "ease-out", (s) => (drawnAs(s, "a")?.size[0] ?? 0) / 40],
    ["unroll", "ease-out", (s) => (drawnAs(s, "a")?.size[1] ?? 0) / 20],
    ["draw", "linear", (s) => (lengthOf(s, "line") ?? 0) / 300]
  ]
  for (const [preset, curve, out] of cases) {
    it(`${preset}, where its step gives none`, () => {
      const tl = entering({ targets: ["a", "line"], preset })
      const own = Curve.fromSpec(curve)
      for (const x of [0.2, 0.5, 0.85]) expect(out(tl.sample(400 * x))).toBeCloseTo(own.sample(x, 400), 2)
    })
  }
})

describe("a wipe", () => {
  // `b` is 60 by 30 at (100, 70). What is cut out of it is wider by the same few px on each side, for its stroke.
  const cutOf = (wipe: "left" | "right" | "up" | "down", time: number) =>
    holderOf(
      entering({ targets: ["b"], preset: { _tag: "Pose", wipe, opacity: 1 }, curve: "linear" }).sample(time),
      "b"
    )?.clip
  const cut = (x: number, y: number, width: number, height: number) => ({ _tag: "Rect", x, y, width, height })

  it("uncovers its target the way it is named, from the far edge on", () => {
    // 68 by 38 with 4 px on each side; at 100 of 400 ms a quarter of it shows.
    expect(cutOf("right", 100)).toEqual(cut(96, 66, 17, 38))
    expect(cutOf("left", 100)).toEqual(cut(147, 66, 17, 38))
    expect(cutOf("down", 100)).toEqual(cut(96, 66, 68, 9.5))
    expect(cutOf("up", 100)).toEqual(cut(96, 94.5, 68, 9.5))
  })

  it("starts from nothing and is no cut once it is over", () => {
    expect(cutOf("right", 0)).toEqual(cut(96, 66, 0, 38))
    expect(cutOf("right", 400)).toBeUndefined()
  })
})

describe("a pose of one's own", () => {
  it("starts as blurred as it says, by quarter px, and is sharp at the end", () => {
    const tl = entering({ preset: { _tag: "Pose", blur: 10 }, curve: "linear" })
    const blurAt = (time: number) => {
      const scene = tl.sample(time)
      return Array.map(Array.ensure(holderOf(scene, "a")?.effect ?? []), (name) => scene.defs?.effects?.[name])
    }
    expect(blurAt(0)).toEqual([{ _tag: "Blur", radius: 10 }])
    // At 350 of 400 ms an eighth of it is left.
    expect(blurAt(350)).toEqual([{ _tag: "Blur", radius: 1.25 }])
    expect(blurAt(390)).toEqual([{ _tag: "Blur", radius: 0.25 }])
    expect(blurAt(400)).toEqual([])
    // The rest of the drawing is sharp.
    expect(holderOf(tl.sample(0), "b")).toBeUndefined()
  })

  it("fades from the opacity it says, over the share of the time it says, at an even pace", () => {
    const shown = (preset: Motion.PosePreset, ...times: ReadonlyArray<number>) => {
      const tl = entering({ preset, curve: "ease-in" })
      return Array.map(times, (t) => drawnAs(tl.sample(t), "a")?.opacity)
    }
    expect(shown({ _tag: "Pose" }, 0, 100, 300, 400)).toEqual([0, 0.25, 0.75, 1])
    expect(shown({ _tag: "Pose", opacity: 0.4 }, 0, 100, 300, 400)).toEqual([0.4, 0.55, 0.85, 1])
    expect(shown({ _tag: "Pose", opacity: 0.4, fade: 0.5 }, 0, 100, 200, 300)).toEqual([0.4, 0.7, 1, 1])
    // No time for it: it shows at once.
    expect(shown({ _tag: "Pose", fade: 0 }, 0, 100)).toEqual([1, 1])
  })

  it("turns and moves every other target the other way, where it says so: across, not down, and no smaller", () => {
    const from = { x: 10, y: 6, rotate: 4, scale: 0.5 }
    // `d` is 30 by 10, its middle at (335, 105).
    const scene = Scene.overlay(uneven, [box("d", 320, 100, 30, 10)])
    const four = ["a", "b", "c", "d"]
    const tl = (alternate: boolean) =>
      Motion.timeline([
        { _tag: "Show", scene },
        { _tag: "Reveal", targets: four, duration: 400, preset: { _tag: "Pose", from, alternate }, curve: "linear" }
      ]).sample(0)
    const all = (drawn: Scene.Scene) =>
      Array.map(four, (id) => {
        const m = drawnAs(drawn, id)
        return [m?.at, m?.size, m?.turn]
      })
    expect(all(tl(true))).toEqual([
      [[40, 46], [20, 10], 4],
      [[120, 91], [30, 15], -4],
      [[275, 61], [25, 35], 4],
      [[325, 111], [15, 5], -4]
    ])
    expect(all(tl(false))[1]).toEqual([[140, 91], [30, 15], 4])
  })

  it("skews every other target the other way too", () => {
    const tl = entering({
      targets: ["a", "b"],
      preset: { _tag: "Pose", from: { skew: [20, 5] }, alternate: true },
      curve: "linear"
    })
    expect(holderOf(tl.sample(200), "a")?.pose?.skew).toEqual([10, 2.5])
    expect(holderOf(tl.sample(200), "b")?.pose?.skew).toEqual([-10, -2.5])
  })
})

describe("a line enters", () => {
  // 300 px long, from (20, 150) to the right.
  it("drawn from its start by draw, not faded; by another preset whole", () => {
    const drawn = entering({ targets: ["line"], preset: "draw", curve: "linear" })
    expect(Array.map([0, 100, 300, 400], (t) => lengthOf(drawn.sample(t), "line"))).toEqual([0, 75, 225, 300])
    expect(opacityOf(drawn.sample(100), "line")).toBe(1)
    const quarter = markOf(drawn.sample(100), "line")
    expect(quarter !== undefined && Scene.bounds([quarter])).toMatchObject({ x: 20, width: 75 })
    const risen = entering({ targets: ["line"], preset: "rise", curve: "linear" }).sample(100)
    expect([lengthOf(risen, "line"), opacityOf(risen, "line")]).toEqual([300, 0.25])
  })

  it("drawn and moved at once by a pose that says both", () => {
    const both = entering({
      targets: ["line"],
      preset: { _tag: "Pose", from: { y: 40 }, draw: true, opacity: 1 },
      curve: "linear"
    }).sample(100)
    expect(lengthOf(both, "line")).toBe(75)
    expect(holderOf(both, "line")?.pose?.y).toBe(30)
  })
})

describe("which preset a reveal takes", () => {
  const down: Motion.PosePreset = { _tag: "Pose", from: { y: -100 }, easing: "linear" }
  const at = (tl: Motion.Timeline) => middleOf(tl.sample(100), "a")

  it("its own; the timeline's where it names none; draw where neither does", () => {
    expect(at(entering({ preset: "rise", curve: "linear" }, { reveal: down }))).toEqual([30, 58])
    expect(at(entering({}, { reveal: down }))).toEqual([30, -35])
    expect(entering({ targets: ["line"] }).sample(100)).toEqual(
      entering({ targets: ["line"], preset: "draw" }).sample(100)
    )
  })

  it("by its name from the timeline's own presets first, then the built-in ones", () => {
    const presets = { rise: down, mine: down }
    expect(at(entering({ preset: "rise" }, { presets }))).toEqual([30, -35])
    expect(at(entering({ preset: "mine" }, { presets }))).toEqual([30, -35])
    expect(at(entering({ preset: "drop", curve: "linear" }, { presets }))).toEqual([30, 22])
  })

  it("the timeline's own where its name is none", () => {
    expect(at(entering({ preset: "nobody's" }, { reveal: "slide" }))).toEqual(at(entering({ preset: "slide" })))
  })
})

describe("when a target shows", () => {
  const show: Motion.Step = { _tag: "Show", scene: uneven }
  const turn = (kind: "Reveal" | "Hide", at: number, duration = 100, targets = ["a"]): Motion.Step => ({
    _tag: kind,
    targets,
    duration,
    preset: "fade",
    start: { _tag: "At", time: at }
  })
  const shown = (steps: ReadonlyArray<Motion.Step>, ...times: ReadonlyArray<number>) => {
    const tl = Motion.timeline([show, ...steps])
    return Array.map(times, (t) => drawnAs(tl.sample(t), "a")?.opacity)
  }

  it("is from its first reveal on, or up to its first hide, whichever comes first", () => {
    expect(shown([turn("Reveal", 200)], 0, 199, 250, 300, 900)).toEqual([undefined, undefined, 0.5, 1, 1])
    expect(shown([turn("Hide", 200)], 0, 199, 250, 300, 900)).toEqual([1, 1, 0.5, undefined, undefined])
    expect(shown([turn("Hide", 200), turn("Reveal", 500)], 0, 400, 550, 600)).toEqual([1, undefined, 0.5, 1])
  })

  it("is not begun anew by a reveal of what shows, nor by a hide of what is gone", () => {
    expect(shown([turn("Reveal", 0), turn("Reveal", 200), turn("Reveal", 50)], 25, 75, 225)).toEqual([0.25, 0.75, 1])
    expect(shown([turn("Hide", 0), turn("Hide", 200)], 50, 150, 250)).toEqual([0.5, undefined, undefined])
  })

  it("takes turns given for one time in the order they are given", () => {
    expect(shown([turn("Hide", 100, 0), turn("Reveal", 100, 200)], 50, 200, 300)).toEqual([1, 0.5, 1])
    expect(shown([turn("Reveal", 100, 0), turn("Hide", 100, 200)], 50, 200, 300)).toEqual([undefined, 0.5, undefined])
  })

  it("is told by any of its names: its id, its part, a part it shows, a group round it", () => {
    const named = Scene.overlay(
      { ...Scene.empty(400, 200), groups: [{ id: "outer" }, { id: "inner", parent: "outer" }] },
      [{ ...box("own", 10, 30, 40, 20), part: "nodes/a", parts: ["rows/a", "rows/b"], group: "inner" }]
    )
    for (const name of ["own", "nodes/a", "rows/b", "inner", "outer"]) {
      const tl = Motion.timeline([{ _tag: "Show", scene: named }, turn("Reveal", 100, 100, [name])])
      expect(markOf(tl.sample(50), "own"), name).toBeUndefined()
      expect(opacityOf(tl.sample(150), "own"), name).toBe(0.5)
    }
  })
})
