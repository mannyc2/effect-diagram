/**
 * A drawing's graphs placed by the `Solver` in context: each graph the drawing asks an engine to place, read as the
 * contract's request (`requestOf`), and the solver's answer read back as the placement the drawing paints
 * (`placementOf`). Only the rules the contract can say travel (a pin on both axes, an order across the flow, a rank);
 * the engine a drawing meets in place of its own honours only those of them the solver honours.
 */
import type * as Layout from "@effect-diagram/layout/Layout"
import type * as Solver from "@effect-diagram/scene/Solver"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"

/** The rule tags a request can carry. */
const CARRIED: ReadonlySet<string> = /*#__PURE__*/ new Set(["Pin", "Order", "Rank"])

/** The tags of an engine's rules the solver honours too, and a request can carry. */
export const honoursOf = (
  engine: Layout.Engine,
  solver: Solver.Capabilities
): ReadonlyArray<Layout.Tag> => Array.filter(engine.honors, (tag) => CARRIED.has(tag) && solver.honours.has(tag))

/** Ids a rule names, once its selectors are expanded (a graph's are). */
const idsOf = (targets: Layout.Targets): ReadonlyArray<string> =>
  Array.isArray(targets) ? Array.filter(targets, Predicate.isString) : []

/** The contract's rule a graph's rule stands for: a pin on both axes made its box's corner, an order across, a rank. */
const contractRule = (
  rule: Layout.Rule,
  sizes: ReadonlyMap<string, Solver.Size>,
  form: string | undefined
): Option.Option<Solver.LayoutRule> => {
  switch (rule._tag) {
    case "Pin": {
      const size = sizes.get(rule.part)
      return rule.x === undefined || rule.y === undefined || size === undefined ||
          (rule.form !== undefined && rule.form !== form)
        ? Option.none()
        : Option.some({ _tag: "Pin", node: rule.part, at: { x: rule.x - size.width / 2, y: rule.y - size.height / 2 } })
    }
    case "Order":
      return rule.axis === "across" && rule.by === undefined
        ? Option.some({ _tag: "Order", nodes: idsOf(rule.targets) })
        : Option.none()
    case "Rank":
      return Option.some({
        _tag: "Rank",
        nodes: idsOf(rule.targets),
        relation: rule.rank === "same" ? "same" : rule.rank === "first" ? "min" : "max"
      })
    default:
      return Option.none()
  }
}

/** Each of a graph's rules a request carries, by its place in the graph's rules. */
const carried = (graph: Layout.Graph) => {
  const sizes = new Map(Array.map(graph.nodes, (n) => [n.id, { width: n.width, height: n.height }] as const))
  return Array.map(graph.rules, (r) => contractRule(r, sizes, graph.form))
}

/**
 * A graph as the contract's request, of the `kind` its engine is named: groups as nodes the members name as their
 * `parent`, edges with their labels' sizes, the rules a request can carry, and the spacing between nodes and ranks.
 */
export const requestOf = (kind: string, graph: Layout.Graph, spacing: Layout.Spacing): Solver.LayoutRequest => ({
  kind,
  direction: graph.direction,
  nodes: [
    ...Array.map(graph.groups, (g) => ({ id: g.id, width: 0, height: 0, parent: g.parent })),
    ...Array.map(graph.nodes, (n) => ({ id: n.id, width: n.width, height: n.height, parent: n.group }))
  ],
  edges: Array.map(graph.edges, (e) => ({ id: e.id, from: e.from, to: e.to, labelSize: e.label })),
  rules: Array.getSomes(carried(graph)),
  nodeSpacing: spacing.node,
  rankSpacing: spacing.rank
})

/** A polyline as flat cubic Bezier points, each segment straight: its start, then per segment two thirds and its end. */
const cubic = (points: ReadonlyArray<Solver.PlacedEdge["points"][number]>): Float64Array => {
  const out = new Float64Array(points.length === 0 ? 0 : 2 + 6 * (points.length - 1))
  Array.forEach(points, (q, i) => {
    const p = points[i - 1]
    if (p === undefined) return out.set([q.x, q.y], 0)
    const [dx, dy] = [q.x - p.x, q.y - p.y]
    out.set([p.x + dx / 3, p.y + dy / 3, p.x + 2 * dx / 3, p.y + 2 * dy / 3, q.x, q.y], 2 + 6 * (i - 1))
  })
  return out
}

/**
 * The solver's answer as the placement a drawing paints: each node at its box's centre, each group's box, each route
 * as straight cubic segments, each label's centre (`NaN` where the solver chose none), the content's size and where it
 * starts. A rule is unmet when the solver said its tag went unhonoured, or the request could not carry it.
 */
export const placementOf = (
  graph: Layout.Graph,
  placed: Solver.Placed,
  honours: ReadonlyArray<string>
): Layout.Placed => {
  const box = (id: string) => placed.nodes[id]?.box ?? { x: 0, y: 0, width: 0, height: 0 }
  const missed = new Set(placed.unhonored)
  const sent = carried(graph)
  return {
    width: placed.size.width,
    height: placed.size.height,
    x: Float64Array.from(graph.nodes, (n) => box(n.id).x + box(n.id).width / 2),
    y: Float64Array.from(graph.nodes, (n) => box(n.id).y + box(n.id).height / 2),
    routes: Array.map(graph.edges, (e) => cubic(placed.edges[e.id]?.points ?? [])),
    groups: Float64Array.from(Array.flatMap(graph.groups, (g) => {
      const b = box(g.id)
      return [b.x, b.y, b.width, b.height]
    })),
    labels: Float64Array.from(Array.flatMap(graph.edges, (e) => {
      const at = placed.edges[e.id]?.labelAt
      return at === undefined ? [NaN, NaN] : [at.x, at.y]
    })),
    unmet: Array.filter(
      graph.rules,
      (r, i) => Array.contains(honours, r._tag) && (missed.has(r._tag) || Option.isNone(sent[i] ?? Option.none()))
    ),
    origin: { x: Math.min(0, placed.frame?.x ?? 0), y: Math.min(0, placed.frame?.y ?? 0) }
  }
}
