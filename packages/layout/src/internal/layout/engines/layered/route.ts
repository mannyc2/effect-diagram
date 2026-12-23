/**
 * The layered engine's lines: each end on a node side (by `Port` side and order, else toward where the line goes,
 * spread along the side), each line a run of cubics through its dummies, and the whole turned for the direction.
 */
import * as G from "../../graphOps.ts"
import type * as Layout from "../../layoutTypes.ts"
import * as P from "../../place.ts"
import { alignAcross, along } from "./coords.ts"
import { type State, vf, vi } from "./state.ts"

const { v } = P

// Side indices: 0 = u-, 1 = u+, 2 = v-, 3 = v+
const NX = [-1, 1, 0, 0]
const NY = [0, 0, -1, 1]
const FLOW: Readonly<Record<string, number>> = { before: 2, after: 3, start: 0, end: 1 }
const FIXED: Readonly<Record<Layout.Direction, Readonly<Record<string, number>>>> = {
  TB: { top: 2, bottom: 3, left: 0, right: 1 },
  BT: { top: 3, bottom: 2, left: 0, right: 1 },
  LR: { top: 0, bottom: 1, left: 2, right: 3 },
  RL: { top: 0, bottom: 1, left: 3, right: 2 }
}

const sortEnds = (ends: Int32Array, lo: number, count: number, order: Float64Array, toward: Float64Array): void => {
  for (let i = lo + 1; i < lo + count; i++) {
    const e = v(ends, i)
    const oe = order[e] ?? Infinity
    const te = v(toward, e)
    let j = i - 1
    for (; j >= lo; j--) {
      const q = v(ends, j)
      const oq = order[q] ?? Infinity
      if (oe > oq || (oe === oq && te >= v(toward, q))) break
      ends[j + 1] = q
    }
    ends[j + 1] = e
  }
}

const collectPortRules = (g: State["g"], dir: State["dir"]) => {
  const sides = new Map<string, number>()
  const orders = new Map<string, number>()
  for (const r of g.rules) {
    if (!P.isPort(r)) continue
    const side = FLOW[r.side] ?? FIXED[dir][r.side] ?? 3
    for (const id of P.targetIds(r.lines)) {
      for (const end of r.end === "both" ? ["from", "to"] : [r.end]) {
        sides.set(`${id}\u0000${end}`, side)
        if (r.order !== undefined) orders.set(`${id}\u0000${end}`, r.order)
      }
    }
  }
  return [sides, orders, sides.size > 0 || orders.size > 0] as const
}

/** Spreads edge ends along each node side by asked `Port` order, then toward where each line goes. */
const ports = (st: State) => {
  const { g, x, y } = st
  const m = g.edges.length
  const [sides, orders, has] = collectPortRules(g, st.dir)
  const endSide = new Uint8Array(m * 2)
  const key = new Int32Array(m * 2).fill(-1)
  const toward = new Float64Array(m * 2)
  const order = new Float64Array(m * 2).fill(Infinity)
  const add = (e: number, node: number, other: number, defSide: number, id: string, end: string) => {
    const k = has ? `${id}\u0000${end}` : ""
    const side = has ? sides.get(k) ?? defSide : defSide
    if (has) order[e] = orders.get(k) ?? Infinity
    endSide[e] = side
    key[e] = node * 4 + side
    toward[e] = v(side >= 2 ? x : y, other)
  }
  for (let k = 0; k < m; k++) {
    const a = v(st.chainStart, k)
    const b = v(st.chainStart, k + 1)
    if (b - a < 2) continue
    const id = has ? g.edges[k]?.id ?? "" : ""
    const rev = st.rev[k] === 1
    add(k * 2, v(st.chain, a), v(st.chain, a + 1), 3, id, rev ? "to" : "from")
    add(k * 2 + 1, v(st.chain, b - 1), v(st.chain, b - 2), 2, id, rev ? "from" : "to")
  }
  const keys = st.N * 4
  const { start, to: ends } = G.csr(keys, key, undefined, m * 2)
  const portAt = new Float64Array(m * 4).fill(NaN)
  for (let kk = 0; kk < keys; kk++) {
    const lo = v(start, kk)
    const count = v(start, kk + 1) - lo
    if (count === 0) continue
    sortEnds(ends, lo, count, order, toward)
    const u = kk >> 2
    const sx = v(NX, kk & 3)
    const sy = v(NY, kk & 3)
    const xu = v(x, u)
    const yu = v(y, u)
    const wu = v(st.W, u)
    const hu = v(st.H, u)
    const span = sy !== 0 ? wu : hu
    for (let i = 0; i < count; i++) {
      const e = v(ends, lo + i)
      const t = count === 1 ? 0 : (i / (count - 1) - 0.5) * Math.min(span * 0.6, (count - 1) * 16)
      portAt[e * 2] = sx !== 0 ? xu + (sx * wu) / 2 : xu + t
      portAt[e * 2 + 1] = sy !== 0 ? yu + (sy * hu) / 2 : yu + t
    }
  }
  return { portAt, endSide }
}

type Put = (out: Float64Array, at: number, u: number, vv: number) => number

type Ports = ReturnType<typeof ports>

/**
 * A line from a node to itself: one cubic out of the node's far side across the flow a quarter of its height above
 * the middle, round a loop at least 14 px wide, and back in a quarter below it. None for a line with no chain.
 */
const selfLoop = (st: State, put: Put, k: number): Float64Array => {
  const e = st.g.edges[k]
  const u = e === undefined || e.from !== e.to ? undefined : st.index.get(e.from)
  if (u === undefined) return P.NONE
  const cy = vf(st.y, u)
  const hh = vf(st.H, u) / 2
  const rad = Math.max(14, hh)
  const out = new Float64Array(8)
  const rx = vf(st.x, u) + vf(st.W, u) / 2
  let at = put(out, 0, rx, cy - hh / 2)
  at = put(out, at, rx + rad, cy - hh / 2 - rad / 2)
  at = put(out, at, rx + rad, cy + hh / 2 + rad / 2)
  put(out, at, rx, cy + hh / 2)
  return out
}

/**
 * A line's route through its chain: from its first end's port, a cubic to each dummy on the way (crossing the dummy's
 * rank band straight down where the rank has a label band), into its last end's port; each cubic's handles leave and
 * enter along the sides' directions, half the gap long (at least 12 px). A reversed line's route runs back.
 */
const buildRoute = (st: State, p: Ports, layerH: Float64Array, put: Put, k: number): Float64Array => {
  const a = vi(st.chainStart, k)
  const count = vi(st.chainStart, k + 1) - a
  if (count < 2) return selfLoop(st, put, k)
  let length = 2 + 6 * (count - 1)
  for (let i = 1; i < count - 1; i++) if (vf(layerH, vi(st.rank, vi(st.chain, a + i))) > 0) length += 6
  const r = new Float64Array(length)
  const s0 = p.endSide[k * 2] ?? 3
  const s1 = p.endSide[k * 2 + 1] ?? 2
  let ax = vf(p.portAt, k * 4)
  let ay = vf(p.portAt, k * 4 + 1)
  let adx = NX[s0] ?? 0
  let ady = NY[s0] ?? 0
  let at = put(r, 0, ax, ay)
  const seg = (bx: number, by: number, bdx: number, bdy: number, band = 0): void => {
    const r0 = Math.max(12, Math.abs(ady !== 0 ? by - ay : bx - ax) / 2)
    const r1 = Math.max(12, Math.abs(bdy !== 0 ? by - ay : bx - ax) / 2)
    at = put(r, put(r, put(r, at, ax + adx * r0, ay + ady * r0), bx - bdx * r1, by - bdy * r1), bx, by)
    if (band > 0) at = put(r, put(r, put(r, at, bx, by + (2 * band) / 3), bx, by + (4 * band) / 3), bx, by + 2 * band)
    ax = bx
    ay = by + 2 * band
    adx = bdx
    ady = bdy
  }
  for (let i = 1; i < count - 1; i++) {
    const c = vi(st.chain, a + i)
    const band = vf(layerH, vi(st.rank, c)) / 2
    seg(vf(st.x, c), vf(st.y, c) - band, 0, 1, band)
  }
  seg(vf(p.portAt, k * 4 + 2), vf(p.portAt, k * 4 + 3), -(NX[s1] ?? 0), -(NY[s1] ?? 0))
  if (st.rev[k]) {
    for (let i = 0, j = r.length - 2; i < j; i += 2, j -= 2) {
      const tx = vf(r, i)
      const ty = vf(r, i + 1)
      r[i] = vf(r, j)
      r[i + 1] = vf(r, j + 1)
      r[j] = tx
      r[j + 1] = ty
    }
  }
  return r
}

/** The placement: aligned across if not yet, positioned along, lines routed, turned for the direction. */
export const finish = (st: State, aligned: boolean): Layout.Placed => {
  const { dir, n, x, y } = st
  const m = st.g.edges.length
  if (!aligned) alignAcross(st)
  const { height, layerH, width } = along(st)
  const p = ports(st)
  const { tb } = P.dirTransform(dir)
  // A reversed flow turns about its far end; about zero when a part is pinned along it, a pin being in px from there.
  const pinned = !st.pinV.every(Number.isNaN)
  const far = pinned ? 0 : tb ? height : width
  const put: Put = (out, at, u, vv) => {
    out[at] = tb ? u : dir === "LR" ? vv : far - vv
    out[at + 1] = !tb ? u : dir === "TB" ? vv : far - vv
    return at + 2
  }
  const routes = new Array<Float64Array>(m)
  const labels = new Float64Array(m * 2).fill(NaN)
  for (let k = 0; k < m; k++) {
    routes[k] = buildRoute(st, p, layerH, put, k)
    const d = st.labelAt[k] ?? -1
    if (d >= 0) put(labels, k * 2, v(x, d), v(y, d))
  }
  const px = new Float64Array(n)
  const py = new Float64Array(n)
  for (let u = 0; u < n; u++) {
    const xu = v(x, u)
    const yu = v(y, u)
    px[u] = tb ? xu : dir === "LR" ? yu : far - yu
    py[u] = !tb ? xu : dir === "TB" ? yu : far - yu
  }
  const unmet = st.unmet.length === 0 ? st.unmet : [...new Set(st.unmet)]
  return { width, height, x: px, y: py, routes, groups: P.NONE, unmet, labels }
}
