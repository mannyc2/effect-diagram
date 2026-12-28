/**
 * The tree engine: tidy trees along LR and RL with ports that grow a branch backwards, the indented outline for TB
 * and BT, `Order` among children, lines that are not tree lines, and groups through the composer.
 */
import * as Layout from "@effect-diagram/layout/Layout"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import { drawn, graph, type Pair, places, placesFrom, points, ROUND, run, stops } from "./smallGraphs.ts"

const SPACING: Layout.Spacing = { node: 10, rank: 30, edge: 12 }
const node = (id: string, width = 60, group?: string) => ({ id, width, height: 20, ...(group && { group }) })
const edge = (from: string, to: string) => ({ id: `${from}-${to}`, from, to })

/** r → a, b, c; a → a1, a2; c → c1. */
const tree = (direction: Layout.Direction, rules: ReadonlyArray<Layout.Rule> = []): Layout.Graph => ({
  direction,
  nodes: Array.map(["r", "a", "a1", "a2", "b", "c", "c1"], (id) => node(id)),
  edges: [edge("r", "a"), edge("a", "a1"), edge("a", "a2"), edge("r", "b"), edge("r", "c"), edge("c", "c1")],
  groups: [],
  rules
})

const place = (graph: Layout.Graph, engine = Layout.tree) => engine.run(graph, SPACING)
const at = (graph: Layout.Graph, placed: Layout.Placed, id: string) =>
  Option.match(Array.findFirstIndex(graph.nodes, (n) => n.id === id), {
    onNone: () => ({ x: NaN, y: NaN, w: 0, h: 20 }),
    onSome: (i) => ({ x: placed.x[i] ?? NaN, y: placed.y[i] ?? NaN, w: graph.nodes[i]?.width ?? 0, h: 20 })
  })
const overlaps = (graph: Layout.Graph, placed: Layout.Placed) =>
  Array.flatMap(graph.nodes, (a, i) =>
    Array.flatMap(graph.nodes.slice(i + 1), (b) => {
      const p = at(graph, placed, a.id)
      const q = at(graph, placed, b.id)
      return Math.abs(p.x - q.x) < (p.w + q.w) / 2 && Math.abs(p.y - q.y) < 20 ? [`${a.id}/${b.id}`] : []
    }))

describe("the tree engine", () => {
  it.effect("grows LR along the flow, each parent centred on its first and last child, nothing overlapping", () =>
    Effect.gen(function*() {
      const g = tree("LR")
      const p = yield* place(g)
      const [r, a, a1, a2, b, c] = Array.map(["r", "a", "a1", "a2", "b", "c"], (id) => at(g, p, id))
      for (const child of [a, b, c]) expect(child?.x).toBeGreaterThan(r?.x ?? 0)
      expect(a1?.x).toBeGreaterThan(a?.x ?? 0)
      expect(a?.y).toBeCloseTo(((a1?.y ?? 0) + (a2?.y ?? 0)) / 2)
      expect(r?.y).toBeCloseTo(((a?.y ?? 0) + (c?.y ?? 0)) / 2)
      expect(overlaps(g, p)).toEqual([])
      expect(Array.every(p.routes, (route) => route.length >= 8)).toBe(true)
      expect(Number.ReducerMin.combineAll(p.x.map((x, i) => x - (g.nodes[i]?.width ?? 0) / 2))).toBeCloseTo(0)
    }))

  it.effect("grows a branch whose line leaves by the before side against the flow, and turns with RL", () =>
    Effect.gen(function*() {
      const back: Layout.Rule = { _tag: "Port", lines: ["r-c"], end: "from", side: "before" }
      const g = tree("LR", [back])
      const p = yield* place(g)
      const [r, c, c1, a] = Array.map(["r", "c", "c1", "a"], (id) => at(g, p, id))
      expect(c?.x).toBeLessThan(r?.x ?? 0)
      expect(c1?.x).toBeLessThan(c?.x ?? 0)
      expect(a?.x).toBeGreaterThan(r?.x ?? 0)
      expect(overlaps(g, p)).toEqual([])
      const turned = tree("RL", [back])
      const q = yield* place(turned)
      expect(at(turned, q, "c").x).toBeGreaterThan(at(turned, q, "r").x)
      expect(at(turned, q, "a").x).toBeLessThan(at(turned, q, "r").x)
    }))

  it.effect("sets TB out as an indented outline in preorder, and BT from the bottom", () =>
    Effect.gen(function*() {
      const g = tree("TB")
      const p = yield* place(g)
      const order = Array.map(["r", "a", "a1", "a2", "b", "c", "c1"], (id) => at(g, p, id))
      Array.forEach(order.slice(1), (n, i) => expect(n.y).toBeGreaterThan(order[i]?.y ?? 0))
      expect(Array.map(order, (n) => n.x - n.w / 2)).toEqual([0, 30, 60, 60, 30, 30, 60])
      const up = tree("BT")
      const q = yield* place(up)
      expect(at(up, q, "c1").y).toBeLessThan(at(up, q, "r").y)
      // A tree line runs down the parent's trunk and ends at the child's start.
      const route = p.routes[0] ?? new Float64Array(0)
      expect([route[route.length - 2], route[route.length - 1]]).toEqual([(order[1]?.x ?? 0) - 30, order[1]?.y])
    }))

  it.effect("orders children by an Order rule", () =>
    Effect.gen(function*() {
      const g = tree("TB", [{ _tag: "Order", targets: ["c", "b", "a"] }])
      const p = yield* place(g)
      expect(at(g, p, "c").y).toBeLessThan(at(g, p, "b").y)
      expect(at(g, p, "b").y).toBeLessThan(at(g, p, "a").y)
    }))

  it.effect("routes a line that is not a tree line, and keeps a loop of lines a tree", () =>
    Effect.gen(function*() {
      const g: Layout.Graph = { ...tree("LR"), edges: [...tree("LR").edges, edge("c1", "r"), edge("b", "a2")] }
      const p = yield* place(g)
      expect(Array.every(p.routes, (route) => route.length >= 8)).toBe(true)
      expect(at(g, p, "a2").x).toBeGreaterThan(at(g, p, "a").x)
    }))

  it.effect("lays a group out on its own through the composer", () =>
    Effect.gen(function*() {
      const g: Layout.Graph = {
        direction: "LR",
        nodes: [node("r"), node("x", 60, "g"), node("y", 60, "g")],
        edges: [edge("r", "x"), edge("x", "y")],
        groups: [{ id: "g", padding: 8 }],
        rules: []
      }
      const p = yield* place(g)
      const [gx, gy, gw, gh] = globalThis.Array.from(p.groups)
      for (const id of ["x", "y"]) {
        const n = at(g, p, id)
        expect(n.x - 30).toBeGreaterThanOrEqual((gx ?? 0) - 0.5)
        expect(n.x + 30).toBeLessThanOrEqual((gx ?? 0) + (gw ?? 0) + 0.5)
        expect(n.y).toBeGreaterThan(gy ?? 0)
        expect(n.y).toBeLessThan((gy ?? 0) + (gh ?? 0))
      }
    }))
})

// Below, parts are 60 by 20, 20 px apart across the flow; a child is 40 px past its parent and 60 past a root.
describe("where the tree engine puts parts along LR and RL", () => {
  const back: Layout.Rule = { _tag: "Port", lines: ["r>c"], end: "from", side: "before" }
  const across: Layout.Rule = { _tag: "Port", lines: ["r>a"], end: "from", side: "start" }
  const cases: ReadonlyArray<readonly [string, Layout.Graph, Record.ReadonlyRecord<string, Pair>]> = [
    [
      "leaves a gap apart, their root level with the middle of the first and the last",
      graph("LR", "r a b c", "r>a r>b r>c"),
      {
        r: [30, 50],
        a: [150, 10],
        b: [150, 50],
        c: [150, 90]
      }
    ],
    ["two children two gaps apart when one has a child of its own", graph("LR", "r a b a1", "r>a r>b a>a1"), {
      r: [30, 40],
      a: [150, 10],
      b: [150, 70],
      a1: [250, 10]
    }],
    ["a child a rank past the edge of a wide parent", graph("LR", "r a a1", "r>a a>a1", { sizes: { a: [100, 20] } }), {
      r: [30, 10],
      a: [170, 10],
      a1: [290, 10]
    }],
    [
      "a root midway between the middles of children of two heights",
      graph("LR", "r a b", "r>a r>b", {
        sizes: { a: [60, 60] }
      }),
      { r: [30, 60], a: [150, 30], b: [150, 90] }
    ],
    ["a child in the middle of a parent taller than it", graph("LR", "r a", "r>a", { sizes: { r: [60, 100] } }), {
      r: [30, 50],
      a: [150, 50]
    }],
    // a reaches 50 px each way, more than its one child, and b is two gaps under it: 100 + 40 + 10.
    [
      "the next child clear of a parent taller than its children",
      graph("LR", "r a b a1", "r>a r>b a>a1", {
        sizes: { a: [60, 100] }
      }),
      { r: [30, 100], a: [150, 50], b: [150, 150], a1: [250, 50] }
    ],
    // b's children take 100 px, from two gaps under a, and b is level with the middle one.
    [
      "a child with children of its own as far down as the first of those needs",
      graph("LR", "r a b b1 b2 b3", "r>a r>b b>b1 b>b2 b>b3"),
      { r: [30, 60], a: [150, 10], b: [150, 110], b1: [250, 70], b2: [250, 110], b3: [250, 150] }
    ],
    // r's tree is 60 high, so s starts at 100.
    ["a second root two gaps under the tree of the first", graph("LR", "r a b s", "r>a r>b"), {
      r: [30, 30],
      a: [150, 10],
      b: [150, 50],
      s: [30, 110]
    }],
    ["a loop as a chain, cut where it closes", graph("LR", "a b c", "a>b b>c c>a"), {
      a: [30, 10],
      b: [150, 10],
      c: [250, 10]
    }],
    ["a part that two lines lead to past the first of them", graph("LR", "r a b x", "r>a r>b a>x b>x"), {
      r: [30, 40],
      a: [150, 10],
      b: [150, 70],
      x: [250, 10]
    }],
    ["RL as LR seen in a mirror", graph("RL", "r a b", "r>a r>b"), { r: [150, 30], a: [30, 10], b: [30, 50] }],
    // c and what follows it go left, centred on r alone, as a and b are on their side.
    [
      "a branch that leaves by the before side on the other side, centred there",
      graph("LR", "r a b c c1", "r>a r>b r>c c>c1", {
        rules: [back]
      }),
      { c1: [30, 30], c: [130, 30], r: [250, 30], a: [370, 10], b: [370, 50] }
    ],
    [
      "a root level with the middle of the taller side",
      graph("LR", "r a c d e", "r>a r>c r>d r>e", {
        rules: [{ _tag: "Port", lines: ["r>c", "r>d", "r>e"], end: "from", side: "before" }]
      }),
      { r: [150, 50], a: [270, 50], c: [30, 10], d: [30, 50], e: [30, 90] }
    ],
    ["parts by their lines, whichever is written first", graph("LR", "a1 a r", "a>a1 r>a"), {
      a1: [250, 10],
      a: [150, 10],
      r: [30, 10]
    }]
  ]
  for (const [name, tree, want] of cases) {
    it.effect(`puts ${name}`, () =>
      Effect.map(places(Layout.tree, tree), (got) => {
        expect(got).toEqual(want)
      }))
  }

  // Two lines that curve past the top edge, so the parts are read from one of them.
  it.effect("puts a branch whose line leaves across the flow on its parent's side", () =>
    Effect.gen(function*() {
      expect(yield* placesFrom(Layout.tree, graph("LR", "r a b", "r>a r>b", { rules: [across] }), "r"))
        .toEqual({ r: [0, 0], a: [120, -20], b: [120, 20] })
    }))

  it.effect("puts a part with a line to itself as if it had none", () =>
    Effect.gen(function*() {
      expect(yield* placesFrom(Layout.tree, graph("LR", "a b", "a>a a>b"), "a")).toEqual({ a: [0, 0], b: [120, 0] })
    }))

  it.effect("is as wide and as high as its parts reach", () =>
    Effect.map(run(Layout.tree, graph("LR", "r a b c", "r>a r>b r>c")), ({ height, width }) => {
      expect([width, height]).toEqual([180, 100])
    }))
})

describe("where the tree engine puts the rows of an outline", () => {
  // A row is its part's height and a gap; what is no deeper than a root's child has a second gap above it.
  const cases: ReadonlyArray<readonly [string, Layout.Graph, Record.ReadonlyRecord<string, Pair>]> = [
    ["each part under the last, a rank further in than its parent", graph("TB", "r a a1 b", "r>a a>a1 r>b"), {
      r: [30, 10],
      a: [70, 70],
      a1: [110, 110],
      b: [70, 170]
    }],
    ["BT as TB from the bottom", graph("BT", "r a a1 b", "r>a a>a1 r>b"), {
      r: [30, 170],
      a: [70, 110],
      a1: [110, 70],
      b: [70, 10]
    }],
    ["parts of any width with their left edges in line", graph("TB", "r a b", "r>a r>b", { sizes: { a: [100, 20] } }), {
      r: [30, 10],
      a: [90, 70],
      b: [70, 130]
    }],
    ["the next row under the whole of a high part", graph("TB", "r a a1", "r>a a>a1", { sizes: { a: [60, 60] } }), {
      r: [30, 10],
      a: [70, 90],
      a1: [110, 150]
    }],
    ["a second root two gaps under the first", graph("TB", "p q"), { p: [30, 10], q: [30, 70] }],
    ["a parent over its child, whichever is written first", graph("TB", "a1 a r", "a>a1 r>a"), {
      a1: [110, 110],
      a: [70, 70],
      r: [30, 10]
    }]
  ]
  for (const [name, tree, want] of cases) {
    it.effect(`puts ${name}`, () =>
      Effect.map(places(Layout.tree, tree), (got) => {
        expect(got).toEqual(want)
      }))
  }
})

describe("the lines of the tree engine", () => {
  const line = (tree: Layout.Graph, id: string, spacing = ROUND) =>
    Effect.map(run(Layout.tree, tree, spacing), (placed) => ({
      points: points(tree, placed, id),
      stops: stops(tree, placed, id),
      drawn: drawn(tree, placed, id)
    }))

  it.effect("run level from the side of the parent that faces its child, with the flow or against it", () =>
    Effect.gen(function*() {
      const level: ReadonlyArray<Pair> = [[60, 10], [80, 10], [100, 10], [120, 10]]
      expect((yield* line(graph("LR", "a b", "a>b"), "a>b")).points).toEqual(level)
      expect((yield* line(graph("RL", "a b", "a>b"), "a>b")).points).toEqual(Array.reverse(level))
      const before: Layout.Rule = { _tag: "Port", lines: ["a>b"], end: "from", side: "before" }
      // b is left of a, as the line leaves by a's left side.
      expect((yield* line(graph("LR", "a b b1", "a>b b>b1", { rules: [before] }), "b>b1")).stops).toEqual([[100, 10], [
        60,
        10
      ]])
    }))

  it.effect("end on the side a Port asks for", () =>
    Effect.gen(function*() {
      const asked = (end: "from" | "to"): Layout.Rule => ({ _tag: "Port", lines: ["a>b"], end, side: "end" })
      // a is at 30, 10 and b at 150, 10; `end` is the bottom of a part when the flow is to the right.
      const [from, to] = yield* Effect.forEach(["from", "to"] as const, (end) =>
        line(graph("LR", "a b", "a>b", { rules: [asked(end)] }), "a>b"), { concurrency: 1 })
      expect([from?.stops, to?.stops]).toEqual([[[30, 20], [120, 10]], [[60, 10], [150, 20]]])
    }))

  // Down from half a rank in, a quarter circle of 8 px, and on to the child's left edge, which is 40 px in.
  const elbows: ReadonlyArray<readonly [string, Layout.Graph, Layout.Spacing, ReadonlyArray<Pair>]> = [
    ["down the outline", graph("TB", "r a", "r>a"), ROUND, [[20, 20], [20, 21], [20, 62], [28, 70], [40, 70]]],
    ["up it for BT", graph("BT", "r a", "r>a"), ROUND, [[20, 60], [20, 59], [20, 18], [28, 10], [40, 10]]],
    ["from the middle of a parent narrower than a rank", graph("TB", "r a", "r>a", { sizes: { r: [20, 20] } }), ROUND, [
      [10, 20],
      [10, 21],
      [10, 62],
      [18, 70],
      [40, 70]
    ]],
    // Half of the 5 px there are between the trunk and the child.
    ["with a smaller corner where there is less room", graph("TB", "r a", "r>a"), { ...ROUND, rank: 10 }, [
      [5, 20],
      [5, 21],
      [5, 67.5],
      [7.5, 70],
      [10, 70]
    ]]
  ]
  for (const [name, tree, spacing, want] of elbows) {
    it.effect(`turn once, ${name}`, () =>
      Effect.gen(function*() {
        expect((yield* line(tree, "r>a", spacing)).stops).toEqual(want)
      }))
  }

  it.effect("turn inside the corner, and never go back", () =>
    Effect.gen(function*() {
      const { drawn } = yield* line(graph("TB", "r a", "r>a"), "r>a")
      const back = Array.filter(
        Array.zip(drawn, Array.drop(drawn, 1)),
        ([p, q]) => q[0] < p[0] - 1e-9 || q[1] < p[1] - 1e-9
      )
      expect(back).toEqual([])
      // The corner is at 20, 70, and the bend from 8 px before it to 8 px after: outside the straight cut between them.
      const bend = Array.filter(drawn, ([x, y]) => x > 20 && x < 28 && y > 62)
      expect(bend.length).toBeGreaterThan(5)
      for (const [x, y] of bend) expect(x - 20 + (70 - y)).toBeLessThan(8)
    }))
})
