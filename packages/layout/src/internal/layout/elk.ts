/**
 * ELK (the Eclipse Layout Kernel, as elkjs) as a solver: a request written as ELK's JSON graph, with every coordinate in
 * the root's frame, and its answer decoded (`effect/Schema`, no casts) as a placement. A `Port` rule becomes a port, a
 * `Size` is in the boxes, and a group keeps the padding and the caption's room the composer gives it; what ELK has no
 * word for comes back as a problem. Under a sink that takes `WIDE` (`Observe.Current`), each ELK layout and each decode
 * of its answer is a wide event (`layout/elk/layout`, `layout/elk/decode`), timed by the fiber's clock.
 */
import * as Observe from "@effect-diagram/doc/Observe"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Array from "effect/Array"
import type * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Order from "effect/Order"
import * as Schema from "effect/Schema"
import * as Solver from "../../Solver.ts"
import { waysOut } from "./detour.ts"
import { straight } from "./geom.ts"
import { around, inset, isAlways, unhonored } from "./groups.ts"
import * as P from "./place.ts"
import { OWN, pointerOf, refused, RULES } from "./rules.ts"
import { cycleIn, failure } from "./solver.ts"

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
const algorithmOf = ({ kind }: Pick<Solver.Request, "kind">): string => ALGORITHMS[kind] ?? "layered"

/** The algorithms that place a line's label; any other leaves it at 0, 0. */
const LABELLING: ReadonlySet<string> = /*#__PURE__*/ new Set(["layered", "stress", "force"])

const DIRECTIONS = { TB: "DOWN", BT: "UP", LR: "RIGHT", RL: "LEFT" } as const

/** What ELK does: it keeps `Port` rules (their sides, orders and offsets) and `Size` rules, and starts from `previous`. */
export const capabilities: Solver.Capabilities = {
  honours: /*#__PURE__*/ new Set(["Port", "Size"]),
  interactive: true,
  incremental: false,
  deterministic: true
}

const Coordinate = /*#__PURE__*/ Schema.optional(Schema.Finite)
const Shape = /*#__PURE__*/ Schema.Struct({ x: Coordinate, y: Coordinate, width: Coordinate, height: Coordinate })
const Point = /*#__PURE__*/ Schema.Struct({ x: Schema.Finite, y: Schema.Finite })
const Line = /*#__PURE__*/ Schema.Struct({
  id: Schema.String,
  sections: /*#__PURE__*/ Schema.optional(
    /*#__PURE__*/ Schema.Array(/*#__PURE__*/ Schema.Struct({
      startPoint: Point,
      endPoint: Point,
      bendPoints: /*#__PURE__*/ Schema.optional(/*#__PURE__*/ Schema.Array(Point))
    }))
  ),
  labels: /*#__PURE__*/ Schema.optional(/*#__PURE__*/ Schema.Array(Shape))
})
type Line = typeof Line.Type
type Out = typeof Shape.Type & {
  readonly id: string
  readonly children?: ReadonlyArray<Out> | undefined
  readonly edges?: ReadonlyArray<Line> | undefined
}
const child = /*#__PURE__*/ Schema.suspend((): Schema.Codec<Out> => Out)
const Out: Schema.Codec<Out> = /*#__PURE__*/ Schema.Struct({
  id: Schema.String,
  x: Coordinate,
  y: Coordinate,
  width: Coordinate,
  height: Coordinate,
  children: /*#__PURE__*/ Schema.optional(/*#__PURE__*/ Schema.Array(child)),
  edges: /*#__PURE__*/ Schema.optional(/*#__PURE__*/ Schema.Array(Line))
})
const decode = /*#__PURE__*/ Schema.decodeUnknownEffect(Out)

/** The side of ELK's a port is on, `undefined` where ELK may choose. */
const sideOf = ({ free, side }: P.Port, direction: Solver.Request["direction"]) => {
  if (free === true) return undefined
  const [x, y] = P.sideVector(side, direction)
  return y < 0 ? "NORTH" : y > 0 ? "SOUTH" : x > 0 ? "EAST" : "WEST"
}

/** Ports in ELK's order round a box, clockwise from its top left: each side's by `order`, read left to right or down. */
const clockwise = (ports: ReadonlyArray<readonly [string, P.Port]>, direction: Solver.Request["direction"]) => {
  const listed = Array.sortWith(ports, ([, p]) => p.order ?? Infinity, Order.Number)
  const on = (side?: string) => Array.filter(listed, ([, p]) => sideOf(p, direction) === side)
  return [...on(), ...on("NORTH"), ...on("EAST"), ...Array.reverse(on("SOUTH")), ...Array.reverse(on("WEST"))]
}

/**
 * The lines ELK is not given, those between a part and a group round it: any algorithm but layered lays each group out
 * by itself, and refuses a graph with one. By id, whether each goes out, from the part to the group.
 */
const enclosed = (request: Solver.Request): ReadonlyMap<string, boolean> => {
  const { chainOf } = P.groupTree(request, P.indexOf(request))
  const lines = algorithmOf(request) === "layered" ? [] : request.edges
  return new Map(Array.flatMap(lines, ({ from, id, to }) => {
    const out = chainOf(from).includes(to)
    return out || chainOf(to).includes(from) ? [[id, out] as const] : []
  }))
}

/** A request as ELK's JSON graph: groups nested, every edge at the root but the `enclosed`, coordinates absolute. */
export const graphOf = (request: Solver.Request): unknown => {
  const { direction, groups, nodes, previous, spacing } = request
  const apart = enclosed(request)
  const edges = Array.filter(request.edges, (e) => !apart.has(e.id))
  const algorithm = algorithmOf(request)
  const index = P.indexOf(request)
  const { h, w } = P.sizes(request, index)
  const { containerOf } = P.groupTree(request, index)
  const portOf = P.portsOf(request, true)
  const ports = new Map<string, Array<readonly [string, P.Port]>>()
  /**
   * What a line's end is tied to: the port its rule makes there, one for all the lines that name it, else the part. A
   * group is given no ports, so an end there is tied to the group (`unsaid` says so).
   */
  const tied = (e: (typeof edges)[number], end: "from" | "to"): string => {
    const port = portOf(e.id, end)
    if (port === undefined || !index.has(e[end])) return e[end]
    const id = `${e[end]}\u0000${port.port ?? `${e.id}:${end}`}`
    if (!Array.some(ports.get(e[end]) ?? [], ([other]) => other === id)) P.pushMap(ports, e[end], [id, port])
    return id
  }
  // ELK's layered passes over a label with no text, whatever its size: it is given the line's id.
  const lines = Array.map(edges, (e) => ({
    id: e.id,
    sources: [tied(e, "from")],
    targets: [tied(e, "to")],
    ...(e.label === undefined ? {} : { labels: [{ text: e.id, ...e.label }] })
  }))
  const node = (id: string, width: number, height: number) => {
    const own = clockwise(ports.get(id) ?? [], direction)
    const mode = Array.some(own, ([, p]) => p.offset !== undefined)
      ? "FIXED_POS"
      : Array.some(own, ([, p]) => p.order !== undefined)
      ? "FIXED_ORDER"
      : Array.some(own, ([, p]) => p.free !== true)
      ? "FIXED_SIDE"
      : "FREE"
    const seed = previous?.get(id)
    return {
      id,
      width,
      height,
      ...(seed === undefined ? {} : { x: seed.x - width / 2, y: seed.y - height / 2 }),
      ports: Array.map(own, ([id, port], i) => {
        const side = sideOf(port, direction)
        const [x, y] = P.sidePoint([width / 2, height / 2, width, height], port.side, direction, port.offset)
        return {
          id,
          width: 0,
          height: 0,
          ...(mode === "FIXED_POS" ? { x, y } : {}),
          layoutOptions: {
            ...(side === undefined ? {} : { "elk.port.side": side }),
            ...(mode === "FIXED_ORDER" ? { "elk.port.index": `${i}` } : {})
          }
        }
      }),
      layoutOptions: own.length === 0 ? {} : { "elk.portConstraints": mode }
    }
  }
  // ELK's layered reads the least size of a group round others in the frame it works in, left to right: turned for a
  // flow down or up. An empty group is a part like any other to it, its size read as written.
  const turned = algorithm === "layered" && P.dirTransform(direction).tb
  const inside = (group: string): ReadonlyArray<unknown> => [
    ...Array.map(Array.filter(groups, (g) => containerOf(g.id) === group), (g) => {
      const children = inside(g.id)
      const { height, width } = around(g, children.length === 0)
      return {
        id: g.id,
        width,
        height,
        children,
        layoutOptions: {
          "elk.padding": `[top=${inset(g)},left=${g.padding},bottom=${g.padding},right=${g.padding}]`,
          "elk.nodeSize.constraints": "MINIMUM_SIZE",
          "elk.nodeSize.minimum": turned && children.length > 0 ? `(${height},${width})` : `(${width},${height})`
        }
      }
    }),
    ...Array.flatMap(nodes, (n, i) => (containerOf(n.id) === group ? [node(n.id, P.v(w, i), P.v(h, i))] : []))
  ]
  const flat = groups.length === 0
  return {
    id: "~root",
    layoutOptions: {
      "elk.algorithm": algorithm,
      "elk.direction": DIRECTIONS[direction],
      "elk.json.shapeCoords": "ROOT",
      "elk.json.edgeCoords": "ROOT",
      "elk.hierarchyHandling": flat ? "SEPARATE_CHILDREN" : "INCLUDE_CHILDREN",
      "elk.edgeLabels.inline": "false",
      "elk.spacing.nodeNode": `${spacing.node}`,
      "elk.layered.spacing.nodeNodeBetweenLayers": `${spacing.rank}`,
      "elk.spacing.edgeEdge": `${spacing.edge}`,
      "elk.layered.spacing.edgeEdgeBetweenLayers": `${spacing.edge}`,
      ...(previous === undefined ? {} : { "elk.interactive": "true" }),
      ...(previous === undefined || !flat || algorithm !== "layered" ? {} : {
        "elk.layered.cycleBreaking.strategy": "INTERACTIVE",
        "elk.layered.layering.strategy": "INTERACTIVE",
        "elk.layered.crossingMinimization.strategy": "INTERACTIVE"
      })
    },
    children: inside(""),
    edges: lines
  }
}

/**
 * What ELK has no word for, said: any rule of the author's but a `Port`, a `Port` whose side a line's end `strays` from
 * (at a group, or where the algorithm takes no ports), and a line asked to span more than one rank.
 */
const unsaid = (
  request: Solver.Request,
  strays: (line: number, end: "from" | "to", side: P.Port["side"]) => boolean
): ReadonlyArray<Problem.Problem> => {
  const { edges, rules } = request
  const portOf = P.portsOf(request)
  const lost = ({ end, lines, side }: P.RuleOf<"Port">) => {
    const named = P.targetIds(lines)
    const ends = end === "both" ? ["from", "to"] as const : [end]
    return Array.some(
      edges,
      ({ id }, k) =>
        named.includes(id) && Array.some(ends, (at) => portOf(id, at)?.side === side && strays(k, at, side))
    )
  }
  return [
    ...Array.flatMap(rules, (r, i) => {
      if (isAlways(r) || r.pointer === OWN) return []
      const at = pointerOf(r, i)
      if (!P.isPort(r)) return at === RULES ? [] : [unhonored(r, at, { name: "elk" }, [])]
      return lost(r) ? [refused("unhonored", at, "ELK brings a line to another side than the one asked for")] : []
    }),
    ...Array.flatMap(
      edges,
      (e) =>
        (e.minlen ?? 1) > 1
          ? [Problem.make("unhonored", `/${e.id}`, `ELK draws ${e.id} as short as its ends allow`)]
          : []
    )
  ]
}

/** A line as cubics, each stretch of its sections straight. */
const routeOf = (line: Line | undefined): Float64Array => {
  const points = Array.flatMap(line?.sections ?? [], (s) => [s.startPoint, ...(s.bendPoints ?? []), s.endPoint])
  const [first, ...rest] = points
  return first === undefined ? P.NONE : Float64Array.from([
    first.x,
    first.y,
    ...Array.flatMap(rest, (q, i) => [...straight(points[i]?.x ?? 0, points[i]?.y ?? 0, q.x, q.y).subarray(2)])
  ])
}

/**
 * ELK's answer as the graph's placement: middles, group boxes, label middles (`NaN` for a line with none, or whose
 * label ELK did not place), and routes, its own or, from an algorithm that draws no lines (`rectpacking`, `fixed`),
 * between the parts and groups it placed; a line it was not given (`enclosed`) goes straight to the near border.
 */
export const placedOf = (request: Solver.Request, out: Out): Solver.Placed => {
  const { edges, groups, nodes, rules } = request
  const shapes = new Map<string, Out>()
  const lines = new Map<string, Line>()
  const visit = (o: Out): void => {
    shapes.set(o.id, o)
    for (const line of o.edges ?? []) lines.set(line.id, line)
    Array.forEach(o.children ?? [], visit)
  }
  visit(out)
  const middle = (s: typeof Shape.Type | undefined, none = 0): readonly [number, number] => [
    (s?.x ?? none) + (s?.width ?? 0) / 2,
    (s?.y ?? none) + (s?.height ?? 0) / 2
  ]
  const across = (of: ReadonlyArray<{ readonly id: string }>) =>
    Float64Array.from(of, ({ id }) => middle(shapes.get(id))[0])
  const down = (of: ReadonlyArray<{ readonly id: string }>) =>
    Float64Array.from(of, ({ id }) => middle(shapes.get(id))[1])
  const drew = (id: string): boolean => (lines.get(id)?.sections ?? []).length > 0
  const apart = enclosed(request)
  const labelling = LABELLING.has(algorithmOf(request))
  const boxes = Array.map(groups, (g) => shapes.get(g.id))
  // As far as anything in it reaches: a tree's groups can lie past the size that ELK gives the drawing.
  const reach = (at: "x" | "y", size: "width" | "height"): number =>
    Array.reduce([...shapes.values()], 0, (most, s) => Math.max(most, (s[at] ?? 0) + (s[size] ?? 0)))
  const placed: Solver.Placed = {
    width: reach("x", "width"),
    height: reach("y", "height"),
    x: across(nodes),
    y: down(nodes),
    routes: Array.map(edges, (e) => routeOf(lines.get(e.id))),
    groups: Float64Array.from(Array.flatMap(boxes, (b) => [b?.x ?? 0, b?.y ?? 0, b?.width ?? 0, b?.height ?? 0])),
    labels: Float64Array.from(
      Array.flatMap(edges, ({ id }) => middle(labelling && drew(id) ? lines.get(id)?.labels?.[0] : undefined, NaN))
    ),
    unmet: []
  }
  // A line may end at a group: to draw the lines ELK gave no way, groups are parts too, each of the size ELK gave.
  const parts = Array.map([...nodes, ...groups], ({ id }) => {
    const shape = shapes.get(id)
    return { id, width: shape?.width ?? 0, height: shape?.height ?? 0 }
  })
  const ends = { ...request, nodes: parts, groups: [], rules: Array.filter(rules, P.isPort) }
  const { routes } = P.withRoutes(ends, { ...placed, x: across(parts), y: down(parts) })
  const boxOf = (id: string): P.Box => {
    const shape = shapes.get(id)
    return [...middle(shape), shape?.width ?? 0, shape?.height ?? 0]
  }
  const drawn = Array.map(edges, ({ from, id, to }, k) => {
    const out = apart.get(id)
    const route = out === undefined
      ? routes[k]
      : waysOut(boxOf(out ? from : to), boxOf(out ? to : from), out)[0]?.route
    return route ?? P.NONE
  })
  const strays = (k: number, end: "from" | "to", side: P.Port["side"]) => {
    const route = drawn[k] ?? P.NONE
    const i = end === "from" ? 0 : route.length - 2
    const [x, y, w, h] = boxOf(edges[k]?.[end] ?? "")
    const [vx, vy] = P.sideVector(side, request.direction)
    const past = vx === 0 ? P.v(route, i + 1) - y - (vy * h) / 2 : P.v(route, i) - x - (vx * w) / 2
    return route.length > 2 && Math.abs(past) > 0.5
  }
  return { ...placed, routes: drawn, problems: unsaid(request, strays) }
}

/**
 * One request laid out by ELK and its answer decoded; each step a wide event to `sink` when given (one that takes
 * `WIDE`), with the request's kind, ELK's algorithm and the request's nodes and edges.
 */
const layout = (api: Api, request: Solver.Request, sink: Observe.Sink | undefined) => {
  const step = <A, E>(self: Effect.Effect<A, E>, unit: string) =>
    Observe.told(self, sink, (exit, ms) => {
      const { edges, kind, nodes } = request
      const fields = { kind, algorithm: algorithmOf(request), nodes: nodes.length, edges: edges.length }
      return { _tag: "WideEvent", unit, ms, ok: Exit.isSuccess(exit), fields }
    })
  const asked = Effect.tryPromise({ try: () => api.layout(graphOf(request)), catch: (e) => failure("elk", String(e)) })
  return Effect.flatMap(
    step(asked, "layout/elk/layout"),
    (out) => step(Effect.mapError(decode(out), (e) => failure("elk", e.message)), "layout/elk/decode")
  )
}

/**
 * ELK as a solver: each request laid out once by `layout`, its failure a `LayoutError`; told to the sink in effect, read
 * once a solve, when it takes `WIDE`.
 */
export const solverOf = (api: Api): Context.Service.Shape<typeof Solver.Solver> => ({
  capabilities,
  solve: (request) => {
    const cycle = cycleIn(request)
    if (cycle !== undefined) return Effect.fail(cycle)
    return Effect.flatMap(
      Observe.bound(Observe.WIDE),
      (sink) => Effect.map(layout(api, request, sink), (out) => placedOf(request, out))
    )
  }
})
