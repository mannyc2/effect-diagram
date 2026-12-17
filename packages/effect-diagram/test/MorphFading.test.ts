/**
 * The contrast guard and a text that fades in or out (spec 03 §5, decided 2026-12-17): a text that enters or leaves
 * cannot stand at 4.5:1 while it is nearly transparent, so the guard reads it at its steady state (its colour drawn
 * whole against the fill under it in the frame) and leaves its opacity to ramp. A text on both ends is still read as
 * drawn, at its opacity (`contrastNeverBelowLaw`).
 *
 * Every expected value is worked by hand (WCAG 2.x). #1a2028 is (26, 32, 40): linear 0.01033, 0.01444, 0.02122, so
 * L = 0.01406; white is 1, so the text reads 1.05 / 0.06406 = 16.39 on white. Black and white have OKLab lightness 0
 * and 1; halfway is 0.5, linear 0.5³ = 0.125, which sRGB writes as #636363 (99): L = 0.1248. #1a2028 on it reads
 * 0.1748 / 0.06406 = 2.73, black 0.1748 / 0.05 = 3.50, and white 1.05 / 0.1748 = 6.01, so white reads better there.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Color from "effect-diagram/Color"
import * as Morph from "effect-diagram/Morph"
import * as Scene from "effect-diagram/Scene"
import * as Transition from "effect-diagram/Transition"
import * as Array from "effect/Array"
import * as Option from "effect/Option"

const card = (fill: string): Scene.Mark => ({
  _tag: "Rect",
  id: "card",
  role: "node",
  x: 0,
  y: 0,
  width: 200,
  height: 100,
  paint: { fill }
})
const label = (fill: string): Scene.Mark => ({
  _tag: "Text",
  id: "label",
  role: "label",
  x: 100,
  y: 55,
  lines: ["Ready"],
  widths: [30],
  anchor: "middle",
  font: { family: "Geist", size: 12 },
  paint: { fill }
})
const scene = (marks: ReadonlyArray<Scene.Mark>): Scene.Scene => Scene.overlay(Scene.empty(200, 100), marks)
const markOf = (s: Scene.Scene, id: string) => Option.getOrUndefined(Array.findFirst(s.marks, (m) => m.id === id))
const ratio = (a: string | undefined, b: string): number =>
  Option.getOrElse(Color.ratio(a ?? "none", b), () => Number.NaN)
const linear = { duration: 100, curve: "linear" } as const
const hold = { min: 4.5, policy: "hold" } as const

const INK = "#1a2028"

describe("the contrast guard reads a fading text at its steady state", () => {
  it("leaves an entering text that reads on its fill whole: its colour kept, its opacity ramping", () => {
    // On white the text reads 16.39 whole, so nothing is held; at a tenth in, it is drawn at 0.1 in its own colour.
    const from = scene([card("#ffffff")])
    const to = scene([card("#ffffff"), label(INK)])
    const tr = Transition.between(from, to, { ...linear, contrast: hold }).sample(10)
    expect(markOf(tr, "label")?.paint).toEqual({ fill: INK, opacity: 0.1 })
    // `Morph.between` read the text at 0.1 before, where even black is under 4.5, and drew it black.
    const blend = Morph.between(from, to, 0.1, { contrast: hold })
    expect(markOf(blend, "label")?.paint).toEqual({ fill: INK, opacity: 0.1 })
  })

  it("leaves a leaving text that reads on its fill whole, its opacity ramping down", () => {
    const from = scene([card("#ffffff"), label(INK)])
    const to = scene([card("#ffffff")])
    const tr = Transition.between(from, to, { ...linear, contrast: hold }).sample(90)
    expect(markOf(tr, "label")?.paint?.fill).toBe(INK)
    expect(markOf(tr, "label")?.paint?.opacity).toBeCloseTo(0.1, 12)
    const blend = Morph.between(from, to, 0.9, { contrast: hold })
    expect(markOf(blend, "label")?.paint?.fill).toBe(INK)
    expect(markOf(blend, "label")?.paint?.opacity).toBeCloseTo(0.1, 12)
  })

  it("holds an entering text whose fill turns too dark under it on the way, whole, at its opacity as it ramps", () => {
    // The card goes black to white; halfway it is #636363, where the text whole reads 2.73. Its floor is 4.5 (it reads
    // 16.39 on white at its end), so the guard takes it toward white, which reads better there, just far enough.
    const from = scene([card("#000000")])
    const to = scene([card("#ffffff"), label(INK)])
    const unguarded = Transition.between(from, to, linear).sample(50)
    expect(markOf(unguarded, "card")?.paint?.fill).toBe("#636363")
    expect(ratio(markOf(unguarded, "label")?.paint?.fill, "#636363")).toBeCloseTo(0.1748 / 0.06406, 1)
    for (
      const mid of [
        Transition.between(from, to, { ...linear, contrast: hold }).sample(50),
        Morph.between(from, to, 0.5, { contrast: hold })
      ]
    ) {
      const text = markOf(mid, "label")
      expect(markOf(mid, "card")?.paint?.fill).toBe("#636363")
      expect(text?.paint?.opacity).toBe(0.5)
      const whole = ratio(text?.paint?.fill, "#636363")
      expect(whole).toBeGreaterThanOrEqual(4.5 - 0.01)
      expect(whole).toBeLessThan(4.6)
    }
  })

  it("never pops an entering text whose own end reads under the floor: light grey on white stays light grey", () => {
    // #c8c8c8 (200): linear 0.5776, so 1.05 / 0.6276 = 1.67 on white. Its floor is its end's own 1.67, so the guard
    // holds nothing, and the grey shows as it is drawn at the end, for a check of the scene to find (`Scene.lint`).
    const from = scene([card("#ffffff")])
    const to = scene([card("#ffffff"), label("#c8c8c8")])
    const mid = Transition.between(from, to, { ...linear, contrast: hold }).sample(50)
    expect(markOf(mid, "label")?.paint).toEqual({ fill: "#c8c8c8", opacity: 0.5 })
    expect(ratio("#c8c8c8", "#ffffff")).toBeCloseTo(1.05 / 0.6276, 2)
    expect(Array.map(Array.filter(Scene.lint(to), (p) => p.code === "low-contrast"), (p) => p.message)).toEqual([
      "label (#c8c8c8) on #ffffff in light is 1.67:1, under 4.5:1"
    ])
  })
})
