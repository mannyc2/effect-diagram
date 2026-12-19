/**
 * `Drag.between`'s natural neighbours (`internal/drag/between.ts`): Sibson's weights held against their definition,
 * the ground a point's Voronoi cell takes of each target's, worked here by cutting a box by half planes, with no
 * triangle; exact at each target, never negative and summing to 1; smooth where triangles meet, as barycentric weights
 * are not; on the hull's nearest edge outside it; and weighed on a mesh made once. Then twins, the
 * targets a pointer cannot tell apart. Last, whole drags that ask for them.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Drag from "effect-diagram/Drag"
import * as Scene from "effect-diagram/Scene"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import { meshOf, type Reading, weightsAt } from "../../../drag/src/internal/drag/between.ts"
import { moveTo } from "./slider.ts"

type Point = Scene.Point

const NATURAL: Reading = { natural: true }

/** Numbers in [0, 1), the same each run. */
const randoms = (seed: number) => {
  let n = seed
  return () => {
    n = (n * 1103515245 + 12345) % 2147483648
    return n / 2147483648
  }
}

const SQUARE: ReadonlyArray<Point> = [{ x: 0, y: 0 }, { x: 200, y: 0 }, { x: 200, y: 200 }, { x: 0, y: 200 }]
const DIAMOND: ReadonlyArray<Point> = [{ x: 100, y: 0 }, { x: 200, y: 100 }, { x: 100, y: 200 }, { x: 0, y: 100 }]
const GRID: ReadonlyArray<Point> = Array.flatMap(
  Array.range(0, 2),
  (i) => Array.map(Array.range(0, 2), (j) => ({ x: 100 * i, y: 100 * j }))
)
const SCATTER: ReadonlyArray<Point> = [
  { x: 10, y: 20 },
  { x: 190, y: 5 },
  { x: 180, y: 170 },
  { x: 30, y: 195 },
  { x: 90, y: 80 },
  { x: 130, y: 120 },
  { x: 60, y: 140 }
]
const SETS = { SQUARE, DIAMOND, GRID, SCATTER }

/** A grid over the targets' box and 20 px round it, and as many points again at random there. */
const points: ReadonlyArray<Point> = (() => {
  const random = randoms(11)
  const grid = Array.flatMap(
    Array.range(0, 48),
    (i) => Array.map(Array.range(0, 48), (j) => ({ x: 5 * i - 20, y: 5 * j - 20 }))
  )
  return [...grid, ...Array.map(grid, () => ({ x: 240 * random() - 20, y: 240 * random() - 20 }))]
})()

const turn = (a: Point, b: Point, c: Point) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)

/** Whether `p` is more than `by` px inside every line through two targets that has them all on one side. */
const within = (pts: ReadonlyArray<Point>, p: Point, by: number) =>
  Array.every(
    pts,
    (a) =>
      Array.every(pts, (b) =>
        a === b || Array.some(pts, (c) => turn(a, b, c) < 0) ||
        turn(a, b, p) > by * Math.hypot(b.x - a.x, b.y - a.y))
  )

/** The part of a polygon nearer `a` than `b`. */
const nearer = (polygon: ReadonlyArray<Point>, a: Point, b: Point): ReadonlyArray<Point> => {
  const off = (q: Point) => (q.x - a.x) ** 2 + (q.y - a.y) ** 2 - (q.x - b.x) ** 2 - (q.y - b.y) ** 2
  return Array.flatMap(polygon, (u, i) => {
    const v = polygon[(i + 1) % polygon.length] ?? u
    const du = off(u)
    const dv = off(v)
    const cut = du / (du - dv)
    const crossing = du > 0 === dv > 0 ? [] : [{ x: u.x + cut * (v.x - u.x), y: u.y + cut * (v.y - u.y) }]
    return du > 0 ? crossing : [u, ...crossing]
  })
}

const areaOf = (polygon: ReadonlyArray<Point>): number =>
  Math.abs(Number.sumAll(Array.map(polygon, (u, i) => {
    const v = polygon[(i + 1) % polygon.length] ?? u
    return (u.x * v.y - u.y * v.x) / 2
  })))

/** Sibson's weights by their definition: of the point's own Voronoi cell, the share that was each target's. */
const sibson = (pts: ReadonlyArray<Point>, p: Point): ReadonlyArray<number> => {
  const far = 1e5
  const box = [{ x: -far, y: -far }, { x: far, y: -far }, { x: far, y: far }, { x: -far, y: far }]
  const cell = Array.reduce(pts, box, (left: ReadonlyArray<Point>, q) => nearer(left, p, q))
  const whole = areaOf(cell)
  return Array.map(
    pts,
    (k) =>
      areaOf(Array.reduce(pts, cell, (left: ReadonlyArray<Point>, q) => (q === k ? left : nearer(left, k, q)))) / whole
  )
}

/** The most of some numbers, none of them negative. */
const most = (xs: ReadonlyArray<number>): number => Array.reduce(xs, 0, (a, b) => Math.max(a, b))

/** The most any weight differs between two readings. */
const apart = (a: ReadonlyArray<number>, b: ReadonlyArray<number>): number =>
  most(Array.map(a, (x, i) => Math.abs(x - (b[i] ?? 0))))

describe("natural neighbours: Sibson's weights", () => {
  for (const [name, pts] of Record.toEntries(SETS)) {
    it(`are the ground the point's Voronoi cell takes of each target's (${name})`, () => {
      const inside = Array.filter(
        points,
        (p) => within(pts, p, 1) && !Array.some(pts, (q) => q.x === p.x && q.y === p.y)
      )
      expect(inside.length).toBeGreaterThan(1000)
      expect(most(Array.map(inside, (p) => apart(weightsAt(pts, p, NATURAL), sibson(pts, p))))).toBeLessThan(
        1e-6
      )
    })

    it(`are all of it at each target, and come to it from nearby (${name})`, () => {
      for (const [i, at] of pts.entries()) {
        const only = Array.map(pts, (_, k) => (k === i ? 1 : 0))
        expect(weightsAt(pts, at, NATURAL)).toEqual(only)
        for (const off of [1e-3, 1e-5, 1e-7]) {
          for (const [dx, dy] of [[1, 0.3], [-0.3, 1], [-1, -0.3], [0.3, -1]] as const) {
            const beside = weightsAt(pts, { x: at.x + off * dx, y: at.y + off * dy }, NATURAL)
            expect(apart(beside, only)).toBeLessThan(0.1 * off + 1e-6)
          }
        }
      }
    })

    it(`are finite, none negative, and sum to 1, in the hull and round it (${name})`, () => {
      for (const p of points) {
        const w = weightsAt(pts, p, NATURAL)
        expect(Array.every(w, (x) => Number.between(x, { minimum: 0, maximum: 1 }))).toBe(true)
        expect(Math.abs(Number.sumAll(w) - 1)).toBeLessThan(1e-12)
      }
    })

    it(`put the point itself where they blend the targets' places (${name})`, () => {
      for (const p of Array.filter(points, (q) => within(pts, q, 0))) {
        const w = weightsAt(pts, p, NATURAL)
        const x = Number.sumAll(Array.map(pts, (q, i) => q.x * (w[i] ?? 0)))
        const y = Number.sumAll(Array.map(pts, (q, i) => q.y * (w[i] ?? 0)))
        expect(Math.hypot(x - p.x, y - p.y)).toBeLessThan(1e-6)
      }
    })

    it(`outside the hull, are the nearest edge's, as the Delaunay weights there are (${name})`, () => {
      const outside = Array.filter(points, (p) => !within(pts, p, -1e-6))
      expect(outside.length).toBeGreaterThan(100)
      for (const p of outside) expect(weightsAt(pts, p, NATURAL)).toEqual(weightsAt(pts, p))
    })
  }

  it("weigh a square's corners, and a diamond's, a quarter each in the middle, where two triangles leave two out", () => {
    for (const pts of [SQUARE, DIAMOND]) {
      const middle = { x: 100, y: 100 }
      expect(Array.map(weightsAt(pts, middle, NATURAL), Number.round(12))).toEqual([0.25, 0.25, 0.25, 0.25])
      expect(Array.sort(Array.map(weightsAt(pts, middle), Number.round(12)), Number.Order)).toEqual([0, 0, 0.5, 0.5])
    }
  })

  it("project a far point onto the hull's nearest edge, or its nearest corner", () => {
    expect(weightsAt(SQUARE, { x: 50, y: -1e4 }, NATURAL)).toEqual([0.75, 0.25, 0, 0])
    expect(weightsAt(SQUARE, { x: 1e4, y: 1e4 }, NATURAL)).toEqual([0, 0, 1, 0])
  })
})

describe("natural neighbours: smooth where the Delaunay weights break", () => {
  /** How far apart the weights' slopes are just either side of `p`, along `n`: the turn at `p` as `h` goes to 0. */
  const turnAt = (pts: ReadonlyArray<Point>, p: Point, n: Point, h: number, reading?: Reading): number => {
    const at = (k: number) => weightsAt(pts, { x: p.x + k * h * n.x, y: p.y + k * h * n.y }, reading)
    const back = at(-1)
    const here = at(0)
    const on = at(1)
    return most(Array.map(here, (w, i) => Math.abs((on[i] ?? 0) - 2 * w + (back[i] ?? 0)) / h))
  }

  /** The points a quarter, a half and three quarters along each edge two triangles share, and the way across it. */
  const crossings = (pts: ReadonlyArray<Point>): ReadonlyArray<{ readonly p: Point; readonly n: Point }> =>
    Array.flatMap(meshOf(pts).cells, ({ across, corners }, cell) =>
      Array.flatMap([0, 1, 2] as const, (k) => {
        const a = pts[corners[k]]
        const b = pts[corners[(k + 1) % 3] ?? 0]
        if (across[k] < cell || a === undefined || b === undefined) return []
        const length = Math.hypot(b.x - a.x, b.y - a.y)
        return Array.map([0.25, 0.5, 0.75], (t) => ({
          p: { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) },
          n: { x: (a.y - b.y) / length, y: (b.x - a.x) / length }
        }))
      }))

  for (const [name, pts] of Record.toEntries(SETS)) {
    it(`no slope jumps across an edge two triangles share (${name})`, () => {
      const across = crossings(pts)
      expect(across.length).toBeGreaterThan(0)
      for (const { n, p } of across) {
        // The Delaunay weights' slopes jump by as much however near the edge they are read.
        expect(turnAt(pts, p, n, 1e-3)).toBeGreaterThan(5e-3)
        expect(turnAt(pts, p, n, 1e-1)).toBeGreaterThan(5e-3)
        // Sibson's turn less the nearer they are read: none is left at the edge.
        expect(turnAt(pts, p, n, 1e-1, NATURAL)).toBeLessThan(1e-3)
        expect(turnAt(pts, p, n, 1e-3, NATURAL)).toBeLessThan(1e-5)
      }
    })
  }
})

describe("the mesh of a between's targets", () => {
  it("is made once for targets that stay, whatever list they come in and whichever weights are asked, and again once one moves", () => {
    const pts = Array.map(SCATTER, (p) => ({ ...p }))
    const mesh = meshOf(pts)
    for (const p of Array.take(points, 200)) {
      weightsAt([...pts], p, NATURAL)
      weightsAt([...pts], p)
      expect(meshOf([...pts])).toBe(mesh)
    }
    const moved = Array.map(pts, (p, i) => (i === 3 ? { x: p.x + 5, y: p.y } : p))
    expect(meshOf(moved)).not.toBe(mesh)
  })
})

describe("twins, targets under a px apart (`near`)", () => {
  /** The most any weight changes as the pointer steps a px, from points 20 px and more off every target, in the hull. */
  const perPx = (pts: ReadonlyArray<Point>, reading: Reading): number => {
    const random = randoms(5)
    const changes = Array.makeBy(20000, () => {
      const p = { x: 300 * random(), y: 300 * random() }
      const way = 2 * Math.PI * random()
      const q = { x: p.x + Math.cos(way), y: p.y + Math.sin(way) }
      const clear = Array.every(pts, (s) => Math.hypot(s.x - p.x, s.y - p.y) > 20)
      return clear && within(pts, p, 1) && within(pts, q, 1)
        ? apart(weightsAt(pts, p, reading), weightsAt(pts, q, reading))
        : 0
    })
    return most(changes)
  }

  it("two under a px apart share what they weigh smoothly, not from one to the other across a thin triangle", () => {
    const corners = [{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: 300 }, { x: 0, y: 300 }]
    const pts = [...corners, { x: 140, y: 150 }, { x: 140.3, y: 150.2 }]
    // Read as they are, the triangles between the twins and a corner turn most of the blend over within a px.
    expect(perPx(pts, { near: 0 })).toBeGreaterThan(0.4)
    expect(perPx(pts, { near: 1 })).toBeLessThan(0.05)
    expect(perPx(pts, { near: 1, natural: true })).toBeLessThan(0.05)
  })

  it("the twins between them weigh what they did: only how they share it changes", () => {
    const corners = [{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: 300 }, { x: 0, y: 300 }]
    const pts = [...corners, { x: 140, y: 150 }, { x: 140.3, y: 150.2 }]
    for (const p of points) {
      const plain = weightsAt(pts, p, { near: 0 })
      const read = weightsAt(pts, p, { near: 1 })
      const both = (w: ReadonlyArray<number>) => (w[4] ?? 0) + (w[5] ?? 0)
      expect(apart(Array.take(read, 4), Array.take(plain, 4))).toBeLessThan(1e-12)
      expect(Math.abs(both(read) - both(plain))).toBeLessThan(1e-12)
    }
  })

  it("outside the hull, leave its nearest edge's weights exactly as they are", () => {
    // Parcel's six mouths, the fourth a corner of their hull and the fifth 0.085 px from it, inside: 6 px to the right
    // of them, the edge from the fourth to the last is nearest, and the fifth weighs nothing.
    const mouths = [
      { x: 174.1007, y: 282.2777 },
      { x: 174.0809, y: 281.5268 },
      { x: 174.0736, y: 282.4706 },
      { x: 174.1012, y: 283.5743 },
      { x: 174.0736, y: 283.6551 },
      { x: 174.0715, y: 287.2729 }
    ]
    const p = { x: 180.1007, y: 285.2777 }
    for (const reading of [{ near: 0 }, { near: 1 }, { near: 1, natural: true }]) {
      expect(Array.map(weightsAt(mouths, p, reading), Number.round(4))).toEqual([0, 0, 0, 0.5525, 0, 0.4475])
    }
  })
})

/** A puck on a board, at a place; `mix` says what a blend of them mixed. */
interface Puck {
  readonly at: Point
  readonly mix?: ReadonlyArray<number>
}

const boardAt = (at: Point): Scene.Scene => ({
  ...Scene.empty(400, 400),
  marks: [{ _tag: "Rect", id: "puck", part: "puck", role: "node", x: at.x - 5, y: at.y - 5, width: 10, height: 10 }]
})

/** What a drag pressed at `from` mixes once the pointer is at `to`, its renders landed and faded in. */
const mixAt = (
  places: ReadonlyArray<Point>,
  interpolation: "delaunay" | "natural-neighbor" | undefined,
  from: Point,
  to: Point
) =>
  Effect.scoped(Effect.gen(function*() {
    const target = Drag.target<Puck>({
      render: (state) => Effect.succeed(boardAt(state.at)),
      specAt: () =>
        Drag.between(Array.map(places, (at) => Drag.state<Puck>({ at }, { guess: at })), {
          interpolation,
          join: (_, weighted) => ({
            at: to,
            mix: Array.map(
              places,
              (at) => Number.round(Number.sumAll(Array.map(weighted, ([s, w]) => (s.at === at ? w : 0))), 6)
            )
          })
        }),
      keyOf: (state) => `${state.at.x},${state.at.y}`
    })
    const s = yield* Drag.start(target, {
      state: { at: from },
      scene: boardAt(from),
      part: "puck",
      pointer: Drag.sample(from, 0, 0)
    })
    yield* Effect.forEach(Array.range(1, 12), (seq) => moveTo(s, to.x, to.y, seq), { concurrency: 1, discard: true })
    return Option.getOrUndefined((yield* s.latest).choice)?.mix
  }))

describe("Drag.between: the interpolation asked for is the drag's", () => {
  const places = Array.map(SQUARE, (p) => ({ x: p.x + 100, y: p.y + 100 }))

  it.effect("natural-neighbor mixes a square's four states at its middle; delaunay, and nothing asked, two of them", () =>
    Effect.gen(function*() {
      const mixed = (interpolation: "delaunay" | "natural-neighbor" | undefined) =>
        mixAt(places, interpolation, { x: 130, y: 160 }, { x: 200, y: 200 })
      expect(yield* mixed("natural-neighbor")).toEqual([0.25, 0.25, 0.25, 0.25])
      const delaunay = yield* mixed("delaunay")
      expect(Array.sort(delaunay ?? [], Number.Order)).toEqual([0, 0, 0.5, 0.5])
      expect(yield* mixed(undefined)).toEqual(delaunay)
    }))
})
