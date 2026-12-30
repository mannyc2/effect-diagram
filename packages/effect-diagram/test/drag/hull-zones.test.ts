/**
 * A drop zone is the convex hull of what its part draws (`internal/drag/hull.ts`, `Drag.dropTarget`), not its box: the
 * hull each kind of mark gives, through its map, its groups' and its clip; how far a point is from one, a point's and a
 * line's too; how one glides to another; and whole drags over a slanted bar and an L, worked by hand, where a pointer in
 * a corner of the part's box the part does not cover is not over it.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Drag from "effect-diagram/Drag"
import * as Scene from "effect-diagram/Scene"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import { type Zone, zoneGap, zoneRound, zoneToward } from "../../../drag/src/internal/drag/hull.ts"
import { zoneOf } from "../../../drag/src/internal/drag/memory.ts"

type Point = Scene.Point

/** A quarter of a half turn round (cx, cy): its axes slanted 45°. */
const slanted = (cx: number, cy: number): Scene.Matrix => {
  const k = Math.SQRT1_2
  return [k, k, -k, k, cx - k * cx + k * cy, cy - k * cx - k * cy]
}

const rect = (x: number, y: number, width: number, height: number, more: Partial<Scene.Rect> = {}): Scene.Rect => ({
  _tag: "Rect",
  id: "r",
  role: "node",
  x,
  y,
  width,
  height,
  ...more
})

const path = (points: ReadonlyArray<Point>, closed = true): Scene.Path => ({
  _tag: "Path",
  id: "p",
  role: "node",
  outline: Scene.polyline(points, { closed })
})

const zone = (...marks: ReadonlyArray<Scene.Mark>): Zone => {
  const z = zoneRound(marks)
  if (z === undefined) throw new Error("no zone")
  return z
}

const L: ReadonlyArray<Point> = [
  { x: 200, y: 200 },
  { x: 230, y: 200 },
  { x: 230, y: 370 },
  { x: 400, y: 370 },
  { x: 400, y: 400 },
  { x: 200, y: 400 }
]

/** The points of a grid over a box 20 px wider than `z`'s each way. */
const gridOver = (z: Zone, n: number): ReadonlyArray<Point> =>
  Array.flatMap(Array.range(0, n), (i) =>
    Array.map(Array.range(0, n), (j) => ({
      x: z.box.x - 20 + ((z.box.width + 40) * i) / n,
      y: z.box.y - 20 + ((z.box.height + 40) * j) / n
    })))

describe("the ground a part covers", () => {
  it("a box's is the box: in it and on its edges at no distance, past an edge and a corner as far as it is", () => {
    const z = zone(rect(10, 20, 100, 50))
    expect(z.hull).toHaveLength(4)
    expect(z.area).toBe(5000)
    const at = [[60, 45], [10, 20], [110, 70], [60, 20], [120, 45], [113, 74], [60, 0]] as const
    expect(Array.map(at, ([x, y]) => zoneGap(z, { x, y }))).toEqual([0, 0, 0, 0, 10, 5, 20])
  })

  it("a slanted box's is the slanted box, not the box round it", () => {
    // 100 × 20 about (0, 0), slanted 45°: the box round it reaches 60 / √2 = 42.43 each way.
    const z = zone(rect(-50, -10, 100, 20, { transform: slanted(0, 0) }))
    expect(z.box.x).toBeCloseTo(-60 * Math.SQRT1_2, 9)
    expect(z.area).toBeCloseTo(2000, 6)
    expect(zoneGap(z, { x: 30, y: 30 })).toBe(0)
    // (30, -30) is in the box, and 42.43 px from the bar's axis, 32.43 past its side.
    expect(zoneGap(z, { x: 30, y: -30 })).toBeCloseTo(30 * Math.SQRT2 - 10, 9)
  })

  it("an L's fills its notch to the line between its ends, and no further", () => {
    const z = zone(path(L))
    expect(z.hull).toHaveLength(5)
    expect(zoneGap(z, { x: 290, y: 300 })).toBe(0)
    // Past the line x - y = 30 from (230, 200) to (400, 370): (390, 210) by 150 / √2.
    expect(zoneGap(z, { x: 390, y: 210 })).toBeCloseTo(150 * Math.SQRT1_2, 9)
  })

  it("an ellipse's is round to a tenth of a px, whatever its map", () => {
    const circle: Scene.Ellipse = { _tag: "Ellipse", id: "c", role: "node", cx: 0, cy: 0, rx: 100, ry: 100 }
    const round = zone(circle)
    const oval = zone({ ...circle, rx: 50, ry: 50, transform: [2, 0, 0, 2, 0, 0] })
    for (const a of Array.range(0, 90)) {
      const x = Math.cos(a / 7)
      const y = Math.sin(a / 7)
      for (const z of [round, oval]) {
        expect(zoneGap(z, { x: 99.8 * x, y: 99.8 * y })).toBe(0)
        expect(zoneGap(z, { x: 110 * x, y: 110 * y })).toBeGreaterThan(9.9)
        expect(zoneGap(z, { x: 110 * x, y: 110 * y })).toBeLessThan(10.2)
      }
    }
  })

  it("two marks' is round them both; a clip leaves what is inside it", () => {
    expect(zoneGap(zone(rect(0, 0, 10, 10), rect(90, 0, 10, 10)), { x: 50, y: 5 })).toBe(0)
    const clipped = zone(rect(0, 0, 100, 100, { clip: { _tag: "Rect", x: 50, y: -20, width: 200, height: 60 } }))
    expect(clipped.box).toEqual({ x: 50, y: 0, width: 50, height: 40 })
    const disc = zone(rect(0, 0, 100, 100, { clip: { _tag: "Ellipse", cx: 50, cy: 50, rx: 50, ry: 50 } }))
    expect(zoneGap(disc, { x: 2, y: 2 })).toBeGreaterThan(17)
    expect(zoneRound([rect(0, 0, 10, 10, { clip: { _tag: "Rect", x: 50, y: 50, width: 9, height: 9 } })]))
      .toBeUndefined()
  })

  it("of no point there is none; of one, its distance; of points on a line, the line's", () => {
    expect(zoneRound([])).toBeUndefined()
    expect(zoneRound([path([{ x: globalThis.Number.NaN, y: 0 }])])).toBeUndefined()
    const point = zone(rect(5, 5, 0, 0))
    expect([point.hull.length, point.area]).toEqual([1, 0])
    expect(zoneGap(point, { x: 8, y: 9 })).toBe(5)
    const line = zone(path([{ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 4, y: 4 }, { x: 30, y: 30 }], false))
    expect([line.hull.length, line.area]).toEqual([2, 0])
    expect(zoneGap(line, { x: 20, y: 20 })).toBe(0)
    expect(zoneGap(line, { x: 20, y: 10 })).toBeCloseTo(5 * Math.SQRT2, 9)
    expect(zoneGap(line, { x: 33, y: 34 })).toBe(5)
  })

  it("past its reach it is no distance at all: within its box or not", () => {
    const z = zone(path(L))
    for (const p of gridOver(z, 24)) {
      const gap = zoneGap(z, p)
      expect(zoneGap(z, p, 8)).toBe(gap <= 8 ? gap : Infinity)
    }
  })

  it("is the same as walking its edges, over a grid", () => {
    const z = zone(path(L), rect(300, 180, 40, 10, { transform: slanted(320, 185) }))
    const toEdge = (a: Point, b: Point, p: Point) => {
      const dx = b.x - a.x
      const dy = b.y - a.y
      const along = ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy)
      const t = Number.clamp(along, { minimum: 0, maximum: 1 })
      return Math.hypot(a.x + t * dx - p.x, a.y + t * dy - p.y)
    }
    const edges = Array.map(z.hull, (a, i) => [a, z.hull[(i + 1) % z.hull.length] ?? a] as const)
    for (const p of gridOver(z, 40)) {
      const inside = Array.every(edges, ([a, b]) => (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x) >= 0)
      const least = Array.reduce(edges, Infinity, (d, [a, b]) => Math.min(d, toEdge(a, b, p)))
      expect(zoneGap(z, p)).toBeCloseTo(inside ? 0 : least, 9)
    }
  })

  it("is read once a part a scene, through the part's groups", () => {
    const scene: Scene.Scene = {
      ...Scene.empty(400, 400),
      marks: [rect(-50, -10, 100, 20, { part: "pad", group: "g" })],
      groups: [{ id: "g", transform: slanted(0, 0) }]
    }
    const z = zoneOf(scene, "pad")
    expect(z?.area).toBeCloseTo(2000, 6)
    expect(zoneOf(scene, "pad")).toBe(z)
    expect(zoneOf(scene, "nobody")).toBeUndefined()
  })
})

describe("a zone gliding to another", () => {
  const shapes: ReadonlyArray<readonly [string, Zone]> = [
    ["a box", zone(rect(0, 0, 100, 40))],
    ["a slanted bar", zone(rect(150, 50, 120, 20, { transform: slanted(210, 60) }))],
    ["an L", zone(path(L))],
    ["a disc", zone({ _tag: "Ellipse", id: "c", role: "node", cx: 60, cy: 200, rx: 40, ry: 25 })],
    ["a line", zone(path([{ x: 0, y: 90 }, { x: 80, y: 90 }], false))],
    ["a line up", zone(path([{ x: 300, y: 10 }, { x: 300, y: 90 }], false))],
    ["a point", zone(rect(-40, -40, 0, 0))]
  ]
  /** How far any corner of one is from the other. */
  const off = (a: Zone, b: Zone) =>
    Math.max(
      ...Array.map(a.hull, (p) => zoneGap(b, p)),
      ...Array.map(b.hull, (p) => zoneGap(a, p))
    )
  const convex = (z: Zone) =>
    Array.every(z.hull, (a, i) => {
      const b = z.hull[(i + 1) % z.hull.length] ?? a
      const c = z.hull[(i + 2) % z.hull.length] ?? a
      return (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x) >= -1e-6
    })

  for (const [from, a] of shapes) {
    for (const [to, b] of shapes) {
      if (from === to) continue
      it(`from ${from} to ${to}: convex all the way, no step over what was paid, and there in as many as it is far`, () => {
        const far = off(a, b)
        let z = a
        for (let k = 1; k <= Math.ceil(far / 7); k++) {
          const next = zoneToward(z, b, 7)
          expect(convex(next)).toBe(true)
          expect(off(z, next)).toBeLessThanOrEqual(7 + 1e-6)
          expect(off(next, b)).toBeCloseTo(Math.max(0, far - 7 * k), 5)
          expect(next.hull.length).toBeLessThanOrEqual(a.hull.length + b.hull.length)
          z = next
        }
        expect(z).toBe(b)
      })
    }
  }
})

/** A knob 10 × 10 about its centre on a 1000 × 1000 board, and a pad it may be dropped in. */
interface Board {
  readonly knob: Point
}
const START: Board = { knob: { x: 40, y: 40 } }
/** In the pad, the knob is drawn far from everywhere the pointer goes: only the pad's ground can take it. */
const IN: Board = { knob: { x: 950, y: 950 } }

const drawnWith = (pad: Scene.Mark) => ({ knob }: Board): Scene.Scene => ({
  ...Scene.empty(1000, 1000),
  marks: [{ ...pad, id: "pad", part: "pad" }, rect(knob.x - 5, knob.y - 5, 10, 10, { id: "knob", part: "knob" })]
})

/** What a drag from the start shows at each point, each render landed, the pad a zone; and what a drop there lands on. */
const shownAlong = (pad: Scene.Mark, zoneIn: "start" | "state", points: ReadonlyArray<Point>) =>
  Effect.scoped(Effect.gen(function*() {
    const render = drawnWith(pad)
    const target = Drag.target<Board>({
      render,
      specAt: () =>
        Drag.closest([
          Drag.fixed(START, { guess: START.knob, key: "stay" }),
          Drag.dropTarget("pad", IN, { in: zoneIn, key: "in" })
        ])
    })
    const pointer = Drag.sample(START.knob, 0, 0)
    const s = yield* Drag.start(target, { state: START, scene: render(START), part: "knob", pointer })
    yield* s.awaitSettled
    const shown: Array<string> = []
    for (const [k, at] of points.entries()) {
      yield* s.move(Drag.sample(at, k + 1, 16 * (k + 1)))
      yield* s.awaitSettled
      shown.push((yield* s.latest).matchId)
    }
    return [shown, Option.map(yield* s.drop, (b) => b.knob.x)]
  }))

describe("a drag over a zone that does not fill its box", () => {
  /** A bar 280 × 40 about (250, 250), slanted: its axis x = y, its sides 20 px off it, the box round it 160 / √2 each way. */
  const bar = rect(110, 230, 280, 40, { transform: slanted(250, 250) })
  /** The point `off` px square from the bar's axis at (250, 250), up and right. */
  const beside = (off: number): Point => ({ x: 250 + off * Math.SQRT1_2, y: 250 - off * Math.SQRT1_2 })

  for (const zoneIn of ["start", "state"] as const) {
    it.effect(`a slanted bar, in the ${zoneIn}'s drawing: its box's corners are not over it, its middle is`, () =>
      Effect.gen(function*() {
        // (330, 170) and (170, 330) are 113 px off the axis, in the box's empty corners.
        const corners = [{ x: 330, y: 170 }, { x: 170, y: 330 }]
        expect(yield* shownAlong(bar, zoneIn, corners)).toEqual([["", ""], Option.none()])
        expect(yield* shownAlong(bar, zoneIn, [{ x: 330, y: 170 }, beside(19), { x: 200, y: 200 }])).toEqual([
          ["", "in", "in"],
          Option.some(950)
        ])
      }))
  }

  it.effect("shown, it holds the pointer 8 px past its slanted side, and takes none past it at first", () =>
    Effect.gen(function*() {
      // The sides are 20 px off the axis: 27 is 7 past one, 31 is 11, past the stickiness.
      expect(yield* shownAlong(bar, "start", [beside(27)])).toEqual([[""], Option.none()])
      expect(yield* shownAlong(bar, "start", [beside(0), beside(27), beside(31), beside(27)])).toEqual([
        ["in", "in", "", ""],
        Option.none()
      ])
    }))

  it.effect("an L: over its notch within the line between its ends, not past it in its box's corner", () =>
    Effect.gen(function*() {
      const at = [{ x: 390, y: 210 }, { x: 290, y: 300 }, { x: 390, y: 210 }, { x: 215, y: 300 }]
      expect(yield* shownAlong(path(L), "start", at)).toEqual([["", "in", "", "in"], Option.some(950)])
    }))
})
