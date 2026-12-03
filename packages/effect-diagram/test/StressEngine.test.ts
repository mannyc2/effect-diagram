/**
 * The stress engine: parts as far apart as the lines between them say, none overlapping, the same each run; pins
 * exact, Align (centres and edges), Distribute, Gap and Near met, a rule the pins leave no room for unmet; parts no
 * line joins placed apart; and groups through the composer.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Kernel from "effect-diagram/Kernel"
import * as Layout from "effect-diagram/Layout"
import * as Effect from "effect/Effect"

const SPACING: Layout.Spacing = { node: 10, rank: 30, edge: 12 }
const node = (id: string, width = 60, group?: string) => ({ id, width, height: 20, ...(group && { group }) })
const edge = (from: string, to: string) => ({ id: `${from}-${to}`, from, to })

/** A ring of six, a, b, c, d, e, f, with a spoke from a to the hub h. */
const ring = (rules: ReadonlyArray<Layout.Rule> = [], more: ReadonlyArray<string> = []): Layout.Graph => ({
  direction: "TB",
  nodes: ["a", "b", "c", "d", "e", "f", "h", ...more].map((id) => node(id, id === "c" ? 100 : 60)),
  edges: [...["a-b", "b-c", "c-d", "d-e", "e-f", "f-a", "a-h"].map((p) => edge(p[0] ?? "", p[2] ?? ""))],
  groups: [],
  rules
})

const place = (graph: Layout.Graph) => Effect.runSync(Kernel.run(Layout.stress.run(graph, SPACING), "stress"))
const at = (graph: Layout.Graph, placed: Layout.Placed, id: string) => {
  const i = graph.nodes.findIndex((n) => n.id === id)
  return { x: placed.x[i] ?? NaN, y: placed.y[i] ?? NaN, w: graph.nodes[i]?.width ?? 0, h: 20 }
}
const d = (graph: Layout.Graph, placed: Layout.Placed, a: string, b: string) =>
  Math.hypot(at(graph, placed, a).x - at(graph, placed, b).x, at(graph, placed, a).y - at(graph, placed, b).y)
const overlaps = (graph: Layout.Graph, placed: Layout.Placed) =>
  graph.nodes.flatMap((a, i) =>
    graph.nodes.slice(i + 1).flatMap((b) => {
      const [p, q] = [at(graph, placed, a.id), at(graph, placed, b.id)]
      return Math.abs(p.x - q.x) < (p.w + q.w) / 2 && Math.abs(p.y - q.y) < 20 ? [`${a.id}/${b.id}`] : []
    })
  )

describe("the stress engine", () => {
  it("sets parts as far apart as the lines between them, none overlapping, from the origin, the same each run", () => {
    const g = ring()
    const p = place(g)
    expect(d(g, p, "a", "b")).toBeLessThan(d(g, p, "a", "d"))
    expect(d(g, p, "a", "h")).toBeLessThan(d(g, p, "h", "d"))
    expect(overlaps(g, p)).toEqual([])
    expect(p.routes.length).toBe(g.edges.length)
    expect(p.routes.every((route) => route.length >= 8)).toBe(true)
    expect(Math.min(...g.nodes.map((n) => at(g, p, n.id).x - n.width / 2))).toBeCloseTo(0, 6)
    expect(Math.min(...g.nodes.map((n) => at(g, p, n.id).y - 10))).toBeCloseTo(0, 6)
    expect(p.unmet).toEqual([])
    expect(Array.from(place(g).x)).toEqual(Array.from(p.x))
  })

  it("keeps pins exactly, on one axis or both, the rest around them", () => {
    // The composer moves a whole drawing that reaches above or left of the origin, so pins hold relative to each other.
    const pins: ReadonlyArray<Layout.Rule> = [
      { _tag: "Pin", part: "d", x: 500, y: 300 },
      { _tag: "Pin", part: "a", x: 120, y: 100 },
      { _tag: "Pin", part: "c", y: 300 }
    ]
    const g = ring(pins)
    const p = place(g)
    const [a, c, d] = ["a", "c", "d"].map((id) => at(g, p, id))
    expect([(d?.x ?? 0) - (a?.x ?? 0), (d?.y ?? 0) - (a?.y ?? 0), (c?.y ?? 0) - (a?.y ?? 0)]).toEqual([380, 200, 200])
    expect(overlaps(g, p)).toEqual([])
    expect(p.unmet).toEqual([])
  })

  it("aligns centres and edges, distributes, keeps a gap and pulls near parts closer", () => {
    const rules: ReadonlyArray<Layout.Rule> = [
      { _tag: "Align", targets: ["a", "c", "e"], axis: "y" },
      { _tag: "Align", targets: ["b", "c"], axis: "x", at: "start" },
      { _tag: "Distribute", targets: ["d", "f", "h"], axis: "x" },
      { _tag: "Gap", from: "f", to: "b", axis: "x", min: 150 }
    ]
    const g = ring(rules)
    const p = place(g)
    const [a, b, c, e] = ["a", "b", "c", "e"].map((id) => at(g, p, id))
    expect(c?.y).toBeCloseTo(a?.y ?? NaN, 6)
    expect(e?.y).toBeCloseTo(a?.y ?? NaN, 6)
    expect((b?.x ?? 0) - 30).toBeCloseTo((c?.x ?? 0) - 50, 6)
    const xs = ["d", "f", "h"].map((id) => at(g, p, id).x).sort((m, n) => m - n)
    expect((xs[1] ?? 0) - (xs[0] ?? 0)).toBeCloseTo((xs[2] ?? 0) - (xs[1] ?? 0), 6)
    expect(at(g, p, "b").x - at(g, p, "f").x).toBeGreaterThanOrEqual(150 - 0.5)
    expect(p.unmet).toEqual([])
    const apart = ring([], ["x", "y"])
    const near = ring([{ _tag: "Near", targets: ["x", "y"], gap: 10 }], ["x", "y"])
    expect(d(near, place(near), "x", "y")).toBeLessThan(d(apart, place(apart), "x", "y"))
  })

  it("reports a rule the pins leave no room for as unmet, and places parts no line joins apart", () => {
    const align: Layout.Rule = { _tag: "Align", targets: ["a", "d"], axis: "y" }
    const gap: Layout.Rule = { _tag: "Gap", from: "a", to: "d", axis: "x", min: 100 }
    const pins: ReadonlyArray<Layout.Rule> = [
      { _tag: "Pin", part: "a", x: 0, y: 0 },
      { _tag: "Pin", part: "d", x: 50, y: 90 }
    ]
    expect(place(ring([...pins, align, gap])).unmet).toEqual([align, gap])
    const g = ring([], ["p", "q", "r"])
    const p = place(g)
    expect(overlaps(g, p)).toEqual([])
    expect(d(g, p, "p", "q")).toBeGreaterThan(SPACING.node)
  })

  it("lays a group out on its own through the composer, and nothing as nothing", () => {
    const g: Layout.Graph = {
      direction: "TB",
      nodes: [node("r"), node("s"), node("x", 60, "g"), node("y", 60, "g")],
      edges: [edge("r", "s"), edge("r", "x"), edge("x", "y")],
      groups: [{ id: "g", padding: 8 }],
      rules: []
    }
    const p = place(g)
    const [gx = 0, gy = 0, gw = 0, gh = 0] = Array.from(p.groups)
    for (const id of ["x", "y"]) {
      const n = at(g, p, id)
      expect(n.x - 30).toBeGreaterThanOrEqual(gx - 0.5)
      expect(n.x + 30).toBeLessThanOrEqual(gx + gw + 0.5)
      expect(n.y - 10).toBeGreaterThanOrEqual(gy - 0.5)
      expect(n.y + 10).toBeLessThanOrEqual(gy + gh + 0.5)
    }
    const s = at(g, p, "s")
    expect(s.x + 30 <= gx || s.x - 30 >= gx + gw || s.y + 10 <= gy || s.y - 10 >= gy + gh).toBe(true)
    const none = place({ direction: "TB", nodes: [], edges: [], groups: [], rules: [] })
    expect([none.width, none.height, none.x.length]).toEqual([0, 0, 0])
  })
})
