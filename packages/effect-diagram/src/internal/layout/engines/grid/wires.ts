/**
 * The grid engine's lines: a square route between two ends, and where that crosses a part, the route along the gaps
 * between columns and rows with fewest turns, clear of group captions, its corners rounded.
 */
import * as Array from "effect/Array"
import { type Box4, K, overlaps, type Pt } from "../../geom.ts"
import { MinHeap } from "../../graphOps.ts"
import * as P from "../../place.ts"

/** A route in at most two turns: straight when the ends line up, else an elbow or a step. */
export const square = (s: P.End, t: P.End): Array<Pt> => {
  const [x0, y0, x1, y1] = [s[0], s[1], t[0], t[1]]
  if (Math.abs(x1 - x0) <= 1 || Math.abs(y1 - y0) <= 1) return [[x0, y0], [x1, y1]]
  const [leaves, enters] = [Math.abs(s[2]) > Math.abs(s[3]), Math.abs(t[2]) > Math.abs(t[3])]
  const mid: Array<Pt> = leaves && enters
    ? [[(x0 + x1) / 2, y0], [(x0 + x1) / 2, y1]]
    : leaves || enters
    ? [leaves ? [x1, y0] : [x0, y1]]
    : [[x0, (y0 + y1) / 2], [x1, (y0 + y1) / 2]]
  return [[x0, y0], ...mid, [x1, y1]]
}

/** Whether the box around a segment overlaps any of `boxes`. */
export const through = (p: Pt, q: Pt, boxes: ReadonlyArray<Box4>): boolean => {
  const [x0, y0, x1, y1] = [Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[0], q[0]), Math.max(p[1], q[1])]
  return Array.some(boxes, (b) => overlaps(b, x0, y0, x1, y1, 1))
}

/** A polyline as cubics, its corners rounded through each segment's midpoint. */
export const cornered = (pts: ReadonlyArray<Pt>): Float64Array => {
  const [s = [0, 0], t = [0, 0]] = [pts[0], pts.at(-1)]
  if (pts.length < 3) return P.straight(s[0], s[1], t[0], t[1])
  const out: Array<number> = [s[0], s[1]]
  let from = s
  for (let k = 1; k < pts.length - 1; k++) {
    const [c = [0, 0], next = [0, 0]] = [pts[k], pts[k + 1]]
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
export const byGaps = (
  s: P.End,
  t: P.End,
  cell: readonly [Pt, Pt],
  gaps: { readonly gx: Float64Array; readonly gy: Float64Array; readonly captions: ReadonlyArray<Box4> },
  turn: number
): Array<Pt> | undefined => {
  const { captions, gx, gy } = gaps
  const [nc, nr] = [gx.length, gy.length]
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
  const [sa, ta] = [attach(s, cell[0]), attach(t, cell[1])]
  const xy = (id: number): Pt => (id < n ? [P.v(gx, id % nc), P.v(gy, Math.floor(id / nc))] : id === n ? sa.at : ta.at)
  if (Math.abs(sa.at[0] - ta.at[0]) < 0.5 && Math.abs(sa.at[1] - ta.at[1]) < 0.5) return undefined
  const moves = (id: number): Array<number> => {
    if (id === n) return sa.ids[0] === ta.ids[0] && sa.ids[1] === ta.ids[1] ? [...sa.ids, n + 1] : [...sa.ids]
    if (id === n + 1) return []
    const [c, r] = [id % nc, Math.floor(id / nc)]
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
  const [best, back, heap] = [
    new Float64Array((n + 2) * 2).fill(Infinity),
    new Int32Array((n + 2) * 2).fill(-1),
    new MinHeap()
  ]
  const start = n * 2 + (sa.flat ? 0 : 1)
  best[start] = 0
  heap.push(0, start)
  for (let top = heap.pop(); top !== undefined; top = heap.pop()) {
    const [cost, state] = top
    const [id, way] = [state >> 1, state & 1]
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
        ;[best[ns], back[ns]] = [c, state]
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
    const [a, b] = [way[i - 1], way[i + 1]]
    return a === undefined || b === undefined || !((a[0] === p[0] && p[0] === b[0]) || (a[1] === p[1] && p[1] === b[1]))
  })
}
