/**
 * The solver contract kept by ELK (the Eclipse Layout Kernel, as elkjs): a request written as ELK's JSON graph, with
 * every coordinate in the root's frame, and its answer decoded back (`effect/Schema`, no casts) as boxes, polylines,
 * label centres and port places.
 */
import * as Solver from "@effect-diagram/scene/Solver"
import * as Array from "effect/Array"
import type * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"

/** What a solve needs of ELK: elkjs's `layout`, in process or behind a worker. */
export interface Api {
  layout(graph: unknown): PromiseLike<unknown>
}

/** ELK's algorithm for a request's `kind`: an ELK name as given, else the nearest, else layered. */
const ALGORITHMS: Readonly<Record<string, string>> = {
  layered: "layered",
  tree: "mrtree",
  mrtree: "mrtree",
  radial: "radial",
  stress: "stress",
  force: "force",
  grid: "rectpacking",
  rectpacking: "rectpacking",
  box: "box",
  manual: "fixed",
  fixed: "fixed"
}

const DIRECTIONS = { TB: "DOWN", BT: "UP", LR: "RIGHT", RL: "LEFT" } as const
const SIDES = { top: "NORTH", right: "EAST", bottom: "SOUTH", left: "WEST" } as const

/** The tags ELK meets exactly as the contract defines them. */
export const capabilities: Solver.Capabilities = {
  honours: /*#__PURE__*/ new Set(["PortConstraint"]),
  interactive: true,
  incremental: false,
  deterministic: true
}

/** A port's id in ELK's graph, where port ids are global. */
const portId = (node: string, port: string): string => `${node}\u0000${port}`

interface Out {
  readonly id: string
  readonly x?: number | undefined
  readonly y?: number | undefined
  readonly width?: number | undefined
  readonly height?: number | undefined
  readonly children?: ReadonlyArray<Out> | undefined
  readonly ports?:
    | ReadonlyArray<{ readonly id: string; readonly x?: number | undefined; readonly y?: number | undefined }>
    | undefined
  readonly edges?: ReadonlyArray<Edge> | undefined
}

const Point = /*#__PURE__*/ Schema.Struct({ x: Schema.Finite, y: Schema.Finite })
const Coordinate = /*#__PURE__*/ Schema.optional(Schema.Finite)
const ShapeSchema = /*#__PURE__*/ Schema.Struct({ x: Coordinate, y: Coordinate, width: Coordinate, height: Coordinate })
const EdgeSchema = /*#__PURE__*/ Schema.Struct({
  id: Schema.String,
  sections: /*#__PURE__*/ Schema.optional(
    /*#__PURE__*/ Schema.Array(/*#__PURE__*/ Schema.Struct({
      startPoint: Point,
      endPoint: Point,
      bendPoints: /*#__PURE__*/ Schema.optional(/*#__PURE__*/ Schema.Array(Point))
    }))
  ),
  labels: /*#__PURE__*/ Schema.optional(/*#__PURE__*/ Schema.Array(ShapeSchema))
})
type Edge = typeof EdgeSchema.Type

const child = /*#__PURE__*/ Schema.suspend((): Schema.Codec<Out> => OutSchema)
const OutSchema: Schema.Codec<Out> = /*#__PURE__*/ Schema.Struct({
  id: Schema.String,
  x: Coordinate,
  y: Coordinate,
  width: Coordinate,
  height: Coordinate,
  children: /*#__PURE__*/ Schema.optional(/*#__PURE__*/ Schema.Array(child)),
  ports: /*#__PURE__*/ Schema.optional(
    /*#__PURE__*/ Schema.Array(/*#__PURE__*/ Schema.Struct({ id: Schema.String, x: Coordinate, y: Coordinate }))
  ),
  edges: /*#__PURE__*/ Schema.optional(/*#__PURE__*/ Schema.Array(EdgeSchema))
})
const decode = /*#__PURE__*/ Schema.decodeUnknownEffect(OutSchema)

const failure = (detail: string) =>
  new Solver.LayoutError({ reason: "SolverFailed", node: "elk", dimensions: [], owners: [], detail })

/** A parent cycle as the contract's `Cycle`: ELK nests children under parents, so a cycle has no place to start. */
const cycleError = (cycle: ReadonlyArray<string>) =>
  new Solver.LayoutError({
    reason: "Cycle",
    node: cycle[0] ?? "",
    dimensions: [],
    owners: cycle,
    detail: cycle.length === 1
      ? `"${cycle[0]}" is its own parent`
      : `each of ${Array.join(Array.map(cycle, (id) => `"${id}"`), ", ")} is inside the next, and the last in the first`
  })

type Mode = Extract<Solver.LayoutRule, { readonly _tag: "PortConstraint" }>["mode"]
type Side = keyof typeof SIDES

/** Each node's parent, where the request has a node of that id: a node whose parent is absent goes to the root. */
const parentsOf = (request: Solver.LayoutRequest): ReadonlyMap<string, string> => {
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

/** Each sided port's place in ELK's clockwise order (top left to right, right down, bottom and left back): a side's ports in the order listed, read left to right or top to bottom. */
const clockwise = (ports: ReadonlyArray<Solver.PortSpec>): ReadonlyMap<string, number> => {
  const sides: ReadonlyArray<Side> = ["top", "right", "bottom", "left"]
  const order = Array.flatMap(sides, (side) => {
    const on = Array.filter(ports, (p) => p.side === side)
    return side === "bottom" || side === "left" ? Array.reverse(on) : on
  })
  return new Map(Array.map(order, (p, i) => [p.id, i] as const))
}

/** A port's place on its node, relative to the node: at its offset on its side, its middle without one (the right side's for no side); none unless its place is fixed or it has a side and an offset. */
const placeOf = (n: Solver.LayoutNode, p: Solver.PortSpec, mode: Mode | undefined) => {
  const named = p.side === undefined || p.side === "auto" ? undefined : p.side
  const fixed = mode === "FIXED_POS" || mode === "FIXED_RATIO"
  if (!fixed && (named === undefined || p.offset === undefined || mode === "FIXED_ORDER")) return {}
  const side = named ?? "right"
  const along = (length: number) => p.offset ?? length / 2
  return side === "top" || side === "bottom"
    ? { x: along(n.width), y: side === "top" ? 0 : n.height }
    : { x: side === "left" ? 0 : n.width, y: along(n.height) }
}

/** A request as ELK's JSON graph: nodes nested under their parents, every edge at the root, coordinates absolute. */
export const graphOf = (request: Solver.LayoutRequest): unknown => {
  const algorithm = ALGORITHMS[request.kind] ?? "layered"
  const previous = Option.getOrUndefined(Option.flatten(Option.fromNullishOr(request.previous)))
  const modes = new Map(
    Array.flatMap(request.rules ?? [], (r) => r._tag === "PortConstraint" ? [[r.node, r.mode] as const] : [])
  )
  const parentOf = parentsOf(request)
  const parents = new Set(parentOf.values())
  const nodeOf = (n: Solver.LayoutNode): unknown => {
    const ports = n.ports ?? []
    const sided = Array.some(ports, (p) => p.side !== undefined && p.side !== "auto")
    const mode = modes.get(n.id) ?? (sided ? "FIXED_SIDE" : undefined)
    const index = mode === "FIXED_ORDER" ? clockwise(ports) : new Map<string, number>()
    const seed = previous?.nodes[n.id]?.box
    return {
      id: n.id,
      width: n.width,
      height: n.height,
      ...(seed === undefined ? {} : { x: seed.x, y: seed.y }),
      ...(parents.has(n.id)
        ? { children: Array.map(Array.filter(request.nodes, (m) => parentOf.get(m.id) === n.id), nodeOf) }
        : {}),
      ports: Array.map(ports, (p) => {
        const side = p.side === undefined || p.side === "auto" ? undefined : p.side
        const at = index.get(p.id)
        return {
          id: portId(n.id, p.id),
          width: 0,
          height: 0,
          ...placeOf(n, p, mode),
          ...(side === undefined ? {} : {
            layoutOptions: {
              "elk.port.side": SIDES[side],
              ...(at === undefined ? {} : { "elk.port.index": String(at) })
            }
          })
        }
      }),
      layoutOptions: {
        ...(mode === undefined ? {} : { "elk.portConstraints": mode }),
        ...(parents.has(n.id) ? { "elk.padding": "[top=16,left=16,bottom=16,right=16]" } : {})
      }
    }
  }
  const endpoint = (node: string, port: string | undefined) => port === undefined ? node : portId(node, port)
  return {
    id: "~root",
    layoutOptions: {
      "elk.algorithm": algorithm,
      "elk.direction": DIRECTIONS[request.direction ?? "TB"],
      "elk.json.shapeCoords": "ROOT",
      "elk.json.edgeCoords": "ROOT",
      "elk.hierarchyHandling": parents.size > 0 ? "INCLUDE_CHILDREN" : "SEPARATE_CHILDREN",
      "elk.edgeLabels.inline": "false",
      ...(request.nodeSpacing === undefined ? {} : { "elk.spacing.nodeNode": String(request.nodeSpacing) }),
      ...(request.rankSpacing === undefined
        ? {}
        : { "elk.layered.spacing.nodeNodeBetweenLayers": String(request.rankSpacing) }),
      ...(previous === undefined ? {} : {
        "elk.interactive": "true",
        ...(algorithm === "layered" && parents.size === 0
          ? {
            "elk.layered.cycleBreaking.strategy": "INTERACTIVE",
            "elk.layered.layering.strategy": "INTERACTIVE",
            "elk.layered.crossingMinimization.strategy": "INTERACTIVE"
          }
          : {})
      })
    },
    children: Array.map(Array.filter(request.nodes, (n) => !parentOf.has(n.id)), nodeOf),
    edges: Array.map(request.edges, (e) => ({
      id: e.id,
      sources: [endpoint(e.from, e.fromPort)],
      targets: [endpoint(e.to, e.toPort)],
      ...(e.labelSize === undefined ? {} : { labels: [{ text: "", ...e.labelSize }] })
    }))
  }
}

/** ELK's answer as the contract's placement: boxes, polylines through each section, label centres, port places. */
export const placedOf = (request: Solver.LayoutRequest, out: Out): Solver.Placed => {
  const all = (o: Out): ReadonlyArray<Out> => [o, ...Array.flatMap(o.children ?? [], all)]
  const shapes = Array.filter(all(out), (o) => o.id !== out.id)
  const edges = Array.flatMap(all(out), (o) => o.edges ?? [])
  const asked = new Map(Array.map(request.nodes, (n) => [n.id, n.ports ?? []]))
  const nodes = Record.fromEntries(Array.map(shapes, (o) => {
    const ports = Array.flatMap(
      asked.get(o.id) ?? [],
      (spec) =>
        Option.match(Array.findFirst(o.ports ?? [], (p) => p.id === portId(o.id, spec.id)), {
          onNone: () => [],
          onSome: (p) => [[spec.id, { x: p.x ?? 0, y: p.y ?? 0 }] as const]
        })
    )
    return [o.id, {
      id: o.id,
      box: { x: o.x ?? 0, y: o.y ?? 0, width: o.width ?? 0, height: o.height ?? 0 },
      ...(ports.length === 0 ? {} : { ports: Record.fromEntries(ports) })
    }] as const
  }))
  return {
    nodes,
    edges: Record.fromEntries(Array.map(edges, (e) => {
      const label = Array.head(e.labels ?? [])
      return [e.id, {
        id: e.id,
        points: Array.flatMap(e.sections ?? [], (s) => [s.startPoint, ...(s.bendPoints ?? []), s.endPoint]),
        ...Option.match(label, {
          onNone: () => ({}),
          onSome: (l) => ({ labelAt: { x: (l.x ?? 0) + (l.width ?? 0) / 2, y: (l.y ?? 0) + (l.height ?? 0) / 2 } })
        })
      }] as const
    })),
    size: { width: out.width ?? 0, height: out.height ?? 0 },
    unhonored: Array.dedupe(
      Array.filter(Array.map(request.rules ?? [], (r) => r._tag), (tag) => !capabilities.honours.has(tag))
    )
  }
}

/** The solver contract over an ELK: each request laid out once by `layout`, its failure a `LayoutError`. */
export const solverOf = (api: Api): Context.Service.Shape<typeof Solver.Solver> => ({
  capabilities,
  solve: (request) =>
    Option.match(parentCycle(request), {
      onSome: (cycle) => Effect.fail(cycleError(cycle)),
      onNone: () =>
        Effect.tryPromise({ try: () => api.layout(graphOf(request)), catch: (e) => failure(String(e)) }).pipe(
          Effect.flatMap((out) => Effect.mapError(decode(out), (e) => failure(e.message))),
          Effect.map((out) => placedOf(request, out))
        )
    })
})
