/**
 * What a clip draws over the scene: when it is there and at which time of its own, in which order two are drawn, how a
 * whole scene drawn over another keeps its groups, colours and effects apart from the host's, and what the timeline then
 * says its frames need.
 */
import * as Motion from "@effect-diagram/motion/Motion"
import * as Position from "@effect-diagram/motion/Position"
import * as Signal from "@effect-diagram/motion/Signal"
import * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import { pipe } from "effect/Function"
import { box, drawnAs, line, markOf, middleOf, opacityOf, uneven } from "./boxes.ts"

const shown = Motion.add(Motion.empty, Motion.show(uneven))
const ids = (scene: Scene.Scene) => Array.map(scene.marks, (m) => m.id)

describe("an overlay", () => {
  // A dot as many px across as it is ms into its clip.
  const dot = (id: string) => (t: number) => [box(id, t, 150, 10, 10)]
  const across = (tl: Motion.Timeline, id: string, ...times: ReadonlyArray<number>) =>
    Array.map(times, (t) => {
      const x = middleOf(tl.sample(t), id)?.[0]
      return x === undefined ? undefined : x - 5
    })

  it("is there from its start to its end, both with it, and is told the ms since its start", () => {
    const tl = pipe(
      shown,
      Motion.add(Motion.hold(100)),
      Motion.add(Motion.overlay({ at: dot("dot"), duration: 50 })),
      Motion.add(Motion.hold(100))
    )
    expect(across(tl, "dot", 99, 100, 125, 150, 151)).toEqual([undefined, 0, 25, 50, undefined])
    // The scene is as it is without it.
    expect(tl.sample(99)).toBe(uneven)
    expect(tl.sample(151)).toBe(uneven)
    expect(tl.sample(125).marks.slice(0, 3)).toEqual(uneven.marks)
  })

  it("is drawn over the scene and over the ones given before it, whichever starts first", () => {
    const over = (id: string) => Motion.overlay({ at: dot(id), duration: 100 })
    const tl = pipe(shown, Motion.add(over("1"), Position.at(50)), Motion.add(over("2"), Position.at(0)))
    expect(ids(tl.sample(75))).toEqual(["a", "b", "c", "1", "2"])
    expect([across(tl, "1", 75), across(tl, "2", 75)]).toEqual([[25], [75]])
  })

  it("is not moved, faded or dimmed by clips on what is under it, but filmed with it", () => {
    const tl = pipe(
      shown,
      Motion.add(Motion.overlay({ at: () => [box("dot", 195, 95, 10, 10)], duration: 1000 })),
      Motion.add(Motion.spotlight("a", { duration: 1000 }), Position.at(0)),
      Motion.add(Motion.camera({ focus: "all", zoom: 2, duration: 0 }), Position.at(0))
    )
    const drawn = drawnAs(tl.sample(500), "dot")
    expect([drawn?.size, drawn?.opacity]).toEqual([[20, 20], 1])
    expect(opacityOf(tl.sample(500), "b")).toBeCloseTo(0.3)
  })

  it("may be the frames of a signal, for the signal's length", () => {
    const moving = Signal.computed(80, (t) => Scene.overlay(Scene.empty(400, 200), dot("dot")(t)))
    const tl = pipe(shown, Motion.add(Motion.hold(20)), Motion.add(Motion.fromSignal(moving)))
    expect(across(tl, "dot", 19, 20, 60, 100, 101)).toEqual([undefined, 0, 40, 80, undefined])
    expect([Motion.fromSignal(moving).id, Motion.fromSignal(moving).durationMs]).toEqual(["fromSignal", 80])
  })
})

describe("a scene drawn over another", () => {
  const host: Scene.Scene = {
    ...uneven,
    groups: [{ id: "g", pose: { x: 5 } }],
    marks: [{ ...box("a", 10, 30, 40, 20), group: "g" }, box("b", 100, 70, 60, 30)],
    palette: { ink: { light: "#111111", dark: "#eeeeee" } },
    defs: { fills: {}, effects: { soft: { _tag: "Blur", radius: 2 } } }
  }
  const guest: Scene.Scene = {
    ...Scene.empty(400, 200),
    groups: [{ id: "g", pose: { y: 40 } }, { id: "inside", parent: "g", pose: { y: 7 } }, { id: "own", opacity: 0.5 }],
    marks: [
      { ...box("1", 200, 100, 30, 10), group: "g" },
      { ...box("2", 200, 100, 30, 10), group: "inside" },
      { ...box("3", 200, 100, 30, 10), group: "own" },
      box("4", 200, 100, 30, 10)
    ],
    palette: { ink: { light: "#aa0000", dark: "#ffaaaa" }, sea: { light: "#0000aa", dark: "#aaaaff" } },
    defs: { fills: {}, effects: { soft: { _tag: "Blur", radius: 9 }, hard: { _tag: "Blur", radius: 1 } } }
  }
  const drawn = Motion.add(
    Motion.add(Motion.empty, Motion.show(host)),
    Motion.overlay({ at: () => guest, duration: 100 })
  ).sample(50)

  it("is held by its own groups, one named like the host's too, and leaves the host's as they are", () => {
    // Each of the guest's is about (215, 105) where no group moves it.
    expect(Array.map(["1", "2", "3", "4"], (id) => middleOf(drawn, id))).toEqual([
      [215, 145],
      [215, 152],
      [215, 105],
      [215, 105]
    ])
    expect([opacityOf(drawn, "3"), opacityOf(drawn, "4")]).toEqual([0.5, 1])
    expect(middleOf(drawn, "a")).toEqual([35, 40])
    const names = Array.map(drawn.groups ?? [], (g) => g.id)
    expect(Array.dedupe(names)).toEqual(names)
    expect(names.length).toBe(4)
  })

  it("brings the colours and effects the host does not have; one both have is the host's", () => {
    expect(drawn.palette).toEqual({
      ink: { light: "#111111", dark: "#eeeeee" },
      sea: { light: "#0000aa", dark: "#aaaaff" }
    })
    expect(drawn.defs?.effects).toEqual({ soft: { _tag: "Blur", radius: 2 }, hard: { _tag: "Blur", radius: 1 } })
  })

  it("brings its look's finish where the host has none; one both have is the host's", () => {
    const paper: Scene.Finish = { surfaces: { surface: "#fffdf6" }, line: { stroke: "#2b2a28" } }
    const blueprint: Scene.Finish = { surfaces: { surface: [{ stroke: "#e8f1fa" }] }, line: { stroke: "#e8f1fa" } }
    const over = (base: Motion.Timeline) =>
      Motion.add(base, Motion.overlay({ at: () => ({ ...guest, finish: paper }), duration: 100 })).sample(50).finish
    expect(over(Motion.empty)).toBe(paper)
    expect(over(Motion.add(Motion.empty, Motion.show({ ...host, finish: blueprint })))).toBe(blueprint)
  })

  it("is drawn as it is where the host has no groups and no effects", () => {
    const plain = Motion.add(shown, Motion.overlay({ at: () => guest, duration: 100 })).sample(50)
    expect(plain.groups).toEqual(guest.groups)
    expect(plain.defs?.effects).toEqual(guest.defs?.effects)
    expect(ids(plain)).toEqual(["a", "b", "c", "1", "2", "3", "4"])
  })
})

describe("what the frames of a timeline need", () => {
  const picture = (href: string, width: number): Scene.Mark => ({
    _tag: "Image",
    id: href,
    role: "decoration",
    href,
    x: 0,
    y: 0,
    width,
    height: width / 2
  })
  const words = (id: string, family: string): Scene.Mark => ({
    _tag: "Text",
    id,
    role: "label",
    x: 10,
    y: 20,
    lines: [id],
    widths: [30],
    font: { family, size: 14 },
    anchor: "start"
  })
  const one = Scene.overlay(Scene.empty(400, 200), [picture("one.png", 100), words("1", "Geist")])
  const two = Scene.overlay(Scene.empty(400, 200), [picture("two.png", 60), words("2", "Lora")])
  const needs = (tl: Motion.Timeline) => {
    const { dynamic, fonts, images } = tl.manifest()
    return {
      images: Array.map([...images], ([href, size]) => [href, size.width, size.height]),
      fonts: Array.map(fonts, (f) => f.family).sort(),
      dynamic
    }
  }

  it("is what every scene it shows names, and no more", () => {
    const tl = pipe(Motion.empty, Motion.add(Motion.show(one)), Motion.add(Motion.show(two)))
    expect(needs(tl)).toEqual({
      images: [["one.png", 100, 50], ["two.png", 60, 30]],
      fonts: ["Geist", "Lora"],
      dynamic: false
    })
    expect(needs(Motion.empty)).toEqual({ images: [], fonts: [], dynamic: false })
  })

  it("is each picture as large as a camera shows it, where it comes to rest or where it starts", () => {
    const near = Motion.camera({ focus: { x: 0, y: 0, width: 100, height: 50 }, padding: 0, duration: 100 })
    const tl = pipe(Motion.empty, Motion.add(Motion.show(one)), Motion.add(near))
    // Four times as near.
    expect(needs(tl).images).toEqual([["one.png", 400, 200]])
    // The camera is home before the second scene is there.
    expect(needs(Motion.add(tl, Motion.show(two))).images).toEqual([["one.png", 400, 200], ["two.png", 60, 30]])
  })

  it("may be more than it says, for an overlay that does not say what it reads", () => {
    const over = (more: Partial<Extract<Motion.Step, { readonly _tag: "Overlay" }>>) =>
      Motion.timeline([{ _tag: "Show", scene: one }, { _tag: "Overlay", at: () => two, duration: 100, ...more }])
    expect(needs(over({}))).toEqual({ images: [["one.png", 100, 50]], fonts: ["Geist"], dynamic: true })
    expect(needs(over({ reads: two, dynamic: false }))).toEqual({
      images: [["one.png", 100, 50], ["two.png", 60, 30]],
      fonts: ["Geist", "Lora"],
      dynamic: false
    })
  })
})

describe("a clip along a path", () => {
  // Its middle on the way: `a` is 40 by 20, the line goes from (20, 150) 300 px to the right.
  const path = line.outline
  const sent = (options: Partial<Parameters<typeof Motion.along>[2]>, target: Motion.Target = "a") =>
    Motion.add(shown, Motion.along(target, path, { duration: 400, ...options }))
  const at = (tl: Motion.Timeline, ...times: ReadonlyArray<number>) =>
    Array.map(times, (t) => middleOf(tl.sample(t), "a"))

  it("has it go at an even pace from one end to the other, and stay there", () => {
    expect(at(sent({}), 0, 100, 400, 900)).toEqual([[20, 150], [95, 150], [320, 150], [320, 150]])
    // It is moved, not held: the mark itself is there.
    expect(markOf(sent({}).sample(100), "a")).toMatchObject({ x: 75, y: 140, width: 40, height: 20 })
  })

  it("has it go the stretch it says, backwards too", () => {
    expect(at(sent({ from: 0.5 }), 0, 200, 400)).toEqual([[170, 150], [245, 150], [320, 150]])
    expect(at(sent({ to: 0.2 }), 0, 200, 400)).toEqual([[20, 150], [50, 150], [80, 150]])
    expect(at(sent({ from: 1, to: 0.8 }), 0, 200, 400)).toEqual([[320, 150], [290, 150], [260, 150]])
  })

  it("has it go through points and through what is drawn by name, straight from each to the next", () => {
    const named = { ...uneven, points: { start: { x: 30, y: 100 } } }
    const through = (names: ReadonlyArray<string>) =>
      Motion.add(Motion.add(Motion.empty, Motion.show(named)), Motion.along("a", names, { duration: 400 }))
    // `b` is about (130, 85) and `c` about (265, 55); what nobody is named is passed by.
    expect(at(through(["b", "c"]), 0, 200, 400)).toEqual([[130, 85], [197.5, 70], [265, 55]])
    expect(at(through(["start", "nobody", "b"]), 0, 400)).toEqual([[30, 100], [130, 85]])
    expect(at(through(["nobody"]), 0, 400)).toEqual([[30, 40], [30, 40]])
  })

  it("is on the last to start of two", () => {
    const tl = Motion.add(sent({}), Motion.along("a", ["b", "c"], { duration: 400 }), Position.at(200))
    expect(at(tl, 199, 200, 600)).toEqual([[20 + 300 * 199 / 400, 150], [130, 85], [265, 55]])
  })
})
