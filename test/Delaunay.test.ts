import { describe, expect, it } from "@effect/vitest"
import { Schema } from "effect"
import type { Mark } from "effect-diagram"
import { Drag } from "effect-diagram/drag"

// The triangulation a between blends through, said without its method: which of its states a step weighs with the
// pointer where it is, and how far the pointer is from their hull. A state here is a point, drawn as a box with its
// corner there and held by that corner, so the grab it gives is the point itself, exactly. The points have whole
// numbers for coordinates in a small square, so many sit in one place, in a line or on one circle, and every sum
// below is exact. test/DragBetween.test.ts says what a between makes of the weights, on a page of whole tens.

type Point = Readonly<{ x: number; y: number }>

type Triangle = readonly [number, number, number]

const between = (minimum: number, maximum: number) => Schema.Int.check(Schema.isBetween({ minimum, maximum }))

const Points = Schema.Array(Schema.Struct({ x: between(0, 12), y: between(0, 12) })).check(Schema.isMaxLength(14))

/** A size to draw the points at: a hundred-thousandth, where their whole numbers are ten times a twin's distance apart, to a hundred thousand times. */
const Size = Schema.Literals([1e-5, 1e-3, 1e3, 1e5])

const sized = (size: number) => (point: Point): Point => ({ x: point.x * size, y: point.y * size })

/** A pointer in quarters of a unit, in and around the square the points are in. */
const Pointer = Schema.Struct({ x: between(-32, 80), y: between(-32, 80) })

const quartered = (pointer: Point): Point => ({ x: pointer.x / 4, y: pointer.y / 4 })

/** A state drawn as a box with its corner at its point. */
const draw = (state: Point): Mark.Picture => ({
  title: "",
  width: 0,
  height: 0,
  marks: [{ id: "spot", role: "spot", of: [], shape: { type: "box", x: state.x, y: state.y, width: 1, height: 1 } }]
})

/**
 * A between of the points, each a state in the order given and held by its corner, and what a step of it finds with
 * the pointer here: the points it weighs, each by its index, with their weights; how far the pointer is from the
 * points' hull; and the grab, the weights' mean of the points.
 */
const among = (points: ReadonlyArray<Point>) => {
  const spec = Drag.between(points)
  const context: Drag.Context<Point> = { draw, part: "spot", anchor: { x: 0, y: 0 }, start: { x: 0, y: 0 } }
  const memory = Drag.start(spec, context)
  return (pointer: Point) => {
    const { tree } = Drag.trace(spec, context, memory, pointer)
    // A between names each state it weighs by where it was given: "/2" is the third.
    const weights = (tree.weights ?? []).map(([path, weight]) => [Number(path.slice(1)), weight] as const)
    return { point: tree.grab, distance: tree.gap, weights }
  }
}

const locate = (points: ReadonlyArray<Point>, pointer: Point) => among(points)(pointer)

/**
 * The triangles a between blends through, found by asking it at the middle of every three points: the three whose
 * middle it weighs among them alone, in the order it weighs them, and in the order of their indices.
 */
const trianglesOf = (points: ReadonlyArray<Point>): ReadonlyArray<Triangle> => {
  const at = among(points)
  const found: Array<Triangle> = []
  for (const [i, a] of points.entries()) {
    for (const [j, b] of points.entries()) {
      for (const [k, c] of points.entries()) {
        if (i < j && j < k) {
          const weighed = at({ x: (a.x + b.x + c.x) / 3, y: (a.y + b.y + c.y) / 3 }).weights.map(([index]) => index)
          const [first, second, third] = weighed
          const isThese = weighed.length === 3 && [...weighed].sort((p, q) => p - q).join() === `${i},${j},${k}`
          if (isThese && first !== undefined && second !== undefined && third !== undefined) found.push([first, second, third])
        }
      }
    }
  }
  return found.sort((s, t) => s[0] - t[0] || s[1] - t[1] || s[2] - t[2])
}

/** Twice the area of the triangle o, a, b: over zero where it turns the way the hull does, zero where it's flat. */
const cross = (o: Point, a: Point, b: Point): number => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x)

const far = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y)

const isAt = (a: Point, b: Point): boolean => a.x === b.x && a.y === b.y

const sum = (numbers: ReadonlyArray<number>): number => numbers.reduce((total, value) => total + value, 0)

/** Whether p is on the line from a to b, and at neither end. */
const isBetween = (a: Point, b: Point, p: Point): boolean => {
  const along = (p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)
  return cross(a, b, p) === 0 && along > 0 && along < (b.x - a.x) ** 2 + (b.y - a.y) ** 2
}

/** Over zero where d is inside the circle through a, b and c, which turn the way the hull does. */
const insideCircle = (a: Point, b: Point, c: Point, d: Point): number => {
  const row = (p: Point): readonly [number, number, number] => [p.x - d.x, p.y - d.y, (p.x - d.x) ** 2 + (p.y - d.y) ** 2]
  const [ax, ay, a2] = row(a)
  const [bx, by, b2] = row(b)
  const [cx, cy, c2] = row(c)
  return ax * (by * c2 - b2 * cy) - ay * (bx * c2 - b2 * cx) + a2 * (bx * cy - by * cx)
}

const fromSegment = (p: Point, a: Point, b: Point): number => {
  const length2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2
  const along = length2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / length2))
  return far(p, { x: a.x + (b.x - a.x) * along, y: a.y + (b.y - a.y) * along })
}

/** How far a pointer is from the hull, found by trying every three points and every two: zero inside a triangle of three. */
const fromHull = (points: ReadonlyArray<Point>, pointer: Point): number => {
  const isInside = points.some((a, i) =>
    points.slice(i + 1).some((b, j) =>
      points.slice(i + j + 2).some((c) => {
        const sides = [cross(a, b, pointer), cross(b, c, pointer), cross(c, a, pointer)]
        return cross(a, b, c) !== 0 && (sides.every((side) => side >= 0) || sides.every((side) => side <= 0))
      })
    )
  )
  return isInside ? 0 : Math.min(Infinity, ...points.flatMap((a, i) => points.slice(i).map((b) => fromSegment(pointer, a, b))))
}

/** The points by their indices, the first index of each place, and whether the places are all in one line. */
const about = (points: ReadonlyArray<Point>) => {
  const the = (index: number): Point => points[index] ?? expect.fail(`a between weighs point ${index} of ${points.length}`)
  /** The first index of each place: the points a between weighs. */
  const firsts = points.flatMap((point, index) => (points.findIndex((other) => isAt(other, point)) === index ? [index] : []))
  /** Whether the points are all in one line, when the hull is the line and not a ring around triangles. */
  const inLine = firsts.every((index) => cross(the(firsts[0] ?? index), the(firsts[1] ?? index), the(index)) === 0)
  return { the, firsts, inLine }
}

/**
 * The hull's edges, found by trying every two places: each two with every point on their left or on their line, and
 * none between them, by the first index of each. Places in a line have such an edge each way.
 */
const edgesOf = (points: ReadonlyArray<Point>): ReadonlyArray<readonly [number, number]> => {
  const { the, firsts } = about(points)
  return firsts.flatMap((a) =>
    firsts.flatMap((b) =>
      a !== b && points.every((r) => cross(the(a), the(b), r) >= 0) && !points.some((r) => isBetween(the(a), the(b), r)) ? [[a, b] as const] : []
    )
  )
}

describe("the triangulation a between blends through", () => {
  it.prop("has for its hull the points on the edge, in order around it", { points: Points }, ({ points }) => {
    const { the, inLine } = about(points)
    for (const [a, b] of edgesOf(points)) {
      // Past an edge's middle, as far out as the edge is long, a pointer weighs the edge's two ends alone, half each:
      // in the order around the hull, and along a line, which has no way round, in either order.
      const [from, to] = [the(a), the(b)]
      const { weights } = locate(points, { x: (from.x + to.x) / 2 + (to.y - from.y), y: (from.y + to.y) / 2 - (to.x - from.x) })
      if (inLine) expect([...weights].sort(([one], [other]) => one - other)).toEqual([[Math.min(a, b), 0.5], [Math.max(a, b), 0.5]])
      else expect(weights).toEqual([[a, 0.5], [b, 0.5]])
    }
  })

  it.prop("fills the hull with triangles that turn one way, none flat and none over another", { points: Points }, ({ points }) => {
    const { the, firsts, inLine } = about(points)
    const triangles = trianglesOf(points)
    // Each is weighed from its lowest index, turning the way the hull does.
    for (const [a, b, c] of triangles) expect(cross(the(a), the(b), the(c))).toBeGreaterThan(0)
    for (const [a, b, c] of triangles) expect(a).toBeLessThan(Math.min(b, c))
    // Twice the triangles' areas is twice the area inside the hull, so they cover it and none lies over another.
    const inside = sum(edgesOf(points).map(([from, to]) => cross({ x: 0, y: 0 }, the(from), the(to))))
    expect(sum(triangles.map(([a, b, c]) => cross(the(a), the(b), the(c))))).toBe(inside)
    // Every point a place had first is a corner of one, unless they are all in a line, which has none.
    expect([...new Set(triangles.flat())].sort((a, b) => a - b)).toEqual(inLine ? [] : firsts)
  })

  it.prop("leaves no point inside the circle through a triangle's corners", { points: Points }, ({ points }) => {
    const { the } = about(points)
    for (const [a, b, c] of trianglesOf(points)) {
      expect(points.filter((point) => insideCircle(the(a), the(b), the(c), point) > 0)).toEqual([])
    }
  })

  it.prop("is the same triangulation at any size", { points: Points, size: Size }, ({ points, size }) => {
    expect(trianglesOf(points.map(sized(size)))).toEqual(trianglesOf(points))
  })

  it("leaves points a few millionths of a pixel apart off the hull they are inside", () => {
    // Three points around (90, 90), inside the four others, and too near each other for an area of a fixed size to tell their turn.
    const cluster = [{ x: 90, y: 90 }, { x: 90.0000016, y: 90.0000022 }, { x: 90.000002, y: 90.0000001 }]
    const points = [...cluster, { x: 30, y: 90 }, { x: 60, y: 60 }, { x: 120, y: 90 }, { x: 30, y: 120 }]
    const { the } = about(points)
    const triangles = trianglesOf(points)
    // Twice the area inside the four: 30 by 30 under the line at 90, and 90 by 30 over it, each a triangle, twice over.
    expect(sum(triangles.map(([a, b, c]) => cross(the(a), the(b), the(c))))).toBeCloseTo(5400, 6)
    expect([...new Set(triangles.flat())].sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5, 6])
    // The hull is the four: past the middle of each of its edges, a pointer weighs the edge's two ends alone.
    expect(locate(points, { x: 42, y: 72 }).weights).toEqual([[3, 0.5], [4, 0.5]])
    expect(locate(points, { x: 93, y: 69 }).weights).toEqual([[4, 0.5], [5, 0.5]])
    expect(locate(points, { x: 78, y: 114 }).weights).toEqual([[5, 0.5], [6, 0.5]])
    expect(locate(points, { x: 27, y: 105 }).weights).toEqual([[6, 0.5], [3, 0.5]])
  })

  it("triangulates many points with every triangle's circle empty", () => {
    const points = Array.from({ length: 60 }, (_, index) => ({ x: (index * 37) % 101, y: (index * 53) % 89 }))
    const { the } = about(points)
    const triangles = trianglesOf(points)
    expect(triangles.length).toBeGreaterThan(60)
    for (const [a, b, c] of triangles) expect(points.filter((point) => insideCircle(the(a), the(b), the(c), point) > 0)).toEqual([])
    // Every point inside the hull is in some triangle.
    expect(locate(points, { x: 50, y: 44 }).distance).toBe(0)
  })

  it("gives three points nearly in a line their triangle", () => {
    expect(trianglesOf([{ x: 110, y: 20 }, { x: 40, y: 110 }, { x: 70, y: 70 }])).toEqual([[0, 1, 2]])
  })

  it("fills a ring of sixty points, whose every triangle has the one circle", () => {
    const ring = Array.from({ length: 60 }, (_, index) => ({ x: 400 + 200 * Math.cos((index * Math.PI) / 30), y: 300 + 200 * Math.sin((index * Math.PI) / 30) }))
    const { the } = about(ring)
    const triangles = trianglesOf(ring)
    expect(triangles).toHaveLength(58)
    // Sixty triangles from the centre to each two neighbours have the ring's area: 30 r squared sin 6 degrees, twice.
    expect(sum(triangles.map(([a, b, c]) => cross(the(a), the(b), the(c))))).toBeCloseTo(60 * 200 * 200 * Math.sin(Math.PI / 30), 6)
  })

  it("keeps the triangle the first three of four points on one circle made", () => {
    expect(trianglesOf([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }])).toEqual([[0, 1, 2], [0, 2, 3]])
    expect(trianglesOf([{ x: 0, y: 0 }, { x: 0, y: 100 }, { x: 100, y: 0 }, { x: 100, y: 100 }])).toEqual([[0, 2, 1], [1, 2, 3]])
  })

  it("joins the first point off a line to each two neighbours along it", () => {
    const points = [{ x: 0, y: 0 }, { x: 3, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }, { x: 1, y: 2 }]
    expect(trianglesOf(points)).toEqual([[0, 2, 4], [1, 4, 3], [2, 3, 4]])
  })

  it("names each triangle from its lowest corner, whichever corner was added last", () => {
    // Three in a line, then one off it: the line's middle point is added after the triangle its ends made.
    expect(trianglesOf([{ x: 3, y: 2 }, { x: 0, y: 2 }, { x: 2, y: 2 }, { x: 0, y: 0 }])).toEqual([[0, 2, 3], [1, 3, 2]])
  })

  it("has the points of a line for its hull, from one end to the other, and no triangle", () => {
    const line = [{ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 10, y: 0 }]
    expect(trianglesOf(line)).toEqual([])
    // Beside each half of the line, a pointer weighs that half's two ends: the first point and the third, then the third and the second.
    expect(locate(line, { x: 5, y: 5 }).weights).toEqual([[0, 0.5], [2, 0.5]])
    expect(locate(line, { x: 15, y: 5 }).weights).toEqual([[2, 0.5], [1, 0.5]])
    // In tenths, which no binary number holds exactly, the points are off the line by their rounding alone.
    const tenths = [0, 1, 2, 3, 4, 5, 6].map((step) => ({ x: step * 0.3, y: step * 0.7 }))
    expect(trianglesOf(tenths)).toEqual([])
    // On either side of the line, beside the middle of each two neighbours, a pointer weighs those two.
    for (const [index, point] of tenths.slice(1).entries()) {
      const before = tenths[index] ?? point
      const middle = { x: (before.x + point.x) / 2, y: (before.y + point.y) / 2 }
      for (const side of [1, -1]) {
        expect(locate(tenths, { x: middle.x + 0.7 * side, y: middle.y - 0.3 * side }).weights.map(([weighed]) => weighed)).toEqual([index, index + 1])
      }
    }
  })
})

describe("a pointer located", () => {
  it.prop(
    "is as far off as the hull is, and weighs the points around it by where it is among them",
    { points: Points, pointer: Pointer },
    ({ points, pointer: quarters }) => {
      const pointer = quartered(quarters)
      const { the, firsts, inLine } = about(points)
      const located = locate(points, pointer)
      const away = fromHull(points, pointer)
      expect(located.distance).toBeCloseTo(away, 9)
      if (points.length === 0) {
        expect(located.weights).toEqual([])
        return
      }
      // The grab is the hull's nearest point, or the pointer itself inside, and it is the weights' mean of the points.
      const grab = located.point ?? expect.fail("a between of points puts the grab somewhere")
      expect(far(grab, pointer)).toBeCloseTo(away, 9)
      expect(sum(located.weights.map(([, weight]) => weight))).toBeCloseTo(1, 9)
      expect(located.weights.filter(([, weight]) => weight <= 0)).toEqual([])
      expect(sum(located.weights.map(([index, weight]) => the(index).x * weight))).toBeCloseTo(grab.x, 6)
      expect(sum(located.weights.map(([index, weight]) => the(index).y * weight))).toBeCloseTo(grab.y, 6)
      // The points weighed are each the first in its place, and corners of one triangle, or neighbours on the hull.
      const weighed = located.weights.map(([index]) => index)
      for (const index of weighed) expect(firsts).toContain(index)
      expect(weighed.length).toBeLessThanOrEqual(away === 0 && !inLine ? 3 : 2)
      if (inLine) {
        // Neighbours along a line have no point between them.
        const [one, other] = weighed
        if (one !== undefined && other !== undefined) expect(firsts.filter((index) => isBetween(the(one), the(other), the(index)))).toEqual([])
      } else {
        expect(trianglesOf(points).some((triangle) => weighed.every((index) => triangle.includes(index)))).toBe(true)
      }
    }
  )

  it.prop(
    "weighs a pointer the same among the points at any size",
    { points: Points, pointer: Pointer, size: Size },
    ({ points, pointer: quarters, size }) => {
      const pointer = quartered(quarters)
      const located = locate(points, pointer)
      const small = locate(points.map(sized(size)), sized(size)(pointer))
      expect(small.weights.map(([index]) => index)).toEqual(located.weights.map(([index]) => index))
      small.weights.forEach(([, weight], at) => expect(weight).toBeCloseTo(located.weights[at]?.[1] ?? NaN, 9))
      expect(small.distance / size).toBeCloseTo(located.distance, 6)
    }
  )

  it("moves a point outside onto the hull, weighing the edge's two ends", () => {
    const square = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }]
    expect(trianglesOf(square)).toHaveLength(2)
    const located = locate(square, { x: 50, y: -30 })
    expect(located.point).toEqual({ x: 50, y: 0 })
    expect(located.distance).toBeCloseTo(30)
    expect(new Map(located.weights).get(0)).toBeCloseTo(0.5)
  })

  it("finds the nearest edge on every side of the hull, the one from its last point back to its first too", () => {
    const square = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }]
    const beside = (pointer: Point) => {
      const located = locate(square, pointer)
      return { point: located.point, distance: located.distance, weights: new Map(located.weights) }
    }
    expect(beside({ x: 25, y: -30 })).toEqual({ point: { x: 25, y: 0 }, distance: 30, weights: new Map([[0, 0.75], [1, 0.25]]) })
    expect(beside({ x: 130, y: 25 })).toEqual({ point: { x: 100, y: 25 }, distance: 30, weights: new Map([[1, 0.75], [2, 0.25]]) })
    expect(beside({ x: 75, y: 130 })).toEqual({ point: { x: 75, y: 100 }, distance: 30, weights: new Map([[2, 0.75], [3, 0.25]]) })
    expect(beside({ x: -30, y: 75 })).toEqual({ point: { x: 0, y: 75 }, distance: 30, weights: new Map([[3, 0.75], [0, 0.25]]) })
  })

  it("weighs a point on the hull's edge with the neighbour beside it, and not the corner past it", () => {
    const points = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }, { x: 50, y: 0 }]
    expect(locate(points, { x: 25, y: -10 }).weights).toEqual([[0, 0.5], [4, 0.5]])
    // And on its other side, with the neighbour there: the point is one of the hull's, between the two.
    expect(locate(points, { x: 75, y: -10 }).weights).toEqual([[4, 0.5], [1, 0.5]])
  })

  it("weighs a point just inside the line between two others, where the pointer is beside it", () => {
    // The third point is under a pixel inside the line from the first to the second, and the fourth is far past it.
    const points = [{ x: 40, y: 110 }, { x: 110, y: 20 }, { x: 70, y: 70 }, { x: 0, y: 0 }]
    expect(trianglesOf(points)).toEqual([[0, 2, 1], [0, 3, 2], [1, 2, 3]])
    const located = locate(points, { x: 70.3, y: 70.25 })
    expect(located.distance).toBe(0)
    const weights = new Map(located.weights)
    expect(weights.get(0)).toBeCloseTo(0.25)
    expect(weights.get(1)).toBeCloseTo(0.195)
    expect(weights.get(2)).toBeCloseTo(0.555)
  })

  it("weighs a pointer outside by the edge it is nearest, however small the drawing, where another edge's end is nearly as near", () => {
    // From (-1, 19.25), the edge from the first point to the second is 9.30386 away, and the second point, at the
    // end of the edge before it, 9.3039: a hundred-thousandth the size, the two differ by four ten-billionths.
    const points = [{ x: 9, y: 11 }, { x: 0, y: 10 }, { x: 1, y: 0 }]
    for (const size of [1, 1e-5]) {
      const scaled = points.map((point) => ({ x: point.x * size, y: point.y * size }))
      expect(locate(scaled, { x: -size, y: 19.25 * size }).weights.map(([index]) => index)).toEqual([0, 1])
    }
  })

  it("weighs a corner alone where the pointer is on it or past it", () => {
    const triangle = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 0, y: 100 }]
    expect(locate(triangle, { x: 100, y: 0 }).weights).toEqual([[1, 1]])
    expect(locate(triangle, { x: 130, y: -10 })).toEqual({ point: { x: 100, y: 0 }, distance: Math.hypot(30, 10), weights: [[1, 1]] })
  })

  it("draws points in a line as the line between them", () => {
    const line = [{ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 10, y: 0 }]
    expect(new Map(locate(line, { x: 15, y: 5 }).weights).get(2)).toBeCloseTo(0.5)
    expect(locate(line, { x: 30, y: 5 }).weights).toEqual([[1, 1]])
  })

  it("gives one point all the weight, and no points none", () => {
    expect(locate([{ x: 30, y: 40 }], { x: 0, y: 0 })).toEqual({ point: { x: 30, y: 40 }, distance: 50, weights: [[0, 1]] })
    expect(locate([], { x: 5, y: 5 })).toMatchObject({ distance: Infinity, weights: [] })
  })

  it("weighs both ends of an edge a hundred-thousandth of a pixel long", () => {
    expect(locate([{ x: 0, y: 0 }, { x: 1e-5, y: 0 }], { x: 2.5e-6, y: 1e-5 }).weights).toEqual([[0, 0.75], [1, 0.25]])
  })

  it("weighs the first of two points in one place, and never the second", () => {
    expect(locate([{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 100, y: 0 }, { x: 0, y: 100 }], { x: -5, y: -5 }).weights).toEqual([[0, 1]])
  })
})
