/**
 * Lines by themselves: the one drawn between two parts for an engine that gives none, a chain of straight runs with its
 * corners rounded, and what `Layout.quality` counts of a placement's lines.
 */
import * as Layout from "@effect-diagram/layout/Layout"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import { edge, node, SPACING } from "./fixtures.ts"
import { bends, handles, pairs, placedBy, type Places, placing } from "./placing.ts"

type Point = readonly [number, number]

/** A graph of a and b, 60 by 30, with lines both ways and one from a to itself. */
const graphOf = (rules: ReadonlyArray<Layout.Asked>, direction: Layout.Direction): Layout.Graph => ({
  direction,
  nodes: [node("a"), node("b")],
  edges: [edge("a", "b"), edge("b", "a"), edge("a", "a"), edge("a", "gone")],
  groups: [],
  rules
})

/** It placed in the table's own frame, by an engine that gives these lines, or none. */
const drawn = (
  at: Places,
  options: {
    readonly rules?: ReadonlyArray<Layout.Asked>
    readonly direction?: Layout.Direction
    readonly routes?: ReadonlyArray<Float64Array>
  } = {}
) => {
  const { direction = "TB", routes = [], rules = [] } = options
  const graph = graphOf(rules, direction)
  const engine = placing(at, {
    honors: ["Pin", "Port"],
    run: (g) => Effect.succeed(placedBy(at, { routes })(g))
  })
  return Effect.map(engine.run(graph, SPACING), (placed) => ({
    ends: (line: string) => bends(graph, placed, line),
    handles: (line: string) => handles(graph, placed, line),
    problems: placed.problems
  }))
}

describe("a line its engine did not draw", () => {
  // a, 60 by 30, has its middle at 100, 100: it is from 70 to 130 and from 85 to 115.
  const ways: ReadonlyArray<readonly [name: string, b: Point, from: Point, to: Point]> = [
    ["to the right", [300, 100], [130, 100], [270, 100]],
    ["to the left", [-100, 100], [70, 100], [-70, 100]],
    ["down", [100, 300], [100, 115], [100, 285]],
    ["up", [100, -100], [100, 85], [100, -85]],
    // From one middle to the other a line leaves a box twice as wide as high through its corner when it goes as steeply.
    ["to the right, once it passes the corner of the box", [202, 150], [130, 100], [172, 150]],
    ["down, at the corner of the box", [200, 150], [100, 115], [200, 135]],
    ["up, where both are in one place", [100, 100], [100, 85], [100, 85]]
  ]
  for (const [name, b, from, to] of ways) {
    it.effect(`goes ${name}, between the sides that face each other`, () =>
      Effect.gen(function*() {
        const { ends } = yield* drawn({ a: [100, 100], b })
        expect(ends("ab")).toEqual([from, to])
        // The way back runs between the same two places, but for two parts in one, which face up both.
        expect(ends("ba")).toEqual([to, from])
      }))
  }

  it.effect("leaves and enters square to the sides, a third of its length each, and 12 px at least", () =>
    Effect.gen(function*() {
      const long = yield* drawn({ a: [100, 100], b: [310, 100] })
      expect(long.handles("ab")).toEqual([[130, 100], [180, 100], [230, 100], [280, 100]])
      // 6 px from side to side.
      const short = yield* drawn({ a: [100, 100], b: [166, 100] })
      expect(short.handles("ab")).toEqual([[130, 100], [142, 100], [124, 100], [136, 100]])
    }))

  it.effect("is a loop from a part to itself, out of its right side and as far as half its height, 14 px at least", () =>
    Effect.gen(function*() {
      const { handles: at } = yield* drawn({ a: [100, 100], b: [300, 100] })
      // 7.5 px, a quarter of 30, over the middle and under it; 15 px out, and 7.5 more up and down.
      expect(at("aa")).toEqual([[130, 92.5], [145, 85], [145, 115], [130, 107.5]])
      const low: Layout.Rule = { _tag: "Size", targets: ["a"], height: 20 }
      const { handles: flat } = yield* drawn({ a: [100, 100], b: [300, 100] }, { rules: [low] })
      expect(flat("aa")).toEqual([[130, 95], [144, 88], [144, 112], [130, 105]])
    }))

  it.effect("is none to a part that is not there", () =>
    Effect.gen(function*() {
      const { ends } = yield* drawn({ a: [100, 100], b: [300, 100] })
      expect(ends("agone")).toEqual([])
    }))

  it.effect("leaves the lines its engine drew as they are", () =>
    Effect.gen(function*() {
      const own = Float64Array.of(1, 2, 3, 4, 5, 6, 7, 8)
      const { handles: at } = yield* drawn({ a: [100, 100], b: [310, 100] }, { routes: [new Float64Array(0), own] })
      expect(at("ba")).toEqual([[1, 2], [3, 4], [5, 6], [7, 8]])
      expect(at("ab")).toEqual([[130, 100], [180, 100], [230, 100], [280, 100]])
    }))
})

describe("the side a Port rule asks of a line its engine did not draw", () => {
  const port = (
    end: "from" | "to" | "both",
    side: Layout.Side,
    more: { readonly free?: boolean } = {}
  ): Layout.Asked => ({
    _tag: "Port",
    lines: ["ab"],
    end,
    side,
    ...more
  })
  // Where a line meets a side: a has its middle at 100, 100.
  const TOP: Point = [100, 85]
  const RIGHT: Point = [130, 100]
  const BOTTOM: Point = [100, 115]
  const LEFT: Point = [70, 100]
  const turns: ReadonlyArray<
    readonly [Layout.Direction, Readonly<Record<"before" | "after" | "start" | "end", Point>>]
  > = [
    ["TB", { before: TOP, after: BOTTOM, start: LEFT, end: RIGHT }],
    ["BT", { before: BOTTOM, after: TOP, start: LEFT, end: RIGHT }],
    ["LR", { before: LEFT, after: RIGHT, start: TOP, end: BOTTOM }],
    ["RL", { before: RIGHT, after: LEFT, start: TOP, end: BOTTOM }]
  ]
  for (const [direction, sides] of turns) {
    it.effect(`turns with the flow for a side named by it, in ${direction}`, () =>
      Effect.gen(function*() {
        for (const side of ["before", "after", "start", "end"] as const) {
          const { ends } = yield* drawn({ a: [100, 100], b: [300, 100] }, { rules: [port("from", side)], direction })
          expect(ends("ab"), side).toEqual([sides[side], [270, 100]])
        }
      }))
  }

  it.effect("stays where it is, whatever the flow, for a side of the page", () =>
    Effect.gen(function*() {
      const fixed = { top: TOP, right: RIGHT, bottom: BOTTOM, left: LEFT } as const
      for (const direction of ["TB", "RL"] as const) {
        for (const side of ["top", "right", "bottom", "left"] as const) {
          const { ends } = yield* drawn({ a: [100, 100], b: [300, 100] }, { rules: [port("from", side)], direction })
          expect(ends("ab"), side).toEqual([fixed[side], [270, 100]])
        }
      }
    }))

  it.effect("is that of the end it names, or of both", () =>
    Effect.gen(function*() {
      const at: Places = { a: [100, 100], b: [300, 100] }
      const { ends: to } = yield* drawn(at, { rules: [port("to", "top")] })
      expect(to("ab")).toEqual([[130, 100], [300, 85]])
      const { ends: both } = yield* drawn(at, { rules: [port("both", "top")] })
      expect(both("ab")).toEqual([[100, 85], [300, 85]])
      expect(both("ba"), "another line").toEqual([[270, 100], [130, 100]])
    }))

  it.effect("is the later rule's, and none for a port free to be on any side", () =>
    Effect.gen(function*() {
      const at: Places = { a: [100, 100], b: [300, 100] }
      const { ends } = yield* drawn(at, { rules: [port("both", "top"), port("from", "left")] })
      expect(ends("ab")).toEqual([[70, 100], [300, 85]])
      const { ends: free } = yield* drawn(at, { rules: [port("from", "left", { free: true })] })
      expect(free("ab")).toEqual([[130, 100], [270, 100]])
    }))
})

describe("Layout.rounded", () => {
  const round = (points: ReadonlyArray<Point>, radius: number) => pairs(Layout.rounded(points, radius))
  /** Where a corner's curve runs, by its ends and its two handles. */
  const through = (at: ReadonlyArray<ReadonlyArray<number>>) => Array.filter(at, (_, i) => i % 3 === 0)

  it("is a straight curve between two points, in thirds", () => {
    expect(round([[0, 0], [30, 60]], 10)).toEqual([[0, 0], [10, 20], [20, 40], [30, 60]])
  })

  it("rounds a corner as a quarter circle, from its radius before the corner to its radius past it", () => {
    const at = round([[0, 0], [100, 0], [100, 100]], 10)
    expect(through(at)).toEqual([[0, 0], [90, 0], [100, 10], [100, 100]])
    // A quarter circle's handles reach 4 (√2 − 1) / 3 of its radius toward the corner: 5.522847 of 10.
    const reach = (40 * (Math.SQRT2 - 1)) / 3
    expect(at[4]?.[0]).toBeCloseTo(90 + reach, 2)
    expect(at[4]?.[1]).toBe(0)
    expect(at[5]?.[0]).toBe(100)
    expect(at[5]?.[1]).toBeCloseTo(10 - reach, 2)
  })

  const corners: ReadonlyArray<readonly [string, ReadonlyArray<Point>, number, ReadonlyArray<Point>]> = [
    ["half its first run, where that is shorter", [[0, 0], [8, 0], [8, 100]], 10, [[0, 0], [4, 0], [8, 4], [8, 100]]],
    ["half its second run, where that is shorter", [[0, 0], [100, 0], [100, -6]], 10, [
      [0, 0],
      [97, 0],
      [100, -3],
      [100, -6]
    ]],
    ["half of what is left of a run by the corner before", [[0, 0], [50, 0], [50, 20], [0, 20]], 10, [
      ...[[0, 0], [40, 0], [50, 10]] as const,
      ...[[50, 15], [45, 20], [0, 20]] as const
    ]],
    ["nothing for no radius", [[0, 0], [50, 0], [50, 50]], 0, [[0, 0], [50, 0], [50, 0], [50, 50]]]
  ]
  for (const [name, points, radius, expected] of corners) {
    it(`cuts a corner by no more than ${name}`, () => {
      expect(through(round(points, radius))).toEqual(expected)
    })
  }

  it("passes over a point named twice, and is a start alone for one point", () => {
    const once = round([[0, 0], [50, 0], [50, 50]], 10)
    expect(round([[0, 0], [50, 0], [50, 0], [50, 50]], 10)).toEqual(once)
    expect(round([[7, 9]], 10)).toEqual([[7, 9]])
  })
})

describe("Layout.quality", () => {
  /** A placement of lines alone, each straight between two points or through more, 200 by 100. */
  const score = (
    lines: ReadonlyArray<ReadonlyArray<Point>>,
    joins: ReadonlyArray<readonly [string, string]> = Array.map(lines, (_, i) => [`a${i}`, `b${i}`]),
    size = { width: 200, height: 100 }
  ) =>
    Layout.quality(
      { direction: "TB", nodes: [], edges: Array.map(joins, ([a, b]) => edge(a, b)), groups: [], rules: [] },
      {
        ...placedBy({}, { routes: Array.map(lines, (points) => Layout.rounded(points, 0)) })(graphOf([], "TB")),
        ...size
      }
    )
  const down: ReadonlyArray<Point> = [[0, 0], [100, 100]]
  const up: ReadonlyArray<Point> = [[0, 100], [100, 0]]

  const crossings: ReadonlyArray<readonly [string, ReadonlyArray<ReadonlyArray<Point>>, number]> = [
    ["two lines that cross", [down, up], 1],
    ["three lines that all cross", [down, up, [[50, 0], [50, 100]]], 3],
    ["two lines side by side", [down, [[10, 0], [110, 100]]], 0],
    ["two lines that would cross if they went on", [down, [[60, 0], [100, 40]]], 0],
    // Each 2 px short of the other, which it would meet in its middle.
    ["a line that ends just before another", [[[100, 0], [100, 48]], [[0, 50], [200, 50]]], 0],
    ["a line that starts just past another", [[[100, 52], [100, 100]], [[0, 50], [200, 50]]], 0],
    ["a line and one that ends just before it", [[[100, 0], [100, 100]], [[2, 50], [98, 50]]], 0],
    ["a line and one that starts just past it", [[[100, 0], [100, 100]], [[102, 50], [198, 50]]], 0],
    ["two lines that cross twice, once", [[[0, 50], [200, 50]], [[50, 0], [50, 80], [120, 80], [120, 0]]], 1],
    ["one line", [down], 0],
    ["none", [], 0]
  ]
  for (const [name, lines, count] of crossings) {
    it(`counts ${count} crossing${count === 1 ? "" : "s"} of ${name}`, () => {
      expect(score(lines).crossings).toBe(count)
    })
  }

  it("counts no crossing of two lines that share an end", () => {
    for (const other of [["a", "c"], ["c", "b"], ["b", "c"], ["c", "a"]] as const) {
      expect(score([down, up], [["a", "b"], other]).crossings, Array.join(other, "-")).toBe(0)
    }
    expect(score([down, up], [["a", "b"], ["c", "d"]]).crossings).toBe(1)
  })

  it("adds up the lengths of the lines, and their bends", () => {
    // 50 px, by 30 and 40; and 30, 40 and 20, with a corner in one curve after each of the first two runs.
    const { bends: turns, length } = score([[[0, 0], [30, 40]], [[0, 0], [30, 0], [30, 40], [50, 40]]])
    expect(length).toBeCloseTo(50 + 90, 6)
    // Five curves in the second line, so four joints; none in the first.
    expect(turns).toBe(4)
  })

  it("gives the area, and how many times longer than the other the longer side is", () => {
    expect(score([])).toEqual({ crossings: 0, length: 0, bends: 0, area: 20_000, aspect: 2 })
    expect(score([], [], { width: 50, height: 200 })).toMatchObject({ area: 10_000, aspect: 4 })
    expect(score([], [], { width: 0, height: 200 })).toMatchObject({ area: 0, aspect: 1 })
    expect(score([], [], { width: 200, height: 0 })).toMatchObject({ area: 0, aspect: 1 })
  })
})
