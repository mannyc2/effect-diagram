/**
 * The solver contract's request and answer (`Solver.LayoutRequest`, `Solver.Placed`, in the scene package) read both
 * ways. A solver over engines reads a request as the graph an engine places and that placement back as boxes and
 * polylines (`read`, `placedOf`); a drawing that meets a solver of another kind writes its graph as a request and reads
 * the solver's answer as the placement it paints (`requestOf`, `placementOf`).
 *
 * One rule table says what travels: a pin on both axes (a box's corner in a request, its centre in a graph), an order
 * across the flow, a rank, a line end's side (a port on its node, its node's ports fixed by a `PortConstraint`) and
 * where the nodes were before. A request's node whose id another node names as its `parent` is a group, laid out round
 * its members as the composer lays groups out. A group's padding and label, an edge's `minlen`, the spacing between
 * lines and any other rule have no place in a request, and a route a solver gives comes back straight.
 */
import * as Solver from "@effect-diagram/scene/Solver"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import type { Direction, Engine, Graph, Placed, Rule, Side, Spacing, Tag, Targets } from "./layoutTypes.ts"
import * as P from "./place.ts"

/** Spacing a request leaves out: between nodes, between ranks, and between parallel lines. */
const NODE = 32
const RANK = 48
const EDGE = 16
/** Room a group keeps round its members. */
const PADDING = 16

// ── The rule table ──────────────────────────────────────────────────────────

/** The rule tags a request can carry, each as the contract's tag for it (a `Port` rule travels as ports). */
const CARRIED: ReadonlyMap<string, string> = /*#__PURE__*/ new Map([
  ["Pin", "Pin"],
  ["Order", "Order"],
  ["Rank", "Rank"],
  ["Port", "PortConstraint"]
])

/** The contract's tag for a graph's rule tag, if a request can carry it. */
export const contractTag = (tag: string): string | undefined => CARRIED.get(tag)

/** A graph's `Rank` as the contract's relation, and back. */
const RELATION = { same: "same", first: "min", last: "max" } as const
const RANK_OF = { same: "same", min: "first", max: "last" } as const

/** Ids a rule names, once its selectors are expanded (a graph's are). */
const idsOf = (targets: Targets): ReadonlyArray<string> =>
  Array.isArray(targets) ? Array.filter(targets, Predicate.isString) : []

/** A contract rule's variants, told apart by tag; the matchers are taken from the proxy once. */
const { $is: isContractRule, $match: matchContractRule } = /*#__PURE__*/ Data.taggedEnum<Solver.LayoutRule>()
const isPortConstraint = /*#__PURE__*/ isContractRule("PortConstraint")

/** The layout rule a contract rule stands for: a pin's corner made its centre, an order across the flow, a rank. */
const ruleOf = (rule: Solver.LayoutRule, sizes: ReadonlyMap<string, Solver.Size>): Option.Option<Rule> =>
  matchContractRule(rule, {
    Pin: (rule): Option.Option<Rule> => {
      const size = sizes.get(rule.node) ?? { width: 0, height: 0 }
      return Option.some({
        _tag: "Pin",
        part: rule.node,
        x: rule.at.x + size.width / 2,
        y: rule.at.y + size.height / 2
      })
    },
    Order: (rule): Option.Option<Rule> => Option.some({ _tag: "Order", targets: rule.nodes, axis: "across" }),
    Rank: (rule): Option.Option<Rule> =>
      Option.some({ _tag: "Rank", targets: rule.nodes, rank: RANK_OF[rule.relation] }),
    PortConstraint: (): Option.Option<Rule> => Option.none()
  })

/** The contract's rule a graph's rule stands for: a pin on both axes made its box's corner, an order across, a rank. */
const contractRule = (
  rule: Rule,
  sizes: ReadonlyMap<string, Solver.Size>,
  form: string | undefined
): Option.Option<Solver.LayoutRule> => {
  if (P.isPin(rule)) {
    const size = sizes.get(rule.part)
    return rule.x === undefined || rule.y === undefined || size === undefined ||
        (rule.form !== undefined && rule.form !== form)
      ? Option.none()
      : Option.some({ _tag: "Pin", node: rule.part, at: { x: rule.x - size.width / 2, y: rule.y - size.height / 2 } })
  }
  if (P.isOrder(rule)) {
    return rule.axis === "across" && rule.by === undefined
      ? Option.some({ _tag: "Order", nodes: idsOf(rule.targets) })
      : Option.none()
  }
  if (P.isRank(rule)) return Option.some({ _tag: "Rank", nodes: idsOf(rule.targets), relation: RELATION[rule.rank] })
  return Option.none()
}

/** Each node's size, by id. */
const sizesOf = (nodes: ReadonlyArray<{ readonly id: string; readonly width: number; readonly height: number }>) =>
  new Map(Array.map(nodes, (n) => [n.id, { width: n.width, height: n.height }] as const))

/** Each of a graph's rules a request carries as a rule, by its place in the graph's rules (a `Port` rule is ports). */
const carried = (graph: Graph) => {
  const sizes = sizesOf(graph.nodes)
  return Array.map(graph.rules, (r) => contractRule(r, sizes, graph.form))
}

// ── Boxes, sides and routes ─────────────────────────────────────────────────

type Box = Solver.PlacedNode["box"]
type Point = { readonly x: number; readonly y: number }
type PortSide = "top" | "right" | "bottom" | "left"

/** A box of a size round a centre. */
const boxAround = (centre: Point, size: Solver.Size): Box => ({
  x: centre.x - size.width / 2,
  y: centre.y - size.height / 2,
  width: size.width,
  height: size.height
})

/** The point on a box's side at `offset` along it (its middle without one), held to the side. */
const sidePoint = (box: Box, side: PortSide, offset: number | undefined): Point => {
  const along = (length: number) => Number.clamp(offset ?? length / 2, { minimum: 0, maximum: length })
  switch (side) {
    case "top":
      return { x: box.x + along(box.width), y: box.y }
    case "bottom":
      return { x: box.x + along(box.width), y: box.y + box.height }
    case "left":
      return { x: box.x, y: box.y + along(box.height) }
    case "right":
      return { x: box.x + box.width, y: box.y + along(box.height) }
  }
}

/** Whether a point lies on a box's side, within a hair. */
const onSide = (box: Box, side: PortSide, p: Point): boolean => {
  const hair = 1e-6
  const within = (v: number, lo: number, hi: number) => Number.between(v, { minimum: lo - hair, maximum: hi + hair })
  switch (side) {
    case "top":
      return Math.abs(p.y - box.y) <= hair && within(p.x, box.x, box.x + box.width)
    case "bottom":
      return Math.abs(p.y - box.y - box.height) <= hair && within(p.x, box.x, box.x + box.width)
    case "left":
      return Math.abs(p.x - box.x) <= hair && within(p.y, box.y, box.y + box.height)
    case "right":
      return Math.abs(p.x - box.x - box.width) <= hair && within(p.y, box.y, box.y + box.height)
  }
}

/** Value at `i` of a typed array, `NaN` past its end. */
const at = (values: Float64Array | undefined, i: number): number => values?.[i] ?? globalThis.Number.NaN

/** A flat cubic Bezier's anchor points: its start, then each segment's end. */
const anchors = (route: Float64Array | undefined): ReadonlyArray<Point> => {
  const out: Array<Point> = []
  for (let i = 0; i + 1 < (route?.length ?? 0); i += 6) out.push({ x: at(route, i), y: at(route, i + 1) })
  return out
}

/** A polyline as flat cubic Bezier points, each segment straight: its start, then per segment two thirds and its end. */
const cubic = (points: ReadonlyArray<Point>): Float64Array => {
  const out = new Float64Array(points.length === 0 ? 0 : 2 + 6 * (points.length - 1))
  Array.forEach(points, (q, i) => {
    const p = points[i - 1]
    if (p === undefined) return out.set([q.x, q.y], 0)
    const dx = q.x - p.x
    const dy = q.y - p.y
    out.set([p.x + dx / 3, p.y + dy / 3, p.x + 2 * dx / 3, p.y + 2 * dy / 3, q.x, q.y], 2 + 6 * (i - 1))
  })
  return out
}

// ── A request read as a graph, and a placement read back (a solver over engines) ──

/** A port's fixed side: the one its spec names, none when it says `"auto"` or none. */
const sideOf = (port: Solver.PortSpec | undefined): Option.Option<PortSide> =>
  port === undefined || port.side === undefined || port.side === "auto" ? Option.none() : Option.some(port.side)

/** Each node's ports by id, and the side a line end at a port must leave by when its node's constraint fixes it. */
const requestPorts = (request: Solver.LayoutRequest) => {
  const modes = new Map<string, string>()
  for (const r of request.rules ?? []) if (isPortConstraint(r)) modes.set(r.node, r.mode)
  const specs = new Map<string, ReadonlyMap<string, Solver.PortSpec>>(
    Array.map(request.nodes, (n) => [n.id, new Map(Array.map(n.ports ?? [], (q) => [q.id, q] as const))] as const)
  )
  const fixed = (node: string, port: string | undefined): Option.Option<PortSide> =>
    port === undefined || (modes.get(node) ?? "FREE") === "FREE" ? Option.none() : sideOf(specs.get(node)?.get(port))
  return { specs, fixed, modes }
}

/**
 * The layout's `Port` rules a request's ports ask for: each line end at a port of a node whose `PortConstraint` fixes
 * its ports (any mode but `"FREE"`) leaves by the port's side, in the order the lines are given.
 */
const portRules = (request: Solver.LayoutRequest, isLeaf: ReadonlySet<string>): ReadonlyArray<Rule> => {
  const { fixed } = requestPorts(request)
  return Array.flatMap(request.edges, (e, order) => {
    if (!isLeaf.has(e.from) || !isLeaf.has(e.to)) return []
    const ends: ReadonlyArray<readonly ["from" | "to", Option.Option<PortSide>]> = [
      ["from", fixed(e.from, e.fromPort)],
      ["to", fixed(e.to, e.toPort)]
    ]
    return Array.flatMap(ends, ([end, side]): ReadonlyArray<Rule> =>
      Option.match(side, {
        onNone: () => [],
        onSome: (side) => [{ _tag: "Port", lines: [e.id], end, side, order }]
      }))
  })
}

/**
 * Each node's declared ports as first-class anchors, written into `nodes`: a port a line uses sits where its route
 * meets the node; one no routed line uses, on its side at its offset (the right side's middle for `"auto"`). Says
 * whether every port a constraint fixes kept its side.
 */
const placePorts = (
  request: Solver.LayoutRequest,
  nodes: Record<string, Solver.PlacedNode>,
  edges: Readonly<Record<string, Solver.PlacedEdge>>
): boolean => {
  const { fixed, modes, specs } = requestPorts(request)
  const ends = new Map<string, Point>()
  let kept = true
  const take = (node: string, port: string | undefined, p: Point | undefined) => {
    const key = `${node}\u0000${port}`
    if (port === undefined || p === undefined || ends.has(key)) return
    const box = nodes[node]?.box
    const side = fixed(node, port)
    if (box !== undefined && Option.isSome(side) && !onSide(box, side.value, p)) kept = false
    // The engines keep a port's side, not its offset: a fixed place it misses is a constraint unmet.
    const offset = specs.get(node)?.get(port)?.offset
    const mode = modes.get(node)
    if (
      box !== undefined && Option.isSome(side) && offset !== undefined &&
      (mode === "FIXED_POS" || mode === "FIXED_RATIO")
    ) {
      const want = sidePoint(box, side.value, offset)
      if (Math.hypot(want.x - p.x, want.y - p.y) > 1e-6) kept = false
    }
    ends.set(key, p)
  }
  for (const e of request.edges) {
    const points = edges[e.id]?.points ?? []
    take(e.from, e.fromPort, points[0])
    take(e.to, e.toPort, points[points.length - 1])
  }
  for (const [id, ports] of specs) {
    const node = nodes[id]
    if (node === undefined || ports.size === 0) continue
    const placed: Record<string, Point> = {}
    for (const [port, spec] of ports) {
      const end = ends.get(`${id}\u0000${port}`)
      const side = Option.getOrUndefined(sideOf(spec))
      placed[port] = end !== undefined && (side === undefined || onSide(node.box, side, end))
        ? end
        : sidePoint(node.box, side ?? "right", spec.offset)
    }
    nodes[id] = { ...node, ports: placed }
  }
  return kept
}

/** A request as the graph an engine places, and its spacing. */
export interface Read {
  readonly graph: Graph
  readonly spacing: Spacing
  /** The ids of the request's nodes that are groups (another node names them as its parent). */
  readonly groups: ReadonlySet<string>
}

/** Reads a request as a graph: its groups (nodes others name as their parent), nodes, edges, rules and seeds. */
export const read = (request: Solver.LayoutRequest): Read => {
  const groups = new Set(Array.flatMap(request.nodes, (n) => (n.parent === undefined ? [] : [n.parent])))
  const sizes = sizesOf(request.nodes)
  const leaves = Array.filter(request.nodes, (n) => !groups.has(n.id))
  const isLeaf = new Set(Array.map(leaves, (n) => n.id))
  const previous = Option.match(request.previous ?? Option.none(), {
    onNone: () => undefined,
    onSome: (placed) =>
      new Map(
        Array.map(Record.values(placed.nodes), (p) =>
          [p.id, { x: p.box.x + p.box.width / 2, y: p.box.y + p.box.height / 2 }] as const)
      )
  })
  const graph: Graph = {
    direction: request.direction ?? "TB",
    nodes: Array.map(leaves, (n) => ({
      id: n.id,
      width: n.width,
      height: n.height,
      ...(n.parent === undefined ? {} : { group: n.parent })
    })),
    edges: Array.map(
      Array.filter(request.edges, (e) => isLeaf.has(e.from) && isLeaf.has(e.to)),
      (e) => ({ id: e.id, from: e.from, to: e.to, ...(e.labelSize === undefined ? {} : { label: e.labelSize }) })
    ),
    groups: Array.map(
      Array.filter(request.nodes, (n) => groups.has(n.id)),
      (n) => ({ id: n.id, padding: PADDING, ...(n.parent === undefined ? {} : { parent: n.parent }) })
    ),
    rules: [...Array.getSomes(Array.map(request.rules ?? [], (r) => ruleOf(r, sizes))), ...portRules(request, isLeaf)],
    ...(previous === undefined ? {} : { previous })
  }
  return {
    graph,
    spacing: { node: request.nodeSpacing ?? NODE, rank: request.rankSpacing ?? RANK, edge: EDGE },
    groups
  }
}

/**
 * A placement read back in the contract's terms: each node's box from its centre, each group's box, each routed
 * edge's anchor points and label centre, the content size, and the request's rule tags the engine did not honour or
 * could not meet.
 */
export const placedOf = (
  request: Solver.LayoutRequest,
  graph: Graph,
  placed: Placed,
  honours: ReadonlySet<string>
): Solver.Placed => {
  const nodes: Record<string, Solver.PlacedNode> = {}
  Array.forEach(graph.nodes, (n, i) => {
    nodes[n.id] = { id: n.id, box: boxAround({ x: at(placed.x, i), y: at(placed.y, i) }, n) }
  })
  Array.forEach(graph.groups, (g, i) => {
    nodes[g.id] = {
      id: g.id,
      box: {
        x: at(placed.groups, i * 4),
        y: at(placed.groups, i * 4 + 1),
        width: at(placed.groups, i * 4 + 2),
        height: at(placed.groups, i * 4 + 3)
      }
    }
  })
  const edges: Record<string, Solver.PlacedEdge> = {}
  Array.forEach(graph.edges, (e, k) => {
    const lx = at(placed.labels, k * 2)
    const ly = at(placed.labels, k * 2 + 1)
    edges[e.id] = {
      id: e.id,
      points: anchors(placed.routes[k]),
      ...(globalThis.Number.isFinite(lx) && globalThis.Number.isFinite(ly) ? { labelAt: { x: lx, y: ly } } : {})
    }
  })
  const kept = placePorts(request, nodes, edges)
  const asked = Array.dedupe(Array.map(request.rules ?? [], (r) => r._tag))
  const missed = new Set<string>([
    ...Array.map(placed.unmet, (r) => contractTag(r._tag) ?? r._tag),
    ...(kept ? [] : ["PortConstraint"])
  ])
  const ox = placed.origin?.x ?? 0
  const oy = placed.origin?.y ?? 0
  return {
    nodes,
    edges,
    size: { width: placed.width, height: placed.height },
    frame: { x: ox, y: oy, width: placed.width - ox, height: placed.height - oy },
    unhonored: Array.filter(asked, (tag) => !honours.has(tag) || missed.has(tag))
  }
}

// ── A graph written as a request, and the answer read as a placement (a draw under a solver) ──

/** The tags of an engine's rules the solver honours too, and a request can carry. */
export const honoursOf = (engine: Engine, solver: Solver.Capabilities): ReadonlyArray<Tag> =>
  Array.filter(engine.honors, (tag) => solver.honours.has(contractTag(tag) ?? "\u0000"))

const AFTER: Readonly<Record<Direction, PortSide>> = { TB: "bottom", BT: "top", LR: "right", RL: "left" }
const BEFORE: Readonly<Record<Direction, PortSide>> = { TB: "top", BT: "bottom", LR: "left", RL: "right" }

/** A port side on the page: a flow-relative one turned with the direction (as the engines turn it), a fixed one kept. */
const fixedSide = (side: Side, dir: Direction): PortSide => {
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
const graphPorts = (graph: Graph) => {
  const edges = new Map(Array.map(graph.edges, (e) => [e.id, e] as const))
  const byNode = new Map<string, Array<Asked>>()
  const ordered = new Set<string>()
  const ends = new Set<string>()
  const ask = (r: Extract<Rule, { readonly _tag: "Port" }>, line: string, end: "from" | "to", node: string) => {
    const id = `${line}:${end}`
    if (ends.has(id)) return
    ends.add(id)
    if (r.order !== undefined) ordered.add(node)
    const all = byNode.get(node) ?? []
    byNode.set(node, [...all, { id, side: fixedSide(r.side, graph.direction), rank: r.order ?? Infinity }])
  }
  for (const r of graph.rules) {
    if (!P.isPort(r)) continue
    for (const line of idsOf(r.lines)) {
      const e = edges.get(line)
      if (e === undefined) continue
      for (const end of r.end === "both" ? (["from", "to"] as const) : [r.end]) {
        ask(r, line, end, end === "from" ? e.from : e.to)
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
const previousOf = (graph: Graph): Option.Option<Solver.Placed> => {
  const before = graph.previous
  if (before === undefined) return Option.none()
  const nodes: Record<string, Solver.PlacedNode> = {}
  let width = 0
  let height = 0
  for (const n of graph.nodes) {
    const centre = before.get(n.id)
    if (centre === undefined) continue
    const box = boxAround(centre, n)
    nodes[n.id] = { id: n.id, box }
    width = Math.max(width, box.x + box.width)
    height = Math.max(height, box.y + box.height)
  }
  return Option.some({ nodes, edges: {}, size: { width, height }, unhonored: [] })
}

/**
 * A graph as the contract's request, of the `kind` its engine is named: groups as nodes the members name as their
 * `parent`, edges with their labels' sizes, the rules a request can carry, and the spacing between nodes and ranks.
 */
export const requestOf = (kind: string, graph: Graph, spacing: Spacing): Solver.LayoutRequest => {
  const asked = graphPorts(graph)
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

/**
 * The solver's answer as the placement a drawing paints: each node at its box's centre, each group's box, each route
 * as straight cubic segments, each label's centre (`NaN` where the solver chose none), the content's size and where it
 * starts. A rule is unmet when the solver said its tag went unhonoured, or the request could not carry it.
 */
export const placementOf = (graph: Graph, placed: Solver.Placed, honours: ReadonlyArray<string>): Placed => {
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
      const label = placed.edges[e.id]?.labelAt
      return label === undefined ? [NaN, NaN] : [label.x, label.y]
    })),
    unmet: Array.filter(
      graph.rules,
      (r, i) =>
        Array.contains(honours, r._tag) &&
        (missed.has(contractTag(r._tag) ?? r._tag) || (!P.isPort(r) && Option.isNone(sent[i] ?? Option.none())))
    ),
    origin: { x: Math.min(0, placed.frame?.x ?? 0), y: Math.min(0, placed.frame?.y ?? 0) }
  }
}
