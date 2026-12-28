/** `kit/Draw`'s placing by hand: whether boxes meet, the cheapest of some spots, lanes, and rows that wrap. */
import * as Draw from "@effect-diagram/core/kit/Draw"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"

/** A box from 10 to 30 each way. */
const box: Draw.Box = [10, 10, 20, 20]

describe("Draw.meets", () => {
  const cases: ReadonlyArray<readonly [string, Draw.Box, gap: number, boolean]> = [
    ["a box at its left that reaches into it", [-9, 10, 20, 20], 0, true],
    ["a box at its left that only touches it", [-10, 10, 20, 20], 0, false],
    ["a box at its right that reaches into it", [29, 10, 20, 20], 0, true],
    ["a box at its right that only touches it", [30, 10, 20, 20], 0, false],
    ["a box over it that reaches into it", [10, -9, 20, 20], 0, true],
    ["a box over it that only touches it", [10, -10, 20, 20], 0, false],
    ["a box under it that reaches into it", [10, 29, 20, 20], 0, true],
    ["a box under it that only touches it", [10, 30, 20, 20], 0, false],
    ["a box inside it", [15, 15, 2, 2], 0, true],
    ["a box 5 to its right, closer than a gap of 6", [35, 10, 20, 20], 6, true],
    ["a box 5 to its right, a gap of 5 away", [35, 10, 20, 20], 5, false],
    ["a box 5 to its left, closer than a gap of 6", [-15, 10, 20, 20], 6, true],
    ["a box 5 to its left, a gap of 5 away", [-15, 10, 20, 20], 5, false],
    ["a box right under it, as a gap is only across", [10, 30, 20, 20], 6, false]
  ]
  for (const [name, other, gap, expected] of cases) {
    it(`${expected ? "is so" : "is not so"} for ${name}`, () => {
      expect([Draw.meets(box, other, gap), Draw.meets(other, box, gap)]).toEqual([expected, expected])
    })
  }
})

describe("Draw.overlapArea", () => {
  const cases: ReadonlyArray<readonly [string, Draw.Box, number]> = [
    ["4 across by 13 down where they share a corner", [26, 17, 20, 20], 4 * 13],
    ["the whole of a box inside", [12, 13, 5, 6], 5 * 6],
    ["none beside each other", [40, 12, 20, 20], 0],
    ["none one over the other", [12, 40, 20, 20], 0],
    ["none where they are apart both ways", [40, 50, 20, 20], 0]
  ]
  for (const [name, other, expected] of cases) {
    it(`is ${name}`, () => {
      expect([Draw.overlapArea(box, other), Draw.overlapArea(other, box)]).toEqual([expected, expected])
    })
  }
})

describe("Draw.crosses", () => {
  const cases: ReadonlyArray<readonly [string, Draw.Seg, boolean]> = [
    ["one across it", [0, 20, 40, 20], true],
    ["one down it", [20, 0, 20, 40], true],
    ["one inside it", [15, 16, 25, 26], true],
    ["one that ends inside it", [0, 0, 15, 15], true],
    ["one that ends on its side", [0, 20, 10, 20], true],
    ["one along its top", [0, 10, 40, 10], true],
    ["one that ends before it", [0, 20, 9, 20], false],
    ["one that starts past it", [31, 20, 40, 20], false],
    ["one that ends over it", [20, 0, 20, 9], false],
    ["one that starts under it", [20, 31, 20, 40], false],
    ["one level with nothing of it, over it", [0, 9, 40, 9], false],
    ["one level with nothing of it, under it", [0, 31, 40, 31], false],
    ["one down its left", [9, 0, 9, 40], false],
    ["one down its right", [31, 0, 31, 40], false],
    // On a slanted line x + y (or x - y) stays the same: 20 at the top left corner, 60 at the bottom right one.
    ["one that cuts its top left corner", [0, 25, 25, 0], true],
    ["one that passes its top left corner by", [0, 15, 15, 0], false],
    ["one that cuts its bottom right corner", [20, 35, 35, 20], true],
    ["one that passes its bottom right corner by", [25, 40, 40, 25], false],
    ["one that passes its bottom left corner by", [0, 25, 15, 40], false],
    ["one that passes its top right corner by", [25, 0, 40, 15], false],
    ["a point inside it", [20, 20, 20, 20], true],
    ["a point outside it", [5, 20, 5, 20], false]
  ]
  for (const [name, [x0, y0, x1, y1], expected] of cases) {
    it(`${expected ? "is so" : "is not so"} for ${name}, from either end`, () => {
      expect([Draw.crosses([x0, y0, x1, y1], box), Draw.crosses([x1, y1, x0, y0], box)]).toEqual([expected, expected])
    })
  }
})

describe("Draw.cheapest", () => {
  it("is the one that costs least, with its cost", () => {
    expect(Draw.cheapest([3, 1, 2], (n) => 10 * n, 0)).toEqual([1, 10])
  })

  it("is the first of those that cost the same", () => {
    expect(Draw.cheapest(["a", "b"], () => 5, "none")).toEqual(["a", 5])
  })

  it("looks no further than the first that costs nothing", () => {
    const seen: Array<number> = []
    const cost = (n: number) => {
      seen.push(n)
      return n
    }
    expect([Draw.cheapest([2, 0, -1], cost, 9), seen]).toEqual([[0, 0], [2, 0]])
  })

  it("is what stands in, where there is none", () => {
    expect(Draw.cheapest(Array.empty<string>(), () => 0, "none")).toEqual(["none", Infinity])
  })

  it("is the first where none has a cost that is a number", () => {
    expect(Draw.cheapest(["a", "b"], () => NaN, "none")).toEqual(["a", Infinity])
  })
})

describe("the lanes of kit/Draw", () => {
  const cases: ReadonlyArray<readonly [string, start: number, gap: number, lane: number, ends: Array<number>]> = [
    ["the first lane that is over by then", 10, 0, 0, [99, 5]],
    ["the next where the first still runs", 9, 0, 1, [10, 99]],
    ["a new lane where all still run", 4, 0, 2, [10, 5, 99]],
    ["the next where the first is over by less than the gap", 11, 2, 1, [10, 99]],
    ["the first where it is over by the gap", 12, 2, 0, [99, 5]]
  ]
  for (const [name, start, gap, lane, after] of cases) {
    it(`placeLane takes ${name}, and says when it is over next`, () => {
      const ends = [10, 5]
      expect([Draw.placeLane(ends, start, 99, gap), ends]).toEqual([lane, after])
    })
  }

  it("packLanes1D packs runs as they start, and gives each its lane in the order they came", () => {
    // In turn: 0 to 5 takes lane 0, 4 to 12 lane 1, 5 to 9 lane 0 again, and so does 10 to 20.
    expect(Draw.packLanes1D([[10, 20], [0, 5], [4, 12], [5, 9]])).toEqual({ of: [0, 0, 1, 0], count: 2 })
  })

  it("packLanes1D keeps a gap between two in one lane", () => {
    // With 2 between: 5 to 9 fits after neither of the first two.
    expect(Draw.packLanes1D([[10, 20], [0, 5], [4, 12], [5, 9]], 2)).toEqual({ of: [0, 0, 1, 2], count: 3 })
  })

  it("packLanes1D needs no lane for no runs", () => {
    expect(Draw.packLanes1D([])).toEqual({ of: [], count: 0 })
  })
})

describe("Draw.flowWrap", () => {
  it("sets boxes side by side with a gap, and goes on under the tallest where the next does not fit", () => {
    const flow = Draw.flowWrap(10, 20, 100, 5, 3)
    const placed = Array.map([[40, 12], [40, 10], [10, 8], [1, 6], [2, 4]] as const, ([w, h]) => flow.place(w, h))
    // The third ends at 110, just where the room does. The next row starts 12 and the gap of 3 down.
    expect(placed).toEqual([[10, 20], [55, 20], [100, 20], [10, 35], [16, 35]])
    expect(flow.bottom()).toBe(35 + 6)
  })

  it("leaves a box wider than the room at the start of its row", () => {
    const flow = Draw.flowWrap(10, 20, 100, 5, 3)
    expect([flow.place(150, 10), flow.place(10, 5), flow.place(150, 7)]).toEqual([[10, 20], [10, 33], [10, 41]])
    expect(flow.bottom()).toBe(41 + 7)
  })

  it("ends where it starts with nothing in it", () => {
    expect(Draw.flowWrap(10, 20, 100, 5, 3).bottom()).toBe(20)
  })
})
