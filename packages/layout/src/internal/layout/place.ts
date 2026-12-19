/**
 * What flat engines and the composer share: rule targets as node indexes, sizes with `Size` rules, pins, `Order`
 * slots, cycle-free `groupTree`, `dirTransform`, `recallAxes`, and plain routes that honour `Port` sides.
 */
import * as Kernel from "@effect-diagram/doc/Kernel"
import * as Observe from "@effect-diagram/doc/Observe"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import type * as Fiber from "effect/Fiber"
import * as Number from "effect/Number"
import { rounded, straight } from "./geom.ts"
import type * as Layout from "./layoutTypes.ts"

export { rounded, straight }

type Graph = Layout.Graph
type Placed = Layout.Placed
type Rule = Layout.Rule
export type Pin = Extract<Rule, { readonly _tag: "Pin" }>
export type GroupRule = Extract<Rule, { readonly _tag: "Group" }>

/** A rule's variants, matched by tag (exhaustive); taken from the proxy once, here. */
const { $match: matchRule } = /*#__PURE__*/ Data.taggedEnum<Rule>()
export { matchRule }

/** The rule of one tag. */
type RuleOf<T extends Layout.Tag> = Extract<Rule, { readonly _tag: T }>

// A guard per rule tag, for the engines' and the composer's loops over a graph's rules, several a layout. Through
// `$is` each test is `Predicate.isTagged`, which every tagged value in a program shares; here each compares its tag.
// pattern-exception: PAT-04 — the rule guards every engine's per-rule loops call (bench: layered loop on seeded graphs with rules, $is 1.03x to 1.09x at 8 to 200 nodes, compared here 0.98x to 1.03x; the fence in .oxlintrc.json)
export const isPin = (r: Rule): r is RuleOf<"Pin"> => r._tag === "Pin"
export const isNudge = (r: Rule): r is RuleOf<"Nudge"> => r._tag === "Nudge"
export const isAlign = (r: Rule): r is RuleOf<"Align"> => r._tag === "Align"
export const isDistribute = (r: Rule): r is RuleOf<"Distribute"> => r._tag === "Distribute"
export const isOrder = (r: Rule): r is RuleOf<"Order"> => r._tag === "Order"
export const isRank = (r: Rule): r is RuleOf<"Rank"> => r._tag === "Rank"
export const isGap = (r: Rule): r is RuleOf<"Gap"> => r._tag === "Gap"
export const isNear = (r: Rule): r is RuleOf<"Near"> => r._tag === "Near"
export const isPort = (r: Rule): r is RuleOf<"Port"> => r._tag === "Port"
export const isGroup = (r: Rule): r is RuleOf<"Group"> => r._tag === "Group"
export const isSize = (r: Rule): r is RuleOf<"Size"> => r._tag === "Size"

/** A box as its centre and size: cx, cy, width, height. */
export type Box = readonly [number, number, number, number]
/** A point on a box's border and the direction a line leaves it by: x, y, dx, dy. */
export type End = readonly [number, number, number, number]

/** No points: the route of a line not drawn, and empty positions; never written to. */
export const NONE: Float64Array = /*#__PURE__*/ new Float64Array(0)

/** Plain typed-array read defaulting to 0. */
export const v = (a: ArrayLike<number>, i: number): number => a[i] ?? 0

/** `n` new empty lists, none when `n` is 0 (`Array.makeBy` makes at least one). */
export const lists = <A>(n: number): Array<Array<A>> => (n > 0 ? Array.makeBy(n, (): Array<A> => []) : [])

/** The indices `0` to `n - 1`, none when `n` is 0. */
export const indices = (n: number): Array<number> => (n > 0 ? Array.makeBy(n, (i) => i) : [])

/** Flow axis flags for a layout direction. */
export const dirTransform = (
  dir: Layout.Direction
): { readonly tb: boolean; readonly sign: 1 | -1; readonly flip: boolean } => ({
  tb: dir === "TB" || dir === "BT",
  sign: dir === "TB" || dir === "LR" ? 1 : -1,
  flip: dir === "BT" || dir === "RL"
})

/** Appends `value` to `map.get(key)`, creating the bucket on first use. */
export const pushMap = <K, V>(map: Map<K, Array<V>>, key: K, value: V): void => {
  const list = map.get(key)
  if (list === undefined) map.set(key, [value])
  else list.push(value)
}

/** Adds `dx` to every x and `dy` to every y of a flat array of points (`stride` 1 adds `dx` to every value). */
export const moveFlat = (a: Float64Array, dx: number, dy: number, stride = 2): void => {
  for (let i = 0; i < a.length; i += stride) {
    a[i] = v(a, i) + dx
    if (stride > 1) a[i + 1] = v(a, i + 1) + dy
  }
}

/** A rule's target ids. The caller expanded selectors to ids already, so a selector here names only its `ids`. */
export const targetIds = (t: Layout.Targets): ReadonlyArray<string> => ("length" in t ? t : t.ids ?? [])

/** Node index by id. */
export const indexOf = (graph: Graph): Map<string, number> =>
  new Map(Array.map(graph.nodes, (node, i) => [node.id, i] as const))

/** A rule's targets as node indexes, in the rule's order; ids that name no node are left out. */
export const members = (t: Layout.Targets, index: ReadonlyMap<string, number>): Array<number> => {
  const out: Array<number> = []
  for (const id of targetIds(t)) {
    const i = index.get(id)
    if (i !== undefined) out.push(i)
  }
  return out
}

/** Puts `t`'s members in the slots they hold in `seq`, in `t`'s order (an `Order` rule over a sequence). */
export const reorder = (seq: Array<number>, t: ReadonlyArray<number>): void => {
  const present = Array.filter(t, (x) => seq.includes(x))
  const slots = Array.map(present, (x) => seq.indexOf(x)).sort(Number.Order)
  Array.forEach(slots, (slot, i) => (seq[slot] = present[i] ?? 0))
}

/** Node order with every `Order` rule applied. */
export const ordered = (graph: Graph, index: ReadonlyMap<string, number>): Array<number> => {
  const seq = Array.map(graph.nodes, (_, i) => i)
  for (const r of graph.rules) if (isOrder(r)) reorder(seq, members(r.targets, index))
  return seq
}

/** Cycle-broken group hierarchy, ancestor chains (innermost first, ending with `""`), and inherited directions. */
export const groupTree = (graph: Graph, nodeIx: ReadonlyMap<string, number>) => {
  const groupIx = new Map(Array.map(graph.groups, (g, i) => [g.id, i] as const))
  const parentOf = new Map<string, string>()
  for (const g of graph.groups) {
    if (g.parent !== undefined && groupIx.has(g.parent) && g.parent !== g.id) parentOf.set(g.id, g.parent)
  }
  for (const g of graph.groups) {
    const seen = new Set([g.id])
    for (let at = parentOf.get(g.id); at !== undefined; at = parentOf.get(at)) {
      if (seen.has(at)) {
        parentOf.delete(g.id)
        break
      }
      seen.add(at)
    }
  }
  const groupRules = new Map<string, GroupRule>()
  for (const r of graph.rules) if (isGroup(r)) groupRules.set(r.group, r)
  const containerOf = (id: string): string => {
    const ni = nodeIx.get(id)
    if (ni === undefined) return parentOf.get(id) ?? ""
    const g = graph.nodes[ni]?.group
    return g !== undefined && groupIx.has(g) ? g : ""
  }
  const chains = new Map<string, Array<string>>()
  const chainOf = (id: string): ReadonlyArray<string> => {
    const cached = chains.get(id)
    if (cached !== undefined) return cached
    const out: Array<string> = []
    chains.set(id, out)
    for (let c = containerOf(id); out.length <= graph.groups.length + 1; c = parentOf.get(c) ?? "") {
      out.push(c)
      if (c === "") break
    }
    return out
  }
  const directionOf = (g: string): Layout.Direction =>
    g === "" ? graph.direction : groupRules.get(g)?.direction ?? directionOf(parentOf.get(g) ?? "")
  return { groupIx, parentOf, groupRules, containerOf, chainOf, directionOf }
}

/** Propagates known coordinate seeds to unknown nodes over undirected index pairs via neighbor averaging. */
export const recallAxes = (
  n: number,
  pairs: ReadonlyArray<readonly [number, number]>,
  known: (u: number) => boolean,
  axes: ReadonlyArray<Float64Array>,
  rounds = 2
): void => {
  const sums = Array.map(axes, () => new Float64Array(n))
  const count = new Int32Array(n)
  const add = (u: number, o: number) => {
    if (globalThis.Number.isNaN(axes[0]?.[o] ?? NaN)) return
    for (let a = 0; a < axes.length; a++) {
      const sa = sums[a]
      if (sa !== undefined) sa[u] = v(sa, u) + v(axes[a] ?? NONE, o)
    }
    count[u] = v(count, u) + 1
  }
  for (let pass = 0; pass < rounds; pass++) {
    for (const sa of sums) sa.fill(0)
    count.fill(0)
    for (const [a, b] of pairs) {
      add(a, b)
      add(b, a)
    }
    for (let u = 0; u < n; u++) {
      const k = v(count, u)
      if (known(u) || k === 0) continue
      for (let a = 0; a < axes.length; a++) {
        const ax = axes[a]
        if (ax !== undefined) ax[u] = v(sums[a] ?? NONE, u) / k
      }
    }
  }
}

const MOST = 2 ** 16

/** Clamps a size into SVG-safe `0..65,536` px. */
// pattern-exception: PAT-04 — every node's width and height, in every layout (bench: corpus draw 1.110 with effect/Number on this and the other per-call paths, 0.977 native, A/A 1.004)
// oxlint-disable-next-line effecttsgo/prefer-effect-number
export const clampSize = (n: number): number => (globalThis.Number.isFinite(n) ? Math.min(MOST, Math.max(0, n)) : 0)

/** A `Size` rule. */
export type SizeRule = Extract<Rule, { readonly _tag: "Size" }>

/** A part's width and height. */
export interface Size {
  readonly width: number
  readonly height: number
}

const finite = (n: number | undefined): n is number => n !== undefined && globalThis.Number.isFinite(n)

/**
 * A part's size after one `Size` rule: the one precedence the engines and `Track.solve` share. `width` sets the width,
 * then `minWidth` raises it to at least that; `height` sets the height, and only a rule without one makes it from the
 * width by `aspect` (width over height, above 0): an explicit height wins over an aspect. Rules apply in turn, so a
 * later rule wins over an earlier one; a value that is not finite is as absent; each size is kept within 0..65,536 px.
 */
export const resize = (rule: SizeRule, size: Size): Size => {
  const set = finite(rule.width) ? clampSize(rule.width) : size.width
  const width = finite(rule.minWidth) ? clampSize(Math.max(set, rule.minWidth)) : set
  const byAspect = finite(rule.aspect) && rule.aspect > 0 ? clampSize(width / rule.aspect) : size.height
  return { width, height: finite(rule.height) ? clampSize(rule.height) : byAspect }
}

/** Each node's size with `Size` rules applied in turn (`resize`), each kept within 0..65,536 px. */
export const sizes = (graph: Graph, index: ReadonlyMap<string, number>): { w: Float64Array; h: Float64Array } => {
  const w = Float64Array.from(graph.nodes, (node) => clampSize(node.width))
  const h = Float64Array.from(graph.nodes, (node) => clampSize(node.height))
  for (const r of graph.rules) {
    if (!isSize(r)) continue
    for (const i of members(r.targets, index)) {
      const size = resize(r, { width: v(w, i), height: v(h, i) })
      w[i] = size.width
      h[i] = size.height
    }
  }
  return { w, h }
}

/** Each part's pin, the last rule winning. */
export const pinsOf = (graph: Graph): Map<string, Pin> => {
  const out = new Map<string, Pin>()
  for (const r of graph.rules) if (isPin(r)) out.set(r.part, r)
  return out
}

/** The middle of the side of a box that faces `(tx, ty)`, and the way out of it. */
export const facing = (cx: number, cy: number, w: number, h: number, tx: number, ty: number): End => {
  const dx = tx - cx
  const dy = ty - cy
  if (Math.abs(dx) * h > Math.abs(dy) * w) return dx > 0 ? [cx + w / 2, cy, 1, 0] : [cx - w / 2, cy, -1, 0]
  return dy > 0 ? [cx, cy + h / 2, 0, 1] : [cx, cy - h / 2, 0, -1]
}

/** A curve from end to end, leaving and entering square to their sides. */
export const link = (a: End, b: End): Float64Array => {
  const r = Math.max(12, Math.hypot(b[0] - a[0], b[1] - a[1]) / 3)
  return Float64Array.of(a[0], a[1], a[0] + a[2] * r, a[1] + a[3] * r, b[0] + b[2] * r, b[1] + b[3] * r, b[0], b[1])
}

const FLOW: Record<Layout.Direction, readonly [number, number]> = { TB: [0, 1], BT: [0, -1], LR: [1, 0], RL: [-1, 0] }
const FIXED_SIDE: Readonly<Partial<Record<Layout.Side, readonly [number, number]>>> = {
  top: [0, -1],
  bottom: [0, 1],
  left: [-1, 0],
  right: [1, 0]
}

/** A port side as a unit vector: flow-relative sides turn with the direction, fixed sides do not. */
export const sideVector = (side: Layout.Side, dir: Layout.Direction): readonly [number, number] => {
  const fixed = FIXED_SIDE[side]
  if (fixed !== undefined) return fixed
  const [fx, fy] = FLOW[dir]
  if (side === "after") return [fx, fy]
  if (side === "before") return [-fx, -fy]
  const s = side === "start" ? -1 : 1
  return fy !== 0 ? [s, 0] : [0, s]
}

/** Where a line end leaves a box: its `Port` side when asked, else the side facing `(ox, oy)`. */
export const portEnd = (
  cx: number,
  cy: number,
  w: number,
  h: number,
  ox: number,
  oy: number,
  side: Layout.Side | undefined,
  dir: Layout.Direction
): End => {
  if (side === undefined) return facing(cx, cy, w, h, ox, oy)
  const [vx, vy] = sideVector(side, dir)
  return [cx + (vx * w) / 2, cy + (vy * h) / 2, vx, vy]
}

/** Each line end's side from `Port` rules, keyed `line \0 from|to`. */
export const portSides = (graph: Graph): Map<string, Layout.Side> => {
  const out = new Map<string, Layout.Side>()
  for (const r of graph.rules) {
    if (!isPort(r)) continue
    for (const id of targetIds(r.lines)) {
      if (r.end !== "to") out.set(`${id}\u0000from`, r.side)
      if (r.end !== "from") out.set(`${id}\u0000to`, r.side)
    }
  }
  return out
}

const loop = (cx: number, cy: number, w: number, h: number): Float64Array => {
  const r = Math.max(14, h / 2)
  const x = cx + w / 2
  return Float64Array.of(x, cy - h / 4, x + r, cy - h / 4 - r / 2, x + r, cy + h / 4 + r / 2, x, cy + h / 4)
}

/** Curves between placed boxes, leaving by the facing sides or the ports asked for. */
export const routeAll = (
  graph: Graph,
  index: ReadonlyMap<string, number>,
  x: Float64Array,
  y: Float64Array,
  w: Float64Array,
  h: Float64Array,
  keep: (k: number) => boolean = () => true,
  dirOf: (i: number) => Layout.Direction = () => graph.direction
): Array<Float64Array> => {
  const sides = portSides(graph)
  return Array.map(graph.edges, (e, k) => {
    const a = index.get(e.from)
    const b = index.get(e.to)
    if (a === undefined || b === undefined || !keep(k)) return NONE
    const ax = v(x, a)
    const ay = v(y, a)
    const aw = v(w, a)
    const ah = v(h, a)
    if (a === b) return loop(ax, ay, aw, ah)
    const bx = v(x, b)
    const by = v(y, b)
    const bw = v(w, b)
    const bh = v(h, b)
    return link(
      portEnd(ax, ay, aw, ah, bx, by, sides.get(`${e.id}\u0000from`), dirOf(a)),
      portEnd(bx, by, bw, bh, ax, ay, sides.get(`${e.id}\u0000to`), dirOf(b))
    )
  })
}

/** The placement with every line an engine left unrouted given a curve between facing sides (or its ports). */
export const withRoutes = (graph: Graph, placed: Placed): Placed => {
  if (Array.every(graph.edges, (_, k) => (placed.routes[k]?.length ?? 0) >= 4)) return placed
  const index = indexOf(graph)
  const { h, w } = sizes(graph, index)
  const fill = routeAll(graph, index, placed.x, placed.y, w, h)
  return {
    ...placed,
    routes: Array.map(graph.edges, (
      _,
      k
    ) => ((placed.routes[k]?.length ?? 0) >= 4 ? placed.routes[k] ?? NONE : fill[k] ?? NONE))
  }
}

/** `Align` rules a placement misses: its parts' centres, or their starts or ends (`at`), apart. */
export const misaligned = (
  graph: Graph,
  index: ReadonlyMap<string, number>,
  x: Float64Array,
  y: Float64Array,
  size: { readonly w: Float64Array; readonly h: Float64Array }
): Array<Rule> => {
  const out: Array<Rule> = []
  for (const r of graph.rules) {
    if (!isAlign(r)) continue
    const [at, ext] = r.axis === "x" ? [x, size.w] : [y, size.h]
    const side = r.at === "start" ? -0.5 : r.at === "end" ? 0.5 : 0
    let lo = Infinity
    let hi = -Infinity
    for (const i of members(r.targets, index)) {
      const p = v(at, i) + side * v(ext, i)
      lo = Math.min(lo, p)
      hi = Math.max(hi, p)
    }
    if (hi - lo > 0.5) out.push(r)
  }
  return out
}

/** A flat engine's placement from its centres: the extent, and routes between the boxes. */
export const finishPlaced = (
  graph: Graph,
  index: ReadonlyMap<string, number>,
  x: Float64Array,
  y: Float64Array,
  size: { readonly w: Float64Array; readonly h: Float64Array },
  unmet: Array<Rule>
): Placed => {
  let width = 0
  let height = 0
  for (let i = 0; i < x.length; i++) {
    width = Math.max(width, v(x, i) + v(size.w, i) / 2)
    height = Math.max(height, v(y, i) + v(size.h, i) / 2)
  }
  return { width, height, x, y, routes: routeAll(graph, index, x, y, size.w, size.h), groups: NONE, unmet }
}

/** An engine's one round said to the sink (`done`, the nodes it placed) when it takes `SOLVER`. */
const saidOnce = (sink: Observe.Sink | undefined, engine: string, graph: Graph): void => {
  if (sink === undefined || (sink.mask & Observe.SOLVER) === 0) return
  sink.emit({
    _tag: "EngineRound",
    engine: `layout/${engine}`,
    phase: "done",
    round: 1,
    value: graph.nodes.length
  })
}

/**
 * An engine that places in one step, `place`. Under a sink that takes `SOLVER`, read where the run starts, the step
 * says so as the engine's one round: `engine` names it (`layout/<engine>`).
 */
export const once =
  (engine: string, place: (graph: Graph, spacing: Layout.Spacing) => Placed): Layout.Engine["run"] =>
  (graph, spacing) =>
    Effect.withFiber((fiber) => {
      const placed = place(graph, spacing)
      saidOnce(Observe.boundIn(fiber, Observe.SOLVER), engine, graph)
      return Effect.succeed(placed)
    })

/**
 * An engine that places in steps, run cooperatively: `init` makes a run's state, handed the sink in effect where the
 * run starts (bound to its span) when it takes `SOLVER`, which the steps say their rounds to.
 */
export const stepped = <S>(
  init: (graph: Graph, spacing: Layout.Spacing, sink: Observe.Sink | undefined) => S,
  step: (state: S, budget: number) => { readonly units: number; readonly done?: Placed | undefined }
): Layout.Engine["run"] =>
(graph, spacing) =>
  Effect.withFiber((fiber) => {
    const sink = Observe.boundIn(fiber, Observe.SOLVER)
    return Kernel.cooperative({ init: () => init(graph, spacing, sink), step })
  })

/**
 * `self`, its `runs` engine runs sharing one cap on units (`Budget.meter`) and one slice: what a budget with no meter
 * of its own (a draw's has one) gives each of them alone.
 */
export const metered = <A, E, R>(
  fiber: Fiber.Fiber<unknown, unknown>,
  self: Effect.Effect<A, E, R>,
  runs: number
): Effect.Effect<A, E, R> => {
  const budget = fiber.getRef(Kernel.Budget)
  return runs <= 1 || budget.meter !== undefined
    ? self
    : Effect.provideService(self, Kernel.Budget, { ...budget, meter: { units: 0 } })
}

/**
 * A placement as a pass snapshot holds it (`Observe.PassSnapshot`, for `PASS`): each placed node's box by its left and
 * top edges and its size (`Size` rules applied, as the engines place them), each group's box it has, and each line's
 * route as its points; anything not finite is left out. Made only behind a sink that takes `PASS`.
 */
export const snapshot = (stage: string, pass: number, graph: Graph, placed: Placed): Observe.Event => {
  const { h, w } = sizes(graph, indexOf(graph))
  const boxes: Array<Observe.Box> = []
  Array.forEach(graph.nodes, (node, i) => {
    const box = {
      id: node.id,
      x: v(placed.x, i) - v(w, i) / 2,
      y: v(placed.y, i) - v(h, i) / 2,
      w: v(w, i),
      h: v(h, i)
    }
    if (i < placed.x.length && allFinite([box.x, box.y, box.w, box.h])) boxes.push(box)
  })
  Array.forEach(graph.groups, (group, i) => {
    const box = { id: group.id, x: v(placed.groups, i * 4), y: v(placed.groups, i * 4 + 1) }
    const size = { w: v(placed.groups, i * 4 + 2), h: v(placed.groups, i * 4 + 3) }
    if (size.w > 0 && allFinite([box.x, box.y, size.w, size.h])) boxes.push({ ...box, ...size })
  })
  const routes: Array<Observe.Route> = []
  Array.forEach(graph.edges, (edge, k) => {
    const points = placed.routes[k] ?? NONE
    if (points.length > 0 && allFinite(points)) routes.push({ id: edge.id, points: Array.fromIterable(points) })
  })
  return { _tag: "PassSnapshot", stage, pass, boxes, routes }
}

/** Whether every number is finite. */
const allFinite = (values: ArrayLike<number>): boolean => {
  for (let i = 0; i < values.length; i++) if (!finite(values[i])) return false
  return true
}

/** Adjacency lists by node index, skipping self loops; undirected by default. */
export const adjOf = (
  graph: Graph,
  index: ReadonlyMap<string, number>,
  undirected = true
): Array<Array<number>> => {
  const adj = lists<number>(graph.nodes.length)
  for (const e of graph.edges) {
    const a = index.get(e.from)
    const b = index.get(e.to)
    if (a === undefined || b === undefined || a === b) continue
    adj[a]?.push(b)
    if (undirected) adj[b]?.push(a)
  }
  return adj
}

/** Shifts centres `p` (with extents `ext`) so the least edge sits at 0; returns the resulting span. */
export const shiftToOrigin = (p: Float64Array, ext: Float64Array): number => {
  let lo = Infinity
  let hi = 0
  for (let i = 0; i < p.length; i++) lo = Math.min(lo, v(p, i) - v(ext, i) / 2)
  if (!globalThis.Number.isFinite(lo)) return 0
  for (let i = 0; i < p.length; i++) {
    p[i] = v(p, i) - lo
    hi = Math.max(hi, v(p, i) + v(ext, i) / 2)
  }
  return hi
}

/** Nothing to place: no positions, an empty route per line. */
export const empty = (graph: Graph): Placed => ({
  width: 0,
  height: 0,
  x: NONE,
  y: NONE,
  routes: Array.map(graph.edges, () => NONE),
  groups: NONE,
  unmet: []
})
