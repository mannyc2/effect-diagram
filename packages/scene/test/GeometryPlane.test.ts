/**
 * Maps, numbers, boxes, rays and curves in the plane, worked by hand: right triangles of 3, 4 and 5, turns of whole
 * quarters, and a chain of two cubics whose every point is plain, (3t, 3t²) over the first and (3 + 3t, 3 - 3t³) over
 * the second. Arcs are held by the handles of an arc's cubic, 4/3 tan(θ/4) of its radius long.
 */
import * as Geometry from "@effect-diagram/scene/Geometry"
import { describe, expect, it } from "@effect/vitest"

const CHAIN = [0, 0, 1, 0, 2, 1, 3, 3, 4, 3, 5, 3, 6, 0]

const near = (found: ArrayLike<number>, expected: ReadonlyArray<number>, name = "") => {
  expect(found.length, `${name} length`).toBe(expected.length)
  for (const [i, v] of expected.entries()) expect(found[i], `${name} ${i}`).toBeCloseTo(v, 9)
}

describe("a map", () => {
  it("turns clockwise on a screen, scales, then moves", () => {
    near(Geometry.similarity(90, 2, 10, 20), [0, 2, -2, 0, 10, 20])
    near(Geometry.similarity(90, 2), [0, 2, -2, 0, 0, 0])
    expect(Geometry.applyXY(Geometry.translation(3, 4), 10, 20)).toEqual({ x: 13, y: 24 })
  })

  it("applied after another is one map, the second first", () => {
    // Up by 1, then doubled and moved right by 10; and the other way round.
    const twice = [2, 0, 0, 2, 10, 0] as const
    const up = Geometry.translation(0, -1)
    expect(Geometry.times(twice, up)).toEqual([2, 0, 0, 2, 10, -2])
    expect(Geometry.times(up, twice)).toEqual([2, 0, 0, 2, 10, -1])
    // Every entry at once, row by column.
    expect(Geometry.times([1, 2, 3, 4, 5, 6], [7, 8, 9, 10, 11, 12])).toEqual([31, 46, 39, 58, 52, 76])
  })

  it("undone takes a mapped point back, from one that shrinks to a thousandth too", () => {
    for (const map of [[1, 2, 3, 4, 5, 6], [0.001, 0, 0, 0.001, 5, 6]] as const) {
      const back = Geometry.apply(Geometry.invert(map), Geometry.applyXY(map, 7, -8))
      near([back.x, back.y], [7, -8])
    }
  })

  it("comes apart into its turn, its scales and its shear, and goes back together", () => {
    // Turned by 30 degrees after [2, 0, 1, 3], which widens by 2, heightens by 3 and leans by half its width.
    const map = Geometry.times(Geometry.similarity(30, 1), [2, 0, 1, 3, 0, 0])
    const parts = Geometry.polar(map)
    near([parts?.r ?? NaN, parts?.sx ?? NaN, parts?.sy ?? NaN, parts?.sh ?? NaN], [Math.PI / 6, 2, 3, 0.5])
    if (parts !== undefined) near(Geometry.fromPolar(parts, 7, 8), [map[0], map[1], map[2], map[3], 7, 8])
  })

  it("does not come apart when it flips or flattens", () => {
    for (const map of [[1, 0, 0, -1, 0, 0], [1, 2, 2, 4, 0, 0], [0, 0, 0, 0, 0, 0], [NaN, 0, 0, 1, 0, 0]] as const) {
      expect(Geometry.polar(map), JSON.stringify(map)).toBeUndefined()
    }
  })
})

describe("Geometry.mix", () => {
  const turned = (degrees: number) => Geometry.similarity(degrees, 1)

  it("turns and scales evenly, moves straight, and goes on past the end", () => {
    const to = Geometry.similarity(90, 2, 4, 6)
    near(Geometry.mix(Geometry.ID, to, 0.5), Geometry.similarity(45, 1.5, 2, 3))
    near(Geometry.mix(Geometry.ID, to, 2), Geometry.similarity(180, 3, 8, 12))
  })

  it("turns the shortest way round, or as written when it is to be literal", () => {
    // Twenty degrees over the half turn, or 340 back through none: a quarter of the way is 5, or 85.
    for (const [from, to, short, literal] of [[170, -170, 175, 85], [-170, 170, -175, -85]] as const) {
      const mixed = (rotation?: "shortest" | "literal") => Geometry.mix(turned(from), turned(to), 0.25, { rotation })
      near(mixed(), turned(short), `${from} to ${to}`)
      near(mixed("shortest"), turned(short), `${from} to ${to}, shortest`)
      near(mixed("literal"), turned(literal), `${from} to ${to}, literal`)
    }
  })

  it("blends the entries of two maps when one of them flips, whichever it is, or when asked", () => {
    const flip = [1, 0, 0, -1, 8, 0] as const
    near(Geometry.mix(Geometry.ID, flip, 0.25), [1, 0, 0, 0.5, 2, 0])
    near(Geometry.mix(flip, Geometry.ID, 0.25), [1, 0, 0, -0.5, 6, 0])
    near(Geometry.mix(Geometry.ID, turned(90), 0.25, { transform: "matrix" }), [0.75, 0.25, -0.25, 0.75, 0, 0])
  })

  it("takes a turn of more than half a circle the other way", () => {
    const turns = [[0, 0], [1, 1], [-1, -1], [Math.PI, Math.PI], [1.5 * Math.PI, -0.5 * Math.PI]] as const
    for (const [turn, shortest] of turns) expect(Geometry.shortestTurn(turn), `${turn}`).toBeCloseTo(shortest, 12)
    expect(Geometry.shortestTurn(-1.5 * Math.PI)).toBeCloseTo(0.5 * Math.PI, 12)
  })
})

describe("numbers and directions", () => {
  it("are degrees and radians of each other", () => {
    expect(Geometry.rad(180)).toBe(Math.PI)
    expect(Geometry.deg(Math.PI / 2)).toBe(90)
  })

  it("blend exactly at both ends, however far apart, and on past them", () => {
    expect(Geometry.lerp(2, 10, 0.25)).toBe(4)
    expect(Geometry.lerp(2, 10, 1.5)).toBe(14)
    expect(Geometry.lerp(1e16, 1, 1)).toBe(1)
    expect(Geometry.lerp(1, 1e16, 0)).toBe(1)
  })

  it("are as far apart as the straight line between them", () => {
    expect(Geometry.dist(1, 2, 4, 6)).toBe(5)
    expect(Geometry.dist(4, 6, 1, 2)).toBe(5)
  })

  it("scale to a length of 1, or are the direction given where there is none", () => {
    near(Geometry.unit(3, -4), [0.6, -0.8])
    near(Geometry.unit(0, 0.5), [0, 1])
    for (const [x, y] of [[0, 0], [NaN, 1], [Infinity, 1]] as const) {
      expect(Geometry.unit(x, y), `${x}, ${y}`).toEqual([1, 0])
      expect(Geometry.unit(x, y, [0, -1]), `${x}, ${y}`).toEqual([0, -1])
    }
  })
})

describe("a box", () => {
  const box = { x: 10, y: 20, width: 4, height: 6 }

  it("has its middle and its other spots at shares of its sides", () => {
    expect(Geometry.center(box)).toEqual({ x: 12, y: 23 })
    expect(Geometry.spot(box, 0.25, 0.5)).toEqual({ x: 11, y: 23 })
    expect(Geometry.spot(box, 0, 0)).toEqual({ x: 10, y: 20 })
    expect(Geometry.inflate(box, -1)).toEqual({ x: 11, y: 21, width: 2, height: 4 })
  })

  it("goes round boxes wherever each starts and ends", () => {
    expect(Geometry.union([box, { x: 8, y: 22, width: 3, height: 9 }])).toEqual({ x: 8, y: 20, width: 6, height: 11 })
    expect(Geometry.boxOfFlat([5, 9, 3, 12, 4, 7])).toEqual({ x: 3, y: 7, width: 2, height: 5 })
  })

  it("is finite when each of its numbers is", () => {
    expect(Geometry.isFiniteBox(box)).toBe(true)
    for (const k of ["x", "y", "width", "height"]) {
      for (const v of [NaN, Infinity]) expect(Geometry.isFiniteBox({ ...box, [k]: v }), `${k} ${v}`).toBe(false)
    }
  })

  for (
    const [side, dx, dy] of [["left", -4, 0], ["right", 4, 0], ["top", 0, -6], ["bottom", 0, 6]] as const
  ) {
    it(`does not overlap one that touches its ${side}, but does with less than nothing to spare`, () => {
      const beside = { ...box, x: box.x + dx, y: box.y + dy }
      expect(Geometry.overlaps(box, beside)).toBe(false)
      expect(Geometry.overlaps(box, beside, -0.5)).toBe(true)
      // Half of it moved back over the box: an overlap of 2 or 3, asked for as much and for a little less.
      const over = { ...box, x: box.x + dx / 2, y: box.y + dy / 2 }
      const depth = Math.abs(dx + dy) / 2
      expect(Geometry.overlaps(box, over, depth - 0.5)).toBe(true)
      expect(Geometry.overlaps(box, over, depth)).toBe(false)
    })
  }

  it("holds a point past each of its sides by the slack and no more", () => {
    const past = [[9.5, 22, 9.4, 22], [14.5, 22, 14.6, 22], [12, 19.5, 12, 19.4], [12, 26.5, 12, 26.6]] as const
    for (const [x, y, farX, farY] of past) {
      expect(Geometry.contains(box, { x, y }, 0.5), `${x}, ${y}`).toBe(true)
      expect(Geometry.contains(box, { x: farX, y: farY }, 0.5), `${farX}, ${farY}`).toBe(false)
      expect(Geometry.contains(box, { x, y }), `${x}, ${y} without slack`).toBe(false)
    }
  })
})

describe("Geometry.rayRings", () => {
  const square = [-1, -1, 1, -1, 1, 1, -1, 1, -1, -1]
  const cases: ReadonlyArray<
    readonly [
      name: string,
      ray: readonly [number, number, number, number],
      rings: ReadonlyArray<ReadonlyArray<number>>,
      number
    ]
  > = [
    // On x + y = 10 the ray (3t, 4t) is at 7t = 10.
    ["crosses a slanted side", [0, 0, 3, 4], [[0, 10, 10, 0]], 10 / 7],
    ["passes a slanted side that ends before it", [0, 0, 3, 4], [[0, 10, 4, 6]], Infinity],
    ["passes a slanted side that starts after it", [0, 0, 3, 4], [[5, 5, 10, 0]], Infinity],
    // From (1, 2), on the same side: 1 + 3t + 2 + 4t = 10.
    ["starts where it is told", [1, 2, 3, 4], [[0, 10, 10, 0]], 1],
    ["crosses where two sides meet", [0, 0, 1, 1], [[0, 10, 5, 5, 10, 0]], 5],
    ["crosses the nearer of two rings, whichever is first", [0, 0, 1, 0], [[4, -1, 4, 1], [3, -1, 3, 1]], 3],
    ["crosses nothing behind it", [0, 0, -1, 0], [[4, -1, 4, 1]], Infinity],
    ["leaves the side it starts on", [1, 0, -2, 0], [square], 1],
    ["crosses the sides at the ends of one it runs along", [-3, -1, 1, 0], [square], 2],
    ["crosses no ring of one point", [0, 0, 1, 0], [[4, 0], []], Infinity]
  ]
  for (const [name, [x, y, dx, dy], rings, t] of cases) {
    it(name, () => {
      expect(Geometry.rayRings(x, y, dx, dy, rings)).toBeCloseTo(t, 9)
    })
  }
})

describe("Geometry.evalAt", () => {
  it("gives the point and how fast it moves, on each segment", () => {
    for (const t of [0, 0.25, 0.5, 1]) {
      const first = Geometry.evalAt(CHAIN, 0, t)
      near([first.x, first.y, first.dx, first.dy], [3 * t, 3 * t ** 2, 3, 6 * t], `first at ${t}`)
      const second = Geometry.evalAt(CHAIN, 1, t)
      near([second.x, second.y, second.dx, second.dy], [3 + 3 * t, 3 - 3 * t ** 3, 3, -9 * t ** 2], `second at ${t}`)
    }
  })
})

describe("a chain", () => {
  it("counts its whole segments", () => {
    const counts: ReadonlyArray<readonly [ReadonlyArray<number>, number]> = [[[], 0], [[0, 0], 0], [CHAIN, 2]]
    for (const [points, count] of counts) expect(Geometry.segmentsOf(points), `${points.length}`).toBe(count)
    expect(Geometry.segmentsOf([...CHAIN, 7, 7, 7, 7])).toBe(2)
  })

  it("splits into the curve before and the curve after", () => {
    // 3t and 3t² at t = s/4, then at t = 1/4 + 3s/4, each written out in s and read back as a cubic's four values.
    const [before, after] = Geometry.split(CHAIN, 0.25)
    near(before, [0, 0, 0.25, 0, 0.5, 0.0625, 0.75, 0.1875], "before")
    near(after, [0.75, 0.1875, 1.5, 0.5625, 2.25, 1.5, 3, 3], "after")
  })

  it("takes a straight side as the cubic it is, its handles at the thirds", () => {
    const chain = [1, 2]
    Geometry.lineTo(chain, 4, 8)
    near(chain, [1, 2, 2, 4, 3, 6, 4, 8])
  })

  it("closes with a straight side back to its start, only when it ends apart from it", () => {
    near(Geometry.closeExplicitly([1, 2, 1, 2, 4, 8, 4, 8]), [1, 2, 1, 2, 4, 8, 4, 8, 3, 6, 2, 4, 1, 2])
    for (const ends of [[1, 5], [4, 2]]) {
      const open = [1, 2, 9, 9, 9, 9, ...ends]
      expect(Geometry.closeExplicitly(open).slice(-2), JSON.stringify(ends)).toEqual([1, 2])
    }
    for (const whole of [[], [1], [1, 2], [1, 2, 9, 9, 9, 9, 1, 2]]) {
      expect(Geometry.closeExplicitly(whole), JSON.stringify(whole)).toBe(whole)
    }
  })

  it("runs backwards through the same points", () => {
    expect(Geometry.reversed([0, 1, 2, 3, 4, 5, 6, 7])).toEqual([6, 7, 4, 5, 2, 3, 0, 1])
    expect(Geometry.reversed([])).toEqual([])
  })

  it("has twice the area its points enclose, above 0 when they run clockwise on a screen", () => {
    // Two wide and three high, wherever it lies.
    const box = [1, 1, 3, 1, 3, 4, 1, 4]
    expect(Geometry.signedArea(box)).toBe(12)
    expect(Geometry.signedArea(Geometry.reversed(box))).toBe(-12)
    expect(Geometry.signedArea([5, 7, 6, 8, 7, 9])).toBe(0)
    expect(Geometry.signedArea([])).toBe(0)
  })

  it("is sampled at even steps along each segment, after its start", () => {
    near(Geometry.flatten(CHAIN, 2), [0, 0, 1.5, 0.75, 3, 3, 4.5, 2.625, 6, 0])
    expect(Geometry.flatten(CHAIN).length).toBe(2 * (1 + 8 + 8))
    expect(Geometry.flatten([4, 5])).toEqual([4, 5])
  })
})

describe("Geometry.endTangent", () => {
  // Out of the line, along the 3, 4, 5 triangle between the end and the first point away from it.
  const cases: ReadonlyArray<
    readonly [name: string, points: ReadonlyArray<number>, end: boolean, minLength: number | undefined, Geometry.Vec]
  > = [
    ["points on past the end", [9, 9, -2, -5, 1, -1], true, undefined, [0.6, 0.8]],
    ["points back past the start", [5, 7, 8, 11, 9, 0, 0, 0], false, undefined, [-0.6, -0.8]],
    ["passes a handle on the end", [9, 9, 1, -1, 4, 3, 4, 3], true, undefined, [0.6, 0.8]],
    ["passes a handle on the start", [5, 7, 5, 7, 8, 11, 0, 0], false, undefined, [-0.6, -0.8]],
    ["passes a handle half a px away", [0, 0, 0.3, 0.4, 0, 6, 0, 9], false, undefined, [0, -1]],
    ["takes a handle over half a px away", [0, 0, 0.36, 0.48, 0, 6, 0, 9], false, undefined, [-0.6, -0.8]],
    ["passes what is within the length given", [0, 0, 3, 4, 0, 6, 0, 9], false, 5, [0, -1]],
    ["points along x when nothing is far enough", [2, 2, 2.1, 2, 2, 2.1, 2, 2], true, undefined, [1, 0]]
  ]
  for (const [name, points, end, minLength, tangent] of cases) {
    it(name, () => {
      near(Geometry.endTangent(points, end, minLength), tangent)
    })
  }
})

describe("an arc in a path", () => {
  // Thirty degrees round (10, 0) from (0, 0), down or up the screen: one cubic.
  const handle = (40 / 3) * Math.tan(Math.PI / 24)
  const end = [10 - 10 * Math.cos(Math.PI / 6), 5] as const
  const before = [end[0] - handle / 2, end[1] - handle * Math.cos(Math.PI / 6)] as const

  for (const [name, sweep, down] of [["counterclockwise", 0, 1], ["clockwise", 1, -1]] as const) {
    it(`shorter than a quarter turn is one cubic, ${name} round the centre on that side`, () => {
      const [path] = Geometry.parsePath(`M0 0A10 10 0 0 ${sweep} ${end[0]} ${down * end[1]}`)
      near(path?.points ?? [], [0, 0, 0, down * handle, before[0], down * before[1], end[0], down * end[1]])
    })
  }

  it("has its flags read as one digit each, in every arc after one letter", () => {
    const apart = Geometry.parsePath("M0 0a10 10 0 0 1 10 10a10 10 0 0 1 10 10")
    expect(apart[0]?.points.length).toBe(2 + 2 * 6)
    expect(Geometry.parsePath("M0 0a10 10 0 0110 10 10 10 0 0110 10")).toEqual(apart)
  })

  // The rest of that circle, 330 degrees the other way: four cubics of 82.5 each.
  for (const [name, sweep, down] of [["clockwise", 1, 1], ["counterclockwise", 0, -1]] as const) {
    it(`goes the long way round when it is the large one, ${name}`, () => {
      const [path] = Geometry.parsePath(`M0 0A10 10 0 1 ${sweep} ${end[0]} ${down * end[1]}`)
      const points = path?.points ?? []
      expect(points.length).toBe(2 + 4 * 6)
      for (const k of [0, 1, 2, 3, 4]) {
        const angle = ((180 + 82.5 * k) * Math.PI) / 180
        near(points.slice(6 * k, 6 * k + 2), [10 + 10 * Math.cos(angle), down * 10 * Math.sin(angle)])
      }
    })
  }
})
