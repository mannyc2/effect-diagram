/**
 * The layered engine's lines: each end on a node side (by `Port` side and order, else toward where the line goes,
 * spread along the side), each line a run of cubics through its dummies, and the whole turned for the direction.
 */
import * as Array from "effect/Array"
import * as G from "../../graphOps.ts"
import type * as Layout from "../../layoutTypes.ts"
import * as P from "../../place.ts"
import { along, unset } from "./coords.ts"
import type { State } from "./state.ts"

const { v } = P

/** The way out of each of a node's four sides, across the flow and along it. */
const DX = [-1, 1, 0, 0]
const DY = [0, 0, -1, 1]

/**
 * Each line's two ends, the first at `k * 2` and the last after it: its node's side (`node * 4` and its place in `DX`,
 * -1 for a line that has none) and its point there, across and along the flow. The ends on a side are spread along it by
 * asked `Port` order, then toward where each line goes.
 */
const ends = (st: State) => {
  const { first, from, g, H, n, to, W } = st
  const { sign, tb } = P.dirTransform(g.direction)
  const asked = P.portsOf(g)
  const count = g.edges.length * 2
  const side = new Int32Array(count).fill(-1)
  const order = new Float64Array(count)
  const toward = new Float64Array(count)
  const end = (e: number, node: number, other: number, flow: number, which: "from" | "to") => {
    const port = asked(g.edges[e >> 1]?.id ?? "", which)
    let s = flow
    if (port !== undefined) {
      const [vx, vy] = P.sideVector(port.side, g.direction)
      const across = tb ? vx : vy
      s = across !== 0 ? (across + 1) / 2 : ((tb ? vy : vx) * sign + 5) / 2
    }
    side[e] = node * 4 + s
    order[e] = port?.order ?? Infinity
    toward[e] = v(s < 2 ? st.y : st.x, other)
  }
  for (const k of st.es) {
    const lo = v(first, k)
    const hi = v(first, k + 1)
    const back = st.rev[k] === 1
    end(k * 2, v(from, k), hi > lo ? lo : v(to, k), 3, back ? "to" : "from")
    end(k * 2 + 1, v(to, k), hi > lo ? hi - 1 : v(from, k), 2, back ? "from" : "to")
  }
  const x = new Float64Array(count)
  const y = new Float64Array(count)
  const { start, to: on } = G.csr(n * 4, side, P.indices(count))
  for (let s = 0; s < n * 4; s++) {
    const lo = v(start, s)
    const steps = v(start, s + 1) - lo - 1
    const u = s >> 2
    const dx = v(DX, s & 3)
    const dy = v(DY, s & 3)
    if (steps > 0) {
      on.subarray(lo, lo + steps + 1).sort((p, q) => v(order, p) - v(order, q) || v(toward, p) - v(toward, q))
    }
    for (let i = 0; i <= steps; i++) {
      const e = v(on, lo + i)
      const t = steps === 0 ? 0 : (i / steps - 0.5) * Math.min(v(dy !== 0 ? W : H, u) * 0.6, steps * 16)
      x[e] = v(st.x, u) + (dx !== 0 ? (dx * v(W, u)) / 2 : t)
      y[e] = v(st.y, u) + (dy !== 0 ? (dy * v(H, u)) / 2 : t)
    }
  }
  return { side, x, y }
}

/**
 * A line's route through its dummies, across and along the flow: from its first end, a cubic to each dummy on the way
 * (crossing the dummy's rank band straight down where the rank has one), into its last end; each cubic's handles leave
 * and enter along the sides' directions, half the gap long (at least 12 px). Last point first for a line drawn against
 * the flow.
 */
const through = (st: State, deep: Float64Array, at: ReturnType<typeof ends>, k: number) => {
  const first = v(st.first, k)
  const last = v(st.first, k + 1)
  const band = (d: number) => d < last ? v(deep, v(st.rank, d)) : 0
  let length = 8
  for (let d = first; d < last; d++) length += band(d) > 0 ? 12 : 6
  const out = new Float64Array(length)
  const step = st.rev[k] === 1 ? -2 : 2
  let i = step > 0 ? 0 : length - 2
  let px = v(at.x, k * 2)
  let py = v(at.y, k * 2)
  let ax = v(DX, v(at.side, k * 2) & 3)
  let ay = v(DY, v(at.side, k * 2) & 3)
  const ex = v(DX, v(at.side, k * 2 + 1) & 3)
  const ey = v(DY, v(at.side, k * 2 + 1) & 3)
  out[i] = px
  out[i + 1] = py
  for (let d = first; d <= last; d++) {
    const h = band(d)
    const x = d < last ? v(st.x, d) : v(at.x, k * 2 + 1)
    const y = d < last ? v(st.y, d) - h / 2 : v(at.y, k * 2 + 1)
    const dx = d < last ? 0 : -ex
    const dy = d < last ? 1 : -ey
    const r0 = Math.max(12, Math.abs(ay !== 0 ? y - py : x - px) / 2)
    const r1 = Math.max(12, Math.abs(dy !== 0 ? y - py : x - px) / 2)
    out[i += step] = px + ax * r0
    out[i + 1] = py + ay * r0
    out[i += step] = x - dx * r1
    out[i + 1] = y - dy * r1
    for (let third = 0; third <= (h > 0 ? 3 : 0); third++) {
      out[i += step] = x
      out[i + 1] = y + (third * h) / 3
    }
    px = x
    py = y + h
    ax = dx
    ay = dy
  }
  return out
}

/** The placement: positioned along the flow, lines routed, all turned for the direction. */
export const finish = (st: State): Layout.Placed => {
  const { es, from, g, index, n, x, y } = st
  const { deep, low, right } = along(st)
  const { flip, tb } = P.dirTransform(g.direction)
  // A reversed flow turns about its far end; about zero when a part is pinned along it, a pin being in px from there.
  const far = unset(st.pinV) ? low : 0
  const turn = (q: number): number => flip ? far - q : q
  /** Points across and along the flow made the page's, in place. */
  const onPage = (points: Float64Array): Float64Array => {
    for (let i = 0; i < points.length; i += 2) {
      const across = v(points, i)
      const down = turn(v(points, i + 1))
      points[i] = tb ? across : down
      points[i + 1] = tb ? down : across
    }
    return points
  }
  const at = ends(st)
  const routes = Array.map(g.edges, (e, k) => {
    if (v(from, k) >= 0) return onPage(through(st, deep, at, k))
    // A line from a node to itself; none for a line that lacks an end.
    const u = e.from === e.to ? index.get(e.from) : undefined
    return u === undefined ? P.NONE : onPage(P.loop([v(x, u), v(y, u), v(st.W, u), v(st.H, u)]))
  })
  const labels = new Float64Array(g.edges.length * 2).fill(NaN)
  for (const k of es) {
    const d = v(st.labelAt, k)
    if (d >= 0) labels.set([v(x, d), v(y, d)], k * 2)
  }
  const across = x.slice(0, n)
  const down = y.slice(0, n).map(turn)
  return {
    width: tb ? right : low,
    height: tb ? low : right,
    x: tb ? across : down,
    y: tb ? down : across,
    routes,
    groups: P.NONE,
    unmet: [],
    labels: onPage(labels)
  }
}
