import { describe, expect, it } from "@effect/vitest"
import { Schema } from "effect"
import type { Mark } from "effect-diagram"
import { Drag } from "effect-diagram/drag"
import { at, contextOf, dotIn, dragged, draw, far, far2, Places, Pointer, START, stepAt, tens } from "./dot.ts"
import type { Dot } from "./dot.ts"

// What a between must do, said without its method, on the page of test/dot.ts: a dot drawn where its state says and
// held by its middle, in whole tens of pixels. A between blends the states it can use, which are those that draw
// the dot and pass the page's check. Where the answers come from: the nearest point of a hull is found by trying
// every three places and every two, and a weight is a share of a line's length or of a triangle's area.

const sum = (numbers: ReadonlyArray<number>): number => numbers.reduce((total, value) => total + value, 0)

/** Twice the area of the triangle o, a, b: zero where the three are in a line. */
const cross = (o: Mark.Point, a: Mark.Point, b: Mark.Point): number => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x)

/** How far along the line from a to b the foot of p is, as a share of the line's length squared. */
const along = (p: Mark.Point, a: Mark.Point, b: Mark.Point): number => (p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)

/** The nearest point to p on the line from a to b, its ends included. */
const onLine = (p: Mark.Point, a: Mark.Point, b: Mark.Point): Mark.Point => {
  const length2 = far2(a, b)
  const share = length2 === 0 ? 0 : Math.max(0, Math.min(1, along(p, a, b) / length2))
  return { x: a.x + (b.x - a.x) * share, y: a.y + (b.y - a.y) * share }
}

/**
 * The nearest point to the pointer in the hull of the places, found by trying every three and every two: the pointer
 * itself where some three hold it, and else the nearest point of the lines between each two.
 */
const inHull = (places: ReadonlyArray<Mark.Point>, pointer: Mark.Point): Mark.Point => {
  const isHeld = places.some((a, i) =>
    places.slice(i + 1).some((b, j) =>
      places.slice(i + j + 2).some((c) => {
        const sides = [cross(a, b, pointer), cross(b, c, pointer), cross(c, a, pointer)]
        return cross(a, b, c) !== 0 && (sides.every((side) => side >= 0) || sides.every((side) => side <= 0))
      })
    )
  )
  if (isHeld) return pointer
  return places
    .flatMap((a, i) => places.slice(i).map((b) => onLine(pointer, a, b)))
    .reduce((best, point) => (far2(point, pointer) < far2(best, pointer) ? point : best))
}

/** Over zero where d is inside the circle through a, b and c, whichever way the three turn. */
const insideCircle = (a: Mark.Point, b: Mark.Point, c: Mark.Point, d: Mark.Point): number => {
  const row = (p: Mark.Point): readonly [number, number, number] => [p.x - d.x, p.y - d.y, (p.x - d.x) ** 2 + (p.y - d.y) ** 2]
  const [ax, ay, a2] = row(a)
  const [bx, by, b2] = row(b)
  const [cx, cy, c2] = row(c)
  return (ax * (by * c2 - b2 * cy) - ay * (bx * c2 - b2 * cx) + a2 * (bx * cy - by * cx)) * cross(a, b, c)
}

/** Whether p is on the line from a to b, and at neither end. */
const isInside = (a: Mark.Point, b: Mark.Point, p: Mark.Point): boolean => cross(a, b, p) === 0 && along(p, a, b) > 0 && along(p, a, b) < far2(a, b)

/** A press and one step with the pointer here, with what each part of the spec found. */
const traced = (spec: Drag.Spec<Dot>, pointer: Mark.Point, context = contextOf()) => Drag.trace(spec, context, Drag.start(spec, context), pointer)

/** Each state a between weighed, with its weight. A trace names a state by where it was given: "/2" is the third. */
const weighedIn = (states: ReadonlyArray<Dot>, tree: Drag.Trace<Dot>): ReadonlyArray<Readonly<{ state: Dot; weight: number }>> =>
  (tree.weights ?? []).map(([path, weight]) => ({ state: states[Number(path.slice(1))] ?? expect.fail(`a weight for ${path}, which names no state`), weight }))

/** The weights' mean of their states' places. */
const meanOf = (weights: ReadonlyArray<Readonly<{ state: Dot; weight: number }>>): Mark.Point => ({
  x: sum(weights.map(({ state, weight }) => state.x * weight)),
  y: sum(weights.map(({ state, weight }) => state.y * weight))
})

/** Holds a point to a place, to a millionth of a pixel unless told otherwise. */
const expectAt = (point: Mark.Point | undefined, place: Mark.Point, digits = 6): void => {
  expect(point?.x).toBeCloseTo(place.x, digits)
  expect(point?.y).toBeCloseTo(place.y, digits)
}

const Flags = Schema.Array(Schema.Boolean).check(Schema.isMinLength(7)).check(Schema.isMaxLength(7))

describe("a between", () => {
  it.prop(
    "puts the grab at the nearest place to the pointer in the hull of the states it can use, and weighs the states around it",
    { places: Places, pointer: Pointer, fails: Flags, hides: Flags },
    ({ places, pointer: place, fails, hides }) => {
      const states = places.map((each, index): Dot => (hides[index] === true ? { ...tens(each), isHidden: true } : tens(each)))
      const pointer = tens(place)
      const failing = states.filter((_, index) => fails[index] === true)
      const usable = states.filter((state) => state.isHidden !== true && !failing.includes(state))
      const { step, tree } = traced(Drag.between(states), pointer, contextOf({ check: (state) => !failing.includes(state) }))
      if (usable.length === 0) {
        expect([step.drop, step.path]).toEqual([START, "/start"])
        expect(dotIn(step.preview())).toEqual({ x: 40, y: 90 })
        expect(tree.gap).toBe(Infinity)
        return
      }
      const nearest = inHull(usable, pointer)
      const away = far(nearest, pointer)
      expect(step.gap).toBeCloseTo(away, 6)
      // The blend is drawn with the dot where the grab is.
      expectAt(step.grab, nearest)
      expectAt(dotIn(step.preview()), nearest)
      // A release drops a state it can use, as near the pointer as any.
      expect(usable.filter((state) => state === step.drop)).toHaveLength(1)
      expect(far2(step.drop, pointer)).toBe(Math.min(...usable.map((state) => far2(state, pointer))))
      // The weights are shares of one whole, and their mean of the states' places is the grab.
      const weights = weighedIn(states, tree)
      expect(sum(weights.map(({ weight }) => weight))).toBeCloseTo(1, 9)
      expect(weights.filter(({ weight }) => weight <= 0)).toEqual([])
      expectAt(meanOf(weights), nearest)
      // Each state weighed is one it can use, and the first given of those in its place.
      for (const { state } of weights) expect(usable.find((other) => other.x === state.x && other.y === state.y)).toBe(state)
      // The states weighed are around the grab: the corners of a triangle whose circle holds no other state, the
      // two ends of a line with no state between them, or one state.
      expect(weights.length).toBeLessThanOrEqual(away === 0 ? 3 : 2)
      const [a, b, c] = weights.map(({ state }) => state)
      if (a !== undefined && b !== undefined && c !== undefined) {
        expect(cross(a, b, c)).not.toBe(0)
        expect(usable.filter((state) => insideCircle(a, b, c, state) > 0)).toEqual([])
      } else if (a !== undefined && b !== undefined) expect(usable.filter((state) => isInside(a, b, state))).toEqual([])
    }
  )

  it("weighs two states by where the pointer's foot is on the line between them", () => {
    const [left, right] = [at(50, 50), at(250, 50)]
    // 30 under the line and a quarter of the way along it: three parts of the left state to one of the right.
    const { step, tree } = traced(Drag.between([left, right]), { x: 100, y: 80 })
    expect(tree.weights).toEqual([["/0", 0.75], ["/1", 0.25]])
    expectAt(step.grab, { x: 100, y: 50 })
    expectAt(dotIn(step.preview()), { x: 100, y: 50 })
    expect(step.gap).toBe(30)
    expect(step.drop).toBe(left)
  })

  it("weighs the corners of a triangle by the pointer's place inside it", () => {
    const corners = [at(0, 0), at(100, 0), at(0, 100)]
    // (25, 25) is a quarter of the way to each far corner: half of the first corner and a quarter of each other.
    const { step, tree } = traced(Drag.between(corners), { x: 25, y: 25 })
    expect(tree.weights?.map(([path]) => path)).toEqual(["/0", "/1", "/2"])
    weighedIn(corners, tree).forEach(({ weight }, index) => expect(weight).toBeCloseTo([0.5, 0.25, 0.25][index] ?? NaN, 9))
    expectAt(step.grab, { x: 25, y: 25 })
    expectAt(dotIn(step.preview()), { x: 25, y: 25 })
    expect(step.gap).toBe(0)
    // The first corner is 35 away, and the others 79.
    expect(step.drop).toBe(corners[0])
  })

  it.prop(
    "raises each weight to its sharpness and shares them out again, and moves neither the gap nor the drop",
    { places: Places, pointer: Pointer, sharpness: Schema.Literals([0.5, 2, 3, 8]) },
    ({ places, pointer: place, sharpness }) => {
      const states = places.map(tens)
      const pointer = tens(place)
      const plain = traced(Drag.between(states), pointer)
      const sharp = traced(Drag.between(states, { sharpness }), pointer)
      // A weight of w becomes w to the power of the sharpness, over the sum of them all.
      const raised = weighedIn(states, plain.tree).map(({ weight }) => weight ** sharpness)
      const weights = weighedIn(states, sharp.tree)
      expect(sharp.tree.weights?.map(([path]) => path)).toEqual(plain.tree.weights?.map(([path]) => path))
      weights.forEach(({ weight }, index) => expect(weight).toBeCloseTo((raised[index] ?? NaN) / sum(raised), 9))
      expect(sharp.step.gap).toBe(plain.step.gap)
      expect(sharp.step.drop).toBe(plain.step.drop)
      expectAt(sharp.step.grab, meanOf(weights))
      expectAt(dotIn(sharp.step.preview()), meanOf(weights))
    }
  )

  it("pulls the blend toward the heavier states with a sharpness over 1, and measures its gap to the hull as before", () => {
    const corners = [at(0, 0), at(100, 0), at(0, 100)]
    // A half and two quarters, squared, are a quarter and two sixteenths. Over their sum of three eighths that is
    // two thirds and two sixths, which put the grab a sixth of the way to each far corner.
    const squared = traced(Drag.between(corners, { sharpness: 2 }), { x: 25, y: 25 })
    weighedIn(corners, squared.tree).forEach(({ weight }, index) => expect(weight).toBeCloseTo([2 / 3, 1 / 6, 1 / 6][index] ?? NaN, 9))
    expectAt(squared.step.grab, { x: 100 / 6, y: 100 / 6 })
    expect(squared.step.gap).toBe(0)
    // Three quarters and a quarter, cubed, are 27 and 1 parts of 28. The pointer is still 30 from the line, though
    // the grab is now 52 from it.
    const cubed = traced(Drag.between([at(50, 50), at(250, 50)], { sharpness: 3 }), { x: 100, y: 80 })
    expectAt(cubed.step.grab, { x: 50 + 200 / 28, y: 50 })
    expectAt(dotIn(cubed.step.preview()), { x: 50 + 200 / 28, y: 50 })
    expect(cubed.step.gap).toBe(30)
  })

  it("shares the weights out at a sharpness that raises them to numbers too small to hold", () => {
    const [left, right] = [at(50, 50), at(250, 50)]
    const ends = [left, right]
    // Two halves to the power of 2,000 are as equal as two halves, and each is half of their sum.
    const even = traced(Drag.between(ends, { sharpness: 2000 }), { x: 150, y: 50 })
    expect(even.tree.weights).toEqual([["/0", 0.5], ["/1", 0.5]])
    expectAt(even.step.grab, { x: 150, y: 50 })
    expectAt(dotIn(even.step.preview()), { x: 150, y: 50 })
    // Three quarters to the power of 3,000 is 3 to that power times a quarter to it: the left state weighs all but
    // nothing, and is shown as good as whole.
    const leaning = traced(Drag.between(ends, { sharpness: 3000 }), { x: 100, y: 50 })
    expect(leaning.tree.weights).toEqual([["/0", 1], ["/1", 0]])
    expectAt(leaning.step.grab, { x: 50, y: 50 })
    expectAt(dotIn(leaning.step.preview()), { x: 50, y: 50 })
    // Three thirds, in the middle of three states.
    const corners = [at(0, 0), at(300, 0), at(0, 300)]
    const middle = traced(Drag.between(corners, { sharpness: 700 }), { x: 100, y: 100 })
    weighedIn(corners, middle.tree).forEach(({ weight }) => expect(weight).toBeCloseTo(1 / 3, 9))
    expectAt(middle.step.grab, { x: 100, y: 100 })
  })

  it("gives the heaviest state all the weight at a sharpness of Infinity, and equals equal shares", () => {
    const ends = [at(50, 50), at(250, 50)]
    const sharpest = Drag.between(ends, { sharpness: Infinity })
    // A quarter of the way along, the left state weighs three quarters.
    const leaning = traced(sharpest, { x: 100, y: 50 })
    expect(leaning.tree.weights).toEqual([["/0", 1], ["/1", 0]])
    expect(leaning.step.grab).toEqual({ x: 50, y: 50 })
    expectAt(dotIn(leaning.step.preview()), { x: 50, y: 50 })
    // Halfway, they weigh the same.
    expect(traced(sharpest, { x: 150, y: 50 }).tree.weights).toEqual([["/0", 0.5], ["/1", 0.5]])
    // On a state, it weighs all, as with any sharpness.
    expect(stepAt(sharpest, { x: 250, y: 50 }).grab).toEqual({ x: 250, y: 50 })
  })

  it("drops the first given of the states equally near, as dragology's between does", () => {
    const [left, right] = [at(50, 50), at(250, 50)]
    // 100 from each.
    expect(stepAt(Drag.between([left, right]), { x: 150, y: 50 }).drop).toBe(left)
    expect(stepAt(Drag.between([right, left]), { x: 150, y: 50 }).drop).toBe(right)
    // The same two after a state that is further off, 200 away.
    const below = at(150, 250)
    expect(stepAt(Drag.between([below, left, right]), { x: 150, y: 50 }).drop).toBe(left)
    expect(stepAt(Drag.between([below, right, left]), { x: 150, y: 50 }).drop).toBe(right)
  })

  it("shows a state whole where it weighs all: with the pointer on it, past it, or the state alone", () => {
    const [left, right] = [at(50, 50), at(250, 50)]
    const spec = Drag.between([left, right])
    for (const pointer of [{ x: 250, y: 50 }, { x: 300, y: 90 }]) {
      const { step, tree } = traced(spec, pointer)
      expect(tree.weights).toEqual([["/1", 1]])
      expect(step.preview()).toEqual(draw(right))
      expect(step.grab).toEqual({ x: 250, y: 50 })
    }
    // 50 across and 40 down from the right state.
    expect(stepAt(spec, { x: 300, y: 90 }).gap).toBeCloseTo(Math.hypot(50, 40), 9)
    // 30 across and 40 down from the one state.
    const alone = stepAt(Drag.between([left]), { x: 80, y: 90 })
    expect([alone.drop, alone.gap, alone.grab]).toEqual([left, 50, { x: 50, y: 50 }])
    expect(alone.preview()).toEqual(draw(left))
  })

  it("is one branch wherever the pointer is among its states, so a move through it changes no branch", () => {
    const steps = dragged(Drag.between([at(50, 50), at(250, 50)]), [{ x: 60, y: 50 }, { x: 240, y: 50 }, { x: 400, y: 200 }])
    expect(new Set(steps.map((step) => step.path)).size).toBe(1)
  })
})

describe("a between and the states it can't use", () => {
  const [left, middle, right] = [at(50, 50), at(150, 150), at(250, 50)]

  it("leaves out a state the check fails or that draws no part to hold, and blends the others past it", () => {
    // With all three the pointer at (150, 100) is inside their triangle. With the outer two alone it is 50 under
    // the line between them, halfway along.
    const whole = traced(Drag.between([left, middle, right]), { x: 150, y: 100 })
    expect(whole.step.gap).toBe(0)
    const hidden: Dot = { x: 150, y: 150, isHidden: true }
    const without = [
      traced(Drag.between([left, middle, right]), { x: 150, y: 100 }, contextOf({ check: (state) => state !== middle })),
      traced(Drag.between([left, hidden, right]), { x: 150, y: 100 })
    ]
    for (const { step, tree } of without) {
      expect(tree.weights).toEqual([["/0", 0.5], ["/2", 0.5]])
      expectAt(step.grab, { x: 150, y: 50 })
      expect(step.gap).toBe(50)
      // The middle state is nearest, 50 away, and is not dropped: the outer two are 112 away, and left is given first.
      expect(step.drop).toBe(left)
    }
  })

  it("names and drops its states as they were given, where one it can't use is given first", () => {
    const bad = at(0, 0)
    const context = contextOf({ check: (state) => state !== bad })
    const spec = Drag.between([bad, left, right])
    expect(traced(spec, { x: 100, y: 80 }, context).tree.weights).toEqual([["/1", 0.75], ["/2", 0.25]])
    // The pointer is 14 from the state that fails and 57 from the left one, which is the nearest it can use.
    expect(stepAt(spec, { x: 10, y: 10 }, context).drop).toBe(left)
  })
})

describe("a between with nothing to blend", () => {
  const far = at(300, 200)
  /** The gap the between itself found, which a step that falls back to the start doesn't show. */
  const gapOf = (spec: Drag.Spec<Dot>, pointer: Mark.Point, context = contextOf()): number => traced(spec, pointer, context).tree.gap

  it("draws the start where it has no states, and is out of reach", () => {
    const none = Drag.between<Dot>([])
    const step = stepAt(none, { x: 100, y: 50 })
    expect([step.drop, step.path]).toEqual([START, "/start"])
    expect(dotIn(step.preview())).toEqual({ x: 40, y: 90 })
    expect(gapOf(none, { x: 100, y: 50 })).toBe(Infinity)
    // Out of reach is past any gap, so a whenFar around it takes its far side.
    expect(stepAt(none.pipe(Drag.whenFar(far, { gap: 1000 })), { x: 100, y: 50 }).drop).toBe(far)
  })

  it("draws the start where every state fails the check or draws no part to hold, and is out of reach", () => {
    const context = contextOf({ check: (state) => state === START || state === far })
    const hidden: ReadonlyArray<Dot> = [{ x: 100, y: 50, isHidden: true }, { x: 200, y: 50, isHidden: true }]
    const cases: ReadonlyArray<readonly [ReadonlyArray<Dot>, Drag.Context<Dot>]> = [[[at(100, 50)], context], [[at(100, 50), at(200, 50)], context], [hidden, contextOf()]]
    for (const [states, inContext] of cases) {
      const spec = Drag.between(states)
      expect(stepAt(spec, { x: 110, y: 50 }, inContext).drop).toBe(START)
      expect(gapOf(spec, { x: 110, y: 50 }, inContext)).toBe(Infinity)
      expect(stepAt(spec.pipe(Drag.whenFar(far, { gap: 1000 })), { x: 110, y: 50 }, inContext).drop).toBe(far)
    }
  })
})

describe("a between of states that move", () => {
  it("blends by where each state puts the grab at this step, not at the last", () => {
    // The first state slides up and down the line 100 across, to the place on it nearest the pointer.
    const slides = Drag.varyWith<Dot>([100], ([y = 0]) => at(100, y))
    const steps = dragged(Drag.between<Dot>([slides, at(200, 100)]), [{ x: 150, y: 100 }, { x: 150, y: 200 }])
    // With the pointer 100 down the two states are level, and it is halfway between them.
    expectAt(steps[0]?.grab, { x: 150, y: 100 }, 3)
    expect(steps[0]?.gap).toBeCloseTo(0, 3)
    // With the pointer 200 down the first is at (100, 200). The pointer's foot on the line from there to (200, 100)
    // is a quarter of the way along, at (125, 175), which is 25 across and 25 up from the pointer.
    expectAt(steps[1]?.grab, { x: 125, y: 175 }, 3)
    expectAt(steps[1] === undefined ? undefined : dotIn(steps[1].preview()), { x: 125, y: 175 }, 3)
    expect(steps[1]?.gap).toBeCloseTo(25 * Math.SQRT2, 3)
  })

  it("blends by where this press holds the dot, though the same spec was pressed before by another point of it", () => {
    const spec = Drag.between([at(0, 0), at(120, 0), at(0, 120)])
    // Held by its middle, the dot's states put the grab at their own places, and (30, 42) is inside the three.
    expectAt(stepAt(spec, { x: 30, y: 42 }).grab, { x: 30, y: 42 })
    // Held by the middle of its lower edge, each state puts the grab 12 further down, and (30, 42) is inside those
    // three too. The grab is under the pointer, and the dot's middle is 12 over it.
    const byEdge = stepAt(spec, { x: 30, y: 42 }, contextOf({ anchor: { x: 0.5, y: 1 } }))
    expectAt(byEdge.grab, { x: 30, y: 42 })
    expectAt(dotIn(byEdge.preview()), { x: 30, y: 30 })
    expect(byEdge.gap).toBe(0)
  })
})
