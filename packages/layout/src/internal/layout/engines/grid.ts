/**
 * The grid engine, today's architecture placer ported. Every part takes a cell and every group a solid rectangle of
 * cells laid out innermost first. Lines with `Port` rules and `Align` rules drive relative cell placement; sets are
 * shelf-packed; columns and rows size to their parts plus group insets and captions; lines whose square route would
 * cross a part route along the inter-cell gaps with fewest turns, clear of group captions, their corners rounded.
 * Honours Pin, Order, Align, Port, Group, Size. The cells and tracks are in `grid/cells.ts`.
 */
import * as Array from "effect/Array"
import { type Box4, K, overlaps, type Pt } from "../geom.ts"
import { MinHeap } from "../graphOps.ts"
import type * as Layout from "../layoutTypes.ts"
import * as P from "../place.ts"
import { cellsOf, layoutTracks, treeOf } from "./grid/cells.ts"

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

/** A polyline as cubics, its corners rounded through each segment's midpoint. */
const cornered = (pts: ReadonlyArray<Pt>): Float64Array => {
  const s = pts[0] ?? [0, 0]
  const t = pts.at(-1) ?? [0, 0]
  if (pts.length < 3) return P.straight(s[0], s[1], t[0], t[1])
  const out: Array<number> = [s[0], s[1]]
  let from = s
  for (let k = 1; k < pts.length - 1; k++) {
    const c = pts[k] ?? [0, 0]
    const next = pts[k + 1] ?? [0, 0]
    const to: Pt = k === pts.length - 2 ? next : [(c[0] + next[0]) / 2, (c[1] + next[1]) / 2]
    out.push(
      from[0] + (c[0] - from[0]) * K,
      from[1] + (c[1] - from[1]) * K,
      to[0] + (c[0] - to[0]) * K,
      to[1] + (c[1] - to[1]) * K,
      to[0],
      to[1]
    )
    from = to
  }
  return Float64Array.from(out)
}

/** Shortest-turns path along gap lines between columns/rows, clear of group captions. */
const byGaps = (
  s: P.End,
  t: P.End,
  cell: readonly [Pt, Pt],
  gaps: { readonly gx: Float64Array; readonly gy: Float64Array; readonly captions: ReadonlyArray<Box4> },
  turn: number
): Array<Pt> | undefined => {
  const { captions, gx, gy } = gaps
  const nc = gx.length
  const nr = gy.length
  const n = nc * nr
  const attach = (
    e: P.End,
    [c, r]: Pt
  ): { readonly at: Pt; readonly flat: boolean; readonly ids: readonly [number, number] } => {
    if (Math.abs(e[2]) > Math.abs(e[3])) {
      const k = c + (e[2] > 0 ? 1 : 0)
      return { at: [P.v(gx, k), e[1]], flat: true, ids: [r * nc + k, (r + 1) * nc + k] }
    }
    const k = r + (e[3] > 0 ? 1 : 0)
    return { at: [e[0], P.v(gy, k)], flat: false, ids: [k * nc + c, k * nc + c + 1] }
  }
  const sa = attach(s, cell[0])
  const ta = attach(t, cell[1])
  const xy = (id: number): Pt => (id < n ? [P.v(gx, id % nc), P.v(gy, Math.floor(id / nc))] : id === n ? sa.at : ta.at)
  if (Math.abs(sa.at[0] - ta.at[0]) < 0.5 && Math.abs(sa.at[1] - ta.at[1]) < 0.5) return undefined
  const moves = (id: number): Array<number> => {
    if (id === n) return sa.ids[0] === ta.ids[0] && sa.ids[1] === ta.ids[1] ? [...sa.ids, n + 1] : [...sa.ids]
    if (id === n + 1) return []
    const c = id % nc
    const r = Math.floor(id / nc)
    return Array.filter([
      c > 0 ? id - 1 : -1,
      c < nc - 1 ? id + 1 : -1,
      r > 0 ? id - nc : -1,
      r < nr - 1 ? id + nc : -1,
      ta.ids.includes(id) ? n + 1 : -1
    ], (x) => x >= 0)
  }
  const outer = (p: Pt, q: Pt) =>
    (p[0] === q[0] && (p[0] === P.v(gx, 0) || p[0] === P.v(gx, nc - 1))) ||
    (p[1] === q[1] && (p[1] === P.v(gy, 0) || p[1] === P.v(gy, nr - 1)))
  const best = new Float64Array((n + 2) * 2).fill(Infinity)
  const back = new Int32Array((n + 2) * 2).fill(-1)
  const heap = new MinHeap()
  const start = n * 2 + (sa.flat ? 0 : 1)
  best[start] = 0
  heap.push(0, start)
  for (let top = heap.pop(); top !== undefined; top = heap.pop()) {
    const [cost, state] = top
    const id = state >> 1
    const way = state & 1
    if (cost > P.v(best, state) || id === n + 1) continue
    const p = xy(id)
    for (const next of moves(id)) {
      const q = xy(next)
      if (through(p, q, captions)) continue
      const w = Math.abs(q[0] - p[0]) > Math.abs(q[1] - p[1]) ? 0 : 1
      const c = cost + Math.abs(q[0] - p[0]) + Math.abs(q[1] - p[1]) + (w === way ? 0 : turn) +
        (next === n + 1 && w !== (ta.flat ? 0 : 1) ? turn : 0) + (outer(p, q) ? turn : 0)
      const ns = next * 2 + w
      if (c < P.v(best, ns)) {
        best[ns] = c
        back[ns] = state
        heap.push(c, ns)
      }
    }
  }
  const end = P.v(best, (n + 1) * 2) <= P.v(best, (n + 1) * 2 + 1) ? (n + 1) * 2 : (n + 1) * 2 + 1
  if (P.v(best, end) === Infinity) return undefined
  const way: Array<Pt> = [[t[0], t[1]]]
  for (let st = end; st >= 0; st = P.v(back, st)) way.push(xy(st >> 1))
  way.push([s[0], s[1]])
  way.reverse()
  return Array.filter(way, (p, i) => {
    const a = way[i - 1]
    const b = way[i + 1]
    return a === undefined || b === undefined || !((a[0] === p[0] && p[0] === b[0]) || (a[1] === p[1] && p[1] === b[1]))
  })
}

// ── Placement ───────────────────────────────────────────────────────────────

const place = (graph: Layout.Graph, spacing: Layout.Spacing): Layout.Placed => {
  if (graph.nodes.length === 0) return P.empty(graph)
  const index = P.indexOf(graph)
  const t = treeOf(graph, index)
  const size = P.sizes(graph, index)
  const { cOf, colW, ins, pad, rOf, rowH, span, turn, unmet, X, Y } = layoutTracks(
    graph,
    index,
    t,
    size,
    spacing,
    cellsOf(t)
  )
  const px = Float64Array.from(graph.nodes, (_, i) => P.v(X, cOf(i)) + P.v(colW, cOf(i)) / 2)
  const py = Float64Array.from(graph.nodes, (_, i) => P.v(Y, rOf(i)) + P.v(size.h, i) / 2)
  const groups = new Float64Array(t.G * 4)
  Array.forEach(graph.groups, (_, g) => {
    const [c0, c1, r0, r1] = span(g)
    const x0 = P.v(X, c0) - P.v(ins[0], g)
    const y0 = P.v(Y, r0) - P.v(ins[2], g)
    groups.set([
      x0,
      y0,
      P.v(X, c1) + P.v(colW, c1) + P.v(ins[1], g) - x0,
      P.v(Y, r1) + P.v(rowH, r1) + P.v(ins[3], g) - y0
    ], g * 4)
  })
  const dirOf = (i: number) => t.directionOf(P.v(t.up, i))
  const routes = P.routeAll(graph, index, px, py, size.w, size.h, undefined, dirOf)
  const gapLines = (at: Float64Array, ext: Float64Array, before: Float64Array, after: Float64Array, gap: number) => {
    const out = new Float64Array(at.length + 1)
    out[0] = P.v(at, 0) - P.v(before, 0) - gap / 2
    for (let c = 1; c < at.length; c++) {
      out[c] = (P.v(at, c - 1) + P.v(ext, c - 1) + P.v(after, c - 1) + P.v(at, c) - P.v(before, c)) / 2
    }
    out[at.length] = P.v(at, at.length - 1) + P.v(ext, at.length - 1) + P.v(after, at.length - 1) + gap / 2
    return out
  }
  const gx = gapLines(X, colW, pad[0], pad[1], spacing.node)
  const gy = gapLines(Y, rowH, pad[2], pad[3], spacing.rank)
  const captions = Array.flatMap(graph.groups, (g, i): Array<Box4> => {
    const [c0, , r0] = span(i)
    const x0 = P.v(X, c0) - P.v(ins[0], i)
    const y0 = P.v(Y, r0) - P.v(ins[2], i)
    return g.label === undefined ? [] : [[x0, y0, x0 + g.padding + g.label.width + 8, y0 + g.padding + g.label.height]]
  })
  const boxes = Array.map(graph.nodes, (_, i): Box4 => {
    const hw = P.v(size.w, i) / 2
    const top = P.v(py, i) - P.v(size.h, i) / 2
    return [P.v(px, i) - hw, top, P.v(px, i) + hw, top + P.v(size.h, i)]
  })
  const sides = P.portSides(graph)
  Array.forEach(graph.edges, (e, k) => {
    const a = index.get(e.from)
    const b = index.get(e.to)
    if (a === undefined || b === undefined || a === b) return
    const end = (i: number, o: number, which: string): P.End =>
      P.portEnd(
        P.v(px, i),
        P.v(py, i),
        P.v(size.w, i),
        P.v(size.h, i),
        P.v(px, o),
        P.v(py, o),
        sides.get(`${e.id}\u0000${which}`),
        dirOf(i)
      )
    const s = end(a, b, "from")
    const tEnd = end(b, a, "to")
    const simple = square(s, tEnd)
    if (!Array.some(simple, (p, j) => j > 0 && through(simple[j - 1] ?? p, p, boxes))) return
    const way = byGaps(s, tEnd, [[cOf(a), rOf(a)], [cOf(b), rOf(b)]], { captions, gx, gy }, turn)
    if (way !== undefined) routes[k] = cornered(way)
  })
  unmet.push(...P.misaligned(graph, index, px, py, size))
  for (const [id, pin] of P.pinsOf(graph)) {
    const i = index.get(id) ?? -1
    const off = (at: number | undefined, p: Float64Array) =>
      i >= 0 && at !== undefined && Math.abs(P.v(p, i) - at) > 0.5
    if (!unmet.includes(pin) && (off(pin.x, px) || off(pin.y, py))) unmet.push(pin)
  }
  const C = colW.length - 1
  const R = rowH.length - 1
  return {
    width: P.v(X, C) + P.v(colW, C) + P.v(pad[1], C),
    height: P.v(Y, R) + P.v(rowH, R) + P.v(pad[3], R),
    x: px,
    y: py,
    routes,
    groups,
    unmet
  }
}

/** The grid engine; `Layout.grid` is this one run through the composer, which hands it the groups whole. */
export const grid: Layout.Engine = {
  name: "grid",
  honors: ["Pin", "Order", "Align", "Port", "Group", "Size", "Nudge"],
  run: (graph, spacing, options) => P.once(graph, () => place(graph, spacing), "grid", options?.sink)
}
