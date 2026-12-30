/**
 * Geometry: the plain primitives every package that draws shares. Maps undone only when they can be (a NaN map is not),
 * path data read with every command SVG has, its reads kept but bounded, ends' tangents that walk back past a handle on
 * the endpoint, ends drawn back with their handles, the scene's line ends drawn on them, and a halving search that ends
 * on a number that holds.
 */
import * as Geometry from "@effect-diagram/scene/Geometry"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Visual from "@effect-diagram/scene/Visual"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import { isPath, measure } from "./fixtures.ts"

const close = (a: ReadonlyArray<number>, b: ReadonlyArray<number>) => {
  expect(a.length).toBe(b.length)
  for (let i = 0; i < a.length; i++) expect(a[i]).toBeCloseTo(b[i] ?? NaN, 9)
}

describe("Geometry affine", () => {
  it("undoes a map, and refuses one that flattens the plane or is not a number (B2)", () => {
    const m: Scene.Matrix = [2, 0, 0, 4, 10, 20]
    const back = Geometry.invert(m)
    expect(back).toBeDefined()
    close(Geometry.times(m, back ?? Geometry.ID), Geometry.ID)
    expect(Geometry.invert([1, 2, 2, 4, 0, 0])).toBeUndefined()
    expect(Geometry.invert([NaN, 0, 0, 1, 0, 0])).toBeUndefined()
    expect(Geometry.applyXY(m, 1, 1)).toEqual({ x: 12, y: 24 })
    expect(Geometry.apply(undefined, { x: 3, y: 4 })).toEqual({ x: 3, y: 4 })
    expect(Geometry.mapFlat(m, [0, 0, 1, 1])).toEqual([10, 20, 12, 24])
  })

  it("undoes no map whose determinant is under 1e-12 or overflows, but a ray still leaves a mark drawn that small", () => {
    const tiny: Scene.Matrix = [1e-7, 0, 0, 1e-7, 5, 5]
    expect(Geometry.invert(tiny)).toBeUndefined()
    expect(Geometry.invert([1e200, 0, 0, 1e200, 0, 0])).toBeUndefined()
    const mark: Scene.Mark = {
      _tag: "Rect",
      id: "r",
      role: "node",
      x: -10,
      y: -10,
      width: 20,
      height: 20,
      transform: tiny
    }
    const at = Option.getOrThrow(Scene.trace(mark, { x: 1, y: 0 }))
    expect(at.x - 5).toBeCloseTo(1e-6, 12)
    expect(at.y).toBe(5)
  })

  it("mixes maps exactly at the ends, a half turn through a quarter turn of the same area", () => {
    const half: Scene.Matrix = [-1, 0, 0, -1, 0, 0]
    expect(Geometry.mix(Geometry.ID, half, 0)).toBe(Geometry.ID)
    expect(Geometry.mix(Geometry.ID, half, 1)).toBe(half)
    const mid = Geometry.mix(Geometry.ID, Geometry.similarity(90, 2, 4, 6), 0.5)
    expect(Geometry.det(mid)).toBeCloseTo(1.5 * 1.5, 9)
    close(mid.slice(4), [2, 3])
    expect(Geometry.det(Geometry.mix(Geometry.ID, half, 0.5))).toBeCloseTo(1, 9)
    close(Geometry.mix(Geometry.ID, half, 0.5, { transform: "matrix" }), [0, 0, 0, 0, 0, 0])
  })
})

describe("Geometry paths", () => {
  it("reads relative commands from the current point, and H, V and repeated pairs (B3)", () => {
    const abs = Geometry.parsePath("M1 1L3 1L3 3Z")
    const rel = Geometry.parsePath("m1 1 l2 0 l0 2 z")
    expect(rel).toEqual(abs)
    expect(abs[0]?.closed).toBe(true)
    expect(Geometry.parsePath("M1 1H3V3Z")).toEqual(abs)
    expect(Geometry.parsePath("M1 1 3 1 3 3Z")).toEqual(abs)
    expect(Geometry.parsePath("m0 0 c1 0 1 1 0 1")).toEqual([{ points: [0, 0, 1, 0, 1, 1, 0, 1], closed: false }])
    // A second subpath moves from where the first closed: its start.
    expect(Geometry.parsePath("M1 1L3 1Z m1 0 l1 0")[1]?.points.slice(0, 2)).toEqual([2, 1])
  })

  it("reads a quadratic curve as the cubic it equals, and a smooth one from the handle before it mirrored", () => {
    // Each handle is two thirds of the way from its end to the control point: (3, 6), then its mirror (9, -6).
    const hump = [0, 0, 2, 4, 4, 4, 6, 0, 8, -4, 10, -4, 12, 0]
    close(Geometry.parsePath("M0 0Q3 6 6 0T12 0")[0]?.points ?? [], hump)
    close(Geometry.parsePath("m0 0q3 6 6 0t6 0")[0]?.points ?? [], hump)
    close(Geometry.parsePath("M0 0Q3 6 6 0 9 -6 12 0")[0]?.points ?? [], hump)
    const bend = [0, 0, 0, 1, 1, 2, 2, 2, 3, 2, 4, 3, 4, 4]
    expect(Geometry.parsePath("M0 0C0 1 1 2 2 2S4 3 4 4")).toEqual([{ points: bend, closed: false }])
    expect(Geometry.parsePath("m0 0c0 1 1 2 2 2s2 1 2 2")).toEqual([{ points: bend, closed: false }])
    // With no curve of its own kind right before it there is nothing to mirror: the handle is on the point.
    const plain = [1, 1, 1, 1, 2, 3, 3, 3]
    expect(Geometry.parsePath("M1 1S2 3 3 3")[0]?.points).toEqual(plain)
    expect(Geometry.parsePath("M-2 1Q0 9 1 1S2 3 3 3")[0]?.points.slice(-8)).toEqual(plain)
    expect(Geometry.parsePath("M1 1C0 5 3 9 1 1ZS2 3 3 3")[1]?.points).toEqual(plain)
    close(Geometry.parsePath("M0 0C0 1 1 2 2 2T5 5")[0]?.points.slice(-8) ?? [], [2, 2, 2, 2, 3, 3, 5, 5])
    // A round corner: two straight sides and the curve between them.
    close(Geometry.parsePath("M176 352H262Q270 352 270 360V448")[0]?.points.slice(6, 14) ?? [], [
      262,
      352,
      262 + 16 / 3,
      352,
      270,
      360 - 16 / 3,
      270,
      360
    ])
  })

  it("reads an arc as a cubic for each quarter turn, its flags choosing one of the four that fit", () => {
    const ends = (d: string) => {
      const p = Geometry.parsePath(d)[0]?.points ?? []
      return Array.flatMap(Array.range(1, Geometry.segmentsOf(p)), (i) => p.slice(6 * i, 6 * i + 2))
    }
    const h = (10 * 4 * (Math.SQRT2 - 1)) / 3
    // A quarter turn round (0, 10), and the other way, round (10, 0).
    close(Geometry.parsePath("M0 0A10 10 0 0 1 10 10")[0]?.points ?? [], [0, 0, h, 0, 10, 10 - h, 10, 10])
    close(Geometry.parsePath("M0 0A10 10 0 0 0 10 10")[0]?.points ?? [], [0, 0, 0, h, 10 - h, 10, 10, 10])
    // The long way: three quarters round (10, 0), and round (0, 10).
    close(ends("M0 0A10 10 0 1 1 10 10"), [10, -10, 20, 0, 10, 10])
    close(ends("M0 0A10 10 0 1 0 10 10"), [-10, 10, 0, 20, 10, 10])
    // A half turn; radii too short to reach grow until they do, and a radius below 0 is one above it.
    close(ends("M0 0A5 5 0 0 1 10 0"), [5, -5, 10, 0])
    close(ends("M0 0A1 1 0 0 1 10 0"), [5, -5, 10, 0])
    close(ends("M0 0A-5 -5 0 0 1 10 0"), [5, -5, 10, 0])
    // An ellipse a quarter turned is the one with its radii changed over.
    close(
      Geometry.parsePath("M0 0A10 5 90 0 1 5 10")[0]?.points ?? [],
      Geometry.parsePath("M0 0A5 10 0 0 1 5 10")[0]?.points ?? [NaN]
    )
    // Three quarters of an ellipse round (0, 0) turned by 30 degrees, from its first axis: over each axis, and on it all
    // the way.
    const c = Math.cos(Math.PI / 6)
    const s = Math.sin(Math.PI / 6)
    const d = `M${6 * c} ${6 * s}A6 3 30 1 1 ${3 * s} ${-3 * c}`
    close(ends(d), [-3 * s, 3 * c, -6 * c, -6 * s, 3 * s, -3 * c])
    const flat = Geometry.flatten(Geometry.parsePath(d)[0]?.points ?? [])
    expect(flat.length).toBe(2 * 25)
    for (let i = 0; i < flat.length; i += 2) {
      const [x = 0, y = 0] = flat.slice(i, i + 2)
      expect(Math.hypot((c * x + s * y) / 6, (c * y - s * x) / 3)).toBeCloseTo(1, 3)
    }
  })

  it("reads an arc with no radius as a line, one that goes nowhere as nothing, and flags written together", () => {
    expect(Geometry.parsePath("M0 0A0 5 0 0 1 3 0")).toEqual(Geometry.parsePath("M0 0L3 0"))
    expect(Geometry.parsePath("M1 1A5 5 0 0 1 1 1L2 2")).toEqual(Geometry.parsePath("M1 1L2 2"))
    const apart = Geometry.parsePath("M0 0a10 10 0 0 1 10 10 10 10 0 0 1 -10 10")
    expect(Geometry.segmentsOf(apart[0]?.points ?? [])).toBe(2)
    expect(Geometry.parsePath("M0 0a10 10 0 0110 10 10 10 0 01-10 10")).toEqual(apart)
    expect(Geometry.parsePath("m0,0a10,10,0,0,1,10,10,10,10,0,0,1,-10,10")).toEqual(apart)
    // Two half turns end where they began, so closing them adds no segment.
    const disc = Geometry.parsePath("M0 0A5 5 0 0 1 10 0A5 5 0 0 1 0 0Z")
    expect(Array.map(disc, (sub) => [sub.closed, Geometry.segmentsOf(sub.points)])).toEqual([[true, 4]])
    for (const d of ["M0 0A", "M0 0A1e-320 1 0 0 1 3 0", "M0 0A1e300 1e300 0 0 1 3 0", "M0 0A5 5 0 0 1 0 0Z"]) {
      expect(Array.every(Geometry.parsePath(d), (sub) => Array.every(sub.points, globalThis.Number.isFinite))).toBe(
        true
      )
    }
  })

  it("reads a leading ! as stroked only: its closed subpaths come back open", () => {
    expect(Geometry.parsePath("!M0 0L1 0L1 1Z")[0]?.closed).toBe(false)
  })

  it("keeps what it read, but only the most recently used paths, so authors' paths cannot pile up (L1, L2)", () => {
    const d = "M0 0L0.25 0.75"
    const first = Geometry.parsePath(d)
    expect(Geometry.parsePath(d)).toBe(first)
    for (let i = 0; i < 1000; i++) Geometry.parsePath(`M0 0L${i} 1`)
    const again = Geometry.parsePath(d)
    expect(again).not.toBe(first)
    expect(again).toEqual(first)
  })

  it("takes an end's tangent from the first point away from it, past a handle on the endpoint (B3)", () => {
    expect(Geometry.endTangent([0, 0, 0, 1, 0, 2, 0, 2], true)).toEqual([0, 1])
    expect(Geometry.endTangent([5, 5, 5, 5, 5, 7, 5, 9], false)).toEqual([0, -1])
    expect(Geometry.endTangent([1, 1, 1, 1], true)).toEqual([1, 0])
  })

  it("draws an end back with its handle, so a short curve keeps its shape (B3)", () => {
    const p = [0, 0, 0, 1, 0, 2, 0, 3]
    Geometry.shortenEnd(p, true, 1)
    expect(p).toEqual([0, 0, 0, 1, 0, 1, 0, 2])
    const q = [0, 0, 1, 0, 2, 0, 3, 0]
    Geometry.shortenEnd(q, false, 1)
    expect(q).toEqual([1, 0, 2, 0, 2, 0, 3, 0])
  })

  it("guards shortenEnd when fewer than 4 or exactly 4 coordinates are given", () => {
    for (const short of [[], [1], [1, 2], [1, 2, 3]]) {
      const a = [...short]
      const b = [...short]
      Geometry.shortenEnd(a, true, 5)
      Geometry.shortenEnd(b, false, 5)
      expect(a).toEqual(short)
      expect(b).toEqual(short)
      expect(Reflect.ownKeys(a)).toEqual(Reflect.ownKeys(short))
      expect(Reflect.ownKeys(b)).toEqual(Reflect.ownKeys(short))
    }
    const segEnd = [0, 0, 10, 0]
    Geometry.shortenEnd(segEnd, true, 2)
    expect(segEnd).toEqual([0, 0, 8, 0])
    const segStart = [0, 0, 10, 0]
    Geometry.shortenEnd(segStart, false, 2)
    expect(segStart).toEqual([2, 0, 10, 0])
  })

  it("splits, closes, reverses, measures and samples a chain", () => {
    const c = [0, 0, 0, 1, 1, 1, 1, 0]
    const [a, b] = Geometry.split(c, 0.5)
    const at = Geometry.evalAt(c, 0, 0.5)
    close([a[6] ?? NaN, a[7] ?? NaN, b[0] ?? NaN, b[1] ?? NaN], [at.x, at.y, at.x, at.y])
    expect(Geometry.bernstein(0, 0, 1, 1, 0.5)).toBe(0.5)
    expect(Geometry.segmentsOf(c)).toBe(1)
    const square = Geometry.closeExplicitly([0, 0, 0, 0, 1, 0, 1, 0, 1, 0, 1, 1, 1, 1, 0, 1, 0, 1, 0, 1])
    expect(square.slice(-2)).toEqual([0, 0])
    expect(Geometry.closeExplicitly(square)).toBe(square)
    expect(Math.sign(Geometry.signedArea(square))).toBe(-Math.sign(Geometry.signedArea(Geometry.reversed(square))))
    const line: Array<number> = [0, 0]
    Geometry.lineTo(line, 3, 0)
    expect(line).toEqual([0, 0, 1, 0, 2, 0, 3, 0])
    close(Geometry.flatten(line, 3), [0, 0, 1, 0, 2, 0, 3, 0])
  })
})

describe("Geometry arcs", () => {
  it("draws a quarter turn from twelve o'clock as one cubic, from the arc's own start or a chain's end", () => {
    // A circle of 10 round 20, 20: its handles are 10 × 0.5523 long.
    const quarter = Geometry.arc([], 20, 20, 10, 0, Math.PI / 2)
    expect(Array.map(quarter, (n) => Number.round(n, 3))).toEqual([20, 10, 25.523, 10, 30, 14.477, 30, 20])
    expect(Geometry.arc([20, 10], 20, 20, 10, 0, Math.PI / 2)).toEqual(quarter)
    // Three quarters of a turn are three cubics.
    expect(Geometry.arc([], 20, 20, 10, 0, 1.5 * Math.PI)).toHaveLength(2 + 3 * 6)
  })
})

describe("Geometry numbers", () => {
  it("halves to the farthest number that still holds, toward either side", () => {
    const edge = Math.SQRT1_2
    const up = Geometry.farthest(0, 2, (at) => at <= edge, 20)
    expect(up).toBeLessThanOrEqual(edge)
    expect(edge - up).toBeLessThanOrEqual(2 / 2 ** 20)
    const down = Geometry.farthest(2, 0, (at) => at >= edge, 20)
    expect(down).toBeGreaterThanOrEqual(edge)
    expect(down - edge).toBeLessThanOrEqual(2 / 2 ** 20)
    // One halving asks for the middle and keeps it only if it holds; none asks for nothing.
    expect(Geometry.farthest(0, 2, (at) => at <= 1, 1)).toBe(1)
    expect(Geometry.farthest(0, 2, (at) => at < 1, 1)).toBe(0)
    expect(Geometry.farthest(0, 2, () => true, 0)).toBe(0)
  })
})

describe("Geometry boxes, rays and markers", () => {
  it("unions finite boxes, grows them and tests overlap", () => {
    const a = { x: 0, y: 0, width: 2, height: 2 }
    const b = { x: 1, y: 1, width: 2, height: 2 }
    expect(Geometry.union([a, b, { x: NaN, y: 0, width: 1, height: 1 }])).toEqual({ x: 0, y: 0, width: 3, height: 3 })
    expect(Geometry.union([])).toBeUndefined()
    expect(Geometry.inflate(a, 1)).toEqual({ x: -1, y: -1, width: 4, height: 4 })
    expect(Geometry.overlaps(a, b)).toBe(true)
    expect(Geometry.overlaps(a, { x: 2, y: 0, width: 1, height: 1 })).toBe(false)
    expect(Geometry.center(a)).toEqual({ x: 1, y: 1 })
    expect(Geometry.spot(a, 1, 0.5)).toEqual({ x: 2, y: 1 })
    expect(Geometry.boxOfFlat([3, 1, 0, 2])).toEqual({ x: 0, y: 1, width: 3, height: 1 })
    expect(Geometry.boxOfFlat([])).toBeUndefined()
    // What is not a number is passed over.
    expect(Geometry.boxOfFlat([0, 0, NaN, 1, 2, 2])).toEqual({ x: 0, y: 0, width: 2, height: 2 })
  })

  it("gives a mark whose outline has a point that is not a number no box, so nothing finds it", () => {
    const path = (id: string, points: ReadonlyArray<number>): Scene.Mark => //
    ({ _tag: "Path", id, role: "edge", outline: Scene.cubicOutline([{ points, closed: false }]) })
    const marks = [path("drawn", [0, 0, 1, 1, 2, 2, 3, 3]), path("not", [0, 0, NaN, 1, 2, 2, 3, 3])]
    const index = Scene.index({ ...Scene.empty(10, 10), marks })
    expect(index.search({ x: 0, y: 0, width: 10, height: 10 })).toEqual(["drawn"])
    expect(index.kNearest({ x: 0, y: 0 }, 5)).toEqual(["drawn"])
  })

  it("holds a point, or a box whole: on its edges too, and past them by no more than the slack", () => {
    const b = { x: 0, y: 0, width: 4, height: 2 }
    expect(Geometry.contains(b, { x: 4, y: 2 })).toBe(true)
    expect(Geometry.contains(b, { x: 4.5, y: 1 })).toBe(false)
    expect(Geometry.contains(b, { x: 4.5, y: 1 }, 0.5)).toBe(true)
    expect(Geometry.contains(b, { x: 1, y: NaN })).toBe(false)
    expect(Geometry.contains(b, b)).toBe(true)
    // Each side is asked: a box that starts inside may end outside, across or down, and one round `b` is not in it.
    expect(Geometry.contains(b, { x: 1, y: 1, width: 3.5, height: 1 })).toBe(false)
    expect(Geometry.contains(b, { x: 1, y: 1, width: 3, height: 1.5 })).toBe(false)
    expect(Geometry.contains(b, { x: 1, y: 1, width: 3.5, height: 1.5 }, 0.5)).toBe(true)
    expect(Geometry.contains(b, { x: -1, y: -1, width: 9, height: 9 })).toBe(false)
  })

  it("casts a ray at rings: the nearest crossing ahead, Infinity for none", () => {
    const ring = [-1, -1, 1, -1, 1, 1, -1, 1, -1, -1]
    expect(Geometry.rayRings(0, 0, 2, 0, [ring])).toBe(0.5)
    expect(Geometry.rayRings(5, 5, 1, 0, [ring])).toBe(Infinity)
  })

  it("sizes a marker on its stroke and sets its tip at a line's end", () => {
    expect(Geometry.markerLength(undefined, 1)).toBe(6)
    expect(Geometry.markerLength(100, 1)).toBe(24)
    expect(Geometry.markerLength(NaN, 1)).toBe(0)
    expect(Geometry.markerLength(6, 5)).toBe(24)
    expect(Geometry.placeMarker([1, 0.5, 0, 0], 10, 20, 0, 1, 4)).toEqual([10, 20, 12, 16])
  })

  it.effect("draws a scene line's filled end back with its last handle", () =>
    Effect.gen(function*() {
      const line = Visual.line({ x: 0, y: 0 }, { x: 0, y: 30 }, { head: "arrow", strokeWidth: 1 })
      const { marks } = yield* Visual.compile(line, { measure })
      const [drawn, ...ends] = Array.map(Array.filter(marks, isPath), (m) => m.outline.contours[0]?.points ?? [])
      // The line's handles are at its thirds; the arrow is 6 long on a line this thin, and hides 0.8 of itself.
      const cut = 6 * 0.8
      close(drawn ?? [], [0, 0, 0, 10, 0, 20 - cut, 0, 30 - cut])
      expect(ends.length).toBe(1)
    }))
})
