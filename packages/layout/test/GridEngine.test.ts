/**
 * The grid engine: which cell each part takes (by shelves, by the sides its lines leave by, by `Align`, by a pin), how
 * wide columns and rows are, the boxes of groups, and lines led round the parts in their way.
 *
 * Parts are 60 by 20 unless a test says so, 20 px between columns and 40 between rows: a column's middle is 80 px from
 * the next, a row's 60.
 */
import * as Layout from "@effect-diagram/layout/Layout"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Record from "effect/Record"
import { box } from "./fixtures.ts"
import {
  corners,
  crossed,
  drawn,
  graph,
  middles,
  type More,
  type Pair,
  places,
  placesFrom,
  points,
  run,
  stops
} from "./smallGraphs.ts"

type By<A> = Record.ReadonlyRecord<string, A>

const { grid } = Layout
const page = (parts: string, lines = "", more: More = {}) => graph("TB", parts, lines, more)
const port = (line: string, end: "from" | "to", side: Layout.Side): Layout.Rule => ({
  _tag: "Port",
  lines: [line],
  end,
  side
})
/** A line that leaves its first part by one side and enters its second by another. */
const wire = (line: string, from: Layout.Side, to: Layout.Side) => [port(line, "from", from), port(line, "to", to)]
const align = (targets: ReadonlyArray<string>, axis: Layout.Axis): Layout.Rule => ({ _tag: "Align", targets, axis })
/** Each part's column and row, counted from one part's. */
const cellsFrom = (graph: Layout.Graph, id: string) =>
  Effect.map(placesFrom(grid, graph, id), Record.map(([x, y]): Pair => [x / 80, y / 60]))

describe("the cell a part takes", () => {
  const cases: ReadonlyArray<readonly [string, Layout.Graph, By<Pair>]> = [
    ["alone, the first", page("a"), { a: [0, 0] }],
    // As many to a row as the root of how many there are, rounded up.
    ["in rows of two, for three", page("a b c"), { a: [0, 0], b: [1, 0], c: [0, 1] }],
    ["in rows of three, for five", page("a b c d e"), { a: [0, 0], b: [1, 0], c: [2, 0], d: [0, 1], e: [1, 1] }],
    ["in columns, when the flow is to the right", graph("LR", "a b c d e"), {
      a: [0, 0],
      b: [0, 1],
      c: [0, 2],
      d: [1, 0],
      e: [1, 1]
    }],
    ["in the order a rule asks for", page("a b c", "", { rules: [{ _tag: "Order", targets: ["c", "a"] }] }), {
      a: [0, 1],
      b: [1, 0],
      c: [0, 0]
    }],
    [
      "beside the parts of a set, and under the highest of its row",
      page("a b c d", "a>b", {
        rules: wire("a>b", "bottom", "top")
      }),
      { a: [0, 0], b: [0, 1], c: [1, 0], d: [0, 2] }
    ],
    [
      "on the next row where a set as long as the row leaves no room",
      page("a b c", "a>b", {
        rules: wire("a>b", "right", "left")
      }),
      { a: [0, 0], b: [1, 0], c: [0, 1] }
    ],
    ["in one row, in the order an Align gives", page("a b c d", "", { rules: [align(["c", "a", "d", "b"], "y")] }), {
      c: [0, 0],
      a: [1, 0],
      d: [2, 0],
      b: [3, 0]
    }],
    ["in one column, in the order an Align gives", page("a b c", "", { rules: [align(["b", "c", "a"], "x")] }), {
      b: [0, 0],
      c: [0, 1],
      a: [0, 2]
    }],
    [
      "by its lines only when both their sides are asked for",
      page("a b", "a>b", { rules: [port("a>b", "from", "bottom")] }),
      {
        a: [0, 0],
        b: [1, 0]
      }
    ],
    // A set that grew left or up from its first part starts where any other would.
    [
      "on the row below, all of a set that grew to the left",
      page("c a b", "a>b", { rules: wire("a>b", "left", "right") }),
      {
        c: [0, 0],
        b: [0, 1],
        a: [1, 1]
      }
    ],
    [
      "from the first row, all of a set that grew upwards",
      page("c a b", "a>b", { rules: wire("a>b", "top", "bottom") }),
      {
        c: [0, 0],
        b: [1, 0],
        a: [1, 1]
      }
    ],
    [
      "level with the upper of two parts that lead to it",
      page("a b c d", "a>b a>c c>d b>d", {
        rules: Array.flatMap(["a>b", "a>c", "c>d", "b>d"], (line) => wire(line, "right", "left"))
      }),
      { a: [0, 0], b: [1, 0], c: [1, 1], d: [2, 0] }
    ]
  ]
  for (const [name, graph, want] of cases) {
    it.effect(`is, ${name}`, () =>
      Effect.map(places(grid, graph), (at) => {
        expect(Record.map(at, ([x, y]) => [(x - 30) / 80, (y - 10) / 60])).toEqual(want)
      }))
  }

  // Facing sides: beside it, that way. Sides at right angles: one out and one along, so the line turns once. The same
  // side: next to it along that side.
  const sides: ReadonlyArray<readonly [Layout.Side, Layout.Side, Pair]> = [
    ["right", "left", [1, 0]],
    ["left", "right", [-1, 0]],
    ["bottom", "top", [0, 1]],
    ["top", "bottom", [0, -1]],
    ["right", "top", [1, 1]],
    ["right", "bottom", [1, -1]],
    ["left", "top", [-1, 1]],
    ["left", "bottom", [-1, -1]],
    ["bottom", "left", [1, 1]],
    ["bottom", "right", [-1, 1]],
    ["top", "left", [1, -1]],
    ["top", "right", [-1, -1]],
    ["right", "right", [0, 1]],
    ["left", "left", [0, 1]],
    ["bottom", "bottom", [1, 0]],
    ["top", "top", [1, 0]]
  ]
  for (const [from, to, want] of sides) {
    it.effect(`is ${want[0]} across and ${want[1]} down, for a line out of the ${from} and into the ${to}`, () =>
      Effect.gen(function*() {
        const two = page("a b", "a>b", { rules: wire("a>b", from, to) })
        expect((yield* cellsFrom(two, "a"))["b"]).toEqual(want)
      }))
  }

  const flow: ReadonlyArray<readonly [Layout.Direction, Pair]> = [["TB", [0, 1]], ["BT", [0, -1]], ["LR", [1, 0]], [
    "RL",
    [-1, 0]
  ]]
  for (const [direction, want] of flow) {
    it.effect(`is down the flow, ${direction}, for a line out of the side after and into the side before`, () =>
      Effect.gen(function*() {
        const two = graph(direction, "a b", "a>b", { rules: wire("a>b", "after", "before") })
        expect((yield* cellsFrom(two, "a"))["b"]).toEqual(want)
      }))
  }

  it.effect("is the nearest free one along the side for each part more, below before above", () =>
    Effect.gen(function*() {
      const many = page("a b c d e", "a>b a>c a>d a>e", {
        rules: Array.flatMap(["a>b", "a>c", "a>d", "a>e"], (line) => wire(line, "right", "left"))
      })
      expect(yield* cellsFrom(many, "a")).toEqual({ a: [0, 0], b: [1, 0], c: [1, 1], d: [1, -1], e: [1, 2] })
    }))

  it.effect("is level with the middle one of three parts that lead to it", () =>
    Effect.gen(function*() {
      const lines = ["a>b", "a>c", "a>d", "c>e", "b>e", "d>e"]
      const joined = page("a b c d e", Array.join(lines, " "), {
        rules: Array.flatMap(lines, (line) => wire(line, "right", "left"))
      })
      const at = yield* cellsFrom(joined, "a")
      expect([at["b"], at["c"], at["d"], at["e"]]).toEqual([[1, 0], [1, 1], [1, -1], [2, 0]])
    }))

  it.effect("is one further out where the side's own is taken", () =>
    Effect.gen(function*() {
      // Both leave by the bottom and enter by the bottom: next to a, then next to that.
      const taken = page("a b c", "a>b a>c", {
        rules: [...wire("a>b", "bottom", "bottom"), ...wire("a>c", "bottom", "bottom")]
      })
      expect(yield* cellsFrom(taken, "a")).toEqual({ a: [0, 0], b: [1, 0], c: [2, 0] })
    }))

  // Which of two rules or lines comes first, where both would have the same cell, and which lines count.
  const first: ReadonlyArray<readonly [string, Layout.Graph, By<Pair>]> = [
    [
      "its own by sides that face each other, before a line that leaves and enters by one side has it",
      page("a b c", "a>b a>c", { rules: [...wire("a>b", "bottom", "bottom"), ...wire("a>c", "right", "left")] }),
      { a: [0, 0], b: [2, 0], c: [1, 0] }
    ],
    [
      "its own by an Align, before a line has it",
      page("a b c d", "a>b b>d", {
        rules: [...wire("a>b", "right", "left"), ...wire("b>d", "bottom", "top"), align(["b", "c"], "x")]
      }),
      { a: [0, 0], b: [1, 0], c: [1, 1], d: [2, 1] }
    ],
    [
      "level with what leads to it that has a cell, not with what has none yet",
      page("x a e z", "x>a a>e z>e", {
        rules: [...wire("x>a", "bottom", "top"), ...wire("a>e", "right", "left"), ...wire("z>e", "right", "left")]
      }),
      { x: [0, 0], a: [0, 1], e: [1, 1], z: [0, 2] }
    ],
    [
      "level with what leads to it by the same sides, not by others",
      page("a b w e", "a>b a>w b>e w>e", {
        rules: [
          ...wire("a>b", "right", "left"),
          ...wire("a>w", "top", "bottom"),
          ...wire("b>e", "right", "left"),
          ...wire("w>e", "bottom", "top")
        ]
      }),
      { a: [0, 0], b: [1, 0], w: [0, -1], e: [2, 0] }
    ]
  ]
  for (const [name, graph, want] of first) {
    it.effect(`is ${name}`, () =>
      Effect.map(cellsFrom(graph, graph.nodes[0]?.id ?? ""), (got) => {
        expect(got).toEqual(want)
      }))
  }
})

describe("the cell a part takes beside a group", () => {
  /** Groups without padding, so that columns and rows are as far apart as without them. */
  const grouped = (parts: string, lines: string, inside: By<string>, rules: ReadonlyArray<Layout.Rule>) =>
    page(parts, lines, {
      inside,
      groups: Array.map(Array.dedupe(Record.values(inside)), (id) => ({
        id,
        padding: 0,
        parent: id === "in" ? "g" : undefined
      })),
      rules
    })
  const beneath = align(["b", "c"], "x")
  const beside = align(["c", "d"], "y")

  // Every part's cell, counted from the first part's.
  const cases: ReadonlyArray<readonly [string, Layout.Graph, By<Pair>]> = [
    [
      "level with the part in it that a line leads to",
      grouped("a b c", "a>c", { b: "g", c: "g" }, [beneath, ...wire("a>c", "right", "left")]),
      { a: [0, 0], b: [1, -1], c: [1, 0] }
    ],
    [
      "level with the part in it that an Align names",
      grouped("a b c", "", { b: "g", c: "g" }, [beneath, align(["a", "c"], "y")]),
      { a: [0, 0], b: [1, -1], c: [1, 0] }
    ],
    [
      "over the part in it that an Align names",
      grouped("a c d", "", { c: "g", d: "g" }, [beside, align(["a", "d"], "x")]),
      { a: [0, 0], c: [-1, 1], d: [0, 1] }
    ],
    [
      "right of all of it, for a line out of its left part",
      grouped("a c d", "c>a", { c: "g", d: "g" }, [beside, ...wire("c>a", "right", "left")]),
      { a: [0, 0], c: [-2, 0], d: [-1, 0] }
    ],
    [
      "right of all of it, for a group that a line before it placed",
      grouped("x a c d", "x>c c>a", { c: "g", d: "g" }, [
        beside,
        ...wire("x>c", "bottom", "top"),
        ...wire("c>a", "right", "left")
      ]),
      { x: [0, 0], c: [0, 1], d: [1, 1], a: [2, 1] }
    ],
    [
      "level with the other end of a line from one group to another",
      grouped("a b c d", "b>c", { a: "g", b: "g", c: "h", d: "h" }, [
        align(["a", "b"], "x"),
        align(["c", "d"], "x"),
        ...wire("b>c", "right", "left")
      ]),
      { a: [0, 0], b: [0, 1], c: [1, 1], d: [1, 2] }
    ],
    // g holds b over a group of c and d, which is two wide: d is a row and a column from g's corner.
    [
      "over the part a line leads to in a group in a group",
      grouped("a b c d", "a>d b>c", { b: "g", c: "in", d: "in" }, [
        beside,
        ...wire("a>d", "bottom", "top"),
        ...wire("b>c", "bottom", "top")
      ]),
      { a: [0, 0], b: [-1, 1], c: [-1, 2], d: [0, 2] }
    ],
    // d would be where b is: two rows down to be under the group, or one up to be over it.
    [
      "on the nearer side of one that is in its way",
      grouped("a b c d", "a>b a>d", { b: "g", c: "g" }, [
        beneath,
        ...wire("a>b", "right", "left"),
        ...wire("a>d", "right", "left")
      ]),
      { a: [0, 0], b: [1, 0], c: [1, 1], d: [1, -1] }
    ],
    [
      "on the nearer side of one that is in its way under it",
      grouped("a b c d", "a>b a>d", { b: "g", c: "g" }, [
        align(["b", "c"], "y"),
        ...wire("a>b", "bottom", "top"),
        ...wire("a>d", "bottom", "top")
      ]),
      { a: [0, 0], b: [0, 1], c: [1, 1], d: [-1, 1] }
    ],
    [
      "out of the way of a whole group that would cover it",
      grouped("a b c d", "a>b a>c", { c: "g", d: "g" }, [
        align(["c", "d"], "x"),
        ...wire("a>b", "right", "left"),
        ...wire("a>c", "right", "left")
      ]),
      { a: [0, 0], b: [1, 0], c: [1, 1], d: [1, 2] }
    ],
    // g goes to the right: b's side before is its left, and its side after its right.
    [
      "by the flow of the group each end is in",
      grouped("a b c", "a>b b>c", { b: "g", c: "g" }, [
        { _tag: "Group", group: "g", direction: "LR" },
        ...wire("a>b", "after", "before"),
        ...wire("b>c", "after", "before")
      ]),
      { a: [0, 0], b: [1, 1], c: [2, 1] }
    ]
  ]
  for (const [name, graph, want] of cases) {
    it.effect(`is ${name}`, () =>
      Effect.map(cellsFrom(graph, graph.nodes[0]?.id ?? ""), (got) => {
        expect(got).toEqual(want)
      }))
  }
})

describe("the cell a pin asks for", () => {
  const pin = (part: string, at: { readonly x?: number; readonly y?: number }): Layout.Rule => ({
    _tag: "Pin",
    part,
    ...at
  })
  // A cell is 80 by 60 px; a row or column that nothing is in takes no room.
  const cases: ReadonlyArray<readonly [string, Layout.Graph, By<Pair>]> = [
    ["the one it falls in", page("a b", "", { rules: [pin("b", { x: 250, y: 130 })] }), { a: [30, 10], b: [110, 70] }],
    ["in its own row, for a pin across alone", page("a b c", "", { rules: [pin("a", { x: 170 })] }), {
      a: [190, 10],
      b: [110, 10],
      c: [30, 70]
    }],
    ["in its own column, for a pin down alone", page("a b c", "", { rules: [pin("b", { y: 65 })] }), {
      a: [30, 10],
      b: [110, 70],
      c: [30, 70]
    }],
    ["not where a part is already", page("a b c", "", { rules: [pin("b", { x: 30, y: 10 })] }), {
      a: [30, 10],
      b: [110, 10],
      c: [30, 70]
    }],
    [
      "where a pin before it moved a part away",
      page("a b", "", {
        rules: [pin("a", { x: 200, y: 10 }), pin("b", { x: 30, y: 10 })]
      }),
      { a: [110, 10], b: [30, 10] }
    ],
    ["before the first, for a pin left of zero", page("a b", "", { rules: [pin("b", { x: -10, y: 10 })] }), {
      a: [110, 10],
      b: [30, 10]
    }]
  ]
  for (const [name, graph, want] of cases) {
    it.effect(`is ${name}`, () =>
      Effect.map(places(grid, graph), (got) => {
        expect(got).toEqual(want)
      }))
  }

  // a, then a group of two columns and two rows with b, c and d, whose last cell is free; and one free under a. The same
  // with that group alone in another.
  const nests: ReadonlyArray<readonly [string, Layout.Graph["groups"]]> = [
    ["a group", [{ id: "g", padding: 10 }]],
    ["a group in a group", [{ id: "out", padding: 0 }, { id: "g", padding: 10, parent: "out" }]]
  ]
  for (const [name, groups] of nests) {
    it.effect(`is never one that takes a part into ${name} or out of its own`, () =>
      Effect.gen(function*() {
        const more: More = { inside: { b: "g", c: "g", d: "g" }, groups }
        const pinned = (...rules: ReadonlyArray<Layout.Rule>) => places(grid, page("a b c d", "", { ...more, rules }))
        const inside = { x: 170, y: 70 }
        const under = { x: 10, y: 70 }
        const plain = yield* pinned()
        expect(yield* pinned(pin("a", inside))).toEqual(plain)
        expect(yield* pinned(pin("b", under))).toEqual(plain)
        // Its own group's free cell is one it can have: under c and beside d.
        const moved = yield* pinned(pin("b", inside))
        expect(moved["b"]).toEqual([moved["c"]?.[0], moved["d"]?.[1]])
        // And a the one after the group's last: 10, 60, 20, 60 and 10 px of it, a gap, and half of a.
        expect((yield* pinned(pin("a", { x: 250, y: 10 })))["a"]).toEqual([210, 20])
      }))
  }
})

describe("how wide columns and rows are", () => {
  const cases: ReadonlyArray<readonly [string, Layout.Graph, By<Pair>, Pair]> = [
    // Columns from 0 to 60 and from 80 to 180, rows from 0 to 40 and from 80 to 110.
    [
      "as their largest part, with parts in the middle of a column and at the top of a row",
      page("a b c d", "", {
        sizes: { b: [100, 40], c: [40, 30] }
      }),
      { a: [30, 10], b: [130, 20], c: [30, 95], d: [130, 90] },
      [180, 110]
    ],
    // A label and 28 px between the two columns it is over.
    [
      "a label's width and 28 px apart, for a line across with a label",
      page("a b", "a>b", {
        labels: { "a>b": [40, 14] }
      }),
      { a: [30, 10], b: [158, 10] },
      [188, 20]
    ],
    [
      "a gap apart, for a line with a label that needs less",
      page("a b", "a>b", {
        labels: { "a>b": [40, 10] },
        rules: wire("a>b", "bottom", "top")
      }),
      { a: [30, 10], b: [30, 70] },
      [60, 80]
    ]
  ]
  for (const [name, graph, want, size] of cases) {
    it.effect(`is ${name}`, () =>
      Effect.gen(function*() {
        const placed = yield* run(grid, graph)
        expect(middles(graph, placed)).toEqual(want)
        expect([placed.width, placed.height]).toEqual(size)
      }))
  }

  it.effect("is a label's width and 8 px, and its height and 24 px apart, for a line down with a label", () =>
    Effect.gen(function*() {
      // The column is 108 px wide, so c's middle is 54 + 20 + 30 from a's; b's is 10 + 54 + 10 below it.
      const down = page("a b c", "a>b a>c", {
        labels: { "a>b": [100, 30] },
        rules: [...wire("a>b", "bottom", "top"), ...wire("a>c", "right", "left")]
      })
      expect(yield* placesFrom(grid, down, "a")).toEqual({ a: [0, 0], b: [0, 74], c: [104, 0] })
    }))

  it.effect("are wider or further apart just after the first of the two that a labelled line joins, from either end", () =>
    Effect.gen(function*() {
      // 40 and 28 px between a and b, or 30 and 24; b and c are as without the label.
      const labels: By<Pair> = { "c>a": [40, 30] }
      const three = (axis: Layout.Axis) => page("a b c", "c>a", { labels, rules: [align(["a", "b", "c"], axis)] })
      expect(yield* placesFrom(grid, three("y"), "a")).toEqual({ a: [0, 0], b: [128, 0], c: [208, 0] })
      expect(yield* placesFrom(grid, three("x"), "a")).toEqual({ a: [0, 0], b: [0, 74], c: [0, 134] })
    }))

  it.effect("make no room for the label of a line from or to a part that is not there", () =>
    Effect.gen(function*() {
      const labels: By<Pair> = { "a>nobody": [90, 30], "nobody>b": [90, 30] }
      expect(yield* places(grid, page("a b", "a>nobody nobody>b", { labels }))).toEqual({ a: [30, 10], b: [110, 10] })
    }))
})

describe("the groups of a grid", () => {
  const boxes = (graph: Layout.Graph) =>
    Effect.map(run(grid, graph), (placed) => ({
      at: middles(graph, placed),
      box: (id: string) => {
        const { height, width, x, y } = box(graph, placed, id)
        return [x, y, width, height]
      }
    }))
  const label = (width: number) => ({ width, height: 10 })

  it.effect("are their parts and their padding, and make room for it in their column and row", () =>
    Effect.gen(function*() {
      // b from 0 to 60, 20 px, then a's group: 10, 60 and 10.
      const { at, box } = yield* boxes(page("b a", "", { inside: { a: "g" }, groups: [{ id: "g", padding: 10 }] }))
      expect(at).toEqual({ b: [30, 20], a: [120, 20] })
      expect(box("g")).toEqual([80, 0, 80, 40])
    }))

  it.effect("have their caption over their parts, 4 px clear, and are no narrower than it", () =>
    Effect.gen(function*() {
      const captioned = (width: number) =>
        boxes(page("a", "", { inside: { a: "g" }, groups: [{ id: "g", padding: 10, label: label(width) }] }))
      const narrow = yield* captioned(40)
      expect([narrow.at["a"], narrow.box("g")]).toEqual([[40, 34], [0, 0, 80, 54]])
      expect((yield* captioned(100)).box("g")).toEqual([0, 0, 120, 54])
    }))

  it.effect("stand inside one another, each by its padding", () =>
    Effect.gen(function*() {
      const { at, box } = yield* boxes(page("a", "", {
        inside: { a: "in" },
        groups: [{ id: "out", padding: 10 }, { id: "in", padding: 15, parent: "out" }]
      }))
      expect(at).toEqual({ a: [55, 35] })
      expect([box("out"), box("in")]).toEqual([[0, 0, 110, 70], [10, 10, 90, 50]])
    }))

  it.effect("stand inside one another with a caption each", () =>
    Effect.gen(function*() {
      // Over a: the outer's padding, caption and 4 px, then the inner's: 10 + 10 + 4 and 15 + 12 + 4.
      const { at, box } = yield* boxes(page("a", "", {
        inside: { a: "in" },
        groups: [
          { id: "out", padding: 10, label: { width: 30, height: 10 } },
          { id: "in", padding: 15, label: { width: 20, height: 12 }, parent: "out" }
        ]
      }))
      expect(at).toEqual({ a: [55, 65] })
      expect([box("out"), box("in")]).toEqual([[0, 0, 110, 100], [10, 24, 90, 66]])
    }))

  it.effect("stand inside one another beside a part, which only the outer one is round", () =>
    Effect.gen(function*() {
      // Across: 10 and b, a gap, then 15, c, 15 and 10. Down: 10 and 15, the parts, 15 and 10.
      const { at, box } = yield* boxes(page("b c", "", {
        inside: { b: "out", c: "in" },
        groups: [{ id: "out", padding: 10 }, { id: "in", padding: 15, parent: "out" }]
      }))
      expect(at).toEqual({ b: [40, 35], c: [135, 35] })
      expect([box("out"), box("in")]).toEqual([[0, 0, 190, 70], [90, 10, 90, 50]])
    }))

  it.effect("are as wide as a caption that is wider than all their columns, each by its own", () =>
    Effect.gen(function*() {
      // h, with c alone, takes the first row, and g, two wide, the second.
      const two = (width: number) =>
        boxes(page("a b c", "", {
          inside: { a: "g", b: "g", c: "h" },
          groups: [{ id: "h", padding: 0 }, { id: "g", padding: 10, label: label(width) }]
        }))
      // The two columns and the gap are 140 px.
      const narrow = yield* two(130)
      expect([narrow.box("h"), narrow.box("g")]).toEqual([[10, 0, 60, 20], [0, 60, 10 + 140 + 10, 54]])
      expect((yield* two(200)).box("g")).toEqual([0, 60, 10 + 200 + 10, 54])
    }))

  it.effect("are solid: no other part takes a cell one leaves free", () =>
    Effect.gen(function*() {
      // Three parts in two rows of two, then d and e on their own.
      const { at, box } = yield* boxes(page("a b c d e", "", {
        inside: { a: "g", b: "g", c: "g" },
        groups: [{ id: "g", padding: 10 }]
      }))
      const [x = NaN, y = NaN, width = NaN, height = NaN] = box("g")
      for (const id of ["a", "b", "c", "d", "e"]) {
        const [px, py] = at[id] ?? [NaN, NaN]
        expect([id, px > x && px < x + width && py > y && py < y + height]).toEqual([id, id < "d"])
      }
      expect([width, height]).toEqual([60 + 20 + 60 + 20, 20 + 40 + 20 + 20])
    }))

  it.effect("fill along their own direction", () =>
    Effect.gen(function*() {
      const { at } = yield* boxes(page("a b c", "", {
        inside: { a: "g", b: "g", c: "g" },
        groups: [{ id: "g", padding: 10 }],
        rules: [{ _tag: "Group", group: "g", direction: "LR" }]
      }))
      expect(at).toEqual({ a: [40, 20], b: [40, 80], c: [120, 20] })
    }))

  it.effect("are 48 by 24 and their padding with nothing inside", () =>
    Effect.gen(function*() {
      const { box } = yield* boxes(page("a", "", { groups: [{ id: "g", padding: 10 }] }))
      expect(box("g")).toEqual([80, 0, 68, 44])
    }))
})

describe("the lines of a grid", () => {
  // a, b and c in a row or a column, and d beside b, 100 px from it down or 80 across, for a label. From a to c is
  // shorter round the outside, 20 px from a row and 10 from a column, than half way to d, and still goes by d.
  const round: ReadonlyArray<readonly [string, Layout.Axis, Layout.Rule, string, ReadonlyArray<Pair>]> = [
    ["under a row", "y", align(["b", "d"], "x"), "b>d", [[60, 10], [70, 40], [110, 70], [150, 40], [160, 10]]],
    ["over a row", "y", align(["d", "b"], "x"), "d>b", [[60, 130], [70, 100], [110, 70], [150, 100], [160, 130]]],
    ["right of a column", "x", align(["b", "d"], "y"), "b>d", [[30, 20], [65, 40], [100, 70], [65, 100], [30, 120]]],
    ["left of a column", "x", align(["d", "b"], "y"), "d>b", [[170, 20], [135, 40], [100, 70], [135, 100], [170, 120]]]
  ]
  for (const [name, axis, beside, labelled, want] of round) {
    it.effect(`go round a part in their way between parts, not outside, there and back: ${name}`, () =>
      Effect.gen(function*() {
        const four = page("a b c d", `a>c c>a ${labelled}`, {
          labels: { [labelled]: [52, 76] },
          rules: [align(["a", "b", "c"], axis), beside]
        })
        const placed = yield* run(grid, four)
        // Four corners, each rounded from half way along one gap to half way along the next.
        expect(stops(four, placed, "a>c")).toEqual(want)
        expect(stops(four, placed, "c>a")).toEqual(Array.reverse(want))
      }))
  }

  // Where nothing is on the side a line leaves by, or the way between is much longer, it goes outside: half a gap from
  // the parts, 20 px over or under a row and 10 px beside a column. Seen from the middle of a.
  const higher: More = { sizes: { b: [60, 40] } }
  const wider: More = { sizes: { b: [100, 20] } }
  const outside: ReadonlyArray<readonly [string, string, More, ReadonlyArray<Layout.Rule>, ReadonlyArray<Pair>]> = [
    [
      "over a row, where the gap under it is 300 px",
      "a>c b>d",
      { labels: { "b>d": [10, 276] } },
      [align(["a", "b", "c"], "y"), align(["b", "d"], "x")],
      [[30, 0], [40, -15], [80, -30], [120, -15], [130, 0]]
    ],
    [
      "under a row, past a higher part",
      "a>c",
      higher,
      [align(["a", "b", "c", "d"], "y"), ...wire("a>c", "bottom", "bottom")],
      [[0, 10], [80, 50], [160, 10]]
    ],
    [
      "left of a column, past a wider part",
      "a>c",
      wider,
      [align(["a", "b", "c", "d"], "x"), ...wire("a>c", "left", "left")],
      [[-30, 0], [-60, 60], [-30, 120]]
    ],
    [
      "right of a column, past a wider part",
      "a>c",
      wider,
      [align(["a", "b", "c", "d"], "x"), ...wire("a>c", "right", "right")],
      [[30, 0], [60, 60], [30, 120]]
    ]
  ]
  for (const [name, lines, more, rules, want] of outside) {
    it.effect(`go outside ${name}`, () =>
      Effect.gen(function*() {
        const four = page("a b c d", lines, { ...more, rules })
        const placed = yield* run(grid, four)
        const [x0, y0] = middles(four, placed)["a"] ?? [NaN, NaN]
        expect(Array.map(stops(four, placed, "a>c"), ([x, y]) => [x - x0, y - y0])).toEqual(want)
      }))
  }

  // a and b over c and d. b is 100 by 40 and c 100 by 20: columns from 0 to 100 and from 120 to 220, rows from 0 to 40
  // and from 80 to 100, so the gaps between are at x 110 and y 60.
  const bent: ReadonlyArray<readonly [string, Layout.Side, Layout.Side, ReadonlyArray<Pair>]> = [
    ["a>d", "bottom", "top", [[50, 20], [170, 80]]],
    ["a>d", "right", "left", [[80, 10], [140, 90]]],
    ["b>c", "bottom", "top", [[170, 40], [50, 80]]],
    ["b>c", "left", "right", [[120, 20], [100, 90]]],
    ["d>a", "top", "bottom", [[170, 80], [50, 20]]],
    ["d>a", "left", "right", [[140, 90], [80, 10]]],
    ["c>b", "top", "bottom", [[50, 80], [170, 40]]],
    ["c>b", "right", "left", [[100, 90], [120, 20]]],
    // One corner would be over b, or in c, or in d.
    ["a>d", "right", "top", [[80, 10], [110, 35], [140, 60], [170, 80]]],
    ["a>d", "bottom", "left", [[50, 20], [80, 60], [110, 75], [140, 90]]],
    ["b>c", "bottom", "right", [[170, 40], [140, 60], [110, 75], [100, 90]]]
  ]
  for (const [line, from, to, want] of bent) {
    const way = want.length === 2 ? "are one curve, with no part in the way" : "go by the gaps, with a part in the way"
    it.effect(`${way}: ${line} from the ${from} to the ${to}`, () =>
      Effect.gen(function*() {
        const four = page("a b c d", line, {
          sizes: { b: [100, 40], c: [100, 20] },
          rules: [align(["a", "b"], "y"), align(["c", "d"], "y"), align(["a", "c"], "x"), ...wire(line, from, to)]
        })
        expect(stops(four, yield* run(grid, four), line)).toEqual(want)
      }))
  }

  it.effect("turn each corner by a quarter of an ellipse", () =>
    Effect.gen(function*() {
      // a, b and c in a row and d under b: along to 70, down to 40, and half way to the next corner, at 150.
      const row = page("a b c d", "a>c", { rules: [align(["a", "b", "c"], "y"), align(["b", "d"], "x")] })
      const [start, out, into, half, on, down] = points(row, yield* run(grid, row), "a>c")
      expect([start, half]).toEqual([[60, 10], [70, 25]])
      // A quarter's handles go this far of the way to its corner.
      const part = 4 / 3 * (Math.SQRT2 - 1)
      const want = [[60 + 10 * part, 10], [70, 25 - 15 * part], [70, 25 + 15 * part], [110 - 40 * part, 40]]
      for (const [got, [x = NaN, y = NaN]] of Array.zip([out, into, on, down], want)) {
        expect(got).toEqual([expect.closeTo(x, 2), expect.closeTo(y, 2)])
      }
    }))
})

describe("the lines of a grid past many parts and through groups", () => {
  /** A square of parts, `n` a side, each joined to every other. */
  const square = (n: number) => {
    const at = Array.makeBy(n * n, (i) => ({ id: `n${i}`, column: i % n, row: Math.floor(i / n) }))
    const pairs = Array.flatMap(
      at,
      (a) => Array.flatMap(at, (b) => (a === b ? [] : [{ a, b, id: `${a.id}>${b.id}` }]))
    )
    const text = (of: ReadonlyArray<{ readonly id: string }>) => Array.join(Array.map(of, ({ id }) => id), " ")
    return { pairs, graph: page(text(at), text(pairs)) }
  }

  // At round spacing, and with columns or rows so close that a gap has little room for a line.
  const spaced = [
    ["any two of nine", 3, undefined, 72],
    ["any two of sixteen", 4, undefined, 240],
    ["any two of sixteen, 6 px between columns", 4, { node: 6, rank: 40, edge: 10 }, 240],
    ["any two of sixteen, 6 px between rows", 4, { node: 20, rank: 6, edge: 10 }, 240]
  ] as const
  for (const [name, side, spacing, lines] of spaced) {
    it.effect(`cross no part between ${name}`, () =>
      Effect.gen(function*() {
        const { graph, pairs } = square(side)
        const placed = yield* run(grid, graph, spacing)
        expect(pairs.length).toBe(lines)
        expect(Array.map(pairs, ({ id }) => [id, crossed(graph, placed, id)])).toEqual(
          Array.map(pairs, ({ id }) => [id, []])
        )
      }))
  }

  /** How near a line comes to a point. */
  const near = (graph: Layout.Graph, placed: Layout.Placed, id: string, [x, y]: Pair) =>
    Array.reduce(
      drawn(graph, placed, id, 100),
      Infinity,
      (least, [px, py]) => Math.min(least, Math.hypot(px - x, py - y))
    )

  it.effect("round each corner as wide as they can, 4 px clear of the parts", () =>
    Effect.gen(function*() {
      const { graph } = square(4)
      const placed = yield* run(grid, graph)
      // Down to (30, 40), along to (230, 40), past two rows to (230, 160) and along to (270, 160).
      expect(corners(graph, placed, "n0>n15")).toEqual([[30, 40], [230, 40], [230, 160], [270, 160]])
      // The first and the last corner have room for the widest curve there is, to the middle of the segment between.
      const way = stops(graph, placed, "n0>n15")
      expect([Array.take(way, 2), Array.takeRight(way, 2)]).toEqual([[[30, 20], [130, 40]], [[250, 160], [270, 180]]])
      // Inside the second is n6, to (220, 60), and inside the third n11, from (240, 140).
      expect(near(graph, placed, "n0>n15", [224, 56])).toBeLessThan(0.5)
      expect(near(graph, placed, "n0>n15", [236, 144])).toBeLessThan(0.5)
    }))

  it.effect("turn no more often than they must between any two of sixteen", () =>
    Effect.gen(function*() {
      const { graph, pairs } = square(4)
      const placed = yield* run(grid, graph)
      expect(pairs.length).toBe(240)
      const turns = (id: string) =>
        stops(graph, placed, id).length === 2 ? "one curve" : corners(graph, placed, id).length
      expect(Array.map(pairs, ({ id }) => [id, turns(id)]))
        .toEqual(Array.map(pairs, ({ a, b, id }) => {
          const rows = Math.abs(a.row - b.row)
          const columns = Math.abs(a.column - b.column)
          // One curve to the part beside it, or to one in the next row unless it is three columns off, which a line
          // leaves by the side. Else out, along, past, along and in: four corners, however many parts are passed.
          return [id, (rows === 1 && columns < 3) || (rows === 0 && columns === 1) ? "one curve" : 4]
        }))
    }))

  /** t over b and u under it, b and c side by side in a group with a caption of some width, or without one. */
  const tower = (caption?: number) =>
    page("t u b c", "t>u", {
      inside: { b: "g", c: "g" },
      groups: [{ id: "g", padding: 10, ...(caption && { label: { width: caption, height: 10 } }) }],
      rules: [align(["t", "b", "u"], "x")]
    })
  /** Where the line turns, from the middle of the part it leaves. */
  const seen = (graph: Layout.Graph) =>
    Effect.map(run(grid, graph), (placed) => {
      const [x0, y0] = middles(graph, placed)["t"] ?? [NaN, NaN]
      return Array.map(corners(graph, placed, "t>u"), ([x, y]) => [x - x0, y - y0])
    })

  it.effect("go between the parts of a group, but round it where its caption is in the way", () =>
    Effect.gen(function*() {
      // t from 0 to 20, the gap under it at 40, the group from 60. The gap between b and c is 40 px right of b's
      // middle, the outer one 50 px left of it: half a gap outside the group.
      expect(yield* seen(tower())).toEqual([[0, 30], [40, 30], [40, 110], [0, 110]])
      // A caption, 10 px and 4 more, makes the group 14 px higher. It starts 30 px left of b's middle and 8 px past its
      // end are kept clear: 60 px wide it ends 2 px short of the gap, and 64 px wide 2 px past it.
      expect(yield* seen(tower(60))).toEqual([[0, 30], [40, 30], [40, 124], [0, 124]])
      expect(yield* seen(tower(64))).toEqual([[0, 30], [-50, 30], [-50, 124], [0, 124]])
      // The line's second corner is as wide as the 60 px caption leaves room for: past its end, at the group's top.
      const captioned = tower(60)
      const placed = yield* run(grid, captioned)
      const [x, y] = middles(captioned, placed)["t"] ?? [NaN, NaN]
      expect(near(captioned, placed, "t>u", [x + 38, y + 50])).toBeLessThan(0.5)
    }))

  it.effect("leave and enter by the sides asked for", () =>
    Effect.gen(function*() {
      const turning = page("a b", "a>b", { rules: wire("a>b", "right", "top") })
      const placed = yield* run(grid, turning)
      // One curve: there is nothing where it turns.
      expect(stops(turning, placed, "a>b")).toEqual([[60, 10], [110, 60]])
    }))

  it.effect("leave and enter by the sides of the flow in the group each end is in", () =>
    Effect.gen(function*() {
      // g goes to the right: a's side after is its bottom, b's side before its left. b is right of a and a row down.
      const flows = page("a b c", "a>b b>c", {
        inside: { b: "g", c: "g" },
        groups: [{ id: "g", padding: 0 }],
        rules: [
          { _tag: "Group", group: "g", direction: "LR" },
          ...wire("a>b", "after", "before"),
          ...wire("b>c", "after", "before")
        ]
      })
      const placed = yield* run(grid, flows)
      expect(Array.map(["a>b", "b>c"], (id) => stops(flows, placed, id)))
        .toEqual([[[30, 20], [80, 70]], [[140, 70], [160, 70]]])
    }))

  it.effect("are not there for a line to a part that is not, and none is led round its own part", () =>
    Effect.gen(function*() {
      const odd = page("a b", "a>nobody a>a")
      const placed = yield* run(grid, odd)
      expect(Array.map(placed.routes, (r) => r.length)).toEqual([0, 8])
    }))
})
