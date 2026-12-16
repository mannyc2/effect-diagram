/**
 * The layered engine's ranks: cycles broken, longest-path ranks tightened toward their edges (honouring `Rank` and
 * `Align` or `Order` along the flow), and each edge a chain of nodes one rank apart, dummies between, a label riding
 * the middle one.
 */
import * as Array from "effect/Array"
import * as G from "../../graphOps.ts"
import type * as Layout from "../../layoutTypes.ts"
import * as P from "../../place.ts"

const { v } = P

type Rule = Layout.Rule
/** A rule and the node indices it addresses. */
export type Targeted = { readonly rule: Rule; readonly t: ReadonlyArray<number> }

const rankGraph = (g: Layout.Graph, index: ReadonlyMap<string, number>, dag: G.Dag, unit: number, tb: boolean) => {
  const extra: Array<number> = []
  const same: Array<Targeted> = []
  for (const r of g.rules) {
    if (r._tag === "Order" && r.axis === "flow") {
      const t = P.members(r.targets, index)
      for (let i = 1; i < t.length; i++) extra.push(v(t, i - 1), v(t, i))
    } else if ((r._tag === "Rank" && r.rank === "same") || (r._tag === "Align" && (r.axis === "y") === tb)) {
      same.push({ rule: r, t: P.members(r.targets, index) })
    }
  }
  const total = dag.es.length + (extra.length >> 1)
  const src = new Int32Array(total)
  const dst = new Int32Array(total)
  const len = new Int32Array(total)
  let c = 0
  for (const k of dag.es) {
    src[c] = G.endAt(dag, k, false)
    dst[c] = G.endAt(dag, k, true)
    len[c++] = unit * Math.max(1, g.edges[k]?.minlen ?? 1)
  }
  for (let i = 0; i + 1 < extra.length; i += 2) {
    src[c] = v(extra, i)
    dst[c] = v(extra, i + 1)
    len[c++] = unit
  }
  return { fwd: G.csr(g.nodes.length, src, dst, total, len), bwd: G.csr(g.nodes.length, dst, src, total, len), same }
}

const clampRanks = (rank: Int32Array, n: number, unit: number): void => {
  let low = Infinity
  let high = -Infinity
  for (let u = 0; u < n; u++) {
    const r = v(rank, u)
    if (r > -1e6 && r < 1e6) {
      if (r < low) low = r
      if (r > high) high = r
    }
  }
  if (low === Infinity) low = high = 0
  for (let u = 0; u < n; u++) {
    const r = v(rank, u)
    rank[u] = r <= -1e6 ? 0 : r >= 1e6 ? high - low + unit : r - low
  }
}

/** Longest-path ranks tightened toward edges; honours Rank same/first/last and Align/Order along flow. */
export const ranks = (g: Layout.Graph, index: ReadonlyMap<string, number>, dag: G.Dag, unit: number, tb: boolean) => {
  const n = g.nodes.length
  const unmet: Array<Rule> = []
  const { bwd, fwd, same } = rankGraph(g, index, dag, unit, tb)
  const indeg = Int32Array.from({ length: n }, (_, u) => v(bwd.start, u + 1) - v(bwd.start, u))
  const topo = G.topoSort(n, fwd, indeg)
  const rank = new Int32Array(n)
  const propagate = () => {
    for (const u of topo) {
      const ru = v(rank, u)
      for (let j = v(fwd.start, u), end = v(fwd.start, u + 1); j < end; j++) {
        const t = v(fwd.to, j)
        const want = ru + v(fwd.len, j)
        if (v(rank, t) < want) rank[t] = want
      }
    }
  }
  const slide = (use: G.Csr, other: G.Csr, sign: number) => {
    for (let k = 0; k < topo.length; k++) {
      const u = v(topo, sign < 0 ? topo.length - 1 - k : k)
      const s0 = v(use.start, u)
      const s1 = v(use.start, u + 1)
      if (s1 === s0 || v(other.start, u + 1) - v(other.start, u) >= s1 - s0) continue
      let best = -Infinity
      for (let j = s0; j < s1; j++) best = Math.max(best, sign * (v(rank, v(use.to, j)) + sign * v(use.len, j)))
      if (best < sign * v(rank, u)) rank[u] = sign * best
    }
  }
  propagate()
  for (let round = 0; round < 2; round++) {
    slide(fwd, bwd, -1)
    slide(bwd, fwd, 1)
  }
  for (const { t } of same) {
    if (t.length === 0) continue
    let r = -Infinity
    for (const u of t) r = Math.max(r, v(rank, u))
    for (const u of t) rank[u] = r
    propagate()
  }
  for (const r of g.rules) {
    if (r._tag !== "Rank" || r.rank === "same") continue
    const first = r.rank === "first"
    const starts = (first ? bwd : fwd).start
    for (const u of P.members(r.targets, index)) {
      if (v(starts, u + 1) > v(starts, u)) unmet.push(r)
      else rank[u] = first ? -1e6 : 1e6
    }
  }
  clampRanks(rank, n, unit)
  for (const { rule, t } of same) if (Array.some(t, (u) => rank[u] !== rank[v(t, 0)])) unmet.push(rule)
  return { rank, unmet }
}

/** Every edge as a chain of nodes one rank apart (dummies between), a label riding the middle one. */
export const chains = (
  g: Layout.Graph,
  dag: G.Dag,
  rank: Int32Array,
  size: ReturnType<typeof P.sizes>,
  tb: boolean
) => {
  const n = g.nodes.length
  const m = g.edges.length
  let N = n
  for (const k of dag.es) N += Math.max(0, v(rank, G.endAt(dag, k, true)) - v(rank, G.endAt(dag, k, false)) - 1)
  const W = new Float64Array(N)
  const H = new Float64Array(N)
  const R = new Int32Array(N)
  W.set(tb ? size.w : size.h)
  H.set(tb ? size.h : size.w)
  R.set(rank)
  const segCount = dag.es.length + (N - n)
  const segSrc = new Int32Array(segCount)
  const segDst = new Int32Array(segCount)
  const chainStart = new Int32Array(m + 1)
  const chain = new Int32Array(dag.es.length + segCount)
  const labelAt = new Int32Array(m).fill(-1)
  let c = 0
  let d = n
  let s = 0
  for (let k = 0; k < m; k++) {
    chainStart[k] = c
    if ((dag.from[k] ?? -1) === -1) continue
    const a = G.endAt(dag, k, false)
    const b = G.endAt(dag, k, true)
    const ra = v(rank, a)
    const rb = v(rank, b)
    const mid = ra + Math.max(1, (rb - ra) >> 1)
    const label = g.edges[k]?.label
    let prev = a
    chain[c++] = a
    for (let r = ra + 1; r < rb; r++) {
      R[d] = r
      if (r === mid && label !== undefined && label.width > 0) {
        W[d] = tb ? label.width : label.height
        H[d] = tb ? label.height : label.width
        labelAt[k] = d
      }
      segSrc[s] = prev
      segDst[s++] = prev = d
      chain[c++] = d++
    }
    segSrc[s] = prev
    segDst[s++] = b
    chain[c++] = b
  }
  chainStart[m] = c
  const { start: downStart, to: down } = G.csr(N, segSrc, segDst, s)
  const { start: upStart, to: up } = G.csr(N, segDst, segSrc, s)
  return { N, W, H, rank: R, chainStart, chain, labelAt, upStart, up, downStart, down }
}
