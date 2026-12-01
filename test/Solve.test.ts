import { describe, expect, it } from "@effect/vitest"
import { Schema } from "effect"
import type { Mark } from "effect-diagram"
import { Drag } from "effect-diagram/drag"

// What the solver a vary drags with must do, said without its method: numbers brought inside their limits, and the
// numbers that put a point nearest a target. Each answer here comes from arithmetic a reader can check: a clamp, the
// foot of a perpendicular, the place on a circle that faces a point. The vary drags on a page that draws the point
// its numbers put somewhere as a box with its corner there, held by that corner, so the grab is the point, exactly,
// and each draw of the page is a look the solver takes.

type Point = Readonly<{ x: number; y: number }>

/** Where some numbers put a point, or nowhere; the target to bring it nearest; and limits on the numbers, each kept at zero or under. */
type Problem = Readonly<{
  at: (params: ReadonlyArray<number>) => Point | undefined
  target: Point
  constraints?: ((params: ReadonlyArray<number>) => ReadonlyArray<number>) | undefined
}>

/** A state of the vary: the numbers it was made from. */
type Numbers = Readonly<{ params: ReadonlyArray<number> }>

/**
 * A vary of the numbers from where they start, with the pointer on the target and its limits for its constraint:
 * what a step drops, the point those numbers put somewhere, how far that is from the target, and how many times the
 * step drew the page to look.
 */
const varied = (problem: Problem, start: ReadonlyArray<number>) => {
  let looks = 0
  // The state the drag began at, which the page draws only where a step falls back to it: no look of the solver's.
  const begun: Numbers = { params: start }
  const draw = (state: Numbers): Mark.Picture => {
    if (state !== begun) looks++
    const point = problem.at(state.params)
    const marks: ReadonlyArray<Mark.Mark> = point === undefined ? [] : [{ id: "spot", role: "spot", of: [], shape: { type: "box", x: point.x, y: point.y, width: 1, height: 1 } }]
    return { title: "", width: 0, height: 0, marks }
  }
  const { constraints } = problem
  const spec = Drag.varyWith(start, (params): Numbers => ({ params }), constraints === undefined ? {} : { constraint: (state: Numbers) => constraints(state.params) })
  const context: Drag.Context<Numbers> = { draw, part: "spot", anchor: { x: 0, y: 0 }, start: begun }
  const { tree } = Drag.trace(spec, context, Drag.start(spec, context), problem.target)
  return { params: tree.drop.params, point: tree.grab, gap: tree.gap, tries: looks }
}

/** Numbers brought inside their limits, as a vary brings them before it looks: its point stays still, on the pointer. */
const inside = (constraints: Problem["constraints"], start: ReadonlyArray<number>): ReadonlyArray<number> =>
  varied({ at: () => ({ x: 0, y: 0 }), target: { x: 0, y: 0 }, constraints }, start).params

const whole = (minimum: number, maximum: number) => Schema.Int.check(Schema.isBetween({ minimum, maximum }))

const listOf = (count: number, minimum: number, maximum: number) =>
  Schema.Array(whole(minimum, maximum)).check(Schema.isMinLength(count)).check(Schema.isMaxLength(count))

const far = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y)

/** A unit a number may be in: a millionth of the one the case is written in, to a million times it. */
const Unit = Schema.Literals([1e-6, 1e-3, 1e3, 1e6])

/** A unit that makes a number a thousand or a million times larger, as milliseconds do a day. */
const Larger = Schema.Literals([1e3, 1e6])

// ---------------------------------------------------------------------------------------------- inside

const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value))

/** A number, and a low and a high limit for it, the high over the low. */
const Limits = Schema.Struct({ value: whole(-300, 300), low: whole(-100, 100), room: whole(1, 100) })

/** A line in two numbers, `a x + b y = c`, with one side of it allowed, and a place to start. */
const HalfPlane = Schema.Struct({ a: whole(-5, 5), b: whole(-5, 5), c: whole(-50, 50), x: whole(-60, 60), y: whole(-60, 60) })

describe("numbers brought inside their limits", () => {
  it("are the numbers given, where there are no limits or none is broken", () => {
    expect(inside(undefined, [3, 4])).toEqual([3, 4])
    expect(inside(([value = 0]) => [0 - value, value - 240], [100])).toEqual([100])
    // Half a unit inside its limit is inside.
    expect(inside(([value = 0]) => [0 - value, value - 240], [239.5])).toEqual([239.5])
  })

  it.prop("put a number past its low or its high limit on that limit", { limits: Limits }, ({ limits: { value, low, room } }) => {
    const high = low + room
    const [moved] = inside(([number = 0]) => [low - number, number - high], [value])
    expect(moved).toBeCloseTo(clamp(value, low, high), 6)
  })

  it.prop("move two numbers past a line straight back to it, by the shortest way", { plane: HalfPlane }, ({ plane: { a, b, c, x, y } }) => {
    if (a === 0 && b === 0) return
    const [movedX, movedY] = inside(([p = 0, q = 0]) => [a * p + b * q - c], [x, y])
    // The shortest way to a line is along its own normal, as far as the numbers are past it.
    const past = Math.max(0, a * x + b * y - c) / (a * a + b * b)
    expect(movedX).toBeCloseTo(x - past * a, 6)
    expect(movedY).toBeCloseTo(y - past * b, 6)
  })

  it("move a number from nothing, where a thousandth of its size is no step at all", () => {
    expect(inside(([value = 0]) => [5 - value], [0])[0]).toBeCloseTo(5, 6)
  })

  it("move two numbers past two lines to where the lines cross", () => {
    // x at most 10, and x and y together at most 30, from (20, 40): the lines cross at (10, 20).
    const [x, y] = inside(([p = 0, q = 0]) => [p - 10, p + q - 30], [20, 40])
    expect(x).toBeCloseTo(10, 6)
    expect(y).toBeCloseTo(20, 6)
  })

  it("leave a number alone whose own limit is kept, while another's is broken", () => {
    // x at most 10 and y at most 5.5, from (20, 5): only x is past its limit.
    const [x, y] = inside(([p = 0, q = 0]) => [p - 10, q - 5.5], [20, 5])
    expect(x).toBeCloseTo(10, 6)
    expect(y).toBeCloseTo(5, 6)
  })

  it("meet the limit that asks the longest move first, where two say one thing and no one move meets all three", () => {
    // x at most 0.9, said in hundredths, and x and y together at most -1, said twice. From (1, 1) the first is
    // furthest over zero and asks a move of a tenth. The others ask one of 2.12, to (-0.5, -0.5), the nearest place
    // that keeps all three.
    const [x, y] = inside(([p = 0, q = 0]) => [100 * (p - 0.9), p + q + 1, 2 * (p + q + 1)], [1, 1])
    expect(x).toBeCloseTo(-0.5, 6)
    expect(y).toBeCloseTo(-0.5, 6)
  })

  it("keep the move that met one limit, where another can't be met at all", () => {
    // At most 10, and a limit that is broken whatever the number.
    expect(inside(([value = 0]) => [value - 10, 1], [20])[0]).toBeCloseTo(10, 6)
  })

  it("keep the tighter of two limits on one number", () => {
    // At most 10 and at most 5: from 20 both are broken, and 5 keeps both.
    expect(inside(([value = 0]) => [value - 10, value - 5], [20])[0]).toBeCloseTo(5, 6)
    // The same limit said twice is one limit.
    expect(inside(([value = 0]) => [value - 10, value - 10], [20])[0]).toBeCloseTo(10, 6)
    // A limit on two numbers said twice, in two units.
    const [x, y] = inside(([p = 0, q = 0]) => [p + q - 30, 2 * (p + q) - 60], [20, 40])
    expect(x).toBeCloseTo(5, 6)
    expect(y).toBeCloseTo(25, 6)
  })

  it.prop("put a number on its limit whatever unit the limit is said in", { limits: Limits, unit: Unit }, ({ limits: { value, low, room }, unit }) => {
    // A limit times any number over zero is the same limit: `value / max <= 1` and `value <= max` hold one thing.
    const [moved] = inside(([number = 0]) => [(number - low - room) * unit], [value])
    // A limit counts as kept within a billionth of its own unit, which is this much of the number's.
    const slack = 1e-9 / unit
    expect(moved).toBeGreaterThanOrEqual(Math.min(value, low + room) - 1e-6)
    expect(moved).toBeLessThanOrEqual(Math.min(value, low + room) + slack + 1e-6)
  })

  it.prop("put a number on its limit whatever unit the number is in", { limits: Limits, unit: Unit }, ({ limits: { value, low, room }, unit }) => {
    const high = low + room
    const [moved = NaN] = inside(([number = 0]) => [low - number / unit, number / unit - high], [value * unit])
    // A number at nothing is tried a thousandth further on for the limit's slope. In millionths that is a
    // thousandth of a millionth, beside a limit up to a hundred off: of sixteen digits that leaves the slope five,
    // and the number up to a thousandth inside its limit. It is never left outside.
    expect(Math.abs(moved / unit - clamp(value, low, high))).toBeLessThan(0.005)
    expect(moved / unit).toBeGreaterThanOrEqual(low - 1e-6)
    expect(moved / unit).toBeLessThanOrEqual(high + 1e-6)
  })

  it("go round again where a limit curves, until it is kept", () => {
    // A square at most 100, from 20: one straight step from 20 lands at 12.5, and the limit is at 10.
    expect(inside(([value = 0]) => [value * value - 100], [20])[0]).toBeCloseTo(10, 6)
  })

  it("bring two numbers outside a circle to the place on it nearest them", () => {
    // From (90, 120), 150 from the middle, a circle of 50 is nearest at (30, 40).
    const [x = NaN, y = NaN] = inside(([p = 0, q = 0]) => [Math.hypot(p, q) - 50], [90, 120])
    expect(Math.hypot(x, y)).toBeCloseTo(50, 6)
    expect(far({ x, y }, { x: 30, y: 40 })).toBeLessThan(0.01)
  })

  it("come nearer a limit they can't reach in their rounds, and never give the start back", () => {
    // A square is at most zero at zero alone, where its slope is nothing, so each round halves the number.
    const [moved = NaN] = inside(([value = 0]) => [value * value], [1024])
    expect(moved).toBeGreaterThan(0)
    expect(moved).toBeLessThan(1)
  })

  it("leave numbers where no step in them changes the limit they break", () => {
    expect(inside(() => [1], [3, 4])).toEqual([3, 4])
  })

  it("come onto the one line of two limits that say the same thing, in tenths that no binary number holds", () => {
    // The second limit is three times the first, so they are one line, 0.1 x + 0.2 y = 1, and no one move can be
    // found that brings each to zero: a hair is no number to divide by. From (10, 10) the shortest way onto the line
    // is 40 times (0.1, 0.2) back, to (6, 2).
    const [x, y] = inside(([p = 0, q = 0]) => [0.1 * p + 0.2 * q - 1, 0.3 * p + 0.6 * q - 3], [10, 10])
    expect(x).toBeCloseTo(6, 9)
    expect(y).toBeCloseTo(2, 9)
    // The same in billionths: x + 2 y = 10, from (100000, 100000).
    const billionths = inside(([p = 0, q = 0]) => [1e-9 * p + 2e-9 * q - 1e-8, 3e-9 * p + 6e-9 * q - 3e-8], [1e5, 1e5])
    expect(billionths[0]).toBeCloseTo(40002, 6)
    expect(billionths[1]).toBeCloseTo(-19996, 6)
  })

  it("come to their limits, each said in a unit of its own", () => {
    // 2 x at most 4 in millionths of a millionth, and 5 y at most 10 in millions of millions.
    const [x, y] = inside(([p = 0, q = 0]) => [2e-12 * (p - 2), 5e12 * (q - 2)], [1000, 3])
    expect(x).toBeCloseTo(2, 9)
    expect(y).toBeCloseTo(2, 9)
  })

  it("come to where two lines cross, in a unit so small that the sums of their slopes are under what rounding leaves", () => {
    // x and y together at most 30, and x at most 10, each in ten-millionths, from (1000, 0): the one move that brings
    // both to zero ends where they cross, at (10, 20).
    const [x, y] = inside(([p = 0, q = 0]) => [1e-7 * (p + q - 30), 1e-7 * (p - 10)], [1000, 0])
    expect(x).toBeCloseTo(10, 8)
    expect(y).toBeCloseTo(20, 8)
  })

  it("meet the one of three limits in tenths that asks the longest move, where the third is made of the other two, and so keep all three", () => {
    // The third limit is twice the second less the first, and so is its number, so no one move can be found that
    // brings all three to zero. From (10, 10, 10) the third is 21 over and asks the longest move, 21 over the length
    // of (0.7, 0.8, 0.9), which is the square root of 1.94; on its plane the first two are kept.
    const moved = inside(([p = 0, q = 0, r = 0]) => [0.1 * p + 0.2 * q + 0.3 * r - 1, 0.4 * p + 0.5 * q + 0.6 * r - 2, 0.7 * p + 0.8 * q + 0.9 * r - 3], [10, 10, 10])
    for (const [at, slope] of [0.7, 0.8, 0.9].entries()) expect(moved[at]).toBeCloseTo(10 - (21 / 1.94) * slope, 9)
  })
})

// ---------------------------------------------------------------------------------------------- solve

/** A problem whose `at` counts its own calls. */
const counted = (problem: Problem): Readonly<{ problem: Problem; calls: () => number }> => {
  let calls = 0
  return {
    problem: { ...problem, at: (params) => {
      calls++
      return problem.at(params)
    } },
    calls: () => calls
  }
}

/** A dial's hand: an angle in degrees puts its tip on a circle of 46 around (200, 120). */
const HUB: Point = { x: 200, y: 120 }
const HAND = 46
const radians = (degrees: number): number => (degrees * Math.PI) / 180
const tip = ([angle = 0]: ReadonlyArray<number>): Point => ({ x: HUB.x + HAND * Math.cos(radians(angle)), y: HUB.y + HAND * Math.sin(radians(angle)) })
const around = (degrees: number, distance: number): Point => ({ x: HUB.x + distance * Math.cos(radians(degrees)), y: HUB.y + distance * Math.sin(radians(degrees)) })

/** How far round one angle is from another, the short way: 0 to 180. */
const apart = (a: number, b: number): number => Math.abs((((a - b) % 360) + 540) % 360 - 180)

/** A line a number moves a point along, a target, and where the number starts. */
const Line = Schema.Struct({
  from: Schema.Struct({ x: whole(-50, 50), y: whole(-50, 50) }),
  way: Schema.Struct({ x: whole(-5, 5), y: whole(-5, 5) }),
  target: Schema.Struct({ x: whole(-200, 200), y: whole(-200, 200) }),
  start: whole(-100, 100)
})

/** Where a number puts a point on a line, and the number that puts it nearest a target: the foot of the perpendicular. */
const onLine = (line: typeof Line.Type) => {
  const at = ([value = 0]: ReadonlyArray<number>): Point => ({ x: line.from.x + value * line.way.x, y: line.from.y + value * line.way.y })
  const nearest = ((line.target.x - line.from.x) * line.way.x + (line.target.y - line.from.y) * line.way.y) / (line.way.x ** 2 + line.way.y ** 2)
  return { at, nearest }
}

/** Two numbers that move a point in two straight ways, a target, and where they start. */
const Plane = Schema.Struct({
  from: Schema.Struct({ x: whole(-50, 50), y: whole(-50, 50) }),
  ways: listOf(4, -5, 5),
  target: Schema.Struct({ x: whole(-200, 200), y: whole(-200, 200) }),
  start: listOf(2, -50, 50)
})

/** A number as a mark carries it: to a tenth of a pixel. */
const tenth = (value: number): number => Math.round(value * 10) / 10

/** A draw's point as the library's own draws give it, each of its numbers to a tenth of a pixel. */
const drawn = (at: (params: ReadonlyArray<number>) => Point) => (params: ReadonlyArray<number>): Point => {
  const point = at(params)
  return { x: tenth(point.x), y: tenth(point.y) }
}

/** Two numbers that move a point in two straight ways, the first of them held at or under a limit. */
const Held = Schema.Struct({
  ways: listOf(4, -5, 5),
  target: Schema.Struct({ x: whole(-200, 200), y: whole(-200, 200) }),
  limit: whole(-50, 50),
  under: whole(0, 50),
  other: whole(-50, 50)
})

/** A pointer by its angle and distance from a dial's hub, and the angle the hand starts at. */
const Dial = Schema.Struct({ toward: whole(0, 359), distance: whole(5, 600), start: whole(-720, 720) })

describe("numbers solved for a point", () => {
  it.prop("say where they put the point, how far that is from the target, and how many times they asked", { dial: Dial }, ({ dial }) => {
    const { problem, calls } = counted({ at: tip, target: around(dial.toward, dial.distance) })
    const answer = varied(problem, [dial.start])
    expect(answer.point).toEqual(tip(answer.params))
    expect(answer.gap).toBe(far(tip(answer.params), problem.target))
    expect(answer.tries).toBe(calls())
  })

  it.prop("put a point that moves along a line at the foot of the target's perpendicular", { line: Line }, ({ line }) => {
    if (line.way.x === 0 && line.way.y === 0) return
    const { at, nearest } = onLine(line)
    const answer = varied({ at, target: line.target }, [line.start])
    expect(answer.params[0]).toBeCloseTo(nearest, 5)
    expect(answer.gap).toBeCloseTo(far(at([nearest]), line.target), 5)
  })

  it.prop("stop a point that moves along a line at its limit, where the foot is past it", { line: Line, limits: Limits }, ({ line, limits: { low, room } }) => {
    if (line.way.x === 0 && line.way.y === 0) return
    const { at, nearest } = onLine(line)
    const high = low + room
    const answer = varied({ at, target: line.target, constraints: ([value = 0]) => [low - value, value - high] }, [line.start])
    expect(answer.params[0]).toBeCloseTo(clamp(nearest, low, high), 5)
  })

  it.prop("put a point two numbers move in two straight ways on the target", { plane: Plane }, ({ plane }) => {
    const [a = 0, b = 0, c = 0, d = 0] = plane.ways
    if (a * d - b * c === 0) return
    const at = ([p = 0, q = 0]: ReadonlyArray<number>): Point => ({ x: plane.from.x + a * p + b * q, y: plane.from.y + c * p + d * q })
    const answer = varied({ at, target: plane.target }, plane.start)
    // The first step lands on the target, to what is lost in sums over two ways that may be nearly one.
    expect(answer.gap).toBeLessThan(1e-5)
    // The two numbers are the one answer of two equations in them.
    const [p = NaN, q = NaN] = answer.params
    expect(p).toBeCloseTo((d * (plane.target.x - plane.from.x) - b * (plane.target.y - plane.from.y)) / (a * d - b * c), 4)
    expect(q).toBeCloseTo((a * (plane.target.y - plane.from.y) - c * (plane.target.x - plane.from.x)) / (a * d - b * c), 4)
  })

  it("puts a point two numbers move along one line at the foot of the perpendicular, though no one pair of numbers is the answer", () => {
    // Both numbers move the point along y = 2x, so only their sum counts: 10 puts it at (10, 20), nearest (30, 10).
    const answer = varied({ at: ([p = 0, q = 0]) => ({ x: p + q, y: 2 * (p + q) }), target: { x: 30, y: 10 } }, [0, 0])
    expect(answer.point?.x).toBeCloseTo(10, 6)
    expect(answer.point?.y).toBeCloseTo(20, 6)
  })

  it("leaves a number that moves the point nowhere as it was", () => {
    const answer = varied({ at: ([p = 0]) => ({ x: p, y: 0 }), target: { x: 50, y: 0 } }, [0, 7])
    expect(answer.params[0]).toBeCloseTo(50, 6)
    expect(answer.params[1]).toBe(7)
    // The start, two looks for the first number's slope, two at each of six lengths for the number that never
    // moves the point, and the answer: the step is the first number's own, and lands.
    expect(answer.tries).toBe(1 + 2 + 2 * 6 + 1)
  })

  it.prop("stop two numbers at the nearest place a limit on one of them allows", { held: Held }, ({ held: { ways, target, limit, under, other } }) => {
    const [a = 0, b = 0, c = 0, d = 0] = ways
    if (a * d - b * c === 0) return
    const at = ([p = 0, q = 0]: ReadonlyArray<number>): Point => ({ x: a * p + b * q, y: c * p + d * q })
    const answer = varied({ at, target, constraints: ([p = 0]) => [p - limit] }, [limit - under, other])
    // The two numbers that put the point on the target, where the first is inside its limit. Where it isn't, the
    // first is on the limit, and the second puts the point at the foot of the target's perpendicular on the line
    // that leaves it.
    const free = (d * target.x - b * target.y) / (a * d - b * c)
    const q = free <= limit ? (a * target.y - c * target.x) / (a * d - b * c) : (b * (target.x - a * limit) + d * (target.y - c * limit)) / (b * b + d * d)
    expect(answer.gap).toBeLessThan(far(at([Math.min(free, limit), q]), target) + 0.01)
    expect(answer.params[0]).toBeLessThanOrEqual(limit + 1e-6)
  })

  it("slides two numbers along a limit, where the step to the target is held and the nearest place is further on", () => {
    // The point is at (p + q, q), and p is at most 0, so on the limit it is at (q, q). The step to (40, 10) from
    // (-5, 0), with p brought back, lands on (10, 10), and the same step from there goes nowhere. The nearest place
    // on the limit is (25, 25): 15 either way, so 15 √2 off.
    const at = ([p = 0, q = 0]: ReadonlyArray<number>): Point => ({ x: p + q, y: q })
    const constraints = ([p = 0]: ReadonlyArray<number>) => [p]
    const held = varied({ at, target: { x: 40, y: 10 }, constraints }, [-5, 0])
    expect(held.params[0]).toBeCloseTo(0, 6)
    expect(held.params[1]).toBeCloseTo(25, 3)
    expect(held.gap).toBeCloseTo(15 * Math.SQRT2, 3)
    // The step to (80, -40) is shorter inside the limit than on it, and its best length there is no answer: the
    // nearest place on the limit is (20, 20).
    expect(varied({ at, target: { x: 80, y: -40 }, constraints }, [-5, 0]).params[1]).toBeCloseTo(20, 3)
    // A third number that moves the point nowhere stays as it was.
    expect(varied({ at, target: { x: 40, y: 10 }, constraints }, [-5, 0, 7]).params).toEqual([expect.closeTo(0, 6), expect.closeTo(25, 3), 7])
  })

  it("takes as few looks as a straight line needs", () => {
    // One look at the start, one either side of the number for its slope, and one at the answer, which lands just
    // where the line said: the line is true, and there's nothing nearer to look for.
    const off = varied({ at: ([value = 0]) => ({ x: 30 + value, y: 60 }), target: { x: 130, y: 90 } }, [0])
    expect(off.params[0]).toBeCloseTo(100, 6)
    expect(off.gap).toBeCloseTo(30, 6)
    expect(off.tries).toBe(4)
    // Two numbers that reach the target: the start, two looks for each slope, and the answer.
    const on = varied({ at: ([p = 0, q = 0]) => ({ x: 3 * p + q, y: p - 2 * q }), target: { x: 70, y: -35 } }, [1, 1])
    expect(on.gap).toBeLessThan(1e-6)
    expect(on.tries).toBe(6)
    // Held against its limit with the target past it, there's nothing to try: the start and the slope.
    const held = varied({ at: ([value = 0]) => ({ x: value, y: 0 }), target: { x: 400, y: 0 }, constraints: ([value = 0]) => [0 - value, value - 240] }, [240])
    expect(held.params[0]).toBeCloseTo(240, 6)
    expect(held.tries).toBe(3)
  })

  // Each look is a draw of the whole page, so a frame's looks are what a drag costs. These are the looks each turn
  // took when this was written: a budget, which fails when a change makes the search look more.
  it.each([[90, 46, 13], [150, 10, 24], [170, 5, 27]] as const)(
    "turns a dial's hand %i degrees to a pointer %i from the hub in no more than %i looks",
    (toward, distance, looks) => {
      expect(varied({ at: tip, target: around(toward, distance) }, [0]).tries).toBeLessThanOrEqual(looks)
    }
  )

  it("brings the start inside its limits before anything else", () => {
    // The start is on the target and past the limit: the limit wins.
    const answer = varied({ at: ([value = 0]) => ({ x: value, y: 0 }), target: { x: 300, y: 0 }, constraints: ([value = 0]) => [0 - value, value - 240] }, [300])
    expect(answer.params[0]).toBeCloseTo(240, 6)
    expect(answer.gap).toBeCloseTo(60, 6)
  })

  it.prop(
    "turn a dial's hand to face the pointer the short way round, from wherever it starts",
    { dial: Dial },
    ({ dial: { toward, distance, start } }) => {
      // A hand that points straight away from the pointer has no way to turn that is nearer than the other.
      if (apart(start, toward) > 178) return
      const answer = varied({ at: tip, target: around(toward, distance) }, [start])
      const [angle = NaN] = answer.params
      // The tip is as near the pointer as the circle lets it be, the difference of the two distances from the hub,
      // to the hundredth of a pixel that counts as on it.
      expect(answer.gap).toBeLessThan(Math.abs(distance - HAND) + 0.01)
      // Marks are drawn to a tenth of a pixel, so half of that is on the place.
      expect(far(tip([angle]), around(toward, HAND))).toBeLessThan(0.05)
      // The short way round is never more than half a turn.
      expect(Math.abs(angle - start)).toBeLessThanOrEqual(180)
    }
  )

  it("turns a hand that points nearly straight away, which a straight line says to leave", () => {
    // The pointer is opposite the hand and a pixel to one side: the slope there is all but nothing.
    const answer = varied({ at: tip, target: { x: 100, y: 121 } }, [0])
    expect(far(tip(answer.params), around(180 - (Math.atan2(1, 100) * 180) / Math.PI, HAND))).toBeLessThan(0.05)
  })

  it("turns a hand onto a pointer on its own circle, where a step as long as the last overshoots it", () => {
    // The first step goes 5% further than the line says, and the second starts at that length: 0.46 degrees where
    // the line says 0.44, so the tip lands 0.018 past the pointer, a twentieth of the step.
    const answer = varied({ at: tip, target: around(267, HAND) }, [-478])
    expect(answer.gap).toBeLessThan(0.01)
  })

  it("turns the hand all the way for a pointer near the hub, where each step's line says a ninth of the way", () => {
    // The pointer is 5 from the hub and the tip 46: a step judged at the line's own length looks too small to take
    // while the tip still has a tenth of a pixel to go.
    const answer = varied({ at: tip, target: around(354, 5) }, [-714])
    expect(far(tip(answer.params), around(354, HAND))).toBeLessThan(0.05)
  })

  it("holds two numbers to a circle, where the free answer is brought back onto it", () => {
    const answer = varied(
      { at: ([x = 0, y = 0]) => ({ x, y }), target: { x: 100, y: 0 }, constraints: ([x = 0, y = 0]) => [Math.hypot(x, y) - 50] },
      [0, 0]
    )
    expect(answer.params[0]).toBeCloseTo(50, 3)
    expect(answer.params[1]).toBeCloseTo(0, 3)
  })

  it.prop("give the same point whatever unit a number is in", { line: Line, unit: Unit }, ({ line, unit }) => {
    if (line.way.x === 0 && line.way.y === 0) return
    const { at, nearest } = onLine(line)
    const answer = varied({ at: ([value = 0]) => at([value / unit]), target: line.target }, [line.start * unit])
    expect(far(answer.point ?? { x: NaN, y: NaN }, at([nearest]))).toBeLessThan(0.001)
  })

  // A number's own size says how far to try it for a slope, and one under 1 is tried as 1 would be. So an angle in
  // millionths of a degree is tried a thousand degrees either side, which says nothing of a circle: only larger
  // units are held here.
  it.prop("turn a dial the same whatever larger unit its angle is in", { dial: Dial, unit: Larger }, ({ dial: { toward, distance, start }, unit }) => {
    if (apart(start, toward) > 178) return
    const answer = varied({ at: ([angle = 0]) => tip([angle / unit]), target: around(toward, distance) }, [start * unit])
    expect(far(answer.point ?? { x: NaN, y: NaN }, around(toward, HAND))).toBeLessThan(0.05)
  })

  it("moves a number in milliseconds from nothing, a quarter of a millionth of a pixel to each", () => {
    // Twenty pixels a day: three and a half days is 70 pixels along.
    const day = 86_400_000
    const answer = varied({ at: ([time = 0]) => ({ x: (time / day) * 20, y: 0 }), target: { x: 70, y: 0 } }, [0])
    expect((answer.params[0] ?? NaN) / day).toBeCloseTo(3.5, 6)
  })

  it("finds the slope of a number through a draw that rounds to a tenth of a pixel", () => {
    // A twentieth of a pixel to the unit: no step under two units moves the drawn point at all.
    const slow = varied({ at: drawn(([value = 0]) => ({ x: value * 0.05, y: 0 })), target: { x: 5, y: 0 } }, [0])
    expect(slow.point).toEqual({ x: 5, y: 0 })
    expect(varied({ at: drawn(([x = 0, y = 0]) => ({ x: x * 3, y: y * 2 + x })), target: { x: 120, y: 80 } }, [0, 0]).gap).toBeLessThan(0.15)
    expect(varied({ at: drawn(([p = 0, q = 0]) => ({ x: p + q, y: q })), target: { x: -197, y: 67 } }, [0, 0]).gap).toBeLessThan(0.15)
  })

  // Each start here was got wrong, by a quarter turn in most, by a slope found a simpler way: from two tries of one
  // length, from the first two tries whether or not they agree, from the last try where none agree, or from tries
  // that only ever grow. The pointer is on the dial's circle, so the tip can come within a rounding of it.
  it.each([[175, 5], [140, 294], [77, -75], [0, -44], [0, -161], [0, -125], [7, 170], [203, 87]] as const)(
    "turns a dial drawn to a tenth of a pixel toward %i degrees from %i",
    (toward, start) => {
      expect(varied({ at: drawn(tip), target: around(toward, HAND) }, [start]).gap).toBeLessThan(0.15)
    }
  )

  it("keeps a try that lands a rounding off the line, where two numbers move a drawn point nearly one way", () => {
    // The two ways are (-4, 1) and (-5, 1), so a tenth of a pixel in the draw is a long way in the numbers.
    const nearly = drawn(([p = 0, q = 0]) => ({ x: 1 - 4 * p - 5 * q, y: -2 + p + q }))
    expect(varied({ at: nearly, target: { x: -154, y: -140 } }, [-2, 2]).gap).toBeLessThan(0.15)
    const other = drawn(([p = 0, q = 0]) => ({ x: 14 - 2 * p + q, y: 14 - 5 * p + 3 * q }))
    expect(varied({ at: other, target: { x: -32, y: -191 } }, [6, 47]).gap).toBeLessThan(0.15)
  })

  it("finds a slope from one side, where the other puts the point nowhere", () => {
    // No point from 50 up, and a start just under it: the try ahead is nowhere.
    const below = varied({ at: ([value = 0]) => (value < 50 ? { x: value, y: 0 } : undefined), target: { x: 0, y: 0 } }, [49.99])
    expect(below.params[0]).toBeCloseTo(0, 6)
    // No point under 0, and a start on it: the try behind is nowhere, and the first one ahead moves the drawn
    // point by nothing.
    const above = varied({ at: ([value = 0]) => (value >= 0 ? { x: tenth(value * 0.05), y: 0 } : undefined), target: { x: 5, y: 0 } }, [0])
    expect(above.point).toEqual({ x: 5, y: 0 })
  })

  it("has no point and an endless gap where the numbers put the point nowhere", () => {
    expect(varied({ at: () => undefined, target: { x: 5, y: 0 } }, [7])).toEqual({ params: [7], point: undefined, gap: Infinity, tries: 1 })
  })

  it("leaves no numbers as they are, after one look", () => {
    expect(varied({ at: () => ({ x: 3, y: 4 }), target: { x: 0, y: 0 } }, [])).toEqual({ params: [], point: { x: 3, y: 4 }, gap: 5, tries: 1 })
  })

  it("never ends where the numbers put the point nowhere, if it started somewhere", () => {
    // Past 50 there's no point. The target is at 100, so the nearest the point gets is just short of 50.
    const answer = varied({ at: ([value = 0]) => (value < 50 ? { x: value, y: 0 } : undefined), target: { x: 100, y: 0 } }, [0])
    expect(answer.point).toBeDefined()
    expect(answer.params[0]).toBeLessThan(50)
    expect(answer.gap).toBeLessThan(100)
  })

  it("counts a start within a hundredth of a pixel of the target as on it", () => {
    const line = { at: ([value = 0]: ReadonlyArray<number>) => ({ x: value, y: 0 }), target: { x: 4, y: 0 } }
    expect(varied(line, [3.995])).toMatchObject({ params: [3.995], tries: 1 })
    expect(varied(line, [3.98]).gap).toBeLessThan(0.01)
    // A hand 80 from the hub comes as near the pointer as its circle lets it.
    expect(varied({ at: tip, target: around(90, 80) }, [0]).gap).toBeCloseTo(80 - HAND, 3)
  })
})
