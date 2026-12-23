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
    let dx = 0
    let dy: number = flow
    if (port !== undefined) {
      const [vx, vy] = P.sideVector(port.side, g.direction)
      dx = tb ? vx : vy
      dy = (tb ? vy : vx) * sign
    }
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
    const back = st.rev[k] === 1
    return [
      end(k, a, hi > lo ? lo : b, 1, back ? "to" : "from"),
      end(k, b, hi > lo ? hi - 1 : a, -1, back ? "from" : "to")
    ] as const
  })
  for (const [key, side] of sides) {
    const u = Math.round(key / 9)
    const w = W[u] ?? 0
    const h = H[u] ?? 0
    const steps = side.length - 1
    if (steps > 0) side.sort((p, q) => p.order - q.order || p.toward - q.toward)
    let i = 0
    for (const e of side) {
      const t = steps === 0 ? 0 : (i++ / steps - 0.5) * Math.min((e.dy !== 0 ? w : h) * 0.6, steps * 16)
      e.x += e.dx !== 0 ? (e.dx * w) / 2 : t
      e.y += e.dy !== 0 ? (e.dy * h) / 2 : t
    }
  }
  return out
}

/** Writes a point, across and along the flow, as its x and y at `i` of `out`. */
type Put = (out: Float64Array, i: number, across: number, along: number) => void

/**
 * A line's route through its dummies: from its first end's port, a cubic to each dummy on the way (crossing the dummy's
 * rank band straight down where the rank has one), into its last end's port; each cubic's handles leave and enter along
 * the sides' directions, half the gap long (at least 12 px). Last point first for a line drawn against the flow.
 */
const through = (st: State, deep: Float64Array, k: number, [start, stop]: readonly [End, End], put: Put) => {
  const first = st.first[k] ?? 0
  const last = st.first[k + 1] ?? 0
  const band = (d: number) => deep[st.rank[d] ?? 0] ?? 0
  let length = 8
  for (let d = first; d < last; d++) length += band(d) > 0 ? 12 : 6
  const out = new Float64Array(length)
  const back = st.rev[k] === 1
  let i = 0
  const point = (x: number, y: number) => {
    put(out, back ? length - 2 - i : i, x, y)
    i += 2
  }
  let { dx: ax, dy: ay, x: px, y: py } = start
  point(px, py)
  const to = (x: number, y: number, dx: number, dy: number, h: number) => {
    const r0 = Math.max(12, Math.abs(ay !== 0 ? y - py : x - px) / 2)
    const r1 = Math.max(12, Math.abs(dy !== 0 ? y - py : x - px) / 2)
    point(px + ax * r0, py + ay * r0)
    point(x - dx * r1, y - dy * r1)
    for (let third = 0; third <= (h > 0 ? 3 : 0); third++) point(x, y + (third * h) / 3)
    px = x
    py = y + h
    ax = dx
    ay = dy
  }
  for (let d = first; d < last; d++) to(st.x[d] ?? 0, (st.y[d] ?? 0) - band(d) / 2, 0, 1, band(d))
  to(stop.x, stop.y, -stop.dx, -stop.dy, 0)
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
  const put: Put = (out, i, across, along) => {
    out[tb ? i : i + 1] = across
    out[tb ? i + 1 : i] = turn(along)
  }
  const at = ends(st)
  const routes = Array.map(g.edges, (e, k) => {
    const pair = at[k]
    if (pair !== undefined) return through(st, deep, k, pair, put)
    // A line from a node to itself; none for a line that lacks an end.
    const u = e.from === e.to ? index.get(e.from) : undefined
    if (u === undefined) return P.NONE
    const loop = P.loop([v(x, u), v(y, u), v(st.W, u), v(st.H, u)])
    for (let i = 0; i < loop.length; i += 2) put(loop, i, v(loop, i), v(loop, i + 1))
    return loop
  })
  const labels = new Float64Array(g.edges.length * 2).fill(NaN)
  for (const k of es) if (v(st.labelAt, k) >= 0) put(labels, k * 2, v(x, v(st.labelAt, k)), v(y, v(st.labelAt, k)))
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
    labels
  }
}
