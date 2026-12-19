/**
 * `Scene.trace` where a ray meets an outline at the very edge of what rounding can tell: it starts on the outline, runs
 * along a side, or goes through an open end or a corner, on marks with no area too. The point must not depend on which
 * way the last bit fell, so a mark drawn through a map traces the mapped point (`traceAffine`, here at 2,000 runs on
 * several seeds). Expected points are worked by hand.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Geometry from "effect-diagram/Geometry"
import * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"

const path = (points: ReadonlyArray<Scene.Point>, closed = false): Scene.Mark => ({
  _tag: "Path",
  id: "m",
  role: "node",
  outline: Scene.polyline(points, { closed })
})

/** Turned, scaled unevenly, sheared and moved far: none of its numbers is exact in binary. */
const MAPS: ReadonlyArray<Scene.Matrix> = Array.makeBy(24, (i) => {
  const c = Math.cos(i * 0.27)
  const s = Math.sin(i * 0.27)
  return [1.7 * c, 1.7 * s, 0.3 * c - 0.6 * s, 0.3 * s + 0.6 * c, 613.1 - 97 * i, 41.7 * i]
})

/** The mark traced as it is, and through every map from the mapped start: each must be the point expected, mapped. */
const tracesTo = (mark: Scene.Mark, d: Scene.Point, want: Scene.Point, options: Scene.TraceOptions = {}) => {
  const near = (got: Option.Option<Scene.Point>, p: Scene.Point) => {
    const at = Option.getOrThrow(got)
    expect(at.x).toBeCloseTo(p.x, 5)
    expect(at.y).toBeCloseTo(p.y, 5)
  }
  near(Scene.trace(mark, d, options), want)
  for (const t of MAPS) {
    const { origin } = options
    const mapped = origin === undefined || origin === "anchor" || origin === "polylabel"
      ? options
      : { ...options, origin: Geometry.apply(t, origin) }
    const way = { x: t[0] * d.x + t[2] * d.y, y: t[1] * d.x + t[3] * d.y }
    near(Scene.trace({ ...mark, transform: t }, way, mapped), Geometry.apply(t, want))
  }
}

// The shape `traceAffine` found at `{ runs: 40000, seed: 1 }`, run 12,603, in round numbers.
describe("a thin spur: a side 2 px wide across, then a side back through the centre and out", () => {
  // From (14, 1) down to (14, -1), back to (-6, 0), and out to (15, 0) along the x axis. Its box is 21 by 2 from
  // (-6, -1), so its centre, where a ray starts, is (4.5, 0): on its last side.
  const spur = path([{ x: 14, y: 1 }, { x: 14, y: -1 }, { x: -6, y: 0 }, { x: 15, y: 0 }])

  it("along the side the ray starts on, it ends at the side's end", () => {
    tracesTo(spur, { x: 1, y: 0 }, { x: 15, y: 0 })
    tracesTo(spur, { x: -3, y: 0 }, { x: -6, y: 0 })
  })

  it("off that side, the start is no crossing: the ray goes on to the next one, or out of the box", () => {
    // Up at 45°: nothing above the last side but the box's top, y = 1.
    tracesTo(spur, { x: 1, y: 1 }, { x: 5.5, y: 1 })
    // Down: the side from (14, -1) to (-6, 0), y = -(x + 6) / 20, at x = 4.5.
    tracesTo(spur, { x: 0, y: -1 }, { x: 4.5, y: -0.525 })
    // Nearly along it, 1 up in 1,000: the end side, x = 14.
    tracesTo(spur, { x: 1000, y: 1 }, { x: 14, y: 0.0095 })
  })
})

describe("collinear and open ends", () => {
  it("a slanted line is met at its ends along itself", () => {
    const line = path([{ x: 10, y: 20 }, { x: 100, y: 50 }])
    tracesTo(line, { x: 3, y: 1 }, { x: 100, y: 50 })
    tracesTo(line, { x: -90, y: -30 }, { x: 10, y: 20 })
  })

  it("a ray aimed at an open end, or at a corner it only touches, meets it", () => {
    const from = { origin: { x: 0.1, y: 0.2 } }
    // The sides leave (30.1, 10.3) up and to the right, all on one side of the ray.
    const open = path([{ x: 30.1, y: 10.3 }, { x: 30.1, y: 90 }])
    tracesTo(open, { x: 30, y: 10.1 }, { x: 30.1, y: 10.3 }, from)
    const corner = path([{ x: 30.1, y: 10.3 }, { x: 60.3, y: 80.7 }, { x: 20.9, y: 90.1 }], true)
    tracesTo(corner, { x: 30, y: 10.1 }, { x: 30.1, y: 10.3 }, from)
  })
})

describe("marks with no area", () => {
  const level = path([{ x: 10.1, y: 20.3 }, { x: 110.1, y: 20.3 }])
  const flat: Scene.Mark = { _tag: "Rect", id: "m", role: "node", x: 10.1, y: 20.3, width: 100, height: 0 }
  const dot: Scene.Mark = { _tag: "Rect", id: "m", role: "node", x: 10.1, y: 20.3, width: 0, height: 0 }

  it("a ray across a line stops where it starts, from the line's centre or any point on it", () => {
    for (const mark of [level, flat]) {
      for (const hit of ["first", "outermost"] as const) {
        tracesTo(mark, { x: 0, y: 1 }, { x: 60.1, y: 20.3 }, { hit })
        tracesTo(mark, { x: 2, y: -1 }, { x: 33.3, y: 20.3 }, { hit, origin: { x: 33.3, y: 20.3 } })
      }
      tracesTo(mark, { x: 1, y: 0 }, { x: 110.1, y: 20.3 })
    }
  })

  it("a point is traced as itself, whichever way", () => {
    for (const d of [{ x: 1, y: 0 }, { x: -1, y: 3 }]) tracesTo(dot, d, { x: 10.1, y: 20.3 })
  })

  it("a ray that misses a line still gives none", () => {
    expect(Option.isNone(Scene.trace(level, { x: 1, y: 0 }, { origin: { x: 0, y: 20.4 } }))).toBe(true)
    expect(Option.isNone(Scene.trace(level, { x: 0, y: 1 }, { origin: { x: 60, y: 20.4 } }))).toBe(true)
  })
})

describe("traceAffine and traceOnBoundary past the suite's 200 runs", () => {
  for (const seed of [1, 2, 3]) {
    it.effect(`2,000 runs, seed ${seed}`, () =>
      Effect.gen(function*() {
        const affine = yield* Testing.SceneLaws.traceAffine({ runs: 2000, seed })
        expect(affine, affine.message).toEqual({ law: "traceAffine", ok: true })
        const boundary = yield* Testing.SceneLaws.traceOnBoundary({ runs: 2000, seed })
        expect(boundary, boundary.message).toEqual({ law: "traceOnBoundary", ok: true })
      }))
  }
})
