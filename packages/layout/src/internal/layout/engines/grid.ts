/**
 * The grid engine. Every part takes a cell and every group a solid rectangle of cells laid out innermost first. Lines
 * with `Port` rules and `Align` rules drive relative cell placement; sets are shelf-packed; columns and rows size to
 * their parts plus group insets and captions; lines whose square route would cross a part route along the inter-cell
 * gaps with fewest turns, clear of group captions, their corners rounded as wide as the parts and captions leave room
 * for. Honours Pin, Order, Align, Port, Group, Size.
 * The cells and tracks are in `grid/cells.ts`.
 */
import * as Geometry from "@effect-diagram/scene/Geometry"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import { type Box4, K, overlaps, type Pt, straight } from "../geom.ts"
import { MinHeap } from "../graphOps.ts"
import type * as Layout from "../layoutTypes.ts"
import * as P from "../place.ts"
import { layoutTracks, type Tracks, treeOf } from "./grid/cells.ts"

const { v } = P

// ── Lines ───────────────────────────────────────────────────────────────────

/** A route in at most two turns: straight when the ends line up, else an elbow or a step. */
const square = (s: P.End, t: P.End): Array<Pt> => {
  const x0 = s[0]
  const y0 = s[1]
  const x1 = t[0]
  const y1 = t[1]
  if (Math.abs(x1 - x0) <= 1 || Math.abs(y1 - y0) <= 1) return [[x0, y0], [x1, y1]]
  const leaves = Math.abs(s[2]) > Math.abs(s[3])
  const enters = Math.abs(t[2]) > Math.abs(t[3])
  const mid: Array<Pt> = leaves && enters
    ? [[(x0 + x1) / 2, y0], [(x0 + x1) / 2, y1]]
    : leaves || enters
    ? [leaves ? [x1, y0] : [x0, y1]]
    : [[x0, (y0 + y1) / 2], [x1, (y0 + y1) / 2]]
  return [[x0, y0], ...mid, [x1, y1]]
}

/** Whether the box around a segment overlaps any of `boxes`. */
const through = (p: Pt, q: Pt, boxes: ReadonlyArray<Box4>): boolean => {
  const x0 = Math.min(p[0], q[0])
  const y0 = Math.min(p[1], q[1])
  const x1 = Math.max(p[0], q[0])
  const y1 = Math.max(p[1], q[1])
  return Array.some(boxes, (b) => overlaps(b, x0, y0, x1, y1, 1))
}

/**
 * How large a corner's curve can be to stay clear of `boxes`: 1, all of it, is a quarter of an ellipse from `a` to `b`
 * round the corner `c`. Where a box's point nearest to `c` is `u` of the way across that quarter and `w` of the way
 * down, the largest that passes it is `u + w + √(2uw)`. A box in line with the corner is where the line starts or ends.
 */
const largest = (a: Pt, c: Pt, b: Pt, boxes: ReadonlyArray<Box4>): number =>
  Array.reduce(boxes, 1, (least, [x0, y0, x1, y1]) => {
    const u = (Number.clamp(c[0], { minimum: x0, maximum: x1 }) - c[0]) / (a[0] + b[0] - 2 * c[0])
    const w = (Number.clamp(c[1], { minimum: y0, maximum: y1 }) - c[1]) / (a[1] + b[1] - 2 * c[1])
    return u > 0 && w > 0 ? Math.min(least, u + w + Math.sqrt(2 * u * w)) : least
  })

/** The point `t` of the way from `p` to `q`. */
const between = (p: Pt, q: Pt, t: number): Pt => [Geometry.lerp(p[0], q[0], t), Geometry.lerp(p[1], q[1], t)]

/**
 * A polyline as cubics, each corner rounded from the middle of one segment to the middle of the next, or from as near to
 * them as keeps the curve clear of `boxes`.
 */
const cornered = (pts: ReadonlyArray<Pt>, boxes: ReadonlyArray<Box4>): Float64Array => {
  const s = pts[0] ?? [0, 0]
  const t = pts.at(-1) ?? [0, 0]
  if (pts.length < 3) return straight(s[0], s[1], t[0], t[1])
  const out: Array<number> = [s[0], s[1]]
  let from = s
  for (let k = 1; k < pts.length - 1; k++) {
    const c = pts[k] ?? [0, 0]
    const next = pts[k + 1] ?? [0, 0]
    const to = k === pts.length - 2 ? next : between(c, next, 0.5)
    const size = largest(from, c, to, boxes)
    const a = between(c, from, size)
    const b = between(c, to, size)
    if (size < 1) out.push(...straight(from[0], from[1], a[0], a[1]).subarray(2))
    out.push(...between(a, c, K), ...between(b, c, K), ...b)
    if (size < 1) out.push(...straight(b[0], b[1], to[0], to[1]).subarray(2))
    from = to
  }
  return Float64Array.from(out)
}

/** A polyline without the points it runs straight through. */
const unbent = (path: ReadonlyArray<Pt>): Array<Pt> =>
  Array.filter(path, (p, i) => {
    const a = path[i - 1]
    const b = path[i + 1]
    return a === undefined || b === undefined ||
      !((a[0] === p[0] && p[0] === b[0]) || (a[1] === p[1] && p[1] === b[1]))
  })

/** Shortest-turns path along gap lines between columns/rows, clear of group captions. */
const byGaps = (
  s: P.End,
  t: P.End,
  cells: readonly [Pt, Pt],
  gaps: readonly [Float64Array, Float64Array],
  captions: ReadonlyArray<Box4>,
  turn: number
): Array<Pt> | undefined => {
  const [gx, gy] = gaps
  const nc = gx.length
  const n = nc * gy.length
  /** Where an end meets the gap line its side faces, and the two crossings of that line beside it. */
  const attach = (e: P.End, [c, r]: Pt) => {
    const flat = Math.abs(e[2]) > Math.abs(e[3])
    const k = flat ? c + (e[2] > 0 ? 1 : 0) : r + (e[3] > 0 ? 1 : 0)
    const at: Pt = flat ? [gx[k] ?? 0, e[1]] : [e[0], gy[k] ?? 0]
    return { at, way: flat ? 0 : 1, ids: flat ? [r * nc + k, (r + 1) * nc + k] : [k * nc + c, k * nc + c + 1] }
  }
  const sa = attach(s, cells[0])
  const ta = attach(t, cells[1])
  if (Math.abs(sa.at[0] - ta.at[0]) < 0.5 && Math.abs(sa.at[1] - ta.at[1]) < 0.5) return undefined
  // The crossings by row and column, then where the two ends meet the lines.
  const xy = (id: number): Pt => (id < n ? [gx[id % nc] ?? 0, gy[Math.floor(id / nc)] ?? 0] : id === n ? sa.at : ta.at)
  const moves = (id: number): ReadonlyArray<number> => {
    if (id === n) return sa.way === ta.way && sa.ids[0] === ta.ids[0] ? [...sa.ids, n + 1] : sa.ids
    if (id > n) return []
    const c = id % nc
    return Array.filter([
      c > 0 ? id - 1 : -1,
      c < nc - 1 ? id + 1 : -1,
      id - nc,
      id + nc < n ? id + nc : -1,
      ta.ids.includes(id) ? n + 1 : -1
    ], (x) => x >= 0)
  }
  const onEdge = (p: number, q: number, lines: Float64Array) =>
    p === q && (p === lines[0] || p === lines[lines.length - 1])
  /** `cost` and what a move adds past its length: a turn, a turn into the end, and one for running along the outside. */
  const turned = (cost: number, was: number, way: number, next: number, p: Pt, q: Pt) =>
    cost + (way !== was ? turn : 0) + (next > n && way !== ta.way ? turn : 0) +
    (onEdge(p[0], q[0], gx) || onEdge(p[1], q[1], gy) ? turn : 0)
  // A state is a crossing and the way it was come to by, 0 along x and 1 along y.
  const best = new Float64Array((n + 2) * 2).fill(Infinity)
  const back = new Int32Array((n + 2) * 2).fill(-1)
  const heap = new MinHeap()
  best[n * 2 + sa.way] = 0
  heap.push(0, n * 2 + sa.way)
  for (let top = heap.pop(); top !== undefined; top = heap.pop()) {
    const [cost, state] = top
    if (cost > (best[state] ?? 0)) continue
    const p = xy(state >> 1)
    for (const next of moves(state >> 1)) {
      const q = xy(next)
      if (through(p, q, captions)) continue
      const dx = Math.abs(q[0] - p[0])
      const dy = Math.abs(q[1] - p[1])
      const way = dx > dy ? 0 : 1
      const c = turned(cost + dx + dy, state & 1, way, next, p, q)
      const to = next * 2 + way
      if (c >= (best[to] ?? 0)) continue
      best[to] = c
      back[to] = state
      heap.push(c, to)
    }
  }
  const end = (n + 1) * 2 + ((best[(n + 1) * 2] ?? 0) <= (best[(n + 1) * 2 + 1] ?? 0) ? 0 : 1)
  if ((best[end] ?? 0) === Infinity) return undefined
  const path: Array<Pt> = [[t[0], t[1]]]
  for (let st = end; st >= 0; st = back[st] ?? 0) path.push(xy(st >> 1))
  path.push([s[0], s[1]])
  return unbent(path.reverse())
}

// ── Placement ───────────────────────────────────────────────────────────────

/** The lines midway between tracks, and one half a gap outside each end. */
const gapLines = ({ after, before, size, start }: Tracks, gap: number): Float64Array => {
  const ends = start.map((q, c) => q + v(size, c) + v(after, c))
  const last = start.length - 1
  return Float64Array.from([...start, 0], (_, c) =>
    c === 0
      ? v(start, 0) - v(before, 0) - gap / 2
      : c > last
      ? v(ends, last) + gap / 2
      : (v(ends, c - 1) + v(start, c) - v(before, c)) / 2)
}

const place = (graph: Layout.Graph, spacing: Layout.Spacing): Layout.Placed => {
  if (graph.nodes.length === 0) return P.empty(graph)
  const index = P.indexOf(graph)
  const t = treeOf(graph, index)
  const size = P.sizes(graph, index)
  const { cell, cols, rows, turn } = layoutTracks(graph, index, t, size, spacing)
  const x = Float64Array.from(
    graph.nodes,
    (_, i) => v(cols.start, v(cols.first, i)) + v(cols.size, v(cols.first, i)) / 2
  )
  const y = Float64Array.from(graph.nodes, (_, i) => v(rows.start, v(rows.first, i)) + v(size.h, i) / 2)
  /** Where a group starts and ends along x or y. */
  const span = ({ far, first, last, near, size, start }: Tracks, i: number): Pt => [
    v(start, v(first, i)) - v(near, i),
    v(start, v(last, i)) + v(size, v(last, i)) + v(far, i)
  ]
  const around = Array.map(graph.groups, (_, g) => {
    const [x0, x1] = span(cols, t.N + g)
    const [y0, y1] = span(rows, t.N + g)
    return { x0, y0, x1, y1 }
  })
  const captions = Array.flatMap(graph.groups, ({ label, padding }, g): Array<Box4> => {
    const { x0, y0 } = around[g] ?? { x0: 0, y0: 0 }
    return label === undefined ? [] : [[x0, y0, x0 + padding + label.width + 8, y0 + padding + label.height]]
  })
  const at = (i: number): P.Box => [v(x, i), v(y, i), v(size.w, i), v(size.h, i)]
  const boxes = Array.map(graph.nodes, (_, i): Box4 => {
    const [cx, cy, w, h] = at(i)
    return [cx - w / 2, cy - h / 2, cx + w / 2, cy - h / 2 + h]
  })
  const dirOf = (i: number) => t.directionOf(v(t.up, i))
  const routes = P.routeAll(graph, index, x, y, size.w, size.h, undefined, dirOf)
  const gaps = [gapLines(cols, spacing.node), gapLines(rows, spacing.rank)] as const
  // Round the parts by 4 px, or by half the way to the nearest gap line.
  const room = Math.min(4, spacing.node / 4, spacing.rank / 4)
  const solid = [
    ...Array.map(boxes, ([x0, y0, x1, y1]): Box4 => [x0 - room, y0 - room, x1 + room, y1 + room]),
    ...captions
  ]
  const ports = P.portsOf(graph)
  Array.forEach(graph.edges, (e, k) => {
    const a = index.get(e.from)
    const b = index.get(e.to)
    if (a === undefined || b === undefined || a === b) return
    const from = P.portEnd(at(a), at(b), ports(e.id, "from")?.side, dirOf(a))
    const to = P.portEnd(at(b), at(a), ports(e.id, "to")?.side, dirOf(b))
    const simple = square(from, to)
    if (!Array.some(simple, (p, j) => j > 0 && through(simple[j - 1] ?? p, p, boxes))) return
    const way = byGaps(from, to, [cell(a), cell(b)], gaps, captions, turn)
    if (way !== undefined) routes[k] = cornered(way, solid)
  })
  const extent = ({ after, size, start }: Tracks) => (start.at(-1) ?? 0) + (size.at(-1) ?? 0) + (after.at(-1) ?? 0)
  return {
    width: extent(cols),
    height: extent(rows),
    x,
    y,
    routes,
    groups: Float64Array.from(Array.flatMap(around, ({ x0, x1, y0, y1 }) => [x0, y0, x1 - x0, y1 - y0])),
    unmet: []
  }
}

/** The grid engine; `Layout.grid` is this one run through the composer, which hands it the groups whole. */
export const grid: Layout.Engine = {
  name: "grid",
  honors: ["Pin", "Order", "Align", "Port", "Group", "Size", "Nudge"],
  run: /*#__PURE__*/ P.once("grid", place)
}
