/**
 * A transition is a blend of two drawings: what both draw of a change neither mixes, of groups that move, of lines,
 * palettes, pinned poses and names. Before 4.0 each of these differed between the two, or was lost in one of them.
 */
import * as Morph from "@effect-diagram/morph/Morph"
import * as Transition from "@effect-diagram/morph/Transition"
import * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Record from "effect/Record"
import { image, isPath, markOf, poly, rect, scene, text, turnDeg } from "./fixtures.ts"

const linear = { duration: 100, curve: "linear" } as const

const box = (more: Partial<Scene.Rect> = {}, id = "a") =>
  rect(id, { x: 0, y: 0, width: 40, height: 20, paint: { fill: "#336699" }, ...more })
/** Both, a share of the way from one scene to the other. */
const both = (from: Scene.Scene, to: Scene.Scene, share: number, options: Morph.MorphOptions = {}) => ({
  morph: Morph.between(from, to, share, options),
  transition: Transition.between(from, to, { ...linear, ...options }).sample(share * 100)
})

describe("a change no blend makes", () => {
  const gradient = (angle: number) => ({
    _tag: "LinearGradient" as const,
    angle,
    stops: [{ offset: 0, color: "#000000" }, { offset: 1, color: "#ffffff" }]
  })
  const defs = { fills: { up: gradient(0), across: gradient(90) } }
  const changes: ReadonlyArray<readonly [string, Scene.Mark, Scene.Mark]> = [
    ["a dash", box({ paint: { stroke: "#111111", dash: [2, 2] } }), box({ paint: { stroke: "#111111" } })],
    ["a gradient", box({ paint: { fill: "up" } }), box({ paint: { fill: "across" } })],
    ["an effect", box({ paint: { fill: "#336699", effect: "soft" } }), box()],
    ["a clip", box({ clip: { _tag: "Ellipse", cx: 20, cy: 10, rx: 5, ry: 5 } }), box()]
  ]
  for (const [name, from, to] of changes) {
    it(`cross-fades ${name}, in a blend as in a transition`, () => {
      const frames = both(scene([from], { defs }), scene([to], { defs }), 0.25)
      const look = (m: Scene.Mark) => [m.paint?.dash, m.paint?.fill, m.paint?.effect, m.clip]
      for (const frame of [frames.morph, frames.transition]) {
        expect(Array.map(frame.marks, (m) => [...look(m), m.paint?.opacity])).toEqual([
          [...look(from), 0.75],
          [...look(to), 0.25]
        ])
      }
    })
  }

  describe("on a mark that changes its colour too", () => {
    const blue = scene([box({ paint: { fill: "#0000ff", dash: [2, 2] } })])
    const red = scene([box({ paint: { fill: "#ff0000" } })])
    const drawn = (s: Scene.Scene) => Array.map(s.marks, (m) => [m.id, m.paint?.dash, m.paint?.fill])

    it("draws both copies of a blend in the colour the two mix to, so none jumps where they trade the name", () => {
      // Half way is #8c53a2, CSS's `color-mix(in oklab, red, blue)`.
      expect(drawn(Morph.between(blue, red, 0.49))).toEqual([["a", [2, 2], "#8a53a4"], ["a~1", undefined, "#8a53a4"]])
      expect(drawn(Morph.between(blue, red, 0.51))).toEqual([["a~1", [2, 2], "#8f53a0"], ["a", undefined, "#8f53a0"]])
    })

    it("draws each copy of a transition in its own colour, under one name throughout", () => {
      const copies = [["a~1", [2, 2], "#0000ff"], ["a", undefined, "#ff0000"]]
      const tr = Transition.between(blue, red, linear)
      expect([drawn(tr.sample(49)), drawn(tr.sample(51))]).toEqual([copies, copies])
    })
  })

  it("draws its copies under names no mark has", () => {
    const others = [box({ x: 50 }, "a~1"), box({ x: 100 }, "a~from")]
    const dashed = (...dash: ReadonlyArray<number>) => scene([box({ paint: { stroke: "#111111", dash } }), ...others])
    for (const { marks } of Record.values(both(dashed(2, 2), dashed(4, 1), 0.25))) {
      expect(marks).toHaveLength(4)
      expect(new Set(Array.map(marks, (m) => m.id)).size).toBe(4)
    }
  })
})

describe("a group that moves and fades", () => {
  const held = (x: number, opacity: number) =>
    scene([box({ group: "g" })], { groups: [{ id: "g", transform: [1, 0, 0, 1, x, 0], opacity }] })

  it("goes by the weights, in a transition as in a blend", () => {
    for (const frame of Record.values(both(held(0, 1), held(80, 0.5), 0.25))) {
      expect(frame.groups).toEqual([{ id: "g", transform: [1, 0, 0, 1, 20, 0], opacity: 0.875 }])
    }
  })

  it("under less motion cross-fades what is in it, from where it was to where it is", () => {
    const tr = Transition.reduced(Transition.between(held(0, 1), held(80, 1), linear), { fade: 100 })
    const drawn = Array.map(Scene.placed(tr.sample(25)).marks, (m) => [Scene.bounds([m]).x, m.paint?.opacity])
    expect(drawn).toEqual([[0, 0.75], [80, 0.25]])
  })
})

describe("a transition for less motion", () => {
  it("leaves alone what draws the same, whether a default is written out or left out", () => {
    const words = (font: Partial<Scene.Text["font"]>) =>
      text("words", ["Still"], { font: { family: "sans-serif", size: 10, ...font } })
    const written = scene([
      box({ radius: 0 }),
      image("picture", "a.png", { radius: 0, fit: "cover", focus: [0.5, 0.5] }),
      words({ weight: 400, lineHeight: 1.25, style: "normal" })
    ])
    const left = scene([box(), image("picture", "a.png"), words({})])
    const { marks } = Transition.reduced(Transition.between(written, left, linear)).sample(50)
    expect(Array.map(marks, (m) => [m.id, m.paint?.opacity ?? 1])).toEqual([["a", 1], ["picture", 1], ["words", 1]])
  })

  it("pairs as the transition it is made from does, and as a copy of one does, which keeps its length", () => {
    // One place, two ids: by id they are two marks, and by part one that stays.
    const tr = Transition.between(scene([box({ part: "p" })]), scene([box({ part: "p" }, "b")]), {
      ...linear,
      match: "id"
    })
    const copy: Transition.Transition = { ...tr, sample: (ms) => tr.sample(ms) }
    expect(Duration.toMillis(copy.duration)).toBe(100)
    expect(Transition.reduced(tr).sample(50).marks).toHaveLength(2)
    expect(Transition.reduced(copy).sample(50)).toEqual(Transition.reduced(tr).sample(50))
  })
})

describe("a line", () => {
  const line = (id: string, ...ends: ReadonlyArray<readonly [number, number]>) =>
    scene([poly(id, ends, { closed: false, extra: { role: "edge", row: 1, paint: { stroke: "#111111" } } })])
  const from = line("e", [0, 0], [100, 0])
  /** Where a frame's line starts. */
  const startOf = (s: Scene.Scene) =>
    Array.flatMap(s.marks, (m) => (isPath(m) ? Array.take(m.outline.contours[0]?.points ?? [], 2) : []))

  it("keeps its direction in a transition, so it stays between the parts it joins", () => {
    const frames = both(from, line("e", [100, 40], [0, 40]), 0.25)
    expect([startOf(frames.transition), startOf(frames.morph)]).toEqual([[25, 10], [25, 10]])
  })

  it("keeps its direction in a transition that gives it another bend too", () => {
    expect(startOf(both(from, line("e", [100, 40], [50, 60], [0, 40]), 0.25).transition)).toEqual([25, 10])
  })

  it("that becomes another line runs the way round that moves it least, in a blend too", () => {
    const frames = both(from, line("f", [100, 40], [0, 40]), 0.25, { match: "row" })
    expect([startOf(frames.transition), startOf(frames.morph)]).toEqual([[0, 10], [0, 10]])
  })

  describe("with a head, that becomes another line in a blend", () => {
    const endOf = (s: Scene.Scene) =>
      Array.flatMap(s.marks, (m) => (isPath(m) ? Array.takeRight(m.outline.contours[0]?.points ?? [], 2) : []))

    it("ends at the head drawn beside it all the way", () => {
      const arrow = (id: string, start: readonly [number, number], [x, y]: readonly [number, number]) =>
        scene([
          ...line(id, start, [x, y]).marks,
          box({ x: x - 2, y: y - 2, width: 4, height: 4, role: "edge", row: 1 }, `${id}#head0`)
        ])
      const mid = Morph.between(arrow("e", [0, 0], [100, 0]), arrow("f", [100, 40], [0, 40]), 0.25, { match: "row" })
      expect(endOf(mid)).toEqual([75, 10])
      expect(markOf(mid, "e#head0")).toMatchObject({ x: 73, y: 8 })
    })

    it("keeps the head its paint names at its end", () => {
      const headed = (s: Scene.Scene) =>
        scene(Array.map(s.marks, (m): Scene.Mark => ({ ...m, paint: { ...m.paint, head: "arrow" } })))
      const mid = Morph.between(headed(from), headed(line("f", [100, 40], [0, 40])), 0.25, { match: "row" })
      expect(endOf(mid)).toEqual([75, 10])
    })
  })
})

describe("what the two drawings differ in beside their marks", () => {
  it("a pinned pose holds in a transition too", () => {
    const pinnedPoses = new Map([["a", { x: 12 }]])
    const frames = both(scene([box()]), scene([box({ x: 60 })]), 0.5, { pinnedPoses })
    for (const frame of Record.values(frames)) expect(markOf(frame, "a")?.pose).toEqual({ x: 12 })
  })

  it("a mark only one drawing has is painted by its own palette, whichever weighs more", () => {
    const own = (light: string, ...ids: ReadonlyArray<string>) =>
      scene(Array.map(ids, (id) => box({ paint: { fill: "accent" } }, id)), { palette: { accent: { light } } })
    for (const frame of Record.values(both(own("#111111", "a", "b"), own("#eeeeee", "a"), 0.75))) {
      expect(frame.palette[markOf(frame, "b")?.paint?.fill ?? ""]?.light).toBe("#111111")
    }
  })

  it("the canvas stops at its end where a curve runs past it, and a mark runs on", () => {
    const past = Morph.between(scene([box()], { width: 100 }), scene([box({ x: 50 })], { width: 200 }), 1.2)
    expect([past.width, Scene.bounds(past.marks).x]).toEqual([200, 60])
  })

  it("`anchor` names one drawing for the camera, whichever weighs more", () => {
    const cameras = Array.map([0, 170, -170], turnDeg)
    const states = Array.map(cameras, (camera) => scene([box()], { camera }))
    for (const weights of [[0.3, 0.36, 0.34], [0.34, 0.3, 0.36], [0.36, 0.34, 0.3]]) {
      expect(Morph.blend(states, weights, { anchor: 0 }).camera).toEqual(
        Array.map(Morph.blendTransforms(cameras, weights, { anchor: 0 }), (n) => expect.closeTo(n, 9))
      )
    }
  })
})
