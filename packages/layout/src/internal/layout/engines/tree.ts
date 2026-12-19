/**
 * The tree engine for one flat level: tidy trees along LR/RL (both sides of a root when `Port` says `before`) and
 * indented outlines along TB/BT. Honours Order, Port and Size; the composer adds Group, the drawing Nudge.
 */
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import { K } from "../geom.ts"
import type * as Layout from "../layoutTypes.ts"
import * as P from "../place.ts"

/** A graph read as a forest: each node's parent and the line from it, its children in order, and the roots. */
interface Forest {
  readonly n: number
  readonly parent: Int32Array
  readonly via: Int32Array
  readonly kids: ReadonlyArray<Array<number>>
  readonly roots: ReadonlyArray<number>
}

/** Each node's parent: the first line into it that closes no cycle; the children and roots in the graph's order. */
const forestOf = (graph: Layout.Graph, index: ReadonlyMap<string, number>): Forest => {
  const n = graph.nodes.length
  const parent = new Int32Array(n).fill(-1)
  const via = new Int32Array(n).fill(-1)
  const kids = P.lists<number>(n)
  const roots: Array<number> = []
  Array.forEach(graph.edges, (e, k) => {
    const a = index.get(e.from) ?? -1
    const b = index.get(e.to) ?? -1
    if (a < 0 || b < 0 || a === b || P.v(parent, b) !== -1) return
    for (let q = a; q !== -1; q = P.v(parent, q)) if (q === b) return
    parent[b] = a
    via[b] = k
  })
  for (const i of P.ordered(graph, index)) (P.v(parent, i) < 0 ? roots : kids[P.v(parent, i)] ?? []).push(i)
  return { n, parent, via, kids, roots }
}

/**
 * The forest walked depth first in order (`pre`), with each node's depth and the side of its parent it grows to: the
 * side its line's `Port` names along the flow, else its parent's (a root's, after).
 */
const walk = (
  graph: Layout.Graph,
  f: Forest,
  ports: ReturnType<typeof P.portSides>,
  flow: readonly [number, number]
) => {
  const pre: Array<number> = []
  const side = new Int8Array(f.n).fill(1)
  const depth = new Int32Array(f.n)
  for (const stack = [...f.roots].reverse(); stack.length > 0;) {
    const i = stack.pop() ?? 0
    pre.push(i)
    const p = P.v(f.parent, i)
    const port = ports.get(`${graph.edges[P.v(f.via, i)]?.id}\u0000from`)
    const [px, py] = port === undefined ? [0, 0] : P.sideVector(port, graph.direction)
    const along = px * flow[0] + py * flow[1]
    side[i] = along !== 0 ? Number.sign(along) : p < 0 ? 1 : P.v(side, p)
    depth[i] = p < 0 ? 0 : P.v(depth, p) + 1
    stack.push(...[...(f.kids[i] ?? [])].reverse())
  }
  return { pre, side, depth }
}
type Walk = ReturnType<typeof walk>

/** An indented outline: one row a node in walk order, indented a rank a level, top-level rows a gap further apart. */
const placeOutline = (
  walked: Walk,
  size: { readonly w: Float64Array; readonly h: Float64Array },
  gap: number,
  rank: number,
  x: Float64Array,
  y: Float64Array
): void => {
  let row = 0
  for (const i of walked.pre) {
    if (P.v(walked.depth, i) <= 1 && row > 0) row += gap
    x[i] = P.v(walked.depth, i) * rank + P.v(size.w, i) / 2
    y[i] = row + P.v(size.h, i) / 2
    row = row + P.v(size.h, i) + gap
  }
}

/**
 * A tidy tree along the flow: each subtree's extent across it found leaves up, its children on each side centred on
 * it a gap apart (two between children with children of their own), roots stacked two gaps apart, then each child put
 * a rank past its parent (a rank and a half past a root) on its side.
 */
const placeTidy = (
  f: Forest,
  walked: Walk,
  size: { readonly w: Float64Array; readonly h: Float64Array },
  gap: number,
  rank: number,
  x: Float64Array,
  y: Float64Array
): void => {
  const { kids, parent } = f
  const { pre, side } = walked
  const ext = new Float64Array(f.n)
  const mid = new Float64Array(f.n)
  const rel = new Float64Array(f.n)
  for (let k = pre.length - 1; k >= 0; k--) {
    const i = P.v(pre, k)
    let top = -P.v(size.h, i) / 2
    let bottom = P.v(size.h, i) / 2
    for (const s of [1, -1]) {
      const list = Array.filter(kids[i] ?? [], (c) => side[c] === s)
      let at = 0
      let last = 0
      Array.forEach(list, (c, j) => {
        const next = list[j + 1]
        rel[c] = at
        last = next === undefined ? 0 : (kids[c]?.length ?? 0) + (kids[next]?.length ?? 0) > 0 ? 2 * gap : gap
        at += P.v(ext, c) + last
      })
      const a = list[0] ?? -1
      const b = list.at(-1) ?? -1
      if (a < 0) continue
      const centre = (P.v(rel, a) + P.v(mid, a) + P.v(rel, b) + P.v(mid, b)) / 2
      for (const c of list) rel[c] = P.v(rel, c) - centre
      top = Math.min(top, -centre)
      bottom = Math.max(bottom, at - last - centre)
    }
    ext[i] = bottom - top
    mid[i] = -top
  }
  let band = 0
  for (const r of f.roots) {
    y[r] = band + P.v(mid, r)
    band = band + P.v(ext, r) + 2 * gap
  }
  for (const i of pre) {
    for (const c of kids[i] ?? []) {
      y[c] = P.v(y, i) + P.v(rel, c) + P.v(mid, c)
      const reach = P.v(size.w, i) / 2 + (P.v(parent, i) < 0 ? rank * 1.5 : rank) + P.v(size.w, c) / 2
      x[c] = P.v(x, i) + P.v(side, c) * reach
    }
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
  const ports = P.portSides(graph)
  const flow = P.sideVector("after", graph.direction)
  const fx = flow[0]
  const fy = flow[1]
  const outline = fy !== 0
  const forest = forestOf(graph, index)
  const { parent, via } = forest
  const walked = walk(graph, forest, ports, flow)
  const x = new Float64Array(n)
  const y = new Float64Array(n)
  if (outline) placeOutline(walked, size, spacing.node, spacing.rank, x, y)
  else placeTidy(forest, walked, size, spacing.node, spacing.rank, x, y)
  for (let i = 0; i < n; i++) {
    if (fx < 0) x[i] = -P.v(x, i)
    if (fy < 0) y[i] = -P.v(y, i)
  }
  const width = P.shiftToOrigin(x, w)
  const height = P.shiftToOrigin(y, h)
  // A child's line from its parent is the tree's own unless a `Port` places either end; the rest route plainly.
  const own = (c: number, id = graph.edges[P.v(via, c)]?.id) =>
    P.v(parent, c) >= 0 && !ports.has(`${id}\u0000from`) && !ports.has(`${id}\u0000to`)
  const mine = new Set(Array.map(Array.filter(P.indices(n), (c) => own(c)), (c) => P.v(via, c)))
  const routes = P.routeAll(graph, index, x, y, w, h, (k) => !mine.has(k))
  const at = (i: number, vx: number, vy: number): P.End => [
    P.v(x, i) + (vx * P.v(w, i)) / 2,
    P.v(y, i) + (vy * P.v(h, i)) / 2,
    vx,
    vy
  ]
  for (let c = 0; c < n; c++) {
    if (!own(c)) continue
    const p = P.v(parent, c)
    const k = P.v(via, c)
    if (!outline) {
      const s = P.v(walked.side, c) * fx
      routes[k] = P.link(at(p, s, 0), at(c, -s, 0))
      continue
    }
    const sx = P.v(x, p) - P.v(w, p) / 2 + Math.min(spacing.rank / 2, P.v(w, p) / 2)
    routes[k] = elbow(sx, P.v(y, p) + (fy * P.v(h, p)) / 2, P.v(x, c) - P.v(w, c) / 2, P.v(y, c), fy)
  }
  return { width, height, x, y, routes, groups: P.NONE, unmet: [] }
}

/** The flat tree engine; `Layout.tree` is this one run through the composer. */
export const tree: Layout.Engine = {
  name: "tree",
  honors: ["Order", "Port", "Group", "Size", "Nudge"],
  run: /*#__PURE__*/ P.once("tree", place),
  resumable: /*#__PURE__*/ P.onceResumable("tree", place)
}
