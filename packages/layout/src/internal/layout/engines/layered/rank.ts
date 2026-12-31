/**
 * The layered engine's ranks: cycles broken, longest-path ranks tightened toward their edges (honouring `Rank` and
 * `Align` or `Order` along the flow), and each edge led through dummies, one a rank, a label riding the middle one.
 */
import * as Array from "effect/Array"
import * as G from "../../graphOps.ts"
import type * as Layout from "../../layoutTypes.ts"
import * as P from "../../place.ts"

const { v } = P

/** Whether a line has a label: ranks are then half as far apart and lines twice as long, a rank for labels between. */
export const half = (g: Layout.Graph): boolean => Array.some(g.edges, (e) => (e.label?.width ?? 0) > 0)

/** What must come before what along the flow, and how far; and the sets of nodes to be in one rank. */
const rankGraph = (g: Layout.Graph, index: ReadonlyMap<string, number>, dag: G.Dag, unit: number, tb: boolean) => {
  const from = Array.map(g.edges, (_, k) => v(dag.from, k))
  const to = Array.map(g.edges, (_, k) => v(dag.to, k))
  const len = Array.map(g.edges, (e) => unit * Math.max(1, e.minlen ?? 1))
  const same: Array<ReadonlyArray<number>> = []
  for (const r of g.rules) {
    if (P.isOrder(r) && r.axis === "flow") {
      const t = P.members(r.targets, index)
      for (let i = 1; i < t.length; i++) {
        from.push(v(t, i - 1))
        to.push(v(t, i))
        len.push(unit)
      }
    } else if ((P.isRank(r) && r.rank === "same") || (P.isAlign(r) && (r.axis === "y") === tb)) {
      same.push(P.members(r.targets, index))
    }
  }
  return { fwd: G.csr(g.nodes.length, from, to, len), bwd: G.csr(g.nodes.length, to, from, len), same }
}

/** Longest-path ranks tightened toward edges; honours Rank same/first/last and Align/Order along flow. */
export const ranks = (g: Layout.Graph, index: ReadonlyMap<string, number>, dag: G.Dag, tb: boolean): Int32Array => {
  const n = g.nodes.length
  const unit = half(g) ? 2 : 1
  const { bwd, fwd, same } = rankGraph(g, index, dag, unit, tb)
  const topo = G.topoSort(n, fwd)
  const rank = new Int32Array(n)
  const propagate = () => {
    for (const u of topo) {
      const from = rank[u] ?? 0
      for (let j = fwd.start[u] ?? 0, end = fwd.start[u + 1] ?? 0; j < end; j++) {
        const t = fwd.to[j] ?? 0
        rank[t] = Math.max(rank[t] ?? 0, from + (fwd.len[j] ?? 0))
      }
    }
  }
  /** Each node with more lines in `use` than in `other` as near to its nearest neighbour there as the lines let it. */
  const slide = (order: ReadonlyArray<number>, use: G.Csr, other: G.Csr, sign: 1 | -1) => {
    for (const u of order) {
      const lo = use.start[u] ?? 0
      const hi = use.start[u + 1] ?? 0
      if (hi === lo || (other.start[u + 1] ?? 0) - (other.start[u] ?? 0) >= hi - lo) continue
      let best = -Infinity
      for (let j = lo; j < hi; j++) best = Math.max(best, sign * (rank[use.to[j] ?? 0] ?? 0) + (use.len[j] ?? 0))
      if (best < sign * (rank[u] ?? 0)) rank[u] = sign * best
    }
  }
  const back = Array.reverse(topo)
  propagate()
  for (let round = 0; round < 2; round++) {
    slide(back, fwd, bwd, -1)
    slide(topo, bwd, fwd, 1)
  }
  for (const t of same) {
    let r = -Infinity
    for (const u of t) r = Math.max(r, rank[u] ?? 0)
    for (const u of t) rank[u] = r
    propagate()
  }
  const ends = new Map<number, "first" | "last">()
  for (const r of g.rules) {
    if (!P.isRank(r) || r.rank === "same") continue
    const { start } = r.rank === "first" ? bwd : fwd
    for (const u of P.members(r.targets, index)) if ((start[u + 1] ?? 0) === (start[u] ?? 0)) ends.set(u, r.rank)
  }
  let low = Infinity
  let high = -Infinity
  for (let u = 0; u < n; u++) {
    if (ends.has(u)) continue
    low = Math.min(low, rank[u] ?? 0)
    high = Math.max(high, rank[u] ?? 0)
  }
  if (low === Infinity) low = high = 0
  return rank.map((r, u) => {
    const end = ends.get(u)
    return end === undefined ? r - low : end === "first" ? 0 : high - low + unit
  })
}

/**
 * Every edge led through dummies, one to each rank between its ends, a label riding the middle one: line `k`'s are the
 * nodes `first[k]` up to `first[k + 1]`, and `up` and `down` lead from each node to its neighbours a step away.
 */
export const chains = (
  g: Layout.Graph,
  { es, from, to }: G.Dag,
  ranked: Int32Array,
  size: ReturnType<typeof P.sizes>,
  tb: boolean
) => {
  const first = new Int32Array(g.edges.length + 1).fill(g.nodes.length)
  for (let k = 0; k < g.edges.length; k++) {
    first[k + 1] = v(first, k) + Math.max(0, v(ranked, v(to, k)) - v(ranked, v(from, k)) - 1)
  }
  const N = v(first, g.edges.length)
  const W = new Float64Array(N)
  const H = new Float64Array(N)
  const rank = new Int32Array(N)
  W.set(tb ? size.w : size.h)
  H.set(tb ? size.h : size.w)
  rank.set(ranked)
  const src = new Int32Array(N - g.nodes.length + es.length)
  const dst = new Int32Array(src.length)
  let step = 0
  const labelAt = new Int32Array(g.edges.length).fill(-1)
  for (const k of es) {
    const lo = first[k] ?? 0
    const hi = first[k + 1] ?? 0
    const a = v(from, k)
    const above = v(ranked, a) + 1
    src[step] = a
    for (let d = lo; d < hi; d++) {
      rank[d] = above + d - lo
      dst[step++] = d
      src[step] = d
    }
    dst[step++] = v(to, k)
    const label = g.edges[k]?.label
    if (label === undefined || !(label.width > 0) || hi === lo) continue
    const mid = labelAt[k] = lo + Math.max(1, (hi - lo + 1) >> 1) - 1
    W[mid] = tb ? label.width : label.height
    H[mid] = tb ? label.height : label.width
  }
  return { N, W, H, rank, from, to, es, first, labelAt, up: G.csr(N, dst, src), down: G.csr(N, src, dst) }
}
