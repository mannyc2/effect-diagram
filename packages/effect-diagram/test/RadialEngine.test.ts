/**
 * The radial engine: the first node (or a `Rank` first) in the middle, the rest on rings by how many lines away they
 * are, children turned toward their parents, `Order` around a ring, `Rank` last and same, parts no line reaches on a
 * ring outside, and groups through the composer.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Kernel from "effect-diagram/Kernel"
import * as Layout from "effect-diagram/Layout"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"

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

const place = (graph: Layout.Graph) => Kernel.run(Layout.radial.run(graph, SPACING), "radial")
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
