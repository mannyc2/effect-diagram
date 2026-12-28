/**
 * `Scene.trace`: where a ray from a mark leaves its outline, by hand on a square of 10, a ring, a hook and curves whose
 * crossings are known, and `Scene.anchor`, which takes the nearest. Then where a ray meets an outline at the very edge
 * of what rounding can tell: it starts on the outline, runs along a side, or goes through an open end or a corner, on
 * marks with no area too. The point must not depend on which way the last bit fell, so a mark drawn through a map
 * traces the mapped point.
 */
import * as Geometry from "@effect-diagram/scene/Geometry"
import * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import { box } from "./paintedMarks.ts"

type At = readonly [x: number, y: number]
type Case = readonly [name: string, mark: Scene.Mark, way: At, options: Scene.TraceOptions, expected: At]

const shape = (points: ReadonlyArray<At>, closed = true, more?: Partial<Scene.Path>): Scene.Path => ({
  _tag: "Path",
  id: "shape",
  role: "node",
  outline: Scene.polyline(Array.map(points, ([x, y]) => ({ x, y })), { closed }),
  ...more
})
const curve = (points: ReadonlyArray<number>, more?: Partial<Scene.Path>): Scene.Path => ({
  _tag: "Path",
  id: "curve",
  role: "edge",
  outline: Scene.cubicOutline([{ points, closed: false }]),
  ...more
})

/** One `it` a case: where a ray along `way` stops. */
const stops = (cases: ReadonlyArray<Case>, digits = 6) => {
  for (const [name, mark, [x, y], options, [ex, ey]] of cases) {
    it(name, () => {
      const at = Option.getOrThrow(Scene.trace(mark, { x, y }, options))
      expect(at.x).toBeCloseTo(ex, digits)
      expect(at.y).toBeCloseTo(ey, digits)
    })
  }
}
const from = (x: number, y: number, more?: Scene.TraceOptions): Scene.TraceOptions => ({ origin: { x, y }, ...more })

const square = box("a", [0, 0, 10, 10])
/** A plate of 30 with a hole of 10 in its middle. */
const ring: Scene.Path = {
  ...shape([]),
  outline: Scene.cubicOutline(
    Array.flatMap(
      [[0, 30], [10, 10]] as const,
      ([at, side]) => shape([[at, at], [at + side, at], [at + side, at + side], [at, at + side]]).outline.contours
    ),
    "evenodd"
  )
}
/** 10 across, then 10 down: its box is the square of 10, with nothing on its left and under it. */
const hook = shape([[0, 0], [10, 0], [10, 10]], false)

describe("a ray from the middle of a square of 10", () => {
  stops([
    ["leaves it on the right", square, [1, 0], {}, [10, 5]],
    ["leaves it on the left", square, [-1, 0], {}, [0, 5]],
    ["leaves it at the top", square, [0, -1], {}, [5, 0]],
    ["leaves it at the bottom", square, [0, 1], {}, [5, 10]],
    ["half as far down as across leaves it 2.5 lower", square, [2, 1], {}, [10, 7.5]],
    ["twice as far down as across, to the left", square, [-1, 2], {}, [2.5, 10]],
    ["through its corner stops there", square, [1, 1], {}, [10, 10]],
    ["is told by its way, not by how long it is", square, [200, 100], {}, [10, 7.5]]
  ])
})

describe("where a ray starts, and which crossing it takes", () => {
  // The largest circle in the L touches both outer sides and the inner corner (10, 10): r = √2 (10 - r).
  const r = 10 * Math.SQRT2 / (1 + Math.SQRT2)
  const ell = shape([[0, 0], [30, 0], [30, 10], [10, 10], [10, 30], [0, 30]])
  stops([
    ["from a point given", square, [1, 0], from(2, 3), [10, 3]],
    ["from outside, the outermost", square, [1, 0], from(-5, 5), [10, 5]],
    ["from outside, the first", square, [1, 0], from(-5, 5, { hit: "first" }), [0, 5]],
    ["from a ring's hole, the outermost", ring, [1, 0], {}, [30, 15]],
    ["from a ring's hole, the first", ring, [1, 0], { hit: "first" }, [20, 15]],
    ["the side that closes a shape", shape([[0, 0], [10, 0], [0, 10]]), [-1, 0], from(2, 2), [0, 2]]
  ])
  stops([
    ["from the point farthest inside, to the right", ell, [1, 0], { origin: "polylabel" }, [30, r]],
    ["from the point farthest inside, down", ell, [0, 1], { origin: "polylabel" }, [r, 30]],
    ["from the middle of a square, its farthest inside", square, [2, 1], { origin: "polylabel" }, [10, 7.5]]
  ], 1)
})

describe("a ray at a curve", () => {
  // y = 300 (t - 0.2)(t - 0.5)(t - 0.9) over x = 30 t: it crosses y = 0 at x = 6, 15 and 27.
  const wave = [0, -27, 10, 46, 20, -41, 30, 12]
  // y = 300 (t - 0.3)(t - 0.35)(t - 0.9): at x = 9 and 10.5, either side of its turn, and at 27. And that mirrored.
  const dip = curve([0, -28.35, 10, 40.65, 20, -45.35, 30, 13.65])
  const mirrored = curve([0, 13.65, 10, -45.35, 20, 40.65, 30, -28.35])
  // y = 750 (t - 0.2)(t - 0.6)(t + 0.8), which starts without a bend: at x = 6 and 18.
  const straight = curve([0, 72, 10, -58, 20, -188, 30, 432])
  // y = -60 t (1 - t): 11.25 up at t = 1/4 and 3/4, where x = 10 (3t² - 2t³); at its top 15 up.
  const arch = curve([0, 0, 0, -20, 10, -20, 10, 0])
  stops([
    ["meets the first of its three crossings", curve(wave), [1, 0], from(-5, 0, { hit: "first" }), [6, 0]],
    ["meets the last of its three crossings", curve(wave), [1, 0], from(-5, 0), [27, 0]],
    ["from between them meets the next", curve(wave), [1, 0], from(10, 0, { hit: "first" }), [15, 0]],
    ["past two of them meets the third", curve(wave), [1, 0], from(20, 0, { hit: "first" }), [27, 0]],
    ["from the far side meets them in turn", curve(wave), [-1, 0], from(40, 0, { hit: "first" }), [27, 0]],
    ["from the far side meets the last", curve(wave), [-1, 0], from(40, 0), [6, 0]],
    ["meets the first of two close together", dip, [1, 0], from(-5, 0, { hit: "first" }), [9, 0]],
    ["meets the second of two close together", dip, [1, 0], from(10, 0, { hit: "first" }), [10.5, 0]],
    ["meets the first of two close together later on", mirrored, [1, 0], from(5, 0, { hit: "first" }), [19.5, 0]],
    ["meets the second of two close together later on", mirrored, [1, 0], from(5, 0), [21, 0]],
    ["meets one that starts straight on its way up", straight, [1, 0], from(-5, 0, { hit: "first" }), [6, 0]],
    ["meets one that starts straight on its way down", straight, [1, 0], from(-5, 0), [18, 0]],
    ["meets an arch on its way in", arch, [1, 0], from(-5, -11.25, { hit: "first" }), [1.5625, -11.25]],
    ["meets an arch on its way out", arch, [1, 0], from(-5, -11.25), [8.4375, -11.25]],
    ["that only touches an arch meets it at its top", arch, [1, 0], from(-5, -15), [5, -15]],
    // y = 3t², x = 3t.
    ["meets a parabola where its height is", curve([0, 0, 1, 0, 2, 1, 3, 3]), [1, 0], from(-1, 0.75), [1.5, 0.75]],
    [
      "turned by a quarter meets the same crossings",
      curve(wave, { transform: [0, 1, -1, 0, 0, 0] }),
      [0, 1],
      from(0, -5, { hit: "first" }),
      [0, 6]
    ]
  ])
  // A circle's cubics are within 0.03% of it: (8, 6) and (6, 8) are 10 from the centre.
  const circle: Scene.Ellipse = { _tag: "Ellipse", id: "c", role: "node", cx: 0, cy: 0, rx: 10, ry: 10 }
  const turns = Array.map([10, 100, 190, 280], (turn): Case => {
    const x = Math.cos(turn * Math.PI / 180)
    const y = Math.sin(turn * Math.PI / 180)
    return [`leaves a circle at ${turn}°`, circle, [x, y], {}, [10 * x, 10 * y]]
  })
  stops([
    ...turns,
    ["off a circle's middle leaves it 10 from the middle", circle, [1, 0], from(0, 6), [8, 6]],
    ["off a circle's middle the other way", circle, [0, -1], from(-6, 1), [-6, -8]]
  ], 2)
})

describe("a ray that meets no side", () => {
  stops([
    ["stops where it leaves the outline's box on the left", hook, [-1, 0], {}, [0, 5]],
    ["stops where it leaves the outline's box at the bottom", hook, [0, 1], {}, [5, 10]],
    ["stops at a slant where it leaves the box first", hook, [-1, 2], {}, [2.5, 10]],
    // From (-5, 5), 4 down for 5 across: into the box at (0, 9), out of its bottom at (1.25, 10).
    ["from outside, stops where it leaves the box", hook, [5, 4], from(-5, 5), [1.25, 10]],
    ["from outside, the first, stops where it enters the box", hook, [5, 4], from(-5, 5, { hit: "first" }), [0, 9]]
  ])

  it("is none when it misses the box, or starts past it", () => {
    for (
      const [x, y, dx, dy] of [[-5, 5, -1, 0], [-5, 5, 0, 1], [5, 20, 1, 0], [-5, 12, 1, 0.1], [20, 20, 1, 1]] as const
    ) {
      expect(Option.isNone(Scene.trace(hook, { x: dx, y: dy }, from(x, y))), `${x}, ${y}`).toBe(true)
    }
  })

  it("is none when it has no way, or starts nowhere", () => {
    for (const way of [[0, 0], [NaN, 1], [1, NaN], [Infinity, 1]] as const) {
      expect(Option.isNone(Scene.trace(square, { x: way[0], y: way[1] })), `${way[0]}, ${way[1]}`).toBe(true)
    }
    expect(Option.isNone(Scene.trace(square, { x: 1, y: 0 }, from(NaN, 5)))).toBe(true)
    expect(Option.isNone(Scene.trace(shape([]), { x: 1, y: 0 }))).toBe(true)
  })
})

describe("how far past the outline a ray stops", () => {
  const outer: Scene.TraceOptions = { stroke: "outer" }
  const drawn = (paint: Scene.Paint, more?: Partial<Scene.Rect>): Scene.Rect => ({ ...square, paint, ...more })
  const thick = { stroke: "text", strokeWidth: 4 }
  const diamond = shape([[10, 0], [20, 10], [10, 20], [0, 10]], true, { paint: thick })
  const twice = { transform: [2, 0, 0, 2, 0, 0] } as const
  // The diamond's right lower side is x + y = 30, its stroke's outer edge 2 farther out: x + y = 30 + 2√2.
  const s = (10 + 2 * Math.SQRT2) / 3
  // At a slant of 1 in 10 a ray meets the bottom at a cosine of 0.0995: under the mitre's 1/4, so 4 half-widths past.
  const long = Math.hypot(10, 1)
  stops([
    ["is nothing, unless asked", drawn(thick), [1, 0], {}, [10, 5]],
    ["is nothing on the line itself", drawn(thick), [1, 0], { stroke: "path" }, [10, 5]],
    ["is half the stroke, straight through a side", drawn(thick), [1, 0], outer, [12, 5]],
    ["is out to the stroke's edge at a slant", drawn(thick), [2, 1], outer, [12, 8.5]],
    ["is out to a slanted side's stroke", diamond, [2, 1], outer, [10 + 2 * s, 10 + s]],
    ["is out to a slanted side's stroke, mirrored", diamond, [-2, 1], outer, [10 - 2 * s, 10 + s]],
    [
      "is no more than a mitre reaches",
      { ...box("wide", [0, 0, 100, 10]), paint: thick },
      [10, 1],
      from(10, 5, outer),
      [60 + 8 * 10 / long, 10 + 8 / long]
    ],
    ["is half a px for a stroke of no width given", drawn({ stroke: "text" }), [1, 0], outer, [10.5, 5]],
    ["is nothing with no stroke", drawn({ strokeWidth: 4 }), [1, 0], outer, [10, 5]],
    ["is nothing with no paint", square, [1, 0], outer, [10, 5]],
    ["is nothing for a stroke of none", drawn({ ...thick, stroke: "none" }), [1, 0], outer, [10, 5]],
    ["is nothing for a stroke that is clear", drawn({ ...thick, stroke: "transparent" }), [1, 0], outer, [10, 5]],
    ["is nothing for a stroke under 0 wide", drawn({ ...thick, strokeWidth: -4 }), [1, 0], outer, [10, 5]],
    ["grows with the map the mark is drawn through", drawn(thick, twice), [1, 0], outer, [24, 10]],
    ["stays, for a stroke of fixed width", drawn({ ...thick, strokeScaling: "fixed" }, twice), [1, 0], outer, [22, 10]],
    ["is the setback", square, [1, 0], { setback: 3 }, [13, 5]],
    ["is the setback along the ray", square, [3, 4], from(2, 2, { setback: 5 }), [11, 14]],
    ["is no setback under 0", square, [1, 0], { setback: -3 }, [10, 5]],
    ["is the setback after the stroke", drawn(thick), [1, 0], { ...outer, setback: 3 }, [15, 5]],
    ["is the setback alone with no stroke", square, [1, 0], { ...outer, setback: 3 }, [13, 5]],
    ["is a setback in px as drawn", { ...square, ...twice }, [1, 0], { setback: 3 }, [23, 10]],
    ["is the stroke past the end of a box left at a slant", { ...hook, paint: thick }, [-1, 0], outer, [-2, 5]]
  ])
})

describe("a ray at a mark as it is drawn", () => {
  const plank = box("b", [0, 0, 20, 10])
  stops([
    ["moved and scaled", { ...square, transform: [2, 0, 0, 3, 100, 200] }, [1, 0], {}, [120, 215]],
    ["turned by its pose, about its middle", { ...plank, pose: { rotate: 90 } }, [1, 0], {}, [15, 5]],
    ["turned by its pose, the other way", { ...plank, pose: { rotate: 90 } }, [0, 1], {}, [10, 15]],
    ["skewed: a level ray along its middle", { ...square, transform: [1, 0, 1, 1, 0, 0] }, [1, 0], {}, [15, 5]],
    ["from a point where it is drawn", { ...square, transform: [2, 0, 0, 2, 0, 0] }, [1, 0], from(4, 6), [20, 6]]
  ])

  it("flattened to a line has its stroke's ends, when its width is fixed", () => {
    // (x, y) goes to (2x, 7): the line from (0, 7) to (20, 7), its stroke 2 px each way.
    const level: Scene.Rect = {
      ...square,
      transform: [2, 0, 0, 0, 0, 7],
      paint: { stroke: "text", strokeWidth: 4, strokeScaling: "fixed" }
    }
    const to = (x: number, y: number) => Option.getOrThrow(Scene.trace(level, { x, y }, { stroke: "outer" }))
    expect(to(1, 0)).toEqual({ x: 22, y: 7 })
    expect(to(0, -1)).toEqual({ x: 10, y: 5 })
  })
})

describe("Scene.anchor", () => {
  const tall = box("t", [0, 0, 10, 20])
  const cup = shape([[0, 0], [0, 10], [10, 10], [10, 0]], false)
  const cases: ReadonlyArray<
    readonly [string, Scene.Mark, Parameters<typeof Scene.anchor>[1], At]
  > = [
    ["is the middle of the top", tall, "top", [5, 0]],
    ["is the middle of the right side", tall, "right", [10, 10]],
    ["is the middle of the bottom", tall, "bottom", [5, 20]],
    ["is the middle of the left side", tall, "left", [0, 10]],
    ["is on a side of the box it is drawn in", { ...tall, transform: [2, 0, 0, 1, 5, 5] }, "right", [25, 15]],
    // From (5, 10), 5 across for 20 down.
    ["is where the way to a point leaves it", tall, { x: 10, y: 30 }, [7.5, 20]],
    ["is on the outline still, for a point inside", tall, { x: 6, y: 10 }, [10, 10]],
    ["is on a ring's hole, met first", ring, { x: 100, y: 15 }, [20, 15]],
    ["is on the side that closes a shape", shape([[0, 0], [10, 0], [10, 10], [0, 10]]), { x: -10, y: 5 }, [0, 5]],
    ["is the middle through a cup's open top", cup, { x: 5, y: -10 }, [5, 5]],
    ["is the middle for the middle", square, { x: 5, y: 5 }, [5, 5]]
  ]
  for (const [name, mark, toward, [x, y]] of cases) {
    it(name, () => {
      const at = Scene.anchor(mark, toward)
      expect(at.x).toBeCloseTo(x, 6)
      expect(at.y).toBeCloseTo(y, 6)
    })
  }
})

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
    expect(traced({ ...box, transform: [NaN, 0, 0, 0, 0, 0] }, 1, 0)).toBeUndefined()
    expect(traced({ ...box, transform: [0, 0, 0, 0, Infinity, 0] }, 1, 0)).toBeUndefined()
  })
})
