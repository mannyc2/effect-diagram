/**
 * The tree engine for one flat level: tidy trees along LR/RL (both sides of a root when `Port` says `before`) and
 * indented outlines along TB/BT. Honours Order, Port and Size; the composer adds Group, the drawing Nudge.
 */
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import { K } from "../geom.ts"
import type * as Layout from "../layoutTypes.ts"
import * as P from "../place.ts"

const { v } = P

/**
 * A graph read as a forest: each node's parent, by the first line into it that closes no cycle (`via`), its children
 * in the graph's order, the nodes depth first (`pre`), and each one's depth and the side of its parent it grows to:
 * the side its line's `Port` names along the flow, else its parent's (a root's, after).
 */
const forestOf = (graph: Layout.Graph, index: ReadonlyMap<string, number>, ports: ReturnType<typeof P.portsOf>) => {
  const n = graph.nodes.length
  const parent = new Int32Array(n).fill(-1)
  const via = new Int32Array(n).fill(-1)
  Array.forEach(graph.edges, (e, k) => {
    const a = index.get(e.from) ?? -1
    const b = index.get(e.to) ?? -1
    if (a < 0 || b < 0 || a === b || v(parent, b) !== -1) return
    for (let q = a; q !== -1; q = v(parent, q)) if (q === b) return
    parent[b] = a
    via[b] = k
  })
  const kids = P.lists<number>(n)
  const roots: Array<number> = []
  for (const i of P.ordered(graph, index)) (kids[v(parent, i)] ?? roots).push(i)
  const flow = P.sideVector("after", graph.direction)
  const pre: Array<number> = []
  const side = new Int8Array(n).fill(1)
  const depth = new Int32Array(n)
  for (const stack = Array.reverse(roots); stack.length > 0;) {
    const i = stack.pop() ?? 0
    const p = v(parent, i)
    const port = ports(graph.edges[v(via, i)]?.id ?? "", "from")
    const [px, py] = port === undefined ? [0, 0] : P.sideVector(port.side, graph.direction)
    side[i] = Number.sign(px * flow[0] + py * flow[1]) || (side[p] ?? 1)
    depth[i] = (depth[p] ?? -1) + 1
    pre.push(i)
    stack.push(...Array.reverse(kids[i] ?? []))
  }
  return { parent, via, kids, roots, pre, side, depth }
}
type Forest = ReturnType<typeof forestOf>

type Sizes = ReturnType<typeof P.sizes>

/** An indented outline: one row a node in walk order, indented a rank a level, top-level rows a gap further apart. */
const outline = (
  { depth, pre }: Forest,
  { h, w }: Sizes,
  gap: number,
  rank: number,
  x: Float64Array,
  y: Float64Array
) => {
  let row = 0
  for (const i of pre) {
    if (v(depth, i) <= 1 && row > 0) row += gap
    x[i] = v(depth, i) * rank + v(w, i) / 2
    y[i] = row + v(h, i) / 2
    row += v(h, i) + gap
  }
}

/**
 * A tidy tree along the flow: each subtree's reach across it above and below its root found leaves up, its children on
 * each side centred on it a gap apart (two between children with children of their own), roots stacked two gaps apart,
 * then each child put a rank past its parent (a rank and a half past a root) on its side.
 */
const tidy = (f: Forest, { h, w }: Sizes, gap: number, rank: number, x: Float64Array, y: Float64Array) => {
  const { kids, parent, pre, roots, side } = f
  const above = h.map((q) => q / 2)
  const below = h.map((q) => q / 2)
  /** Each node's middle past its parent's, then of a root, past zero. */
  const past = new Float64Array(h.length)
  for (const i of Array.reverse(pre)) {
    for (const s of [1, -1]) {
      const list = Array.filter(kids[i] ?? [], (c) => side[c] === s)
      const first = list[0]
      const last = list.at(-1)
      if (first === undefined || last === undefined) continue
      let at = 0
      Array.forEach(list, (c, j) => {
        past[c] = at + v(above, c)
        const next = list[j + 1]
        const apart = next === undefined ? 0 : (kids[c]?.length ?? 0) + (kids[next]?.length ?? 0) > 0 ? 2 * gap : gap
        at += v(above, c) + v(below, c) + apart
      })
      const centre = (v(past, first) + v(past, last)) / 2
      for (const c of list) past[c] = v(past, c) - centre
      above[i] = Math.max(v(above, i), centre)
      below[i] = Math.max(v(below, i), at - centre)
    }
  }
  let band = 0
  for (const r of roots) {
    past[r] = band + v(above, r)
    band += v(above, r) + v(below, r) + 2 * gap
  }
  for (const i of pre) {
    const p = v(parent, i)
    y[i] = v(past, i) + (y[p] ?? 0)
    if (p >= 0) x[i] = v(x, p) + v(side, i) * (v(w, p) / 2 + (v(parent, p) < 0 ? rank * 1.5 : rank) + v(w, i) / 2)
  }
}

/**
 * An outline's line from a parent to a child: down from the parent's left edge (half a rank in), then a rounded
 * elbow of at most 8 px into the child's left edge, as four cubic segments.
 */
const elbow = (sx: number, sy: number, ex: number, ey: number, fy: number): Float64Array => {
  const bend = Math.min(8, (ex - sx) / 2, Math.abs(ey - sy) / 2)
  const ty = ey - fy * bend
  const k1 = bend * (1 - K)
  const mx = sx + bend
  const s1 = sy + fy
  // dprint-ignore: cubic Bezier outline elbow (4 segments as x,y pairs)
  return Float64Array.of(
    sx, sy, sx, sy, sx, s1, sx, s1, sx, s1, sx, ty, sx, ty,
    sx, ty + fy * k1, mx - k1, ey, mx, ey, mx + (ex - mx) / 3, ey, mx + (2 * (ex - mx)) / 3, ey, ex, ey
  )
}

const place = (graph: Layout.Graph, spacing: Layout.Spacing): Layout.Placed => {
  const n = graph.nodes.length
  if (n === 0) return P.empty(graph)
  const index = P.indexOf(graph)
  const size = P.sizes(graph, index)
  const { h, w } = size
  const ports = P.portsOf(graph)
  const [fx, fy] = P.sideVector("after", graph.direction)
  const forest = forestOf(graph, index, ports)
  const x = new Float64Array(n)
  const y = new Float64Array(n)
  const arrange = fy !== 0 ? outline : tidy
  arrange(forest, size, spacing.node, spacing.rank, x, y)
  if (fx < 0) x.forEach((q, i) => (x[i] = -q))
  if (fy < 0) y.forEach((q, i) => (y[i] = -q))
  const width = P.shiftToOrigin(x, w)
  const height = P.shiftToOrigin(y, h)
  // A child's line from its parent is the tree's own unless a `Port` places either end; the rest route plainly.
  const child = new Map<number, number>()
  Array.forEach(forest.via, (k, c) => {
    const id = graph.edges[k]?.id
    if (id !== undefined && ports(id, "from") === undefined && ports(id, "to") === undefined) child.set(k, c)
  })
  const routes = P.routeAll(graph, index, x, y, w, h, (k) => !child.has(k))
  for (const [k, c] of child) {
    const p = v(forest.parent, c)
    if (fy === 0) {
      const s = v(forest.side, c) * fx
      const end = (i: number, s: number): P.End => [v(x, i) + (s * v(w, i)) / 2, v(y, i), s, 0]
      routes[k] = P.link(end(p, s), end(c, -s))
    } else {
      const sx = v(x, p) - v(w, p) / 2 + Math.min(spacing.rank / 2, v(w, p) / 2)
      routes[k] = elbow(sx, v(y, p) + (fy * v(h, p)) / 2, v(x, c) - v(w, c) / 2, v(y, c), fy)
    }
  }
  return { width, height, x, y, routes, groups: P.NONE, unmet: [] }
}

/** The flat tree engine; `Layout.tree` is this one run through the composer. */
export const tree: Layout.Engine = {
  name: "tree",
  honors: ["Order", "Port", "Group", "Size", "Nudge"],
  run: /*#__PURE__*/ P.once("tree", place)
}
