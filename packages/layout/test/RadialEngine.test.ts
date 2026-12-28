/**
 * The radial engine: the first node (or a `Rank` first) in the middle, the rest on rings by how many lines away they
 * are, children turned toward their parents, `Order` around a ring, `Rank` last and same, parts no line reaches on a
 * ring outside, and groups through the composer.
 */
import * as Layout from "@effect-diagram/layout/Layout"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as String from "effect/String"
import { graph, type Pair, places } from "./smallGraphs.ts"

const SPACING: Layout.Spacing = { node: 10, rank: 30, edge: 12 }
const node = (id: string, width = 60, group?: string) => ({ id, width, height: 20, ...(group && { group }) })
const edge = (from: string, to: string) => ({ id: `${from}-${to}`, from, to })

/** r → a, b, c; a → a1, a2; c → c1. */
const fan = (rules: ReadonlyArray<Layout.Rule> = [], more: ReadonlyArray<string> = []): Layout.Graph => ({
  direction: "TB",
  nodes: Array.map(["r", "a", "a1", "a2", "b", "c", "c1", ...more], (id) => node(id)),
  edges: [edge("r", "a"), edge("a", "a1"), edge("a", "a2"), edge("r", "b"), edge("r", "c"), edge("c", "c1")],
  groups: [],
  rules
})

const place = (graph: Layout.Graph) => Layout.radial.run(graph, SPACING)
const at = (graph: Layout.Graph, placed: Layout.Placed, id: string) =>
  Option.match(Array.findFirstIndex(graph.nodes, (n) => n.id === id), {
    onNone: () => ({ x: NaN, y: NaN, w: 0, h: 20 }),
    onSome: (i) => ({ x: placed.x[i] ?? NaN, y: placed.y[i] ?? NaN, w: graph.nodes[i]?.width ?? 0, h: 20 })
  })
/** How far each part is from one, and the way to it, clockwise from three o'clock. */
const from = (graph: Layout.Graph, placed: Layout.Placed, middle: string) => {
  const c = at(graph, placed, middle)
  const d = (id: string) => Math.hypot(at(graph, placed, id).x - c.x, at(graph, placed, id).y - c.y)
  const angle = (id: string) => Math.atan2(at(graph, placed, id).y - c.y, at(graph, placed, id).x - c.x)
  return { d, angle }
}
/** The turn from one way to another, clockwise, in [0, 2π). */
const turn = (a: number, b: number) => (((b - a) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)
const apart = (a: number, b: number) => Math.min(turn(a, b), turn(b, a))
const overlaps = (graph: Layout.Graph, placed: Layout.Placed) =>
  Array.flatMap(graph.nodes, (a, i) =>
    Array.flatMap(graph.nodes.slice(i + 1), (b) => {
      const p = at(graph, placed, a.id)
      const q = at(graph, placed, b.id)
      return Math.abs(p.x - q.x) < (p.w + q.w) / 2 && Math.abs(p.y - q.y) < 20 ? [`${a.id}/${b.id}`] : []
    }))

describe("the radial engine", () => {
  it.effect("puts the first node in the middle and the rest on rings by distance, children beside their parents", () =>
    Effect.gen(function*() {
      const g = fan()
      const p = yield* place(g)
      const { angle, d } = from(g, p, "r")
      for (const id of ["b", "c"]) expect(d(id)).toBeCloseTo(d("a"), 6)
      for (const id of ["a2", "c1"]) expect(d(id)).toBeCloseTo(d("a1"), 6)
      expect(d("a")).toBeGreaterThan(40)
      expect(d("a1") - d("a")).toBeGreaterThan(SPACING.rank)
      expect(apart(angle("a1"), angle("a"))).toBeLessThan(apart(angle("a1"), angle("c")))
      expect(apart(angle("c1"), angle("c"))).toBeLessThan(apart(angle("c1"), angle("a")))
      expect(overlaps(g, p)).toEqual([])
      expect(Array.every(p.routes, (route) => route.length >= 8)).toBe(true)
      const left = Number.ReducerMin.combineAll(Array.map(g.nodes, (n) => at(g, p, n.id).x - n.width / 2))
      const top = Number.ReducerMin.combineAll(Array.map(g.nodes, (n) => at(g, p, n.id).y - 10))
      expect([left, top]).toEqual([expect.closeTo(0, 6), expect.closeTo(0, 6)])
      expect(p.width).toBeCloseTo(
        Number.ReducerMax.combineAll(Array.map(g.nodes, (n) => at(g, p, n.id).x + n.width / 2)),
        6
      )
    }))

  it.effect("takes the middle from a Rank first, and a ring from Rank last and same", () =>
    Effect.gen(function*() {
      const first = fan([{ _tag: "Rank", targets: ["b"], rank: "first" }])
      const f = from(first, yield* place(first), "b")
      expect(f.d("r")).toBeGreaterThan(40)
      expect(f.d("a") - f.d("r")).toBeGreaterThan(SPACING.rank)
      expect(f.d("a1") - f.d("a")).toBeGreaterThan(SPACING.rank)
      const last = fan([{ _tag: "Rank", targets: ["b"], rank: "last" }])
      const l = from(last, yield* place(last), "r")
      expect(l.d("b")).toBeCloseTo(l.d("a1"), 6)
      const same = fan([{ _tag: "Rank", targets: ["a", "a1"], rank: "same" }])
      const s = from(same, yield* place(same), "r")
      expect(s.d("a")).toBeCloseTo(s.d("a1"), 6)
      expect(s.d("b")).toBeLessThan(s.d("a"))
      for (const g of [first, last, same]) expect(overlaps(g, yield* place(g))).toEqual([])
    }))

  it.effect("goes round a ring in input order, or as an Order rule asks", () =>
    Effect.gen(function*() {
      const plain = fan()
      const p = from(plain, yield* place(plain), "r")
      expect(turn(p.angle("a"), p.angle("b"))).toBeLessThan(turn(p.angle("a"), p.angle("c")))
      const ordered = fan([{ _tag: "Order", targets: ["c", "b", "a"] }])
      const o = from(ordered, yield* place(ordered), "r")
      expect(turn(o.angle("c"), o.angle("b"))).toBeLessThan(turn(o.angle("c"), o.angle("a")))
    }))

  it.effect("rings a star of mixed widths wide enough, and puts parts no line reaches outside the rest", () =>
    Effect.gen(function*() {
      const leaves = globalThis.Array.from({ length: 16 }, (_, i) => `n${i}`)
      const star: Layout.Graph = {
        direction: "TB",
        nodes: [
          node("hub", 80),
          ...Array.map(leaves, (id, i) => node(id, 30 + (i % 4) * 30)),
          node("alone"),
          node("too")
        ],
        edges: Array.map(leaves, (id) => edge("hub", id)),
        groups: [],
        rules: [{ _tag: "Size", targets: ["n3"], width: 160 }]
      }
      const p = yield* place(star)
      const { d } = from(star, p, "hub")
      expect(overlaps({ ...star, nodes: Array.map(star.nodes, (n) => (n.id === "n3" ? { ...n, width: 160 } : n)) }, p))
        .toEqual([])
      expect(d("alone")).toBeCloseTo(d("too"), 6)
      expect(d("alone") - d("n0")).toBeGreaterThan(SPACING.rank)
    }))

  it.effect("lays a group out on its own through the composer, and nothing as nothing", () =>
    Effect.gen(function*() {
      const g: Layout.Graph = {
        direction: "TB",
        nodes: [node("r"), node("s"), node("x", 60, "g"), node("y", 60, "g")],
        edges: [edge("r", "s"), edge("r", "x"), edge("x", "y")],
        groups: [{ id: "g", padding: 8 }],
        rules: []
      }
      const p = yield* place(g)
      const [gx = 0, gy = 0, gw = 0, gh = 0] = globalThis.Array.from(p.groups)
      for (const id of ["x", "y"]) {
        const n = at(g, p, id)
        expect(n.x - 30).toBeGreaterThanOrEqual(gx - 0.5)
        expect(n.x + 30).toBeLessThanOrEqual(gx + gw + 0.5)
        expect(n.y - 10).toBeGreaterThanOrEqual(gy - 0.5)
        expect(n.y + 10).toBeLessThanOrEqual(gy + gh + 0.5)
      }
      const s = at(g, p, "s")
      expect(s.x + 30 <= gx || s.x - 30 >= gx + gw || s.y + 10 <= gy || s.y - 10 >= gy + gh).toBe(true)
      const none = yield* place({ direction: "TB", nodes: [], edges: [], groups: [], rules: [] })
      expect([none.width, none.height, none.x.length]).toEqual([0, 0, 0])
    }))
})

// Below, parts are 40 by 30, so 50 from corner to corner, 20 px apart; a ring is 40 px and half of each ring's largest
// diagonal past the one inside it: 90 from the middle, then 90 more.
describe("where the radial engine puts parts", () => {
  const ids = (parts: string) => Array.filter(String.split(parts, " "), String.isNonEmpty)
  const star = (parts: string, lines: string, rules: ReadonlyArray<Layout.Rule> = []) =>
    graph("TB", parts, lines, {
      sizes: Record.fromEntries(Array.map(ids(parts), (id): [string, Pair] => [id, [40, 30]])),
      rules
    })
  /** A part's distance from another and its turn from a third, in degrees, clockwise. */
  const seen = (at: Record.ReadonlyRecord<string, Pair>, middle: string, first: string) => (id: string) => {
    const [cx, cy] = at[middle] ?? [NaN, NaN]
    const way = ([x, y]: Pair) => Math.atan2(y - cy, x - cx)
    const [x, y] = at[id] ?? [NaN, NaN]
    const turned = turn(way(at[first] ?? [NaN, NaN]), way([x, y])) * 180 / Math.PI
    return [Number.round(Math.hypot(x - cx, y - cy), 3), Number.round(turned, 3) % 360]
  }

  const cases: ReadonlyArray<readonly [string, Layout.Graph, Record.ReadonlyRecord<string, Pair>]> = [
    ["one part alone at the start", star("a", ""), { a: [20, 15] }],
    ["four parts round a fifth a quarter turn apart, clockwise from the top", star("h a b c d", "h>a h>b h>c h>d"), {
      h: [110, 105],
      a: [110, 15],
      b: [200, 105],
      c: [110, 195],
      d: [20, 105]
    }],
    ["a chain straight up, one ring a line", star("h a b", "h>a a>b"), { h: [20, 195], a: [20, 105], b: [20, 15] }],
    ["the same for lines that lead to the middle", star("h a b", "a>h b>a"), {
      h: [20, 195],
      a: [20, 105],
      b: [20, 15]
    }],
    ["a loop of lines as the ways round it", star("h a b", "h>a a>b b>h"), { h: [20, 105], a: [20, 15], b: [20, 195] }],
    // h's diagonal is 100: 50 + 25 + 40 from its middle.
    ["a ring further out round a larger middle", {
      ...star("h a", "h>a"),
      nodes: [
        { id: "h", width: 80, height: 60 },
        { id: "a", width: 40, height: 30 }
      ]
    }, { h: [40, 130], a: [40, 15] }],
    [
      "two parts asked first round the middle, a gap apart",
      star("a b", "", [
        { _tag: "Rank", targets: ["a", "b"], rank: "first" }
      ]),
      { a: [20, 15], b: [20, 85] }
    ],
    ["a part no line leads to on a ring outside the rest", star("h a z", "h>a"), {
      h: [20, 105],
      a: [20, 15],
      z: [20, 285]
    }],
    ["parts as if a line to itself, or to none, were not there", star("h a", "h>h h>nobody h>a"), {
      h: [20, 105],
      a: [20, 15]
    }]
  ]
  for (const [name, star, want] of cases) {
    it.effect(`puts ${name}`, () =>
      Effect.map(places(Layout.radial, star), (got) => {
        expect(got).toEqual(want)
      }))
  }

  it.effect("gives a part as much of the turn as what grows from it needs", () =>
    Effect.gen(function*() {
      // a has three parts past it, so three shares of the turn to b's one and c's one: 216 degrees, then 72 and 72.
      const at = yield* places(Layout.radial, star("h a a1 a2 a3 b c", "h>a h>b h>c a>a1 a>a2 a>a3"))
      expect(Array.map(["a", "b", "c", "a1", "a2", "a3"], seen(at, "h", "a"))).toEqual([
        [90, 0],
        [90, 144],
        [90, 216],
        [180, 288],
        [180, 0],
        [180, 72]
      ])
    }))

  it.effect("makes a full ring just as wide as sets its neighbours a gap apart", () =>
    Effect.gen(function*() {
      // Twelve parts, 30 degrees apart: two of them are 50 + 20 px apart when the ring is 35 / sin 15° out.
      const leaves = Array.makeBy(12, (i) => `n${i}`)
      const at = yield* places(
        Layout.radial,
        star(Array.join(["h", ...leaves], " "), Array.join(Array.map(leaves, (id) => `h>${id}`), " "))
      )
      const out = Number.round(35 / Math.sin(Math.PI / 12), 3)
      expect(Array.map(leaves, seen(at, "h", "n0"))).toEqual(Array.map(leaves, (_, i) => [out, 30 * i]))
    }))

  it.effect("puts a part asked last on the outermost ring, and parts asked the same on the outer one of theirs", () =>
    Effect.gen(function*() {
      const lines = "h>a h>b b>b1 b1>b2 h>c"
      const rings = (rule: Layout.Rule) =>
        Effect.map(
          places(Layout.radial, star("h a b b1 b2 c", lines, [rule])),
          (at) => Array.map(["a", "b", "b1", "b2", "c"], (id) => seen(at, "h", "b")(id)[0])
        )
      expect(yield* rings({ _tag: "Rank", targets: ["a"], rank: "last" })).toEqual([270, 90, 180, 270, 90])
      expect(yield* rings({ _tag: "Rank", targets: ["a", "b1"], rank: "same" })).toEqual([180, 90, 180, 270, 90])
    }))

  it.effect("gives a part whose parent was moved out to its own ring a share of the whole turn", () =>
    Effect.gen(function*() {
      // h, for a and b, needs 140 px of the turn and a1 the other 70: h's two have 120 degrees each, b first since it is
      // on the ring inside, and a1 the last 120.
      const rule: Layout.Rule = { _tag: "Rank", targets: ["a"], rank: "last" }
      const at = yield* places(Layout.radial, star("h a a1 b", "h>a h>b a>a1", [rule]))
      expect(Array.map(["b", "a", "a1"], seen(at, "h", "b"))).toEqual([[90, 0], [180, 120], [180, 240]])
    }))

  it.effect("puts a part that two on the ring inside lead to past the first of them, in the order a rule asks for", () =>
    Effect.gen(function*() {
      const shared = (rules: ReadonlyArray<Layout.Rule>) =>
        places(Layout.radial, star("h a b x", "h>a h>b a>x b>x", rules))
      expect(Array.map(["a", "b", "x"], seen(yield* shared([]), "h", "a"))).toEqual([[90, 0], [90, 180], [180, 0]])
      const turned = yield* shared([{ _tag: "Order", targets: ["b", "a"] }])
      expect(Array.map(["b", "a", "x"], seen(turned, "h", "b"))).toEqual([[90, 0], [90, 180], [180, 0]])
    }))

  it.effect("goes clockwise in the order a rule asks for, from the top", () =>
    Effect.gen(function*() {
      const at = yield* places(
        Layout.radial,
        star("h a b c d", "h>a h>b h>c h>d", [
          { _tag: "Order", targets: ["d", "b", "a", "c"] }
        ])
      )
      expect(at).toEqual({ h: [110, 105], d: [110, 15], b: [200, 105], a: [110, 195], c: [20, 105] })
    }))
})
