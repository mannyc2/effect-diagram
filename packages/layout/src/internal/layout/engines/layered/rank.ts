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
  const from = [...dag.from]
  const to = [...dag.to]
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
      const from = v(rank, u)
      for (let j = v(fwd.start, u), end = v(fwd.start, u + 1); j < end; j++) {
        const t = v(fwd.to, j)
        rank[t] = Math.max(v(rank, t), from + v(fwd.len, j))
      }
    }
  }
  /** Each node with more lines in `use` than in `other` as near to its nearest neighbour there as the lines let it. */
  const slide = (order: ReadonlyArray<number>, use: G.Csr, other: G.Csr, sign: 1 | -1) => {
    for (const u of order) {
      const lo = v(use.start, u)
      const hi = v(use.start, u + 1)
      if (hi === lo || v(other.start, u + 1) - v(other.start, u) >= hi - lo) continue
      let best = -Infinity
      for (let j = lo; j < hi; j++) best = Math.max(best, sign * v(rank, v(use.to, j)) + v(use.len, j))
      if (best < sign * v(rank, u)) rank[u] = sign * best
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
    for (const u of t) r = Math.max(r, v(rank, u))
    for (const u of t) rank[u] = r
    propagate()
  }
  const ends = new Map<number, "first" | "last">()
  for (const r of g.rules) {
    if (!P.isRank(r) || r.rank === "same") continue
    const { start } = r.rank === "first" ? bwd : fwd
    for (const u of P.members(r.targets, index)) if (v(start, u + 1) === v(start, u)) ends.set(u, r.rank)
  }
  let low = Infinity
  let high = -Infinity
  for (let u = 0; u < n; u++) {
    if (ends.has(u)) continue
    low = Math.min(low, v(rank, u))
    high = Math.max(high, v(rank, u))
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
    const between = v(from, k) < 0 ? 0 : v(ranked, v(to, k)) - v(ranked, v(from, k)) - 1
    first[k + 1] = v(first, k) + Math.max(0, between)
  }
  const N = v(first, g.edges.length)
  const W = new Float64Array(N)
  const H = new Float64Array(N)
  const rank = new Int32Array(N)
  W.set(tb ? size.w : size.h)
  H.set(tb ? size.h : size.w)
  rank.set(ranked)
  const src: Array<number> = []
  const dst: Array<number> = []
  const labelAt = new Int32Array(g.edges.length).fill(-1)
  for (const k of es) {
    const lo = v(first, k)
    const hi = v(first, k + 1)
    src.push(v(from, k))
    for (let d = lo; d < hi; d++) {
      rank[d] = v(ranked, v(from, k)) + 1 + d - lo
      dst.push(d)
      src.push(d)
    }
    dst.push(v(to, k))
    const label = g.edges[k]?.label
    if (label === undefined || !(label.width > 0) || hi === lo) continue
    const mid = labelAt[k] = lo + Math.max(1, (hi - lo + 1) >> 1) - 1
    W[mid] = tb ? label.width : label.height
    H[mid] = tb ? label.height : label.width
  }
  return { N, W, H, rank, from, to, es, first, labelAt, up: G.csr(N, dst, src), down: G.csr(N, src, dst) }
}
