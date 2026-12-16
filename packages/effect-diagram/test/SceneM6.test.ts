/**
 * Spec 02's Phase 1 leftovers (FINISH M6): `Scene.CombinerDefs` (§3.5 item 6), and `Scene.trace` of a mark its map
 * flattens (§3.5 item 4), which gave none where the spec asks a point of every mark with finite bounds. Every expected
 * value is worked by hand in the comment above it.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Scene from "effect-diagram/Scene"
import * as Array from "effect/Array"
import * as Option from "effect/Option"

const sky: Scene.FillDef = { _tag: "LinearGradient", angle: 0, stops: [{ offset: 0, color: "#ff0000" }] }
const dusk: Scene.FillDef = { _tag: "LinearGradient", angle: 90, stops: [{ offset: 1, color: "#000080" }] }
const sun: Scene.FillDef = { _tag: "RadialGradient", stops: [{ offset: 0, color: "#ffff00" }] }
const dots: Scene.FillDef = { _tag: "Pattern", kind: "dots", size: 8, color: "text" }
const lift: Scene.EffectDef = { _tag: "Shadow", dx: 0, dy: 2, blur: 4, color: "#000000" }
const glow: Scene.EffectDef = { _tag: "Glow", blur: 6, color: "#ffffff" }

describe("Scene.CombinerDefs", () => {
  const { combine } = Scene.CombinerDefs
  const a: Scene.Defs = { fills: { sky, sun }, effects: { lift } }
  const b: Scene.Defs = { fills: { sky: dusk }, effects: { glow } }

  it("merges each family by name: the second's def of a name replaces the first's, and the rest of both stay", () => {
    // sky is in both: b's dusk over a's. sun is a's alone, glow b's alone.
    expect(combine(a, b)).toEqual({ fills: { sky: dusk, sun }, effects: { lift, glow } })
    // The other way round, a's sky is the later one.
    expect(combine(b, a)).toEqual({ fills: { sky, sun }, effects: { glow, lift } })
  })

  it("leaves out a family neither has, and {} changes nothing on either side", () => {
    expect(combine({}, a)).toEqual(a)
    expect(combine(a, {})).toEqual(a)
    expect(combine({}, {})).toStrictEqual({})
    // Fills only on both sides: no `effects` key appears (toStrictEqual tells a key from none). One family a side: both.
    expect(combine({ fills: { sky } }, { fills: { sun } })).toStrictEqual({ fills: { sky, sun } })
    expect(combine({ fills: { sky } }, { effects: { glow } })).toEqual({ fills: { sky }, effects: { glow } })
  })

  it("is associative, so a list of defs folds to one whichever way it is grouped", () => {
    const c: Scene.Defs = { fills: { sun: dots } }
    // sky: a's, then b's dusk. sun: a's, then c's dots. lift and glow each named once.
    const all = { fills: { sky: dusk, sun: dots }, effects: { lift, glow } }
    expect(combine(combine(a, b), c)).toEqual(all)
    expect(combine(a, combine(b, c))).toEqual(all)
    expect(Array.reduce([a, b, c], {}, combine)).toEqual(all)
  })

  it("is how place puts a host's defs over its guest's: the host's sky kept, the guest's sun added", () => {
    const host = { ...Scene.empty(100, 100), defs: { fills: { sky } } }
    const guest = { ...Scene.empty(10, 10), defs: { fills: { sky: dusk, sun } } }
    const placed = Scene.place(host, guest, { id: "prop" })
    expect(placed.defs).toEqual({ fills: { sky, sun } })
    // Neither names an effect, so the scene gets no empty table of them.
    expect(placed.defs).toStrictEqual({ fills: { sky, sun } })
  })
})

describe("Scene.trace of a mark its map flattens", () => {
  const box: Scene.Rect = { _tag: "Rect", id: "box", role: "node", x: 0, y: 0, width: 100, height: 50 }
  const traced = (mark: Scene.Mark, x: number, y: number, options?: Scene.TraceOptions) =>
    Option.getOrUndefined(Scene.trace(mark, { x, y }, options))
  const near = (p: Scene.Point | undefined, x: number, y: number) => {
    expect(p?.x).toBeCloseTo(x, 9)
    expect(p?.y).toBeCloseTo(y, 9)
  }

  it("traces a mark scaled to 0 on both axes as the one point it is drawn at", () => {
    // Every point of the box goes to (30, 40): every ray leaves it there, a setback of 5 along x stops 5 farther.
    const dot: Scene.Rect = { ...box, transform: [0, 0, 0, 0, 30, 40] }
    expect(traced(dot, 1, 1)).toEqual({ x: 30, y: 40 })
    expect(traced(dot, -3, 0, { hit: "first" })).toEqual({ x: 30, y: 40 })
    expect(traced(dot, 1, 0, { setback: 5 })).toEqual({ x: 35, y: 40 })
    // A pose that scales to 0 about the box's centre (50, 25) draws it there.
    expect(traced({ ...box, pose: { scale: 0 } }, 0, 1)).toEqual({ x: 50, y: 25 })
  })

  it("traces a mark scaled to 0 on one axis as the level line it is drawn as", () => {
    // (x, y) goes to (2x + 10, 20): the box is the line from (10, 20) to (210, 20), its centre (50, 25) at (110, 20).
    const level: Scene.Rect = { ...box, transform: [2, 0, 0, 0, 10, 20] }
    expect(traced(level, 1, 0)).toEqual({ x: 210, y: 20 })
    expect(traced(level, -1, 0)).toEqual({ x: 10, y: 20 })
    // Across the line, or at any slant to it, the ray leaves the line where it starts.
    expect(traced(level, 0, 1)).toEqual({ x: 110, y: 20 })
    expect(traced(level, 1, 1)).toEqual({ x: 110, y: 20 })
    // From a point given, where the mark is drawn: along the line from (60, 20), and from (60, 0) down onto it.
    expect(traced(level, 1, 0, { origin: { x: 60, y: 20 } })).toEqual({ x: 210, y: 20 })
    expect(traced(level, 0, 1, { origin: { x: 60, y: 0 } })).toEqual({ x: 60, y: 20 })
    // A ray that never meets the line gives none: level, 5 px above it.
    expect(traced(level, 1, 0, { origin: { x: 60, y: 15 } })).toBeUndefined()
  })

  it("traces a mark flattened onto a slanted line along that line, not along the line's box", () => {
    // (x, y) goes to (x + y, x + y): the box is the line from (0, 0) to (150, 150), its centre (50, 25) at (75, 75).
    const slant: Scene.Rect = { ...box, transform: [1, 1, 1, 1, 0, 0] }
    near(traced(slant, 1, 1), 150, 150)
    near(traced(slant, -2, -2), 0, 0)
    // A level ray is not along the line: it leaves the line where it starts, not at the line's box's edge (150, 75).
    near(traced(slant, 1, 0), 75, 75)
  })

  it("reaches as far along the line as the outline's curve does, between its cubics' ends", () => {
    // (x, y) goes to (x + y, 0): a circle of radius 10 about (0, 0) reaches x + y = 10√2 at 45°, inside a cubic (the
    // four cubics of a circle are within 0.03% of it). An ellipse 30 by 10 scaled to 0 across is the line x = 0, 10 up
    // and down.
    const circle: Scene.Ellipse = { _tag: "Ellipse", id: "c", role: "node", cx: 0, cy: 0, rx: 10, ry: 10 }
    const far = traced({ ...circle, transform: [1, 0, 1, 0, 0, 0] }, 1, 0)
    expect(far?.x).toBeCloseTo(10 * Math.SQRT2, 2)
    expect(far?.y).toBe(0)
    const oval: Scene.Ellipse = { ...circle, rx: 30, transform: [0, 0, 0, 1, 0, 0] }
    expect(traced(oval, 0, 1)).toEqual({ x: 0, y: 10 })
    expect(traced(oval, 0, -1)).toEqual({ x: 0, y: -10 })
  })

  it("sets back along a direction near the least a number holds as along any other", () => {
    // The direction is (-1, -4) of the least number: its length, √17 of them, is measured as 4, so a unit made from
    // it once is (-0.25, -1), 3% long. From the box's centre (50, 25) the ray meets the top edge 25 up and 6.25
    // left, at (43.75, 0); a setback of √17 along (-1, -4)/√17 stops 1 farther left and 4 farther up.
    const at = traced(box, -5e-324, -2e-323, { setback: Math.sqrt(17) })
    near(at, 42.75, -4)
    // A point's setback the same way: √17 from (30, 40) is (29, 36).
    near(traced({ ...box, transform: [0, 0, 0, 0, 30, 40] }, -5e-324, -2e-323, { setback: Math.sqrt(17) }), 29, 36)
  })

  it("gives none for a direction of 0 or a map that is not a number, flattened or not", () => {
    expect(traced({ ...box, transform: [0, 0, 0, 0, 30, 40] }, 0, 0)).toBeUndefined()
    expect(traced({ ...box, transform: [globalThis.Number.NaN, 0, 0, 0, 0, 0] }, 1, 0)).toBeUndefined()
    expect(traced({ ...box, transform: [0, 0, 0, 0, Infinity, 0] }, 1, 0)).toBeUndefined()
  })
})
