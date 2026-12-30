/**
 * A look's finish (`Look.finish`) in between two drawings. A finish reads what a mark is made of by its colour's name,
 * and a colour half way between two has none: so where either drawing has a finish, a frame's marks keep the names of
 * the nearer of the two, and what the finish draws of them changes once, half way. The finish here is paper with an open
 * edge for a surface, and hatching with no edge for what stands out, so which coats a mark has says what it was read as.
 */
import * as Morph from "@effect-diagram/morph/Morph"
import * as Transition from "@effect-diagram/morph/Transition"
import * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import { isRect, markOf, poly, rect, scene, text } from "./fixtures.ts"

const paper: Scene.Finish = {
  colors: { paper: { light: "#fffdf6" }, ink: { light: "#2b2a28" }, brick: { light: "#a63a1e" } },
  defs: { fills: { hatch: { _tag: "Pattern", kind: "hatch", size: 7, color: "brick", strokeWidth: 1.5 } } },
  surfaces: {
    surface: [{ fill: "paper" }, { name: "edge", open: true, stroke: "ink", strokeWidth: 2 }],
    accent: [{ fill: "hatch" }]
  },
  line: { stroke: "ink", of: { accent: "brick" } }
}
const blueprint: Scene.Finish = {
  colors: { chalk: { light: "#e8f1fa" } },
  surfaces: { surface: [{ stroke: "chalk" }], accent: [{ fill: "chalk" }] },
  line: { stroke: "chalk" }
}
const palette = {
  canvas: { light: "#ffffff" },
  surface: { light: "#f4f4f5" },
  accent: { light: "#2255cc" },
  border: { light: "#888888" },
  text: { light: "#111111" }
}

const card = (fill: string, more: Partial<Scene.Rect> = {}) =>
  rect("card", { paint: { fill, stroke: "border" }, ...more })
const line = (stroke: string) => poly("line", [[0, 100], [90, 100]], { extra: { paint: { stroke, strokeWidth: 1 } } })
const drawing = (marks: ReadonlyArray<Scene.Mark>, finish = paper, colours = palette) =>
  scene(marks, { palette: colours, finish })

const from = drawing([card("surface"), line("border")])
const to = drawing([card("accent", { x: 110 }), line("accent")])
/** Both blends of two scenes, `share` of the way. */
const both = (a: Scene.Scene, b: Scene.Scene, share: number) => [
  Morph.between(a, b, share),
  Transition.between(a, b, { duration: 100, curve: "linear" }).sample(share * 100)
]
/** Each mark the finished frame draws, with the colour it is filled or drawn in. */
const coats = (frame: Scene.Scene) =>
  Array.map(
    Scene.finished(frame).marks,
    ({ id, paint }) => `${id} ${paint?.fill === "none" ? paint.stroke : paint?.fill}`
  )

describe("two drawings with one finish", () => {
  it("change what each mark is drawn as once, half way, while the marks move all the way", () => {
    for (const frame of both(from, to, 0.45)) {
      expect(coats(frame)).toEqual(["card paper", "card#edge ink", "line ink"])
      expect(Array.map(Array.filter(frame.marks, isRect), (m) => m.x)).toEqual([55])
    }
    for (const frame of both(from, to, 0.55)) {
      expect(coats(frame)).toEqual(["card hatch", "line brick"])
      expect(Array.map(Array.filter(frame.marks, isRect), (m) => m.x)).toEqual([65])
    }
  })

  it("mix how dark a mark of a value is, how far one is drawn and how much of it shows", () => {
    const a = drawing([card("surface", { made: { tone: 0 }, drawn: 0.5, shown: 0.2 })])
    const b = drawing([card("surface", { made: { tone: 1 } })])
    for (const frame of both(a, b, 0.25)) {
      expect(markOf(frame, "card")).toMatchObject({ made: { tone: 0.25 }, drawn: 0.625, shown: 0.4 })
    }
  })

  it("keep what a mark is made of and what words stand on", () => {
    const note = (of: string) => text("note", ["Hi"], { paint: { fill: "text" }, on: { of } })
    const a = drawing([card("surface", { made: { of: "device" } }), note("device")])
    const b = drawing([card("surface"), note("accent")])
    for (const frame of both(a, b, 0.25)) {
      expect(markOf(frame, "card")?.made).toEqual({ of: "device" })
      expect(markOf(frame, "note")?.on).toEqual({ of: "device" })
    }
    for (const frame of both(a, b, 0.75)) {
      expect(markOf(frame, "card")?.made).toBeUndefined()
      expect(markOf(frame, "note")?.on).toEqual({ of: "accent" })
    }
  })
})

describe("two looks", () => {
  it("go over whole, half way: the finish and the colours of the nearer", () => {
    const night = { ...palette, surface: { light: "#000011" } }
    const other = drawing(to.marks, blueprint, night)
    for (const frame of both(from, other, 0.45)) {
      expect(frame.finish).toBe(paper)
      expect(frame.palette["surface"]).toEqual(palette.surface)
    }
    for (const frame of both(from, other, 0.55)) {
      expect(frame.finish).toBe(blueprint)
      expect(frame.palette["surface"]).toEqual(night.surface)
    }
  })

  it("one of which has no finish: it is laid on from half way", () => {
    const bare = scene(from.marks, { palette })
    for (const frame of both(bare, to, 0.45)) expect(frame.finish).toBeUndefined()
    for (const frame of both(bare, to, 0.55)) expect(frame.finish).toBe(paper)
  })

  it("of which one draws nothing: a drawing that comes in, or goes, is in its own finish all the way", () => {
    for (const share of [0.25, 0.75]) {
      for (const frame of [...both(Scene.empty(400, 300), to, share), ...both(to, Scene.empty(400, 300), share)]) {
        expect(frame.finish).toBe(paper)
        expect(frame.palette).toBe(palette)
      }
    }
  })
})
