/**
 * The layered engine's lines: each end on a node side (by `Port` side and order, else toward where the line goes,
 * spread along the side), each line a run of cubics through its dummies, and the whole turned for the direction.
 */
import * as Array from "effect/Array"
import type * as Layout from "../../layoutTypes.ts"
import * as P from "../../place.ts"
import { along } from "./coords.ts"
import type { State } from "./state.ts"

const { v } = P

/** A line's end: its point, and its way out of the box, both across and along the flow. */
interface End {
  x: number
  y: number
  readonly dx: number
  readonly dy: number
  readonly order: number
  readonly toward: number
}

/** Each line's two ends, spread along each node side by asked `Port` order, then toward where each line goes. */
const ends = (st: State): ReadonlyArray<readonly [End, End] | undefined> => {
  const { first, from, g, H, to, W, x, y } = st
  const { sign, tb } = P.dirTransform(g.direction)
  const asked = P.portsOf(g)
  const sides = new Map<number, Array<End>>()
  const end = (k: number, node: number, other: number, flow: 1 | -1, which: "from" | "to"): End => {
    const port = asked(g.edges[k]?.id ?? "", which)
    const [vx, vy] = port === undefined ? [0, 0] : P.sideVector(port.side, g.direction)
    const [dx, dy] = port === undefined ? [0, flow] : tb ? [vx, vy * sign] : [vy, vx * sign]
    const toward = (dy !== 0 ? x : y)[other] ?? 0
    const out = { x: x[node] ?? 0, y: y[node] ?? 0, dx, dy, order: port?.order ?? Infinity, toward }
    P.pushMap(sides, node * 9 + dx * 3 + dy, out)
    return out
  }
  const out = Array.map(g.edges, (_, k) => {
    const a = from[k] ?? -1
    if (a < 0) return undefined
    const b = to[k] ?? 0
    const lo = first[k] ?? 0
    const hi = first[k + 1] ?? 0
    const [start, stop] = st.rev[k] === 1 ? ["to", "from"] as const : ["from", "to"] as const
    return [end(k, a, hi > lo ? lo : b, 1, start), end(k, b, hi > lo ? hi - 1 : a, -1, stop)] as const
  })
  for (const [key, side] of sides) {
    const u = Math.round(key / 9)
    side.sort((p, q) => p.order - q.order || p.toward - q.toward)
    Array.forEach(side, (e, i) => {
      const span = Math.min((e.dy !== 0 ? (W[u] ?? 0) : (H[u] ?? 0)) * 0.6, (side.length - 1) * 16)
      const t = side.length === 1 ? 0 : (i / (side.length - 1) - 0.5) * span
      e.x += e.dx !== 0 ? (e.dx * (W[u] ?? 0)) / 2 : t
      e.y += e.dy !== 0 ? (e.dy * (H[u] ?? 0)) / 2 : t
    })
  }
  return out
}

/**
 * A line's route through its dummies: from its first end's port, a cubic to each dummy on the way (crossing the dummy's
 * rank band straight down where the rank has one), into its last end's port; each cubic's handles leave and enter along
 * the sides' directions, half the gap long (at least 12 px).
 */
const through = (st: State, deep: Float64Array, k: number, [start, stop]: readonly [End, End]): Array<number> => {
  const out = [start.x, start.y]
  let at: Pick<End, "x" | "y" | "dx" | "dy"> = start
  const to = (x: number, y: number, dx: number, dy: number) => {
    const reach = (d: number) => Math.max(12, Math.abs(d !== 0 ? y - at.y : x - at.x) / 2)
    const r0 = reach(at.dy)
    const r1 = reach(dy)
    out.push(at.x + at.dx * r0, at.y + at.dy * r0, x - dx * r1, y - dy * r1, x, y)
    at = { x, y, dx, dy }
  }
  for (let d = st.first[k] ?? 0; d < (st.first[k + 1] ?? 0); d++) {
    const x = st.x[d] ?? 0
    const band = (deep[st.rank[d] ?? 0] ?? 0) / 2
    const y = (st.y[d] ?? 0) - band
    to(x, y, 0, 1)
    if (band > 0) out.push(x, y + (2 * band) / 3, x, y + (4 * band) / 3, x, y + 2 * band)
    at = { x, y: y + 2 * band, dx: 0, dy: 1 }
  }
  to(stop.x, stop.y, -stop.dx, -stop.dy)
  return out
}

/** The placement: positioned along the flow, lines routed, all turned for the direction. */
export const finish = (st: State): Layout.Placed => {
  const { es, g, index, n, x, y } = st
  const { deep, low, right } = along(st)
  const { flip, tb } = P.dirTransform(g.direction)
  // A reversed flow turns about its far end; about zero when a part is pinned along it, a pin being in px from there.
  const far = st.pinV.every(Number.isNaN) ? low : 0
  const turn = (q: number): number => flip ? far - q : q
  /** Points across and along the flow as points in x and y, last to first for a line drawn against the flow. */
  const turned = (points: ArrayLike<number>, back = false): Float64Array => {
    const out = new Float64Array(points.length)
    for (let i = 0; i < out.length; i += 2) {
      const at = back ? out.length - 2 - i : i
      out[tb ? at : at + 1] = points[i] ?? 0
      out[tb ? at + 1 : at] = turn(points[i + 1] ?? 0)
    }
    return out
  }
  const at = ends(st)
  const routes = Array.map(g.edges, (e, k) => {
    const pair = at[k]
    if (pair !== undefined) return turned(through(st, deep, k, pair), st.rev[k] === 1)
    // A line from a node to itself; none for a line that lacks an end.
    const u = e.from === e.to ? index.get(e.from) : undefined
    return u === undefined ? P.NONE : turned(P.loop([v(x, u), v(y, u), v(st.W, u), v(st.H, u)]))
  })
  const labels = new Float64Array(g.edges.length * 2).fill(NaN)
  for (const k of es) if (v(st.labelAt, k) >= 0) labels.set([v(x, v(st.labelAt, k)), v(y, v(st.labelAt, k))], k * 2)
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
    labels: turned(labels)
  }
}
