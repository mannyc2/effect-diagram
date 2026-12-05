/**
 * What flat engines and the composer share: rule targets as node indexes, sizes with `Size` rules, pins, `Order`
 * slots, and plain routes between placed boxes that honour `Port` sides. Plain: no Schema, no Effect.
 */
import type * as Layout from "../Layout.ts"
import * as Run from "./run.ts"

type Graph = Layout.Graph
type Placed = Layout.Placed
type Rule = Layout.Rule
export type Pin = Extract<Rule, { readonly _tag: "Pin" }>
/** A box as its centre and size: cx, cy, width, height. */
export type Box = readonly [number, number, number, number]
/** A point on a box's border and the direction a line leaves it by: x, y, dx, dy. */
export type End = readonly [number, number, number, number]

/** No points: the route of a line not drawn, and empty positions; never written to. */
export const NONE: Float64Array = /*#__PURE__*/ new Float64Array(0)

const isIds = (t: Layout.Targets): t is ReadonlyArray<string> => Array.isArray(t)

/** A rule's target ids. The caller expanded selectors to ids already, so a selector here names only its `ids`. */
export const targetIds = (t: Layout.Targets): ReadonlyArray<string> => (isIds(t) ? t : t.ids ?? [])

/** Node index by id. */
export const indexOf = (graph: Graph): Map<string, number> => {
  const index = new Map<string, number>()
  graph.nodes.forEach((node, i) => index.set(node.id, i))
  return index
}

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
  const present = t.filter((v) => seq.includes(v))
  const slots = present.map((v) => seq.indexOf(v)).sort((a, b) => a - b)
  slots.forEach((slot, i) => (seq[slot] = present[i] ?? 0))
}

/** Node order with every `Order` rule applied. */
export const ordered = (graph: Graph, index: ReadonlyMap<string, number>): Array<number> => {
  const seq = graph.nodes.map((_, i) => i)
  for (const r of graph.rules) if (r._tag === "Order") reorder(seq, members(r.targets, index))
  return seq
}

/** The largest size a `Size` rule may give, in px: no sum of sizes overflows. */
const MOST = 2 ** 16
/** Each node's size with `Size` rules applied, each kept within 0..65,536 px. */
export const sizes = (graph: Graph, index: ReadonlyMap<string, number>): { w: Float64Array; h: Float64Array } => {
  const w = new Float64Array(graph.nodes.length)
  const h = new Float64Array(graph.nodes.length)
  graph.nodes.forEach((node, i) => {
    w[i] = node.width
    h[i] = node.height
  })
  const fit = (n: number) => Math.min(MOST, Math.max(0, n))
  for (const r of graph.rules) {
    if (r._tag !== "Size") continue
    for (const i of members(r.targets, index)) {
      if (r.width !== undefined) w[i] = fit(r.width)
      if (r.minWidth !== undefined) w[i] = fit(Math.max(w[i] ?? 0, r.minWidth))
      if (r.height !== undefined) h[i] = fit(r.height)
      if (r.aspect !== undefined) h[i] = fit((w[i] ?? 0) / r.aspect)
    }
  }
  return { w, h }
}

/** Each part's pin, the last rule winning. */
export const pinsOf = (graph: Graph): Map<string, Pin> => {
  const out = new Map<string, Pin>()
  for (const r of graph.rules) if (r._tag === "Pin") out.set(r.part, r)
  return out
}

/** A straight line as one cubic segment. */
export const straight = (x0: number, y0: number, x1: number, y1: number): Float64Array =>
  Float64Array.of(
    x0,
    y0,
    x0 + (x1 - x0) / 3,
    y0 + (y1 - y0) / 3,
    x0 + (2 * (x1 - x0)) / 3,
    y0 + (2 * (y1 - y0)) / 3,
    x1,
    y1
  )

/** A polyline as a chain of cubics: straight runs, corners rounded with `radius`. */
export const rounded = (pts: ReadonlyArray<readonly [number, number]>, radius: number): Float64Array => {
  let [cx, cy] = pts[0] ?? [0, 0]
  const out: Array<number> = [cx, cy]
  const line = (x: number, y: number) => {
    out.push(cx + (x - cx) / 3, cy + (y - cy) / 3, cx + (2 * (x - cx)) / 3, cy + (2 * (y - cy)) / 3, x, y)
    ;[cx, cy] = [x, y]
  }
  for (let i = 1; i < pts.length; i++) {
    const [px, py] = pts[i] ?? [0, 0]
    const next = pts[i + 1]
    if (next === undefined) {
      line(px, py)
      break
    }
    const [l0, l1] = [Math.hypot(px - cx, py - cy), Math.hypot(next[0] - px, next[1] - py)]
    if (l0 < 1e-9 || l1 < 1e-9) continue
    const [d0x, d0y, d1x, d1y] = [(px - cx) / l0, (py - cy) / l0, (next[0] - px) / l1, (next[1] - py) / l1]
    const r = Math.min(radius, l0 / 2, l1 / 2)
    line(px - d0x * r, py - d0y * r)
    const [qx, qy] = [px + d1x * r, py + d1y * r]
    out.push(cx + d0x * r * 0.55, cy + d0y * r * 0.55, qx - d1x * r * 0.55, qy - d1y * r * 0.55, qx, qy)
    ;[cx, cy] = [qx, qy]
  }
  return Float64Array.from(out)
}

/** The middle of the side of a box that faces `toward`, and the way out of it. */
export const facing = (cx: number, cy: number, w: number, h: number, tx: number, ty: number): End => {
  const dx = tx - cx
  const dy = ty - cy
  if (Math.abs(dx) * h > Math.abs(dy) * w) return dx > 0 ? [cx + w / 2, cy, 1, 0] : [cx - w / 2, cy, -1, 0]
  return dy > 0 ? [cx, cy + h / 2, 0, 1] : [cx, cy - h / 2, 0, -1]
}

/** A curve from end to end, leaving and entering square to their sides. */
export const link = (a: End, b: End): Float64Array => {
  const reach = Math.max(12, Math.hypot(b[0] - a[0], b[1] - a[1]) / 3)
  return Float64Array.of(
    a[0],
    a[1],
    a[0] + a[2] * reach,
    a[1] + a[3] * reach,
    b[0] + b[2] * reach,
    b[1] + b[3] * reach,
    b[0],
    b[1]
  )
}

const FLOW: Record<Layout.Direction, readonly [number, number]> = { TB: [0, 1], BT: [0, -1], LR: [1, 0], RL: [-1, 0] }

/** A port side as a unit vector: flow-relative sides turn with the direction, fixed sides do not. */
export const sideVector = (side: Layout.Side, dir: Layout.Direction): readonly [number, number] => {
  const [fx, fy] = FLOW[dir]
  switch (side) {
    case "after":
      return [fx, fy]
    case "before":
      return [-fx, -fy]
    case "start":
      return fy !== 0 ? [-1, 0] : [0, -1]
    case "end":
      return fy !== 0 ? [1, 0] : [0, 1]
    case "top":
      return [0, -1]
    case "bottom":
      return [0, 1]
    case "left":
      return [-1, 0]
    case "right":
      return [1, 0]
  }
}

/** Each line end's side from `Port` rules, keyed `line \0 from|to`. */
export const portSides = (graph: Graph): Map<string, Layout.Side> => {
  const out = new Map<string, Layout.Side>()
  for (const r of graph.rules) {
    if (r._tag !== "Port") continue
    for (const id of targetIds(r.lines)) {
      if (r.end !== "to") out.set(`${id}\u0000from`, r.side)
      if (r.end !== "from") out.set(`${id}\u0000to`, r.side)
    }
  }
  return out
}

/** A loop on a box's right side. */
export const loop = (cx: number, cy: number, w: number, h: number): Float64Array => {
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
  keep: (k: number) => boolean = () => true
): Array<Float64Array> => {
  const sides = portSides(graph)
  const box = (i: number): Box => [x[i] ?? 0, y[i] ?? 0, w[i] ?? 0, h[i] ?? 0]
  // Each line alone: a line the caller routes itself (`keep` false) is left unrouted.
  return graph.edges.map((e, k) => {
    const a = index.get(e.from)
    const b = index.get(e.to)
    if (a === undefined || b === undefined || !keep(k)) return NONE
    if (a === b) return loop(...box(a))
    const end = (i: number, other: number, which: string): End => {
      const [cx, cy, bw, bh] = box(i)
      const side = sides.get(`${e.id}\u0000${which}`)
      if (side === undefined) return facing(cx, cy, bw, bh, x[other] ?? 0, y[other] ?? 0)
      const [vx, vy] = sideVector(side, graph.direction)
      return [cx + (vx * bw) / 2, cy + (vy * bh) / 2, vx, vy]
    }
    return link(end(a, b, "from"), end(b, a, "to"))
  })
}

/** The placement with every line an engine left unrouted given a curve between facing sides (or its ports). */
export const withRoutes = (graph: Graph, placed: Placed): Placed => {
  if (graph.edges.every((_, k) => (placed.routes[k]?.length ?? 0) >= 4)) return placed
  const index = indexOf(graph)
  const { h, w } = sizes({ ...graph, rules: [] }, index)
  const fill = routeAll(graph, index, placed.x, placed.y, w, h)
  const routes = graph.edges.map((_, k) => {
    const r = placed.routes[k]
    return r !== undefined && r.length >= 4 ? r : fill[k] ?? NONE
  })
  return { ...placed, routes }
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
    if (r._tag !== "Align") continue
    const [at, extent] = r.axis === "x" ? [x, size.w] : [y, size.h]
    const side = r.at === "start" ? -0.5 : r.at === "end" ? 0.5 : 0
    let lo = Infinity
    let hi = -Infinity
    for (const i of members(r.targets, index)) {
      lo = Math.min(lo, (at[i] ?? 0) + side * (extent[i] ?? 0))
      hi = Math.max(hi, (at[i] ?? 0) + side * (extent[i] ?? 0))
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
  const { h, w } = size
  let right = 0
  let bottom = 0
  for (let i = 0; i < x.length; i++) {
    right = Math.max(right, (x[i] ?? 0) + (w[i] ?? 0) / 2)
    bottom = Math.max(bottom, (y[i] ?? 0) + (h[i] ?? 0) / 2)
  }
  const routes = routeAll(graph, index, x, y, w, h)
  return { width: right, height: bottom, x, y, routes, groups: NONE, unmet }
}

/** An engine that places in one step. */
export const once = (graph: Graph, place: () => Placed): Run.Run<Placed> =>
  Run.make({
    init: () => undefined,
    step: () => ({ units: graph.nodes.length + graph.edges.length + 1, done: place() })
  })

/** Nothing to place: no positions, an empty route per line. */
export const empty = (graph: Graph): Placed => ({
  width: 0,
  height: 0,
  x: NONE,
  y: NONE,
  routes: graph.edges.map(() => NONE),
  groups: NONE,
  unmet: []
})
