/**
 * A drop zone is the ground its part covers, not its box (`Drag.dropTarget`): the convex hull of what draws it, through
 * its map, its groups' and its clip. A pointer over it is no distance from it, and one in a corner of the part's box
 * that the part does not cover is as far as the place it would land. Then whole drags over a slanted bar and an L; and
 * a zone its own place moves, gone to as the pointer pays.
 */
import * as Drag from "@effect-diagram/drag/Drag"
import * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Stream from "effect/Stream"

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

const L: ReadonlyArray<Point> = [
  { x: 200, y: 200 },
  { x: 230, y: 200 },
  { x: 230, y: 370 },
  { x: 400, y: 370 },
  { x: 400, y: 400 },
  { x: 200, y: 400 }
]

/** A knob 10 × 10 about its centre on a 1000 × 1000 board, and a pad it may be dropped in. */
interface Board {
  readonly knob: Point
}
const START: Board = { knob: { x: 40, y: 40 } }
/** In the pad, the knob is drawn far from everywhere the pointer goes: only the pad's ground can take it. */
const IN: Board = { knob: { x: 950, y: 950 } }

const drawnWith =
  (pad: ReadonlyArray<Scene.Mark>, groups: ReadonlyArray<Scene.Group> = []) => ({ knob }: Board): Scene.Scene => ({
    ...Scene.empty(1000, 1000),
    groups,
    marks: [
      ...Array.map(pad, (mark, i) => ({ ...mark, id: `pad ${i}`, part: "pad" })),
      rect(knob.x - 5, knob.y - 5, 10, 10, { id: "knob", part: "knob" })
    ]
  })

/** Whether each point in turn is over the pad, by what an operator of one's own is told: no distance. */
const overEach = (render: (board: Board) => Scene.Scene, points: ReadonlyArray<Point>) =>
  Effect.scoped(Effect.gen(function*() {
    const told: Array<number> = []
    const target = Drag.target<Board>({
      render,
      specAt: () =>
        Drag.custom({
          name: "asks",
          specs: [Drag.dropTarget("pad", IN, { in: "start" })],
          choose: ({ distancesPx }) => {
            told.push(...distancesPx)
            return Option.none()
          }
        })
    })
    const pointer = Drag.sample(START.knob, 0, 0)
    const s = yield* Drag.start(target, { state: START, scene: render(START), part: "knob", pointer })
    yield* s.awaitSettled
    return yield* Effect.forEach(points, (at, k) =>
      Effect.gen(function*() {
        yield* s.move(Drag.sample(at, k + 1, 16 * (k + 1)))
        yield* s.awaitSettled
        yield* s.latest
        return told.at(-1) === 0
      }), { concurrency: 1 })
  }))

describe("the ground a part covers", () => {
  const ellipse: Scene.Ellipse = { _tag: "Ellipse", id: "e", role: "node", cx: 300, cy: 250, rx: 100, ry: 60 }
  /** The points `share` of the way from an ellipse's middle to its rim, round it. */
  const round = (share: number, rx = 100, ry = 60): ReadonlyArray<Point> =>
    Array.makeBy(23, (i) => ({
      x: 300 + share * rx * Math.cos(0.2 + i / 3.6),
      y: 250 + share * ry * Math.sin(0.2 + i / 3.6)
    }))
  const at = (...points: ReadonlyArray<readonly [number, number]>) => Array.map(points, ([x, y]) => ({ x, y }))

  it.effect.each<{
    readonly name: string
    readonly pad: ReadonlyArray<Scene.Mark>
    readonly groups?: ReadonlyArray<Scene.Group>
    readonly over: ReadonlyArray<Point>
    readonly off: ReadonlyArray<Point>
  }>([
    {
      name: "a box: in it, on its edges and corners",
      pad: [rect(110, 220, 100, 50)],
      over: at([160, 245], [110, 220], [210, 270], [160, 220], [110, 250], [210, 221], [111, 270]),
      off: at([160, 219], [109, 250], [211, 250], [160, 271], [209, 272])
    },
    {
      // 100 × 20 about (300, 200): (330, 230) is on its axis, (330, 170) 42 px from it, both in the box round it.
      name: "a slanted box: not the box round it",
      pad: [rect(250, 190, 100, 20, { transform: slanted(300, 200) })],
      over: at([330, 230], [270, 170], [306, 193], [335, 235]),
      off: at([330, 170], [270, 230], [308, 191], [337, 237])
    },
    {
      name: "a box slanted by its group",
      pad: [rect(250, 190, 100, 20, { group: "g" })],
      groups: [{ id: "g", transform: slanted(300, 200) }],
      over: at([330, 230], [270, 170], [306, 193]),
      off: at([330, 170], [270, 230], [308, 191])
    },
    {
      // Its notch closed by the line x - y = 30 from (230, 200) to (400, 370).
      name: "an L: with its notch, to the line between its ends",
      pad: [path(L)],
      over: at([290, 300], [215, 300], [310, 281], [399, 371]),
      off: at([310, 279], [390, 210], [199, 300], [300, 401])
    },
    {
      name: "an ellipse: round, not its corners",
      pad: [ellipse],
      over: round(0.995),
      off: [...round(1.005), { x: 390, y: 300 }, { x: 210, y: 200 }]
    },
    {
      name: "an ellipse its own map draws larger",
      pad: [{ ...ellipse, cx: 0, cy: 0, rx: 10, ry: 5, transform: [12, 0, 0, 8, 300, 250] }],
      over: round(0.995, 120, 40),
      off: round(1.005, 120, 40)
    },
    {
      name: "two marks: all between them too",
      pad: [rect(100, 100, 10, 10), rect(190, 160, 10, 30)],
      over: at([150, 130], [105, 105], [195, 189], [150, 146]),
      off: at([110, 180], [190, 110], [150, 156], [150, 126])
    },
    {
      name: "a mark a box clips: what is left of it",
      pad: [rect(100, 100, 100, 80, { clip: { _tag: "Rect", x: 150, y: 80, width: 200, height: 60 } })],
      over: at([151, 101], [199, 139], [170, 120]),
      off: at([149, 120], [170, 141], [170, 99], [201, 120])
    },
    {
      name: "a mark an ellipse clips",
      pad: [rect(200, 190, 200, 120, { clip: { _tag: "Ellipse", cx: 300, cy: 250, rx: 100, ry: 60 } })],
      over: round(0.995),
      off: round(1.005)
    },
    {
      name: "a mark an outline clips",
      pad: [rect(190, 190, 300, 300, { clip: { _tag: "Outline", outline: Scene.polyline(L, { closed: true }) } })],
      over: at([290, 300], [215, 300]),
      off: at([310, 279], [390, 210], [195, 300])
    },
    {
      name: "a mark its clip hides: nothing",
      pad: [rect(100, 100, 40, 30, { clip: { _tag: "Rect", x: 150, y: 150, width: 9, height: 8 } })],
      over: [],
      off: at([110, 110], [155, 155])
    },
    {
      name: "a line: itself alone",
      pad: [path(at([100, 100], [130, 140], [112, 116], [190, 220]), false)],
      over: at([100, 100], [160, 180], [190, 220]),
      off: at([160, 178], [97, 96], [193, 224])
    },
    {
      name: "a point: itself alone",
      pad: [rect(150, 120, 0, 0)],
      over: at([150, 120]),
      off: at([151, 120], [150, 119])
    }
  ])("$name", ({ groups, off, over, pad }) =>
    Effect.gen(function*() {
      const found = yield* overEach(drawnWith(pad, groups), [...over, ...off])
      expect(found).toEqual([...Array.map(over, () => true), ...Array.map(off, () => false)])
    }))
})

describe("a zone its own place draws elsewhere", () => {
  /** How far a shape reaches each way, a degree apart: of one between two, as much between theirs. */
  const WAYS = Array.makeBy(360, (i) => ({ x: Math.cos((i * Math.PI) / 180), y: Math.sin((i * Math.PI) / 180) }))
  const reachOf = (corners: ReadonlyArray<Point>) =>
    Array.map(WAYS, (n) => Number.ReducerMax.combineAll(Array.map(corners, (p) => p.x * n.x + p.y * n.y)))

  interface Shape {
    readonly mark: Scene.Mark
    readonly corners: ReadonlyArray<Point>
  }
  const boxed = (x: number, y: number, width: number, height: number): Shape => ({
    mark: rect(x, y, width, height),
    corners: [{ x, y }, { x: x + width, y }, { x: x + width, y: y + height }, { x, y: y + height }]
  })
  const lined = (points: ReadonlyArray<Point>, closed: boolean): Shape => ({
    mark: path(points, closed),
    corners: points
  })
  const box = boxed(100, 200, 60, 40)
  const kite = lined([{ x: 230, y: 180 }, { x: 330, y: 230 }, { x: 260, y: 300 }, { x: 190, y: 240 }], true)
  const line = lined([{ x: 280, y: 120 }, { x: 340, y: 210 }], false)
  const dot = boxed(300, 330, 0, 0)

  const swayed = (at: Point): Point => ({ x: at.x + 6, y: at.y - 8 })
  /**
   * How many samples, to and fro between a point and one 10 px from it, it takes till the pad takes the pointer: the
   * pointer waits at the first before the pad is drawn where `to` has it.
   */
  const swaysTill = (from: Shape, to: Shape, at: Point) =>
    Effect.scoped(Effect.gen(function*() {
      const gate = yield* Deferred.make<void>()
      const target = Drag.target<Board>({
        render: (board) => Effect.as(Deferred.await(gate), drawnWith([to.mark])(board)),
        specAt: () =>
          Drag.closest([
            Drag.fixed(START, { guess: START.knob, key: "stay" }),
            Drag.dropTarget("pad", IN, { key: "in" })
          ])
      })
      const s = yield* Drag.start(target, {
        state: START,
        scene: drawnWith([from.mark])(START),
        part: "knob",
        pointer: Drag.sample(START.knob, 0, 0)
      })
      const answered = (k: number) =>
        Effect.andThen(
          s.move(Drag.sample(k % 2 === 1 ? at : swayed(at), k, 16 * k)),
          Stream.runHead(Stream.filter(s.previews, (p) => p.pointerSeq >= k))
        )
      yield* answered(1)
      yield* Deferred.succeed(gate, undefined)
      yield* s.awaitSettled
      for (let k = 1; k <= 60; k++) {
        yield* answered(k + 1)
        if ((yield* s.latest).matchId === "in") return k
      }
      return Infinity
    }))

  /** What a sample pays: its way, under a third of `admitPx`. */
  const PAID = 10

  it.effect.each<{ readonly name: string; readonly from: Shape; readonly to: Shape }>([
    { name: "a box further right, wider", from: box, to: boxed(190, 200, 80, 40) },
    { name: "a box further down, taller", from: box, to: boxed(100, 290, 60, 70) },
    { name: "a box to a kite", from: box, to: kite },
    { name: "a kite to a box", from: kite, to: box },
    { name: "a slanted line to a kite", from: line, to: kite },
    { name: "a line to a box", from: line, to: box },
    { name: "a dot to a kite", from: dot, to: kite },
    { name: "an L to a kite", from: lined(L, true), to: kite }
  ])("goes there as the pointer pays, all of its rim at once: $name", ({ from, to }) =>
    Effect.gen(function*() {
      const a = reachOf(from.corners)
      const b = reachOf(to.corners)
      const far = Number.ReducerMax.combineAll(Array.zipWith(a, b, (x, y) => Math.abs(x - y)))
      /** How far inside the shape `share` of the way a point is: below nothing outside it. */
      const within = (p: Point, share: number) =>
        Number.ReducerMin.combineAll(
          Array.map(WAYS, (n, i) => (a[i] ?? 0) * (1 - share) + (b[i] ?? 0) * share - p.x * n.x - p.y * n.y)
        )
      let seed = 7
      const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647
      let asked = 0
      while (asked < 12) {
        const at = { x: 90 + 320 * random(), y: 110 + 300 * random() }
        // Both outside it as it was and inside it as it will be: a pointer it takes nowhere has it there at once.
        const ends = Array.flatMap([at, swayed(at)], (p) => [-2 - within(p, 0), within(p, 1) - 0.5])
        if (Number.ReducerMin.combineAll(ends) < 0) continue
        const all = Array.makeBy(60, (k) => within(k % 2 === 1 ? at : swayed(at), Math.min(1, (PAID * (k + 1)) / far)))
        // Not a point the rim comes within a third of a px of and no further at a sample.
        if (Number.ReducerMin.combineAll(Array.map(all, Math.abs)) < 0.3) continue
        asked++
        expect(yield* swaysTill(from, to, at), `(${at.x}, ${at.y})`).toBe(Array.takeWhile(all, (x) => x < 0).length + 1)
      }
    }))
})

/** What a drag from the start shows at each point, each render landed, the pad a zone; and what a drop there lands on. */
const shownAlong = (pad: Scene.Mark, zoneIn: "start" | "state", points: ReadonlyArray<Point>) =>
  Effect.scoped(Effect.gen(function*() {
    const render = drawnWith([pad])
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
