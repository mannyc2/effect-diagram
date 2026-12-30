/**
 * The stress engine: parts as far apart as the lines between them say, none overlapping, the same each run; pins
 * exact, Align (centres and edges), Distribute, Gap and Near met, a rule the pins leave no room for unmet; parts no
 * line joins placed apart; and groups through the composer. Then by hand: how far apart, which way two that overlap
 * go, what pulls harder, and where parts start from the last scene.
 */
import * as Layout from "@effect-diagram/layout/Layout"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import { graph, middles, type Pair, places, placesFrom, run } from "./smallGraphs.ts"

const SPACING: Layout.Spacing = { node: 10, rank: 30, edge: 12 }
const node = (id: string, width = 60, group?: string) => ({ id, width, height: 20, ...(group && { group }) })
const edge = (from: string, to: string) => ({ id: `${from}-${to}`, from, to })

/** A ring of six, a, b, c, d, e, f, with a spoke from a to the hub h. */
const ring = (rules: ReadonlyArray<Layout.Rule> = [], more: ReadonlyArray<string> = []): Layout.Graph => ({
  direction: "TB",
  nodes: Array.map(["a", "b", "c", "d", "e", "f", "h", ...more], (id) => node(id, id === "c" ? 100 : 60)),
  edges: [...Array.map(["a-b", "b-c", "c-d", "d-e", "e-f", "f-a", "a-h"], (p) => edge(p[0] ?? "", p[2] ?? ""))],
  groups: [],
  rules
})

const place = (graph: Layout.Graph) => Layout.stress.run(graph, SPACING)
const at = (graph: Layout.Graph, placed: Layout.Placed, id: string) =>
  Option.match(Array.findFirstIndex(graph.nodes, (n) => n.id === id), {
    onNone: () => ({ x: NaN, y: NaN, w: 0, h: 20 }),
    onSome: (i) => ({ x: placed.x[i] ?? NaN, y: placed.y[i] ?? NaN, w: graph.nodes[i]?.width ?? 0, h: 20 })
  })
const d = (graph: Layout.Graph, placed: Layout.Placed, a: string, b: string) =>
  Math.hypot(at(graph, placed, a).x - at(graph, placed, b).x, at(graph, placed, a).y - at(graph, placed, b).y)
const overlaps = (graph: Layout.Graph, placed: Layout.Placed) =>
  Array.flatMap(graph.nodes, (a, i) =>
    Array.flatMap(graph.nodes.slice(i + 1), (b) => {
      const p = at(graph, placed, a.id)
      const q = at(graph, placed, b.id)
      return Math.abs(p.x - q.x) < (p.w + q.w) / 2 && Math.abs(p.y - q.y) < 20 ? [`${a.id}/${b.id}`] : []
    }))

describe("the stress engine", () => {
  it.effect("sets parts as far apart as the lines between them, none overlapping, from the origin, the same each run", () =>
    Effect.gen(function*() {
      const g = ring()
      const p = yield* place(g)
      expect(d(g, p, "a", "b")).toBeLessThan(d(g, p, "a", "d"))
      expect(d(g, p, "a", "h")).toBeLessThan(d(g, p, "h", "d"))
      expect(overlaps(g, p)).toEqual([])
      expect(p.routes.length).toBe(g.edges.length)
      expect(Array.every(p.routes, (route) => route.length >= 8)).toBe(true)
      expect(Number.ReducerMin.combineAll(Array.map(g.nodes, (n) => at(g, p, n.id).x - n.width / 2))).toBeCloseTo(0, 6)
      expect(Number.ReducerMin.combineAll(Array.map(g.nodes, (n) => at(g, p, n.id).y - 10))).toBeCloseTo(0, 6)
      expect(p.unmet).toEqual([])
      expect(globalThis.Array.from((yield* place(g)).x)).toEqual(globalThis.Array.from(p.x))
    }))

  it.effect("keeps pins exactly, on one axis or both, the rest around them", () =>
    Effect.gen(function*() {
      // The composer moves a whole drawing that reaches above or left of the origin, so pins hold relative to each other.
      const pins: ReadonlyArray<Layout.Rule> = [
        { _tag: "Pin", part: "d", x: 500, y: 300 },
        { _tag: "Pin", part: "a", x: 120, y: 100 },
        { _tag: "Pin", part: "c", y: 300 }
      ]
      const g = ring(pins)
      const p = yield* place(g)
      const [a, c, d] = Array.map(["a", "c", "d"], (id) => at(g, p, id))
      expect([(d?.x ?? 0) - (a?.x ?? 0), (d?.y ?? 0) - (a?.y ?? 0), (c?.y ?? 0) - (a?.y ?? 0)]).toEqual([380, 200, 200])
      expect(overlaps(g, p)).toEqual([])
      expect(p.unmet).toEqual([])
    }))

  it.effect("aligns centres and edges, distributes, keeps a gap and pulls near parts closer", () =>
    Effect.gen(function*() {
      const rules: ReadonlyArray<Layout.Rule> = [
        { _tag: "Align", targets: ["a", "c", "e"], axis: "y" },
        { _tag: "Align", targets: ["b", "c"], axis: "x", at: "start" },
        { _tag: "Distribute", targets: ["d", "f", "h"], axis: "x" },
        { _tag: "Gap", from: "f", to: "b", axis: "x", min: 150 }
      ]
      const g = ring(rules)
      const p = yield* place(g)
      const [a, b, c, e] = Array.map(["a", "b", "c", "e"], (id) => at(g, p, id))
      expect(c?.y).toBeCloseTo(a?.y ?? NaN, 6)
      expect(e?.y).toBeCloseTo(a?.y ?? NaN, 6)
      expect((b?.x ?? 0) - 30).toBeCloseTo((c?.x ?? 0) - 50, 6)
      const xs = Array.sort(Array.map(["d", "f", "h"], (id) => at(g, p, id).x), Number.Order)
      expect((xs[1] ?? 0) - (xs[0] ?? 0)).toBeCloseTo((xs[2] ?? 0) - (xs[1] ?? 0), 6)
      expect(at(g, p, "b").x - at(g, p, "f").x).toBeGreaterThanOrEqual(150 - 0.5)
      expect(p.unmet).toEqual([])
      const apart = ring([], ["x", "y"])
      const near = ring([{ _tag: "Near", targets: ["x", "y"], gap: 10 }], ["x", "y"])
      expect(d(near, yield* place(near), "x", "y")).toBeLessThan(d(apart, yield* place(apart), "x", "y"))
    }))

  it.effect("reports a rule the pins leave no room for as unmet, and places parts no line joins apart", () =>
    Effect.gen(function*() {
      const align: Layout.Rule = { _tag: "Align", targets: ["a", "d"], axis: "y" }
      const gap: Layout.Rule = { _tag: "Gap", from: "a", to: "d", axis: "x", min: 100 }
      const pins: ReadonlyArray<Layout.Rule> = [
        { _tag: "Pin", part: "a", x: 0, y: 0 },
        { _tag: "Pin", part: "d", x: 50, y: 90 }
      ]
      expect((yield* place(ring([...pins, align, gap]))).unmet).toEqual([align, gap])
      const g = ring([], ["p", "q", "r"])
      const p = yield* place(g)
      expect(overlaps(g, p)).toEqual([])
      expect(d(g, p, "p", "q")).toBeGreaterThan(SPACING.node)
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

/** How far two parts' middles are apart. */
const between = (at: Record.ReadonlyRecord<string, Pair>, a: string, b: string) => {
  const [x0, y0] = at[a] ?? [NaN, NaN]
  const [x1, y1] = at[b] ?? [NaN, NaN]
  return Math.hypot(x1 - x0, y1 - y0)
}

// Below, a line is as long as the parts' longer sides are on average, and a rank: 60 + 40 for parts 60 by 20.
describe("how far apart the stress engine puts parts", () => {
  const pairs: ReadonlyArray<readonly [string, Layout.Graph, number]> = [
    ["two parts a line's length for the line between them", graph("TB", "a b", "a>b"), 100],
    ["two parts with two lines, one each way, as with one", graph("TB", "a b", "a>b b>a"), 100],
    // 100 and 60: 80 on average.
    ["parts of any shape by their longer sides", graph("TB", "a b", "a>b", { sizes: { a: [20, 100] } }), 120],
    ["two parts no line joins two lines' length apart", graph("TB", "a b"), 200],
    [
      "parts asked to be near a gap apart, whether a line joins them or not",
      graph("TB", "a b", "", {
        rules: [{ _tag: "Near", targets: ["a", "b"] }]
      }),
      80
    ],
    [
      "parts asked to be near as near as the rule says",
      graph("TB", "a b", "", {
        rules: [{ _tag: "Near", targets: ["a", "b"], gap: 7 }]
      }),
      67
    ],
    [
      "parts that are nearer than a Near rule asks where they were",
      graph("TB", "a b", "a>b", {
        rules: [{ _tag: "Near", targets: ["a", "b"], gap: 90 }]
      }),
      100
    ],
    // a, c and d are two lines from end to end, all pinned at one place.
    [
      "a part no line joins a line further than the longest way between the others",
      graph("TB", "a c d b", "a>c c>d", {
        rules: Array.map(["a", "c", "d"], (part) => ({ _tag: "Pin", part, x: 0, y: 0 }))
      }),
      300
    ]
  ]
  for (const [name, two, want] of pairs) {
    it.effect(`puts ${name}`, () =>
      Effect.map(places(Layout.stress, two), (at) => {
        expect(between(at, "a", "b")).toBeCloseTo(want, 3)
      }))
  }

  const corners: ReadonlyArray<readonly [string, Layout.Graph, number]> = [
    ["all joined", graph("TB", "a b c", "a>b b>c c>a"), 100],
    ["asked to be near", graph("TB", "a b c", "", { rules: [{ _tag: "Near", targets: ["a", "b", "c"] }] }), 80]
  ]
  for (const [name, three, want] of corners) {
    it.effect(`puts three parts that are ${name} at the corners of a triangle of equal sides`, () =>
      Effect.gen(function*() {
        const at = yield* places(Layout.stress, three)
        for (const [a, b] of [["a", "b"], ["b", "c"], ["c", "a"]] as const) {
          expect(Math.abs(between(at, a, b) - want)).toBeLessThan(1)
        }
      }))
  }

  it.effect("puts the ends of a chain of three two lines' length apart, to two in a hundred", () =>
    Effect.gen(function*() {
      const at = yield* places(Layout.stress, graph("TB", "a b c", "a>b b>c"))
      const lengths = [between(at, "a", "b"), between(at, "b", "c"), between(at, "a", "c")]
      for (const [got, want] of Array.zip(lengths, [100, 100, 200])) expect(Math.abs(got / want - 1)).toBeLessThan(0.02)
    }))

  it.effect("puts a part no line joins twice as far from two joined ones as they are from each other", () =>
    Effect.gen(function*() {
      const at = yield* places(Layout.stress, graph("TB", "a b z", "a>b"))
      expect(Math.abs(between(at, "a", "b") - 100)).toBeLessThan(1)
      for (const id of ["a", "b"]) expect(Math.abs(between(at, id, "z") - 200)).toBeLessThan(1)
    }))

  it.effect("puts two parts of no size half a gap and a pixel apart where the line asks for no length", () =>
    Effect.gen(function*() {
      const two = graph("TB", "a b", "a>b", { sizes: { a: [0, 0], b: [0, 0] } })
      const at = middles(two, yield* run(Layout.stress, two, { node: 20, rank: 0, edge: 10 }))
      expect(between(at, "a", "b")).toBeCloseTo(11, 6)
    }))

  it.effect("leaves half a gap between any two boxes, however large one is", () =>
    Effect.gen(function*() {
      // A hub 300 by 60 with eight parts 40 by 30: a line is 109 px, less than the hub reaches to either side.
      const around = Array.makeBy(8, (i) => `n${i}`)
      const hub = graph(
        "TB",
        Array.join(["h", ...around], " "),
        Array.join(Array.map(around, (id) => `h>${id}`), " "),
        {
          sizes: { h: [300, 60], ...Record.fromEntries(Array.map(around, (id): [string, Pair] => [id, [40, 30]])) }
        }
      )
      const at = yield* places(Layout.stress, hub)
      const close = Array.flatMap(hub.nodes, (a, i) =>
        Array.flatMap(Array.drop(hub.nodes, i + 1), (b) => {
          const [ax, ay] = at[a.id] ?? [NaN, NaN]
          const [bx, by] = at[b.id] ?? [NaN, NaN]
          const apart = Math.max(
            Math.abs(ax - bx) - (a.width + b.width) / 2,
            Math.abs(ay - by) - (a.height + b.height) / 2
          )
          // Half a gap is 10 px; half a pixel of it may be missing.
          return apart >= 9.5 ? [] : [`${a.id} and ${b.id}: ${apart}`]
        }))
      expect(close).toEqual([])
    }))
})

describe("where the stress engine puts parts between pins", () => {
  const pin = (part: string, at: { readonly x?: number; readonly y?: number }): Layout.Rule => ({
    _tag: "Pin",
    part,
    ...at
  })

  it.effect("puts a part joined to two pinned ones a line's length from each", () =>
    Effect.gen(function*() {
      const rules = [pin("a", { x: 0, y: 0 }), pin("c", { x: 200, y: 0 }), pin("b", { y: 0 })]
      expect(yield* places(Layout.stress, graph("TB", "a b c", "a>b b>c", { rules })))
        .toEqual({ a: [0, 0], b: [100, 0], c: [200, 0] })
    }))

  it.effect("moves the free one of two that overlap, and all the way", () =>
    Effect.gen(function*() {
      // b would be 100 px right of a, whose box reaches 200: it goes under or over, the shorter way: half of 100 and
      // of 20, half a gap and a pixel.
      const rules = [pin("a", { x: 0, y: 0 }), pin("b", { x: 100 })]
      const at = yield* places(
        Layout.stress,
        graph("TB", "a b", "", {
          rules: [...rules, {
            _tag: "Near",
            targets: ["a", "b"],
            gap: -110
          }],
          sizes: { a: [400, 100] }
        })
      )
      expect(at["a"]).toEqual([0, 0])
      expect(at["b"]?.[0]).toBe(100)
      expect(Math.abs(at["b"]?.[1] ?? NaN)).toBeCloseTo(71, 3)
    }))

  // b is asked to be 5 px from a, and is, so they overlap. Of a part's 60 by 20, half a gap and a pixel make 71 across
  // and 31 down.
  const wide: Pair = [60, 20]
  const tall: Pair = [20, 60]
  const pushed: ReadonlyArray<
    readonly [string, Pair, { readonly x?: number; readonly y?: number }, was: Pair, want: Pair]
  > = [
    ["down, the shorter way, below the middle of a wide one", wide, {}, [3, 4], [3, 31]],
    ["up, the shorter way, above the middle of a wide one", wide, {}, [3, -4], [3, -31]],
    ["right, the shorter way, right of the middle of a tall one", tall, {}, [4, 3], [31, 3]],
    ["left, the shorter way, left of the middle of a tall one", tall, {}, [-4, 3], [-31, 3]],
    ["right where its height is pinned", wide, { y: 3 }, [4, 3], [71, 3]],
    ["left where its height is pinned", wide, { y: 3 }, [-4, 3], [-71, 3]],
    ["down where its place across is pinned", tall, { x: 3 }, [3, 4], [3, 71]],
    ["up where its place across is pinned", tall, { x: 3 }, [3, -4], [3, -71]],
    ["nowhere where it is pinned too", wide, { x: 4, y: 3 }, [4, 3], [4, 3]]
  ]
  for (const [name, size, at, was, want] of pushed) {
    it.effect(`moves one that lies over a pinned one ${name}`, () =>
      Effect.gen(function*() {
        const rules = [pin("a", { x: 0, y: 0 }), pin("b", at), { _tag: "Near", targets: ["a", "b"], gap: -55 } as const]
        const two = graph("TB", "a b", "", { rules, sizes: { a: size, b: size }, previous: { a: [0, 0], b: was } })
        const got = yield* places(Layout.stress, two)
        expect(got["a"]).toEqual([0, 0])
        expect(got["b"]?.[0]).toBeCloseTo(want[0], 6)
        expect(got["b"]?.[1]).toBeCloseTo(want[1], 6)
      }))
  }

  // b is between a, at 0, and c, at 400. No line joins it to c, which asks for 200 px, so for 200. A pull weighs one over
  // the square of its length, and a Near rule's four times that.
  const pulled: ReadonlyArray<readonly [string, string, ReadonlyArray<Layout.Rule>, number]> = [
    ["a line of 100 px four times as much as one of 200", "a>b", [], (4 * 100 + 200) / 5],
    ["a Near rule of 80 px 25 times as much", "", [{ _tag: "Near", targets: ["a", "b"] }], (25 * 80 + 200) / 26]
  ]
  for (const [name, lines, rules, want] of pulled) {
    it.effect(`weighs ${name}`, () =>
      Effect.gen(function*() {
        const three = graph("TB", "a c b", lines, {
          rules: [pin("a", { x: 0, y: 0 }), pin("c", { x: 400, y: 0 }), pin("b", { y: 0 }), ...rules],
          previous: { a: [0, 0], c: [400, 0], b: [100, 0] }
        })
        expect((yield* places(Layout.stress, three))["b"]?.[0]).toBeCloseTo(want, 3)
      }))
  }

  const line = (at?: "start" | "center" | "end"): Layout.Rule => ({
    _tag: "Align",
    targets: ["b", "c", "a"],
    axis: "x",
    ...(at && { at })
  })
  // a is 100 wide from 250 to 350; b is 60 wide and c 20.
  const lined: ReadonlyArray<readonly [string, Layout.Rule, number, number]> = [
    ["starts", line("start"), 280, 260],
    ["middles", line("center"), 300, 300],
    ["middles when it does not say", line(), 300, 300],
    ["ends", line("end"), 320, 340]
  ]
  for (const [name, rule, b, c] of lined) {
    it.effect(`lines parts up by their ${name}, with the pinned one of them`, () =>
      Effect.gen(function*() {
        const sizes: Record.ReadonlyRecord<string, Pair> = { a: [100, 20], c: [20, 20] }
        const at = yield* places(
          Layout.stress,
          graph("TB", "a b c", "a>b b>c", { rules: [pin("a", { x: 300 }), rule], sizes })
        )
        expect([at["a"]?.[0], at["b"]?.[0], at["c"]?.[0]]).toEqual([300, b, c])
      }))
  }

  it.effect("spaces parts evenly between the outermost two, which stay", () =>
    Effect.gen(function*() {
      const spread: Layout.Rule = { _tag: "Distribute", targets: ["d", "a", "b", "c"], axis: "x" }
      const rules = [pin("a", { x: 0, y: 0 }), pin("d", { x: 600, y: 0 }), spread]
      const at = yield* places(Layout.stress, graph("TB", "a b c d", "a>b b>c c>d", { rules }))
      expect(Array.map(["a", "b", "c", "d"], (id) => at[id]?.[0])).toEqual([0, 200, 400, 600])
    }))

  it.effect("keeps a gap by moving both parts half of what is short, or the free one all of it", () =>
    Effect.gen(function*() {
      const gap: Layout.Rule = { _tag: "Gap", from: "a", to: "b", axis: "x", min: 250 }
      const two = (rules: ReadonlyArray<Layout.Rule>) => places(Layout.stress, graph("TB", "a b", "a>b", { rules }))
      const free = yield* two([gap])
      expect((free["b"]?.[0] ?? NaN) - (free["a"]?.[0] ?? NaN)).toBeCloseTo(250, 6)
      expect(yield* two([pin("a", { x: 40, y: 0 }), pin("b", { y: 0 }), gap])).toEqual({ a: [40, 0], b: [290, 0] })
      expect(yield* two([pin("b", { x: 40, y: 0 }), pin("a", { y: 0 }), gap])).toEqual({ a: [-210, 0], b: [40, 0] })
    }))
})

describe("a stress placement that starts from the last scene", () => {
  it.effect("keeps every part where it was when nothing changed", () =>
    Effect.gen(function*() {
      // From nothing b would be down and to the left of a.
      const previous: Record.ReadonlyRecord<string, Pair> = { a: [30, 10], b: [130, 10] }
      expect(yield* places(Layout.stress, graph("TB", "a b", "a>b", { previous }))).toEqual(previous)
    }))

  it.effect("moves parts apart along the way they were", () =>
    Effect.gen(function*() {
      const previous: Record.ReadonlyRecord<string, Pair> = { a: [30, 10], b: [30, 60] }
      expect(yield* places(Layout.stress, graph("TB", "a b", "a>b", { previous }))).toEqual({
        a: [30, 10],
        b: [30, 110]
      })
    }))

  it.effect("moves parts that were at one place apart across, the first to the left", () =>
    Effect.gen(function*() {
      const previous: Record.ReadonlyRecord<string, Pair> = { a: [50, 50], b: [50, 50] }
      expect(yield* places(Layout.stress, graph("TB", "a b", "a>b", { previous }))).toEqual({
        a: [30, 10],
        b: [130, 10]
      })
    }))

  it.effect("draws the same from a last scene that was further along", () =>
    Effect.gen(function*() {
      const previous: Record.ReadonlyRecord<string, Pair> = { a: [530, 310], b: [630, 310] }
      expect(yield* places(Layout.stress, graph("TB", "a b", "a>b", { previous }))).toEqual({
        a: [30, 10],
        b: [130, 10]
      })
    }))

  it.effect("starts a new part at the one it is joined to, and moves it on in line with the rest", () =>
    Effect.gen(function*() {
      const previous: Record.ReadonlyRecord<string, Pair> = { a: [30, 10], b: [130, 10] }
      const at = yield* placesFrom(Layout.stress, graph("TB", "a b c", "a>b b>c", { previous }), "a")
      expect(Array.map(["a", "b", "c"], (id) => at[id]?.[1])).toEqual([0, 0, 0])
      expect(Array.map(["a", "b", "c"], (id) => Math.round(at[id]?.[0] ?? NaN))).toEqual([0, 100, 200])
    }))

  // The lines a new part has to itself and to a part that is not there say nothing of where it starts.
  for (const more of ["", " c>c c>nobody nobody>c"]) {
    it.effect(`starts a new part half way between the two it is joined to${more && ", with odd lines"}`, () =>
      Effect.gen(function*() {
        // That is a line's length from both, so nothing has to move.
        const previous: Record.ReadonlyRecord<string, Pair> = { a: [30, 10], b: [30, 210] }
        const at = yield* placesFrom(Layout.stress, graph("TB", "a b c", `a>c c>b${more}`, { previous }), "a")
        expect(at).toEqual({ a: [0, 0], b: [0, 200], c: [0, 100] })
      }))
  }

  it.effect("starts a new part that nothing joins right of the rest, at their top", () =>
    Effect.gen(function*() {
      const previous: Record.ReadonlyRecord<string, Pair> = { a: [30, 10], b: [30, 110] }
      const at = yield* places(Layout.stress, graph("TB", "a b z", "a>b", { previous }))
      const [a, b, z] = Array.map(["a", "b", "z"], (id) => at[id] ?? [NaN, NaN])
      expect((z?.[0] ?? NaN) - Math.max(a?.[0] ?? NaN, b?.[0] ?? NaN)).toBeGreaterThan(100)
      expect(b?.[1]).toBeGreaterThan(a?.[1] ?? NaN)
    }))

  it.effect("starts from nothing when fewer than two parts were in it", () =>
    Effect.gen(function*() {
      const two = graph("TB", "a b", "a>b", { previous: { a: [500, 500] } })
      expect(yield* places(Layout.stress, two)).toEqual(yield* places(Layout.stress, graph("TB", "a b", "a>b")))
    }))
})
