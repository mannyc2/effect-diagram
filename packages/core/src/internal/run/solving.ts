/**
 * A drawing's graphs placed by the `Solver` in context: each graph the drawing asks an engine to place, read as the
 * contract's request (`requestOf`), and the solver's answer read back as the placement the drawing paints
 * (`placementOf`). Only what the contract can say travels: a pin on both axes, an order across the flow, a rank, a
 * line end's side (a port on its node, its node's ports fixed) and where the nodes were before; the engine a drawing
 * meets in place of its own honours only those of its rules the solver honours. A group's padding and label, an edge's
 * `minlen`, the spacing between lines and any other rule have no place in a request, and a route comes back straight.
 */
import type * as Layout from "@effect-diagram/layout/Layout"
import type * as Solver from "@effect-diagram/scene/Solver"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Predicate from "effect/Predicate"

/** The rule tags a request can carry, each as the contract's tag for it (a `Port` rule travels as ports). */
const CARRIED: ReadonlyMap<string, string> = /*#__PURE__*/ new Map([
  ["Pin", "Pin"],
  ["Order", "Order"],
  ["Rank", "Rank"],
  ["Port", "PortConstraint"]
])

/** The contract's tag for a graph's rule tag, if a request can carry it. */
const contractTag = (tag: string): string | undefined => CARRIED.get(tag)

/** The tags of an engine's rules the solver honours too, and a request can carry. */
export const honoursOf = (
  engine: Layout.Engine,
  solver: Solver.Capabilities
): ReadonlyArray<Layout.Tag> => Array.filter(engine.honors, (tag) => solver.honours.has(contractTag(tag) ?? "\u0000"))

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

/** Each of a graph's rules a request carries as a rule, by its place in the graph's rules (a `Port` rule is ports). */
const carried = (graph: Layout.Graph) => {
  const sizes = new Map(Array.map(graph.nodes, (n) => [n.id, { width: n.width, height: n.height }] as const))
  return Array.map(graph.rules, (r) => contractRule(r, sizes, graph.form))
}

type Fixed = "top" | "right" | "bottom" | "left"
const AFTER: Readonly<Record<Layout.Direction, Fixed>> = { TB: "bottom", BT: "top", LR: "right", RL: "left" }
const BEFORE: Readonly<Record<Layout.Direction, Fixed>> = { TB: "top", BT: "bottom", LR: "left", RL: "right" }

/** A port side on the page: a flow-relative one turned with the direction (as the engines turn it), a fixed one kept. */
const fixedSide = (side: Layout.Side, dir: Layout.Direction): Fixed => {
  const across = dir === "TB" || dir === "BT"
  switch (side) {
    case "after":
      return AFTER[dir]
    case "before":
      return BEFORE[dir]
    case "start":
      return across ? "left" : "top"
    case "end":
      return across ? "right" : "bottom"
    default:
      return side
  }
}

/** A port a `Port` rule asks for, and where it comes among its node's ports. */
type Asked = Solver.PortSpec & { readonly rank: number }
const BY_RANK = /*#__PURE__*/ Order.mapInput(Order.Number, (q: Asked) => q.rank)
const portSpec = ({ id, side }: Asked): Solver.PortSpec => ({ id, side })

/**
 * A graph's `Port` rules as the contract's ports: each line end a rule names gets a port on its node, at the rule's
 * side, named for the line and the end (the first rule naming an end wins); a node's ports listed by the rules'
 * `order`, then as asked, and fixed: in that order (`"FIXED_ORDER"`) when a rule gave one, else to their sides.
 */
const portsOf = (graph: Layout.Graph) => {
  const edges = new Map(Array.map(graph.edges, (e) => [e.id, e] as const))
  const byNode = new Map<string, Array<Asked>>()
  const ordered = new Set<string>()
  const ends = new Set<string>()
  for (const r of graph.rules) {
    if (r._tag !== "Port") continue
    for (const line of idsOf(r.lines)) {
      const e = edges.get(line)
      if (e === undefined) continue
      for (const end of r.end === "both" ? ["from", "to"] : [r.end]) {
        const [id, node] = [`${line}:${end}`, end === "from" ? e.from : e.to]
        if (ends.has(id)) continue
        ends.add(id)
        if (r.order !== undefined) ordered.add(node)
        const all = byNode.get(node) ?? []
        byNode.set(node, [...all, { id, side: fixedSide(r.side, graph.direction), rank: r.order ?? Infinity }])
      }
    }
  }
  const ports = new Map(
    Array.map([...byNode], ([node, all]) => [node, Array.map(Array.sort(all, BY_RANK), portSpec)] as const)
  )
  const rules = Array.map([...byNode.keys()], (node): Solver.LayoutRule => ({
    _tag: "PortConstraint",
    node,
    mode: ordered.has(node) ? "FIXED_ORDER" : "FIXED_SIDE"
  }))
  return { ports, ends, rules }
}

/** Where a graph's nodes were before, as a placement of their boxes (no routes): a request's seed. */
const previousOf = (graph: Layout.Graph): Option.Option<Solver.Placed> => {
  const before = graph.previous
  if (before === undefined) return Option.none()
  const nodes: Record<string, Solver.PlacedNode> = {}
  let [width, height] = [0, 0]
  for (const n of graph.nodes) {
    const at = before.get(n.id)
    if (at === undefined) continue
    const box = { x: at.x - n.width / 2, y: at.y - n.height / 2, width: n.width, height: n.height }
    nodes[n.id] = { id: n.id, box }
    ;[width, height] = [Math.max(width, box.x + box.width), Math.max(height, box.y + box.height)]
  }
  return Option.some({ nodes, edges: {}, size: { width, height }, unhonored: [] })
}

/**
 * A graph as the contract's request, of the `kind` its engine is named: groups as nodes the members name as their
 * `parent`, edges with their labels' sizes, the rules a request can carry, and the spacing between nodes and ranks.
 */
export const requestOf = (kind: string, graph: Layout.Graph, spacing: Layout.Spacing): Solver.LayoutRequest => {
  const asked = portsOf(graph)
  const previous = previousOf(graph)
  return {
    kind,
    direction: graph.direction,
    nodes: [
      ...Array.map(graph.groups, (g) => ({ id: g.id, width: 0, height: 0, parent: g.parent })),
      ...Array.map(graph.nodes, (n) => ({
        id: n.id,
        width: n.width,
        height: n.height,
        parent: n.group,
        ...(asked.ports.has(n.id) ? { ports: asked.ports.get(n.id) } : {})
      }))
    ],
    edges: Array.map(graph.edges, (e) => ({
      id: e.id,
      from: e.from,
      to: e.to,
      labelSize: e.label,
      ...(asked.ends.has(`${e.id}:from`) ? { fromPort: `${e.id}:from` } : {}),
      ...(asked.ends.has(`${e.id}:to`) ? { toPort: `${e.id}:to` } : {})
    })),
    rules: [...Array.getSomes(carried(graph)), ...asked.rules],
    nodeSpacing: spacing.node,
    rankSpacing: spacing.rank,
    ...(Option.isSome(previous) ? { previous } : {})
  }
}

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
      (r, i) =>
        Array.contains(honours, r._tag) &&
        (missed.has(contractTag(r._tag) ?? r._tag) || (r._tag !== "Port" && Option.isNone(sent[i] ?? Option.none())))
    ),
    origin: { x: Math.min(0, placed.frame?.x ?? 0), y: Math.min(0, placed.frame?.y ?? 0) }
  }
}
