/**
 * The tree engine: tidy trees along LR and RL with ports that grow a branch backwards, the indented outline for TB
 * and BT, `Order` among children, lines that are not tree lines, and groups through the composer.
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
const tree = (direction: Layout.Direction, rules: ReadonlyArray<Layout.Rule> = []): Layout.Graph => ({
  direction,
  nodes: Array.map(["r", "a", "a1", "a2", "b", "c", "c1"], (id) => node(id)),
  edges: [edge("r", "a"), edge("a", "a1"), edge("a", "a2"), edge("r", "b"), edge("r", "c"), edge("c", "c1")],
  groups: [],
  rules
})

const place = (graph: Layout.Graph, engine = Layout.tree) => Kernel.run(engine.run(graph, SPACING), engine.name)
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
