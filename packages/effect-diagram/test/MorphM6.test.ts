/**
 * M6's Phase 2 sweep of morph (spec 03 §1.3, §5 "Open"): a transition's colour that changes to, from or between
 * palette tokens blends in one mark, as a written colour does, under a token of the mix the frame's palette holds;
 * it drew two copies fading before, which the contrast guard could not hold.
 *
 * Every expected colour is worked by hand. Black and white have OKLab lightness 0 and 1; halfway is 0.5, linear
 * 0.5³ = 0.125, which sRGB writes 1.055 × 0.125^(1/2.4) − 0.055 = 0.3885, × 255 = 99.07: #636363.
 *
 * Then spec 03's musts for `Curve`, `Spring` and `Morph` that no test read (§3.1 to §3.3): a curve outside 0 to 1,
 * a spring written as physics, the rests, how transforms turn, the blend's buffer, pinned poses, the resample floor
 * and OKLCH.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Color from "effect-diagram/Color"
import * as Curve from "effect-diagram/Curve"
import * as Morph from "effect-diagram/Morph"
import * as Scene from "effect-diagram/Scene"
import * as Spring from "effect-diagram/Spring"
import * as Transition from "effect-diagram/Transition"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as String from "effect/String"
import { isPath, isRect } from "./tags.ts"

const card = (paint: Scene.Paint): Scene.Mark => ({
  _tag: "Rect",
  id: "card",
  role: "node",
  x: 0,
  y: 0,
  width: 200,
  height: 100,
  paint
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
const scene = (marks: ReadonlyArray<Scene.Mark>, palette: Scene.Scene["palette"] = {}): Scene.Scene => ({
  ...Scene.overlay(Scene.empty(200, 100), marks),
  palette
})
const markOf = (s: Scene.Scene, id: string) => Option.getOrUndefined(Array.findFirst(s.marks, (m) => m.id === id))
/** What a paint value reads as in a frame: its palette's swatch, or the colour written. */
const swatchOf = (s: Scene.Scene, value: string | undefined): Scene.Swatch | undefined =>
  value === undefined ? undefined : Record.has(s.palette, value) ? s.palette[value] : { light: value }
const linear = { duration: 100, curve: "linear" } as const

describe("A transition blends a token's colour in one mark (M6)", () => {
  // `surface` is white in the light palette and black in the dark.
  const palette = { surface: { light: "#ffffff", dark: "#000000" } }

  it("blends a fill from a token to a written colour, light and dark apart, with no second copy", () => {
    const tr = Transition.between(
      scene([card({ fill: "surface" })], palette),
      scene([card({ fill: "#000000" })]),
      linear
    )
    const mid = tr.sample(50)
    expect(Array.map(mid.marks, (m) => m.id)).toEqual(["card"])
    // Light: white to black, halfway #636363. Dark: black to black.
    expect(swatchOf(mid, markOf(mid, "card")?.paint?.fill)).toEqual({ light: "#636363", dark: "#000000" })
    // The frame's palette holds the mix beside the scenes' own token, and the ends are the scenes themselves.
    expect(Record.keys(mid.palette)).toHaveLength(2)
    expect(mid.palette["surface"]).toEqual(palette.surface)
    expect(tr.sample(0).marks).toEqual([card({ fill: "surface" })])
    expect(tr.sample(100).marks).toEqual([card({ fill: "#000000" })])
  })

  it("blends a fill from a written colour to a token, and a stroke between two tokens", () => {
    const inks = { ...palette, ink: { light: "#000000" }, paper: { light: "#ffffff" } }
    const tr = Transition.between(
      scene([card({ fill: "#000000", stroke: "ink" })], inks),
      scene([card({ fill: "surface", stroke: "paper" })], inks),
      linear
    )
    const mid = tr.sample(50)
    expect(Array.map(mid.marks, (m) => m.id)).toEqual(["card"])
    // The fill: black to white in the light palette, black to black in the dark. The stroke: black to white in both.
    expect(swatchOf(mid, markOf(mid, "card")?.paint?.fill)).toEqual({ light: "#636363", dark: "#000000" })
    expect(swatchOf(mid, markOf(mid, "card")?.paint?.stroke)).toEqual({ light: "#636363", dark: "#636363" })
  })

  it("draws a frame the same whichever frames were asked before it", () => {
    const tr = Transition.between(
      scene([card({ fill: "surface" })], palette),
      scene([card({ fill: "#000000" })]),
      linear
    )
    const first = tr.sample(50)
    Array.forEach([10, 20, 30, 70, 90], (ms) => tr.sample(ms))
    // One token of its own, not one for every frame drawn so far.
    expect(tr.sample(50)).toEqual(first)
    expect(Record.keys(tr.sample(50).palette)).toHaveLength(2)
  })

  it("still fades two copies where an end reads as no colour", () => {
    // A fill that appears from none has no colour to blend from.
    const mid = Transition.between(scene([card({ fill: "none" })]), scene([card({ fill: "surface" })], palette), linear)
      .sample(50)
    expect(Array.map(mid.marks, (m) => m.id)).toEqual(["card~from", "card"])
    expect(Array.map(mid.marks, (m) => m.paint?.opacity)).toEqual([0.5, 0.5])
  })

  it("blends the same in the reduced form, where the mark stays put", () => {
    // Less motion fades over 150 ms, or the whole transition when it is shorter: 100 ms, evenly.
    const tr = Transition.reduced(
      Transition.between(scene([card({ fill: "surface" })], palette), scene([card({ fill: "#000000" })]), linear)
    )
    const mid = tr.sample(50)
    expect(Array.map(mid.marks, (m) => m.id)).toEqual(["card"])
    expect(swatchOf(mid, markOf(mid, "card")?.paint?.fill)).toEqual({ light: "#636363", dark: "#000000" })
  })

  it("holds a text whose fill changes from a token to a written colour (the contrast guard, spec 03 §3.3)", () => {
    // `ink` (black), then white written out, on a card of #777777 (linear 0.184474): black reads 4.69 there and white
    // 4.48, so the floor is 4.48. Halfway the text is #636363, 1.34:1: one mark now, so the guard takes it toward black,
    // which reads better on the card; #080808 (linear 0.0024282) reads 4.47 and #070707 (0.0021247) 4.50.
    const inks = { ink: { light: "#000000" } }
    const tr = Transition.between(
      scene([card({ fill: "#777777" }), label("ink")], inks),
      scene([card({ fill: "#777777" }), label("#ffffff")], inks),
      { ...linear, contrast: { min: 4.5, policy: "hold" } }
    )
    const mid = tr.sample(50)
    expect(Array.map(mid.marks, (m) => m.id)).toEqual(["card", "label"])
    expect(markOf(mid, "label")?.paint?.fill).toBe("#070707")
    // Unguarded it is the plain mix.
    const plain = Transition.between(
      scene([card({ fill: "#777777" }), label("ink")], inks),
      scene([card({ fill: "#777777" }), label("#ffffff")], inks),
      linear
    ).sample(50)
    expect(swatchOf(plain, markOf(plain, "label")?.paint?.fill)).toEqual({ light: "#636363", dark: "#636363" })
  })
})

describe("Curve outside 0 to 1, and a spring as physics (spec 03 §3.1)", () => {
  it("follows each of Remotion's four modes past either end", () => {
    // The square: 1 at its end with slope 2 there, 0 at its start with slope 0.
    const square = Curve.custom((x) => x * x)
    const right = (mode: Curve.Extrapolate) => square.sample(1.5, 1000, { right: mode })
    const left = (mode: Curve.Extrapolate) => square.sample(-0.5, 1000, { left: mode })
    // Held at the end; the time itself; on along the end's slope, 1 + 2 × 0.5; started over, 0.5² = 0.25.
    expect(right("clamp")).toBe(1)
    expect(right("identity")).toBe(1.5)
    expect(right("extend")).toBeCloseTo(2, 5)
    expect(right("wrap")).toBe(0.25)
    // Before the start: held at 0; the time itself; on along a slope of 0; started over at −0.5 + 1 = 0.5.
    expect(left("clamp")).toBe(0)
    expect(left("identity")).toBe(-0.5)
    expect(left("extend")).toBeCloseTo(0, 5)
    expect(left("wrap")).toBe(0.25)
    // `clamp` unless asked.
    expect(square.sample(1.5)).toBe(1)
    expect(square.sample(-0.5)).toBe(0)
  })

  it("reads a spring written as physics as the same spring written in Hz", () => {
    // k = 400, c = 20, m = 4: ω₀ = √(400 / 4) = 10 rad/s, 10 / 2π = 1.591549 Hz; ζ = 20 / (2 √(400 × 4)) = 0.25.
    const physics = { stiffness: 400, damping: 20, mass: 4 }
    expect(Curve.normalizeSpring(physics).frequency).toBeCloseTo(1.591549, 6)
    expect(Curve.normalizeSpring(physics).damping).toBeCloseTo(0.25, 12)
    // Mass is 1 unless given: k = 100 alone is 10 rad/s again, and c = 5 is ζ = 5 / (2 × 10) = 0.25.
    expect(Curve.normalizeSpring({ stiffness: 100, damping: 5 })).toEqual(Curve.normalizeSpring(physics))
    const asPhysics = Curve.spring(physics)
    const asHz = Curve.spring({ frequency: 10 / (2 * Math.PI), damping: 0.25 })
    Array.forEach(
      Array.makeBy(11, (i) => i / 10),
      (x) => expect(asPhysics.sample(x, 800)).toBeCloseTo(asHz.sample(x, 800), 12)
    )
    // It starts at 0, lands on 1 exactly, and rings past 1 on the way (ζ under 1).
    expect([asPhysics.sample(0, 800), asPhysics.sample(1, 800)]).toEqual([0, 1])
    expect(Array.some(Array.makeBy(101, (i) => i / 100), (x) => asPhysics.sample(x, 800) > 1)).toBe(true)
  })
})

describe("Spring's rests (spec 03 §3.2)", () => {
  it("has a rest for each unit, never one for all", () => {
    expect(Spring.rest).toEqual({
      px: { value: 0.05, velocity: 5 },
      rad: { value: 1e-3, velocity: 1e-2 },
      opacity: { value: 1 / 512, velocity: 1e-2 },
      scale: { value: 1e-4, velocity: 1e-3 },
      oklab: { value: 1e-3, velocity: 1e-2 }
    })
  })
})

describe("Morph's options (spec 03 §3.3)", () => {
  /** A turn of `deg` degrees, as a map. */
  const turn = (deg: number): Scene.Matrix => {
    const r = (deg * Math.PI) / 180
    return [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0]
  }
  const near = (got: Scene.Matrix, want: Scene.Matrix) =>
    Array.forEach(want, (n, i) => expect(got[i], `entry ${i}`).toBeCloseTo(n, 9))
  const box = (x: number, more: Partial<Scene.Rect> = {}): Scene.Rect => ({
    _tag: "Rect",
    id: "a",
    role: "node",
    x,
    y: 0,
    width: 100,
    height: 100,
    ...more
  })
  const one = (m: Scene.Mark): Scene.Scene => Scene.overlay(Scene.empty(400, 400), [m])

  it("turns the shortest way round unless asked literally", () => {
    // 350° to 10° is +20°: a quarter of the way is 355°, which is −5°.
    near(Morph.blendTransforms([turn(350), turn(10)], [0.75, 0.25]), turn(-5))
    // 170° to 190° is +20° the shortest way, 180° halfway; literally, 190° reads as −170°, and 170° to −170° passes 0°.
    near(Morph.blendTransforms([turn(170), turn(190)], [0.5, 0.5]), turn(180))
    near(Morph.blendTransforms([turn(170), turn(190)], [0.5, 0.5], { rotation: "literal" }), turn(0))
  })

  it("keeps a half turn a turn in polar form, where averaging the entries collapses it", () => {
    // 0° to 180°: a quarter turn halfway. Entry by entry, (1 − 1) / 2: nothing.
    near(Morph.blendTransforms([turn(0), turn(180)], [0.5, 0.5]), turn(90))
    near(Morph.blendTransforms([turn(0), turn(180)], [0.5, 0.5], { transform: "matrix" }), [0, 0, 0, 0, 0, 0])
  })

  it("unwraps turns about the anchor's", () => {
    // 170°, −170° and 0°, a third each. About the first: 0°, +20° and −170° from it, their mean −50°, so 120°. About
    // the third: +170°, −170° and 0°, their mean 0°.
    const turns = [turn(170), turn(-170), turn(0)]
    const thirds = [1 / 3, 1 / 3, 1 / 3]
    near(Morph.blendTransforms(turns, thirds), turn(120))
    near(Morph.blendTransforms(turns, thirds, { anchor: 2 }), turn(0))
  })

  it("writes a blend into the caller's buffer, emptied first", () => {
    const from = one(box(0))
    const to = one(box(100))
    const buffer: Array<Scene.Mark> = [box(999), box(998)]
    const out = Morph.blendInto({ ...Scene.empty(400, 400), marks: buffer }, [from, to], [0.5, 0.5])
    // The marks are the buffer itself, holding the blend alone: the box halfway, at 50.
    expect(out.marks).toBe(buffer)
    expect(Array.map(buffer, (m) => (isRect(m) ? m.x : undefined))).toEqual([50])
    expect(out.marks).toEqual(Morph.blend([from, to], [0.5, 0.5]).marks)
    // A buffer that can't be written is left alone.
    const frozen = Object.freeze([box(999)])
    const fresh = Morph.blendInto({ ...Scene.empty(400, 400), marks: frozen }, [from, to], [0.25, 0.75])
    expect(fresh.marks).not.toBe(frozen)
    expect(Array.map(fresh.marks, (m) => (isRect(m) ? m.x : undefined))).toEqual([75])
    expect(frozen).toHaveLength(1)
  })

  it("is `blend` of the two, by `1 − progress` and `progress`", () => {
    const from = one(box(0))
    const to = one(box(100, { width: 200 }))
    expect(Morph.between(from, to, 0.3)).toEqual(Morph.blend([from, to], [0.7, 0.3]))
    const mid = Morph.between(from, to, 0.3).marks[0]
    // 30 and 130 px: the geometry itself, never a scale laid over it.
    expect(mid).toMatchObject({ x: 30, width: 130 })
    expect(mid?.transform).toBeUndefined()
  })

  it("holds a pinned pose through the blend, by mark id or part", () => {
    const from = one(box(0, { pose: { x: 10 } }))
    const to = one(box(100, { pose: { x: 30 } }))
    // The pin replaces the mark's pose; it is not blended toward (spec 03 "Landed").
    const held = Morph.between(from, to, 0.5, { pinnedPoses: new Map([["a", { x: 7, y: 3 }]]) })
    expect(held.marks[0]?.pose).toEqual({ x: 7, y: 3 })
    const byPart = Morph.between(one(box(0, { part: "nodes/a" })), one(box(100, { part: "nodes/a" })), 0.5, {
      pinnedPoses: new Map([["nodes/a", { rotate: 15 }]])
    })
    expect(byPart.marks[0]?.pose).toEqual({ rotate: 15 })
  })

  it("cuts two shapes that differ to segments no shorter than `resample`, 24 at most", () => {
    // A 100 px square (four sides, 400 px round) and a triangle (three, 341 px round): 400 / resample segments, held
    // from the more sides of the two (4) to 24. Each segment is a cubic: six numbers after the first point's two.
    const triangle: Scene.Mark = {
      _tag: "Path",
      id: "a",
      role: "node",
      outline: Scene.polyline([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 0, y: 100 }], { closed: true })
    }
    const numbers = (resample?: number) => {
      const m = Morph.between(one(box(0)), one(triangle), 0.5, resample === undefined ? {} : { resample }).marks[0]
      return isPath(m) ? Array.map(m.outline.contours, (c) => c.points.length) : []
    }
    expect(numbers(100)).toEqual([2 + 6 * 4])
    expect(numbers(50)).toEqual([2 + 6 * 8])
    expect(numbers(10)).toEqual([2 + 6 * 24])
    // 2 px unless given: 200 segments asked, 24 kept.
    expect(numbers()).toEqual([2 + 6 * 24])
  })

  it("blends paint round the hue wheel only two-way, the shorter way or the longer", () => {
    // Red sits near 29° of OKLCH's hue and blue near 264°: the shorter way between them passes magenta (red and blue
    // over green), the longer way green. OKLab goes straight through, as `Color.mix` does.
    const from = one(box(0, { paint: { fill: "#ff0000" } }))
    const to = one(box(0, { paint: { fill: "#0000ff" } }))
    const fill = (space?: "oklab" | "oklch-shorter" | "oklch-longer") =>
      Morph.between(from, to, 0.5, space === undefined ? {} : { space }).marks[0]?.paint?.fill ?? ""
    const mixed = (hue?: "shorter" | "longer") =>
      Option.getOrUndefined(
        Color.mix("#ff0000", "#0000ff", 0.5, hue === undefined ? {} : { space: "oklch", hue })
      )
    expect(fill()).toBe(mixed())
    expect(fill("oklab")).toBe(mixed())
    expect(fill("oklch-shorter")).toBe(mixed("shorter"))
    expect(fill("oklch-longer")).toBe(mixed("longer"))
    const channels = (hex: string) =>
      Array.map([1, 3, 5], (i) => globalThis.Number.parseInt(String.slice(i, i + 2)(hex), 16))
    const [sr, sg, sb] = channels(fill("oklch-shorter"))
    const [lr, lg, lb] = channels(fill("oklch-longer"))
    expect(Math.min(sr ?? 0, sb ?? 0)).toBeGreaterThan(sg ?? 255)
    expect(lg ?? 0).toBeGreaterThan(Math.max(lr ?? 255, lb ?? 255))
  })
})
