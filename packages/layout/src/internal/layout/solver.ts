/**
 * The solver contract (`Solver.Solver`, in the scene package) kept by this package's engines: a request read as a
 * graph and its spacing, an engine run in slices, its placement read back as boxes and polylines, what an engine
 * honestly supports, and the combinators that pick a solver by input or solve many requests at once.
 *
 * A request's node whose id another node names as its `parent` is a group, laid out round its members as the
 * composer lays groups out; an edge to or from a group has no route here (the built-in engines route node to node).
 */
import * as Kernel from "@effect-diagram/doc/Kernel"
import * as Solver from "@effect-diagram/scene/Solver"
import * as Array from "effect/Array"
import * as Cache from "effect/Cache"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Equal from "effect/Equal"
import * as Layer from "effect/Layer"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as Request from "effect/Request"
import * as RequestResolver from "effect/RequestResolver"
import type { EffectEngine, Engine, Graph, Placed, Rule, Spacing } from "./layoutTypes.ts"

/** Spacing a request leaves out: between nodes, between ranks, and between parallel lines. */
const NODE = 32
const RANK = 48
const EDGE = 16
/** Room a group keeps round its members. */
const PADDING = 16

/** A failure of a solver run, as the contract's typed error. */
const failure = (node: string, detail: string, reason: Solver.LayoutError["reason"] = "SolverFailed") =>
  new Solver.LayoutError({ reason, node, dimensions: [], owners: [], detail })

/** A parent cycle as the contract's `Cycle`: a group nests its members, so a cycle has no place to start. */
export const cycleError = (cycle: ReadonlyArray<string>) =>
  new Solver.LayoutError({
    reason: "Cycle",
    node: cycle[0] ?? "",
    dimensions: [],
    owners: cycle,
    detail: cycle.length === 1
      ? `"${cycle[0]}" is its own parent`
      : `each of ${Array.join(Array.map(cycle, (id) => `"${id}"`), ", ")} is inside the next, and the last in the first`
  })

/** Each node's parent, where the request has a node of that id: a node whose parent is absent goes to the root. */
export const parentsOf = (request: Solver.LayoutRequest): ReadonlyMap<string, string> => {
  const ids = new Set(Array.map(request.nodes, (n) => n.id))
  return new Map(
    Array.flatMap(request.nodes, (n) => n.parent !== undefined && ids.has(n.parent) ? [[n.id, n.parent] as const] : [])
  )
}

/** `id` and its ancestors, nearest first, up to the first that repeats or has no parent. */
const lineage = (
  parents: ReadonlyMap<string, string>,
  id: string,
  seen: ReadonlyArray<string> = []
): ReadonlyArray<string> => {
  const up = parents.get(id)
  const at: ReadonlyArray<string> = [...seen, id]
  return up === undefined || Array.contains(at, up) ? at : lineage(parents, up, at)
}

/** The first node in request order that is its own ancestor, with the nodes of its cycle in parent order. */
export const parentCycle = (request: Solver.LayoutRequest): Option.Option<ReadonlyArray<string>> => {
  const parents = parentsOf(request)
  return Array.findFirst(request.nodes, (n) => {
    const line = lineage(parents, n.id)
    const last = line[line.length - 1]
    return last !== undefined && parents.get(last) === n.id ? Option.some(line) : Option.none()
  })
}

/** Whether an engine waits (`EffectEngine`) rather than runs in slices (`Engine`). */
export const waits = (engine: Engine | EffectEngine): engine is EffectEngine => "effect" in engine

/**
 * What an engine supports, in the contract's terms: its own `capabilities` when it says them, else its `honors`, no
 * seeding, no reuse, and deterministic when its `meta` says so.
 */
export const capabilitiesOf = (engine: Engine | EffectEngine): Solver.Capabilities =>
  engine.capabilities ?? {
    // An engine that honours `Port` sides keeps a port's side: the contract's `PortConstraint`.
    honours: new Set([...engine.honors, ...(Array.contains(engine.honors, "Port") ? ["PortConstraint"] : [])]),
    interactive: false,
    incremental: false,
    deterministic: engine.meta?.deterministic ?? false
  }

/**
 * What several solvers support together, honestly for whichever of them answers: the rules all honour, seeding,
 * reuse and determinism only when all have them, and a node ceiling when any has one (the smallest).
 */
export const meet = (all: ReadonlyArray<Solver.Capabilities>): Solver.Capabilities => {
  const [first, ...rest] = all
  if (first === undefined) return { honours: new Set(), interactive: false, incremental: false, deterministic: true }
  const ceilings = Array.getSomes(Array.map(all, (c) => Option.fromNullishOr(c.maxNodes)))
  return {
    honours: new Set(Array.filter([...first.honours], (tag) => Array.every(rest, (c) => c.honours.has(tag)))),
    interactive: Array.every(all, (c) => c.interactive),
    incremental: Array.every(all, (c) => c.incremental),
    deterministic: Array.every(all, (c) => c.deterministic),
    ...Option.match(Array.head(ceilings), {
      onNone: () => ({}),
      onSome: (head) => ({ maxNodes: Array.reduce(ceilings, head, (a, b) => Math.min(a, b)) })
    })
  }
}

/** The layout rule a contract rule stands for: a pin's corner made its centre, an order across the flow, a rank. */
const ruleOf = (rule: Solver.LayoutRule, sizes: ReadonlyMap<string, Solver.Size>): Option.Option<Rule> => {
  switch (rule._tag) {
    case "Pin": {
      const size = sizes.get(rule.node) ?? { width: 0, height: 0 }
      return Option.some({
        _tag: "Pin",
        part: rule.node,
        x: rule.at.x + size.width / 2,
        y: rule.at.y + size.height / 2
      })
    }
    case "Order":
      return Option.some({ _tag: "Order", targets: rule.nodes, axis: "across" })
    case "Rank":
      return Option.some({
        _tag: "Rank",
        targets: rule.nodes,
        rank: rule.relation === "same" ? "same" : rule.relation === "min" ? "first" : "last"
      })
    case "PortConstraint":
      return Option.none()
  }
}

type PortSide = "top" | "right" | "bottom" | "left"

/** A port's fixed side: the one its spec names, none when it says `"auto"` or none. */
const sideOf = (port: Solver.PortSpec | undefined): Option.Option<PortSide> =>
  port === undefined || port.side === undefined || port.side === "auto" ? Option.none() : Option.some(port.side)

/** Each node's ports by id, and the side a line end at a port must leave by when its node's constraint fixes it. */
const portsOf = (request: Solver.LayoutRequest) => {
  const modes = new Map<string, string>()
  for (const r of request.rules ?? []) if (r._tag === "PortConstraint") modes.set(r.node, r.mode)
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
  const { fixed } = portsOf(request)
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

type Box = Solver.PlacedNode["box"]
type Point = { readonly x: number; readonly y: number }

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
  const { fixed, modes, specs } = portsOf(request)
  const ends = new Map<string, Point>()
  let kept = true
  const take = (node: string, port: string | undefined, p: Point | undefined) => {
    const key = `${node}\u0000${port}`
    if (port === undefined || p === undefined || ends.has(key)) return
    const box = nodes[node]?.box
    const side = fixed(node, port)
    if (box !== undefined && Option.isSome(side) && !onSide(box, side.value, p)) kept = false
    // The engines keep a port's side, not its offset: a fixed place it misses is a constraint unmet.
    const [offset, mode] = [specs.get(node)?.get(port)?.offset, modes.get(node)]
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
    const at: Record<string, Point> = {}
    for (const [port, spec] of ports) {
      const end = ends.get(`${id}\u0000${port}`)
      const side = Option.getOrUndefined(sideOf(spec))
      at[port] = end !== undefined && (side === undefined || onSide(node.box, side, end))
        ? end
        : sidePoint(node.box, side ?? "right", spec.offset)
    }
    nodes[id] = { ...node, ports: at }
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
  const sizes = new Map(Array.map(request.nodes, (n) => [n.id, { width: n.width, height: n.height }] as const))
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

/** Value at `i` of a typed array, `NaN` past its end. */
const at = (values: Float64Array | undefined, i: number): number => values?.[i] ?? globalThis.Number.NaN

/** A flat cubic Bezier's anchor points: its start, then each segment's end. */
const anchors = (route: Float64Array | undefined): ReadonlyArray<{ readonly x: number; readonly y: number }> => {
  const out: Array<{ readonly x: number; readonly y: number }> = []
  for (let i = 0; i + 1 < (route?.length ?? 0); i += 6) out.push({ x: at(route, i), y: at(route, i + 1) })
  return out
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
    const [cx, cy] = [at(placed.x, i), at(placed.y, i)]
    nodes[n.id] = { id: n.id, box: { x: cx - n.width / 2, y: cy - n.height / 2, width: n.width, height: n.height } }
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
    const [lx, ly] = [at(placed.labels, k * 2), at(placed.labels, k * 2 + 1)]
    edges[e.id] = {
      id: e.id,
      points: anchors(placed.routes[k]),
      ...(globalThis.Number.isFinite(lx) && globalThis.Number.isFinite(ly) ? { labelAt: { x: lx, y: ly } } : {})
    }
  })
  const kept = placePorts(request, nodes, edges)
  const asked = Array.dedupe(Array.map(request.rules ?? [], (r) => r._tag))
  const missed = new Set<string>([
    ...Array.map(placed.unmet, (r) => (r._tag === "Port" ? "PortConstraint" : r._tag)),
    ...(kept ? [] : ["PortConstraint"])
  ])
  const [ox, oy] = [placed.origin?.x ?? 0, placed.origin?.y ?? 0]
  return {
    nodes,
    edges,
    size: { width: placed.width, height: placed.height },
    frame: { x: ox, y: oy, width: placed.width - ox, height: placed.height - oy },
    unhonored: Array.filter(asked, (tag) => !honours.has(tag) || missed.has(tag))
  }
}

/** Runs an engine on a graph: in slices within the fiber's budget, or by waiting for it. */
const place = (engine: Engine | EffectEngine, read: Read, pool: ReadonlyArray<Engine>) =>
  waits(engine)
    ? engine.effect(read.graph, read.spacing)
    : Effect.flatMap(
      Kernel.Budget,
      (budget) =>
        Kernel.sliced(engine.run(read.graph, read.spacing, { engines: pool }), Kernel.limits(budget)).pipe(
          Effect.mapError((over) =>
            failure(
              engine.name,
              `${engine.name} ran past its budget (${over.over} of ${over.max} units)`,
              "NotConverged"
            )
          )
        )
    )

/**
 * A solver over engines: a request goes to the engine its `kind` names, else to the first. It says what all of them
 * support together (`meet`); each placement says which of its own rules its engine missed.
 */
export const solverOf = (
  engines: ReadonlyArray<Engine | EffectEngine>
): Context.Service.Shape<typeof Solver.Solver> => {
  const pool = Array.filter(engines, (e): e is Engine => !waits(e))
  return {
    capabilities: meet(Array.map(engines, capabilitiesOf)),
    solve: (request) => {
      const engine = Option.getOrUndefined(
        Option.orElse(Array.findFirst(engines, (e) => e.name === request.kind), () => Array.head(engines))
      )
      if (engine === undefined) return Effect.fail(failure(request.kind, "no engine to solve with", "Unresolved"))
      const cycle = parentCycle(request)
      if (Option.isSome(cycle)) return Effect.fail(cycleError(cycle.value))
      const r = read(request)
      const honours = capabilitiesOf(engine).honours
      return Effect.map(place(engine, r, pool), (placed) => placedOf(request, r.graph, placed, honours))
    }
  }
}

/** The solvers `Layout.layerBuiltins` built: the built-in engines in process. */
const builtinSolvers: WeakSet<object> = /*#__PURE__*/ new WeakSet()

/** Marks a solver as one `Layout.layerBuiltins` built, and gives it back. */
export const markBuiltins = <S extends Context.Service.Shape<typeof Solver.Solver>>(solver: S): S => {
  builtinSolvers.add(solver)
  return solver
}

/** Whether a solver is one `Layout.layerBuiltins` built. */
export const isBuiltins = (solver: Context.Service.Shape<typeof Solver.Solver>): boolean => builtinSolvers.has(solver)

/** One route of `route`: requests `when` holds for go to the solver its `layer` builds. */
export interface Route<E, R> {
  readonly when: (request: Solver.LayoutRequest) => boolean
  readonly layer: Layer.Layer<Solver.Solver, E, R>
}

/** The solver a layer builds, in the layer's scope. */
const built = <E, R>(layer: Layer.Layer<Solver.Solver, E, R>) =>
  Effect.map(Layer.build(layer), (context) => Context.get(context, Solver.Solver))

/**
 * Input routing: each route's layer built once, and every request sent to exactly one solver, the first route whose
 * `when` holds, else `otherwise`. Together they support what all of them do (`meet`).
 */
export const route = <E1, R1, E2, R2>(
  routes: ReadonlyArray<Route<E1, R1>>,
  otherwise: Layer.Layer<Solver.Solver, E2, R2>
): Layer.Layer<Solver.Solver, E1 | E2, R1 | R2> =>
  Layer.effect(
    Solver.Solver,
    Effect.gen(function*() {
      const solvers = yield* Effect.forEach(routes, (r) => Effect.map(built(r.layer), (s) => ({ when: r.when, s })), {
        concurrency: 1
      })
      const fallback = yield* built(otherwise)
      return Solver.Solver.of({
        capabilities: meet([...Array.map(solvers, (r) => r.s.capabilities), fallback.capabilities]),
        solve: (request) =>
          Option.match(Array.findFirst(solvers, (r) => r.when(request)), {
            onNone: () => fallback.solve(request),
            onSome: (r) => r.s.solve(request)
          })
      })
    })
  )

/**
 * The solver a layer builds, run at most once per distinct request: equal requests (`Equal.equals`, structural on
 * plain data), concurrent or later, share one solve (an `effect/Cache` of up to `capacity` placements).
 */
export const singlePass = <E, R>(
  layer: Layer.Layer<Solver.Solver, E, R>,
  capacity = 256
): Layer.Layer<Solver.Solver, E, R> =>
  Layer.effect(
    Solver.Solver,
    Effect.gen(function*() {
      const inner = yield* built(layer)
      const cache = yield* Cache.make({ capacity, lookup: (request: Solver.LayoutRequest) => inner.solve(request) })
      return Solver.Solver.of({
        capabilities: inner.capabilities,
        solve: (request) => Cache.get(cache, request)
      })
    })
  )

/** One solve as an `effect/Request`, so a resolver can gather solves into batches. */
class Solve extends Request.Class<
  { readonly request: Solver.LayoutRequest },
  Solver.Placed,
  Solver.LayoutError
> {}

/** How `solveAll` runs: how many distinct requests at once, and how many a batch gathers. */
export interface SolveAllOptions {
  /** Distinct requests in flight at once (default `"unbounded"`). */
  readonly concurrency?: number | "unbounded" | undefined
  /** At most this many solves to a batch (`RequestResolver.batchN`); absent, one batch of all in flight. */
  readonly batch?: number | undefined
}

/**
 * Solves many requests with the solver in context: the distinct ones (`Equal.equals`) concurrently, each once, gathered by a request
 * resolver into batches of at most `batch` whose solves run side by side, every request answered in order.
 */
export const solveAll: (
  requests: ReadonlyArray<Solver.LayoutRequest>,
  options?: SolveAllOptions
) => Effect.Effect<ReadonlyArray<Solver.Placed>, Solver.LayoutError, Solver.Solver> = /*#__PURE__*/ Effect.fn(
  "effect-diagram/Layout/solveAll"
)(function*(requests: ReadonlyArray<Solver.LayoutRequest>, options?: SolveAllOptions) {
  const solver = yield* Solver.Solver
  const each = RequestResolver.fromEffect((entry: Request.Entry<Solve>) => solver.solve(entry.request.request))
  const resolver = options?.batch === undefined ? each : RequestResolver.batchN(each, options.batch)
  const distinct = Array.dedupeWith(requests, Equal.equals)
  const solved = yield* Effect.forEach(distinct, (request) => Effect.request(new Solve({ request }), resolver), {
    concurrency: options?.concurrency ?? "unbounded"
  })
  return Array.getSomes(
    Array.map(
      requests,
      (request) =>
        Option.flatMap(Array.findFirstIndex(distinct, (d) => Equal.equals(d, request)), (i) => Array.get(solved, i))
    )
  )
})
