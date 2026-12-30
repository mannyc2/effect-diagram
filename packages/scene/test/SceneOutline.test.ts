/**
 * A mark as an outline, and what is measured on one: its length, its points and stretches by arc length, how far a
 * point is from it, and its box. Worked by hand on squares of 10, right triangles of 3, 4 and 5, and circles of radius
 * 10, whose four cubics stay within 0.03% of the circle.
 */
import * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import { box, line, words } from "./paintedMarks.ts"

type At = readonly [x: number, y: number]

const path = (outline: Scene.Outline, more?: Partial<Scene.Path>): Scene.Path => ({
  _tag: "Path",
  id: "path",
  role: "node",
  outline,
  ...more
})
const oval = (cx: number, cy: number, rx: number, ry: number, more?: Partial<Scene.Ellipse>): Scene.Ellipse => ({
  _tag: "Ellipse",
  id: "oval",
  role: "node",
  cx,
  cy,
  rx,
  ry,
  ...more
})
const icon: Scene.Icon = { _tag: "Icon", id: "icon", role: "node", x: 3, y: 4, size: 6, name: "server" }
const picture: Scene.Image = {
  _tag: "Image",
  id: "picture",
  role: "node",
  x: 0,
  y: 0,
  width: 10,
  height: 10,
  href: "asset:cat"
}
const through = (points: ReadonlyArray<At>, closed = false) =>
  Scene.polyline(Array.map(points, ([x, y]) => ({ x, y })), { closed })
/** Several runs as one outline, each through its points. */
const runs = (all: ReadonlyArray<readonly [ReadonlyArray<At>, boolean]>, fillRule?: "nonzero" | "evenodd") =>
  Scene.cubicOutline(Array.flatMap(all, ([points, closed]) => through(points, closed).contours), fillRule)
const squareAt = (x: number, y: number, side: number): ReadonlyArray<At> => [
  [x, y],
  [x + side, y],
  [x + side, y + side],
  [x, y + side]
]

const CORNERS = squareAt(0, 0, 10)
const SIDES = [...CORNERS, [0, 0]] as const
/** 10 across, then 10 down. */
const HOOK = through([[0, 0], [10, 0], [10, 10]])
/** 3 across, 4 down, and 5 back, the side that closes it. */
const TRIANGLE = through([[0, 0], [3, 0], [3, 4]], true)
const circle = oval(0, 0, 10, 10)

type Row = ReadonlyArray<number | undefined>

/** A contour's cubics, eight numbers each. */
const cubics = (o: Scene.Outline, k = 0): ReadonlyArray<ReadonlyArray<number>> => {
  const points = o.contours[k]?.points ?? []
  return Array.map(Array.range(0, Math.max(0, (points.length - 8) / 6)), (i) => points.slice(6 * i, 6 * i + 8))
}
/** Where a contour starts, then where each of its cubics ends. */
const ends = (o: Scene.Outline, k = 0): ReadonlyArray<Row> => [
  (o.contours[k]?.points ?? []).slice(0, 2),
  ...Array.map(cubics(o, k), (c) => c.slice(6))
]
/** The middle of each cubic: an eighth of its ends and three of each handle. */
const middles = (o: Scene.Outline): ReadonlyArray<Row> =>
  Array.map(cubics(o), ([ax = NaN, ay = NaN, bx = NaN, by = NaN, cx = NaN, cy = NaN, dx = NaN, dy = NaN]) => [
    (ax + 3 * bx + 3 * cx + dx) / 8,
    (ay + 3 * by + 3 * cy + dy) / 8
  ])
const near = (found: ReadonlyArray<Row>, expected: ReadonlyArray<Row>, digits = 3) => {
  expect(found.length).toBe(expected.length)
  for (const [i, at] of expected.entries()) {
    for (const [j, v] of at.entries()) expect(found[i]?.[j], `${i}, ${j}`).toBeCloseTo(v ?? NaN, digits)
  }
}
/** Whether a box is this one: `[x, y, width, height]`. */
const near4 = (b: Scene.Box, expected: ReadonlyArray<number>) => near([[b.x, b.y, b.width, b.height]], [expected])

describe("Scene.outline", () => {
  it("of a box is its four sides, clockwise from the top left", () => {
    const o = Scene.outline(box("a", [0, 0, 10, 10]))
    near(ends(o), SIDES)
    near(middles(o), [[5, 0], [10, 5], [5, 10], [0, 5]])
    expect([o.contours.length, o.contours[0]?.closed, o.fillRule]).toEqual([1, true, "nonzero"])
  })

  it("of a box with round corners goes round each on a quarter circle", () => {
    const o = Scene.outline(box("a", [0, 0, 10, 10], { radius: 2 }))
    near(ends(o), [[2, 0], [8, 0], [10, 2], [10, 8], [8, 10], [2, 10], [0, 8], [0, 2], [2, 0]])
    // The middle of each corner is 2 from the corner's own centre at 45°, so √2 each way.
    const low = 2 - Math.SQRT2
    const high = 8 + Math.SQRT2
    near(middles(o), [[5, 0], [high, low], [10, 5], [high, high], [5, 10], [low, high], [0, 5], [low, low]])
  })

  it("rounds a corner by no more than half the shorter side, and by nothing under 0", () => {
    const rounded = (width: number, height: number, radius: number) =>
      ends(Scene.outline(box("a", [0, 0, width, height], { radius })))
    near(rounded(10, 6, 100), [[3, 0], [7, 0], [10, 3], [10, 3], [7, 6], [3, 6], [0, 3], [0, 3], [3, 0]])
    near(rounded(6, 10, 100), [[3, 0], [3, 0], [6, 3], [6, 7], [3, 10], [3, 10], [0, 7], [0, 3], [3, 0]])
    near(rounded(10, 10, -5), SIDES)
  })

  it("of an ellipse is a cubic a quarter, clockwise from its right", () => {
    const o = Scene.outline(oval(50, 30, 20, 10))
    near(ends(o), [[70, 30], [50, 40], [30, 30], [50, 20], [70, 30]])
    // Halfway round a quarter it is 1/√2 of each radius out.
    const across = 20 * Math.SQRT1_2
    const down = 10 * Math.SQRT1_2
    near(middles(o), [[50 + across, 30 + down], [50 - across, 30 + down], [50 - across, 30 - down], [
      50 + across,
      30 - down
    ]])
  })

  it("of an icon, a picture and words is their box, a picture's with its round corners", () => {
    near(ends(Scene.outline(icon)), [[3, 4], [9, 4], [9, 10], [3, 10], [3, 4]])
    near(ends(Scene.outline(picture)), SIDES)
    near(ends(Scene.outline({ ...picture, radius: 5 })), ends(Scene.outline(box("a", [0, 0, 10, 10], { radius: 5 }))))
    const text = words("w", [5, 40], "four")
    const { height, width, x, y } = Scene.bounds([text])
    near(ends(Scene.outline(text)), [[x, y], [x + width, y], [x + width, y + height], [x, y + height], [x, y]])
  })

  it("cuts the longest cubic at its middle until there are as many as asked", () => {
    const wide = box("a", [0, 0, 10, 4])
    near(ends(Scene.outline(wide, 5)), [[0, 0], [5, 0], [10, 0], [10, 4], [0, 4], [0, 0]])
    near(ends(Scene.outline(wide, 6)), [[0, 0], [5, 0], [10, 0], [10, 4], [5, 4], [0, 4], [0, 0]])
    // A circle in eight: a cut at each 45°, on the circle still.
    const r = 10
    const s = 10 * Math.SQRT1_2
    near(ends(Scene.outline(circle, 8)), [[r, 0], [s, s], [0, r], [-s, s], [-r, 0], [-s, -s], [0, -r], [s, -s], [r, 0]])
  })

  it("has as many cubics as the mark needs when fewer are asked, or a number that is none", () => {
    for (const segments of [undefined, 0, 3, 4, -1, NaN, Infinity]) {
      expect(cubics(Scene.outline(box("a", [0, 0, 10, 10]), segments)).length, `${segments}`).toBe(4)
    }
  })

  it("is cut into 4096 cubics at most", () => {
    expect(cubics(Scene.outline(line("a", [0, 0], [10, 0]), 5000)).length).toBe(4096)
  })

  it("of a path keeps its contours, open or closed, and its fill rule, each cut on its own", () => {
    const two = runs([[[[0, 0], [8, 0]], false], [[[0, 5], [4, 5], [4, 9]], true]], "evenodd")
    expect(Scene.outline(path(two))).toEqual(two)
    const cut = Scene.outline(path(two), 2)
    near(ends(cut, 0), [[0, 0], [4, 0], [8, 0]])
    near(ends(cut, 1), [[0, 5], [4, 5], [4, 9]])
    expect([Array.map(cut.contours, (c) => c.closed), cut.fillRule]).toEqual([[false, true], "evenodd"])
  })
})

describe("Scene.polyline", () => {
  it("runs straight from point to point, its handles at the thirds", () => {
    expect(Scene.polyline([{ x: 0, y: 0 }, { x: 30, y: 60 }, { x: 30, y: 0 }])).toEqual({
      contours: [{ points: [0, 0, 10, 20, 20, 40, 30, 60, 30, 40, 30, 20, 30, 0], closed: false }],
      fillRule: "nonzero"
    })
  })

  it("closes when asked, with no side added for it", () => {
    expect(Scene.polyline([{ x: 0, y: 0 }, { x: 3, y: 0 }], { closed: true }).contours)
      .toEqual([{ points: [0, 0, 1, 0, 2, 0, 3, 0], closed: true }])
  })

  it("through one point, or none, is that point, or nothing", () => {
    expect(Scene.polyline([{ x: 1, y: 2 }]).contours).toEqual([{ points: [1, 2], closed: false }])
    expect(Scene.polyline([]).contours).toEqual([{ points: [], closed: false }])
  })
})

describe("Scene.length", () => {
  it("adds the sides of each contour, the one that closes it too", () => {
    expect(Scene.length(HOOK)).toBeCloseTo(20, 9)
    expect(Scene.length(TRIANGLE)).toBeCloseTo(3 + 4 + 5, 9)
    expect(Scene.length(through([[0, 0], [3, 0], [3, 4]]))).toBeCloseTo(3 + 4, 9)
    expect(Scene.length(runs([[CORNERS, true], [[[0, 0], [3, 4]], false]]))).toBeCloseTo(40 + 5, 9)
  })

  it("of a circle is 2πr, within a thousandth", () => {
    expect(Scene.length(Scene.outline(circle)) / (20 * Math.PI)).toBeCloseTo(1, 3)
  })

  it("is 0 where nothing, or a point alone, is drawn", () => {
    expect(Scene.length(through([]))).toBe(0)
    expect(Scene.length(through([[5, 5]]))).toBe(0)
    expect(Scene.length(Scene.cubicOutline([]))).toBe(0)
  })
})

describe("Scene.pointAt", () => {
  type Where = { readonly distance: number } | { readonly share: number }
  // Its handles lie on its start: 10t³ along.
  const slow = Scene.cubicOutline([{ points: [0, 0, 0, 0, 0, 0, 10, 0], closed: false }])
  const found: ReadonlyArray<readonly [string, Scene.Outline, Where, At, At, number]> = [
    ["a distance along its first side", HOOK, { distance: 4 }, [4, 0], [1, 0], 0],
    ["a distance past a corner", HOOK, { distance: 15 }, [10, 5], [0, 1], 90],
    ["a share of its length", HOOK, { share: 0.25 }, [5, 0], [1, 0], 0],
    ["its start under 0", HOOK, { distance: -3 }, [0, 0], [1, 0], 0],
    ["its start under a share of 0", HOOK, { share: -3 }, [0, 0], [1, 0], 0],
    ["its end past its length", HOOK, { distance: 99 }, [10, 10], [0, 1], 90],
    ["its end past a share of 1", HOOK, { share: 7 }, [10, 10], [0, 1], 90],
    // 2.5 of the 5 back from (3, 4), along (-3, -4)/5: 180° less the angle whose tangent is 4/3, the other way round.
    ["the side that closes it", TRIANGLE, { distance: 9.5 }, [1.5, 2], [-0.6, -0.8], -180 + 53.130102],
    // The second run starts where the first, 10 long, has ended.
    ["its second contour", runs([[[[0, 0], [10, 0]], false], [[[0, 5], [0, 9]], false]]), { distance: 12 }, [0, 7], [
      0,
      1
    ], 90],
    [
      "a contour after one of no length",
      runs([[[[1, 1]], false], [[[0, 5], [0, 9]], false]]),
      { distance: 3 },
      [0, 8],
      [
        0,
        1
      ],
      90
    ],
    ["the start of one that sets out from a standstill", slow, { share: 0 }, [0, 0], [1, 0], 0],
    ["a point alone, facing right", through([[5, 6]]), { share: 0.5 }, [5, 6], [1, 0], 0],
    ["nothing, facing right", through([]), { share: 0.5 }, [0, 0], [1, 0], 0]
  ]
  for (const [name, outline, where, at, way, angle] of found) {
    it(`finds ${name}`, () => {
      const on = Scene.pointAt(outline, where)
      near([[on.point.x, on.point.y], [on.tangent.x, on.tangent.y], [on.angle]], [at, way, [angle]], 5)
    })
  }

  it("faces along a line 1 long, whichever way it goes", () => {
    for (const way of [[0, 1], [-1, 0], [0.6, -0.8]] as const) {
      const { tangent } = Scene.pointAt(through([[0, 0], way]), { share: 0.5 })
      near([[tangent.x, tangent.y]], [way], 9)
    }
  })

  it("goes round a circle at an even pace, facing along it", () => {
    for (const turn of [0, 45, 100, 180, 260, 315]) {
      const x = Math.cos(turn * Math.PI / 180)
      const y = Math.sin(turn * Math.PI / 180)
      const on = Scene.pointAt(Scene.outline(circle), { share: turn / 360 })
      near([[on.point.x, on.point.y], [on.tangent.x, on.tangent.y]], [[10 * x, 10 * y], [-y, x]], 1)
    }
  })

  it("moves by the length drawn, not by the cubic's own pace", () => {
    // Half its length is reached at t = 0.79.
    for (const share of [0.1, 0.5, 0.9]) expect(Scene.pointAt(slow, { share }).point.x).toBeCloseTo(10 * share, 1)
  })
})

describe("Scene.trim", () => {
  it("keeps the stretch between two shares, in whichever order they are given", () => {
    for (const cut of [Scene.trim(HOOK, 0.25, 0.75), Scene.trim(HOOK, 0.75, 0.25)]) {
      expect(cut.contours.length).toBe(1)
      near(ends(cut), [[5, 0], [10, 0], [10, 5]])
      expect(cut.contours[0]?.closed).toBe(false)
    }
    near(ends(Scene.trim(HOOK, 0.1, 0.3)), [[2, 0], [6, 0]])
    near(ends(Scene.trim(HOOK, 0.6, 2)), [[10, 2], [10, 10]])
  })

  it("keeps a curve's own shape", () => {
    // An eighth of the circle, from its right to 45°: halfway it is still 10 from the centre.
    const cut = Scene.trim(Scene.outline(circle), 0, 0.125)
    near(ends(cut), [[10, 0], [10 * Math.SQRT1_2, 10 * Math.SQRT1_2]])
    near(Array.map(middles(cut), ([x = NaN, y = NaN]) => [Math.hypot(x, y)]), [[10]], 2)
  })

  it("opens a closed contour it cuts, and leaves one wholly inside closed", () => {
    const side = Scene.trim(through(CORNERS, true), 0, 0.25)
    near(ends(side), [[0, 0], [10, 0]])
    expect(side.contours[0]?.closed).toBe(false)
    // 32 of 40 along: 2 down the side that closes it, from (0, 10).
    const last = Scene.trim(through(CORNERS, true), 0.8, 1)
    near(ends(last), [[0, 8], [0, 0]])
    expect(last.contours[0]?.closed).toBe(false)
    for (const [from, to] of [[0, 1], [-1, 2]] as const) {
      const whole = Scene.trim(through(CORNERS, true), from, to)
      near(ends(whole), SIDES)
      expect(whole.contours[0]?.closed, `${from} to ${to}`).toBe(true)
    }
  })

  it("cuts across contours, each a piece of its own", () => {
    const lines = runs([[[[0, 0], [10, 0]], false], [[[0, 5], [10, 5]], false]], "evenodd")
    const cut = Scene.trim(lines, 0.25, 0.75)
    expect([cut.contours.length, cut.fillRule]).toEqual([2, "evenodd"])
    near(ends(cut, 0), [[5, 0], [10, 0]])
    near(ends(cut, 1), [[0, 5], [5, 5]])
    const second = Scene.trim(lines, 0.6, 0.9)
    expect(second.contours.length).toBe(1)
    near(ends(second), [[2, 5], [8, 5]])
  })

  it("closes only those of several contours it keeps whole", () => {
    const squares = runs([[CORNERS, true], [squareAt(20, 0, 10), true]])
    const closed = (from: number, to: number) => Array.map(Scene.trim(squares, from, to).contours, (c) => c.closed)
    expect(closed(0, 1)).toEqual([true, true])
    expect(closed(0, 0.5)).toEqual([true])
    expect(closed(0.5, 1)).toEqual([true])
    expect(closed(0, 0.75)).toEqual([true, false])
    expect(closed(0.25, 1)).toEqual([false, true])
  })

  it("to no length is the point there", () => {
    for (const [share, at] of [[0, [0, 0]], [0.25, [5, 0]], [1, [10, 10]]] as const) {
      const cut = Scene.trim(HOOK, share, share)
      near([ends(cut)[0] ?? []], [at])
      expect(Scene.length(cut), `${share}`).toBe(0)
      expect(cut.contours[0]?.closed, `${share}`).toBe(false)
    }
  })
})

describe("Scene.distance", () => {
  const square = box("a", [0, 0, 10, 10])
  const plate = box("a", [0, 0, 30, 30])
  const cup = [[0, 0], [0, 10], [10, 10], [10, 0]] as const
  const hole = squareAt(10, 10, 10)
  const ring = (inner: ReadonlyArray<At>, fillRule: "nonzero" | "evenodd") =>
    path(runs([[squareAt(0, 0, 30), true], [inner, true]], fillRule))
  const cutTo = (clip: Scene.ClipShape): Scene.Mark => ({ ...plate, clip })
  const corner: Scene.ClipShape = { _tag: "Rect", x: 0, y: 0, width: 10, height: 10 }
  const lens: Scene.ClipShape = { _tag: "Ellipse", cx: 15, cy: 15, rx: 10, ry: 5 }
  const wedge: Scene.ClipShape = { _tag: "Outline", outline: through([[2, 2], [12, 2], [2, 12]]) }
  const far: ReadonlyArray<readonly [string, Scene.Mark, At, number]> = [
    ["left of a box", square, [-3, 5], 3],
    ["above a box", square, [5, -4], 4],
    ["right of a box", square, [12, 5], 2],
    ["under a box", square, [5, 16], 6],
    ["off a box's corner", square, [13, 14], 5],
    ["inside a box", square, [5, 5], 0],
    ["on a box's edge", square, [10, 5], 0],
    ["beside a line", line("l", [0, 0], [10, 0]), [5, 3], 3],
    ["past a line's end", line("l", [0, 0], [10, 0]), [13, 4], 5],
    ["before a line's start", line("l", [0, 0], [10, 0]), [-3, -4], 5],
    ["between the sides of an open line", path(through(cup)), [5, 2], 5],
    ["between the same sides, closed", path(through(cup, true)), [5, 2], 0],
    ["outside the side that closes them", path(through(cup, true)), [5, -2], 2],
    ["off a point drawn alone", path(through([[1, 2]])), [4, 6], 5],
    ["in a hole that turns against its shape", ring(Array.reverse(hole), "nonzero"), [15, 14], 4],
    ["in what turns the way of the shape round it", ring(hole, "nonzero"), [15, 14], 0],
    ["in a hole by parity, whichever way it turns", ring(hole, "evenodd"), [15, 14], 4],
    ["in a hole by parity that turns the other way", ring(Array.reverse(hole), "evenodd"), [15, 14], 4],
    ["between a shape's edge and its hole", ring(hole, "evenodd"), [5, 15], 0],
    ["where a clip hides a box", cutTo(corner), [20, 5], 10],
    ["where a clip shows a box", cutTo(corner), [5, 5], 0],
    ["outside a box and its clip", cutTo(corner), [5, -3], 3],
    // From the clip's square corner to the quarter circle of 5 about (5, 5).
    ["in the round corner of a clip", cutTo({ ...corner, radius: 5 }), [0, 0], 5 * Math.SQRT2 - 5],
    ["right of an oval clip", cutTo(lens), [27, 15], 2],
    ["under an oval clip", cutTo(lens), [15, 23], 3],
    ["inside a clip's outline", cutTo(wedge), [4, 4], 0],
    ["beside the side that closes a clip's outline", cutTo(wedge), [0, 7], 2],
    ["off a clip that has no width", cutTo({ ...corner, x: 5, width: -5 }), [8, 5], 3],
    ["off a box drawn twice as large", { ...square, transform: [2, 0, 0, 2, 0, 0] }, [23, 24], 5],
    ["off a clip drawn twice as large", { ...plate, clip: corner, transform: [2, 0, 0, 2, 0, 0] }, [30, 5], 10],
    ["from nothing drawn", path(through([])), [1, 1], Infinity]
  ]
  for (const [name, mark, [x, y], expected] of far) {
    it(`${name} is ${expected === Infinity ? "without end" : expected.toFixed(2)}`, () => {
      const d = Scene.distance(mark, { x, y })
      if (expected === Infinity) expect(d).toBe(Infinity)
      else expect(d).toBeCloseTo(expected, 3)
    })
  }
})

describe("Scene.bounds", () => {
  const turned = (mark: Scene.Mark): Scene.Mark => ({
    ...mark,
    transform: [Math.SQRT1_2, Math.SQRT1_2, -Math.SQRT1_2, Math.SQRT1_2, 0, 0]
  })
  const square = box("a", [0, 0, 10, 10])

  it("goes round every mark, and is all zero round none", () => {
    expect(Scene.bounds([square, line("l", [20, -5], [30, 5])])).toEqual({ x: 0, y: -5, width: 30, height: 15 })
    expect(Scene.bounds([])).toEqual({ x: 0, y: 0, width: 0, height: 0 })
  })

  it("is each kind's own box", () => {
    near4(Scene.bounds([oval(50, 30, 20, 10)]), [30, 20, 40, 20])
    near4(Scene.bounds([icon]), [3, 4, 6, 6])
    near4(Scene.bounds([picture]), [0, 0, 10, 10])
  })

  it("goes round a curve, not its handles", () => {
    // Handles 20 up lift the middle by 3/4 of that.
    const arch = Scene.cubicOutline([{ points: [0, 0, 0, -20, 10, -20, 10, 0], closed: false }])
    near4(Scene.bounds([path(arch)]), [0, -15, 10, 15])
  })

  it("goes round a mark as its map draws it, a round corner as it turns", () => {
    // A quarter circle in each corner makes the square a circle of 5, as wide turned by 45° as not.
    const across = 10 * Math.SQRT2
    near4(Scene.bounds([turned(square)]), [-across / 2, 0, across, across])
    near4(Scene.bounds([turned({ ...square, radius: 5 })]), [-5, across / 2 - 5, 10, 10])
    near4(Scene.bounds([{ ...square, radius: 5, transform: [2, 0, 0, 3, 1, 1] }]), [1, 1, 20, 30])
  })

  it("is what a clip shows of a mark, nothing where it shows none", () => {
    const cut = (x: number, width: number): Scene.Mark => ({
      ...square,
      clip: { _tag: "Rect", x, y: 2, width, height: 4 }
    })
    near4(Scene.bounds([cut(5, 100)]), [5, 2, 5, 4])
    near4(Scene.bounds([cut(-5, 8)]), [0, 2, 3, 4])
    expect(Scene.bounds([cut(50, 8)]).width).toBe(0)
  })

  it("is nothing for a clip of no size, or of one under 0", () => {
    for (const side of [0, -4]) {
      const cut: Scene.ClipShape = { _tag: "Rect", x: 5, y: 5, width: side, height: side }
      const hole: Scene.ClipShape = { _tag: "Ellipse", cx: 5, cy: 5, rx: side, ry: side }
      for (const clip of [cut, hole]) near4(Scene.bounds([{ ...square, clip }]), [5, 5, 0, 0])
    }
  })

  it("sets words from their start, middle or end, as wide as the widest line", () => {
    const set = (anchor: Scene.Text["anchor"]) =>
      Scene.bounds([words("w", [50, 40], "", { lines: ["four", "sixteen"], widths: [32, 56], anchor })])
    expect(Array.map(["start", "middle", "end"] as const, (a) => [set(a).x, set(a).width]))
      .toEqual([[50, 56], [22, 56], [-6, 56]])
  })

  it("holds words from above their first baseline to below their last, a line's height for each line more", () => {
    const of = (lines: ReadonlyArray<string>) =>
      Scene.bounds([words("w", [0, 40], "", { lines, widths: Array.map(lines, () => 8) })])
    const one = of(["a"])
    // Capitals are some 0.7 of the size of 16 high, and what hangs under the line less than half of it.
    expect(40 - one.y).toBeGreaterThan(0.7 * 16)
    expect(40 - one.y).toBeLessThan(1.2 * 16)
    expect(one.y + one.height - 40).toBeGreaterThan(0)
    expect(one.y + one.height - 40).toBeLessThan(0.5 * 16)
    // Lines stand 1.25 of the size apart.
    expect(of(["a", "b", "c"]).height - one.height).toBeCloseTo(2 * 20, 9)
    expect(of(["a", "b", "c"]).y).toBe(one.y)
    expect(of([])).toMatchObject({ width: 0, height: 0 })
  })
})

describe("Scene.move", () => {
  it("moves each kind of mark by its own numbers", () => {
    const marks: ReadonlyArray<Scene.Mark> = [
      box("a", [0, 0, 10, 10]),
      circle,
      path(HOOK),
      words("w", [0, 0], "word"),
      icon,
      picture
    ]
    for (const m of marks) {
      const { height, width, x, y } = Scene.bounds([m])
      const moved = Scene.move(m, { x: 3, y: -4 })
      expect(Scene.bounds([moved]), m.id).toEqual({ x: x + 3, y: y - 4, width, height })
      expect(moved.transform, m.id).toBeUndefined()
    }
  })

  it("moves one with a map through its map, its own numbers kept", () => {
    const mark: Scene.Mark = { ...box("a", [0, 0, 10, 10]), transform: [2, 0, 0, 2, 1, 1] }
    expect(Scene.move(mark, { x: 3, y: -4 })).toEqual({ ...mark, transform: [2, 0, 0, 2, 4, -3] })
  })

  // Each shows 10 by 4 of a box of 30 by 20, from (5, 6) on.
  const cuts: ReadonlyArray<readonly [string, Scene.ClipShape]> = [
    ["a box", { _tag: "Rect", x: 5, y: 6, width: 10, height: 4, radius: 1 }],
    ["an oval", { _tag: "Ellipse", cx: 10, cy: 8, rx: 5, ry: 2 }],
    ["an outline", { _tag: "Outline", outline: through([[5, 6], [15, 6], [5, 10]]) }]
  ]
  for (const [name, clip] of cuts) {
    it(`takes along ${name} that a mark is cut to`, () => {
      const mark = { ...box("a", [0, 0, 30, 20]), clip }
      near4(Scene.bounds([mark]), [5, 6, 10, 4])
      near4(Scene.bounds([Scene.move(mark, { x: 100, y: -3 })]), [105, 3, 10, 4])
      // Inside a map the cut stays where it is in the mark, and the map moves both.
      const mapped: Scene.Mark = { ...mark, transform: [2, 0, 0, 2, 0, 0] }
      near4(Scene.bounds([Scene.move(mapped, { x: 100, y: -3 })]), [110, 9, 20, 8])
    })
  }
})
