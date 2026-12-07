/**
 * The layered engine (Sugiyama) for one flat level: cycles broken by iterative DFS, longest-path ranks tightened
 * toward their edges, long edges split into dummies (a label rides a dummy on a half rank), barycentre sweeps scored
 * by crossings, and positions across the flow by weighted isotonic regression (pool adjacent violators). Plain
 * typed-array code in resumable phases, laid out top to bottom and turned for the direction at the end.
 */
import * as G from "../internal/graphOps.ts"
import * as P from "../internal/place.ts"
import * as Run from "../internal/run.ts"
import type * as Layout from "../Layout.ts"

const { v } = P
const vi = (a: Int32Array, i: number): number => a[i] ?? 0
const vf = (a: Float64Array, i: number): number => a[i] ?? 0

type Rule = Layout.Rule
type Targeted = { readonly rule: Rule; readonly t: ReadonlyArray<number> }

// Side indices: 0 = u-, 1 = u+, 2 = v-, 3 = v+
const [NX, NY] = [[-1, 1, 0, 0], [0, 0, -1, 1]]
const FLOW: Readonly<Record<string, number>> = { before: 2, after: 3, start: 0, end: 1 }
const FIXED: Readonly<Record<Layout.Direction, Readonly<Record<string, number>>>> = {
  TB: { top: 2, bottom: 3, left: 0, right: 1 },
  BT: { top: 3, bottom: 2, left: 0, right: 1 },
  LR: { top: 0, bottom: 1, left: 2, right: 3 },
  RL: { top: 0, bottom: 1, left: 3, right: 2 }
}
const [SORT_INSERTION, NEAR] = [256, 256]

const rankGraph = (g: Layout.Graph, index: ReadonlyMap<string, number>, dag: G.Dag, unit: number, tb: boolean) => {
  const [extra, same]: [Array<number>, Array<Targeted>] = [[], []]
  for (const r of g.rules) {
    if (r._tag === "Order" && r.axis === "flow") {
      const t = P.members(r.targets, index)
      for (let i = 1; i < t.length; i++) extra.push(v(t, i - 1), v(t, i))
    } else if ((r._tag === "Rank" && r.rank === "same") || (r._tag === "Align" && (r.axis === "y") === tb)) {
      same.push({ rule: r, t: P.members(r.targets, index) })
    }
  }
  const total = dag.es.length + (extra.length >> 1)
  const [src, dst, len] = [new Int32Array(total), new Int32Array(total), new Int32Array(total)]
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
  let low = Infinity, high = -Infinity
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
const ranks = (g: Layout.Graph, index: ReadonlyMap<string, number>, dag: G.Dag, unit: number, tb: boolean) => {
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
        const t = v(fwd.to, j), want = ru + v(fwd.len, j)
        if (v(rank, t) < want) rank[t] = want
      }
    }
  }
  const slide = (use: G.Csr, other: G.Csr, sign: number) => {
    for (let k = 0; k < topo.length; k++) {
      const u = v(topo, sign < 0 ? topo.length - 1 - k : k)
      const s0 = v(use.start, u), s1 = v(use.start, u + 1)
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
  for (const { rule, t } of same) if (t.some((u) => rank[u] !== rank[v(t, 0)])) unmet.push(rule)
  return { rank, unmet }
}

/** Every edge as a chain of nodes one rank apart (dummies between), a label riding the middle one. */
const chains = (g: Layout.Graph, dag: G.Dag, rank: Int32Array, size: ReturnType<typeof P.sizes>, tb: boolean) => {
  const [n, m] = [g.nodes.length, g.edges.length]
  let N = n
  for (const k of dag.es) N += Math.max(0, v(rank, G.endAt(dag, k, true)) - v(rank, G.endAt(dag, k, false)) - 1)
  const [W, H, R] = [new Float64Array(N), new Float64Array(N), new Int32Array(N)]
  W.set(tb ? size.w : size.h)
  H.set(tb ? size.h : size.w)
  R.set(rank)
  const segCount = dag.es.length + (N - n)
  const [segSrc, segDst] = [new Int32Array(segCount), new Int32Array(segCount)]
  const chainStart = new Int32Array(m + 1)
  const [chain, labelAt] = [new Int32Array(dag.es.length + segCount), new Int32Array(m).fill(-1)]
  let c = 0, d = n, s = 0
  for (let k = 0; k < m; k++) {
    chainStart[k] = c
    if ((dag.from[k] ?? -1) === -1) continue
    const a = G.endAt(dag, k, false), b = G.endAt(dag, k, true)
    const ra = v(rank, a), rb = v(rank, b)
    const mid = ra + Math.max(1, (rb - ra) >> 1), label = g.edges[k]?.label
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

/** The first order: depth first from the nodes in rank, then input, order. */
const initialOrder = (n: number, c: ReturnType<typeof chains>): Array<Array<number>> => {
  const { down, downStart, N, rank } = c
  let layerCount = 0
  for (let u = 0; u < N; u++) layerCount = Math.max(layerCount, v(rank, u) + 1)
  const layers: Array<Array<number>> = Array.from({ length: layerCount }, () => [])
  const [seen, { to: roots }, dfs] = [new Uint8Array(N), G.csr(layerCount, rank, undefined, n), new Array<number>()]
  for (let ri = 0; ri < n; ri++) {
    const root = v(roots, ri)
    if (seen[root]) continue
    dfs.push(root)
    for (let u = dfs.pop(); u !== undefined; u = dfs.pop()) {
      if (seen[u]) continue
      seen[u] = 1
      layers[v(rank, u)]?.push(u)
      for (let i = v(downStart, u + 1) - 1, s0 = v(downStart, u); i >= s0; i--) {
        if (!seen[v(down, i)]) dfs.push(v(down, i))
      }
    }
  }
  for (let u = 0; u < N; u++) if (!seen[u]) layers[v(rank, u)]?.push(u)
  return layers
}

const rulesAndRecall = (g: Layout.Graph, index: ReadonlyMap<string, number>, N: number, tb: boolean, sign: 1 | -1) => {
  const [pinU, pinV] = [new Float64Array(N).fill(NaN), new Float64Array(N).fill(NaN)]
  const orderAcross: Array<Targeted> = []
  for (const r of g.rules) {
    if (r._tag === "Pin") {
      const u = index.get(r.part)
      if (u === undefined) continue
      const [across, alongFlow] = tb ? [r.x, r.y] : [r.y, r.x]
      if (across !== undefined) pinU[u] = across
      if (alongFlow !== undefined) pinV[u] = sign * alongFlow
    } else if (r._tag === "Order" && r.axis !== "flow") orderAcross.push({ rule: r, t: P.members(r.targets, index) })
  }
  const prevU = new Float64Array(g.nodes.length).fill(NaN)
  let old = 0
  g.previous?.forEach((q, id) => {
    const u = index.get(id)
    if (u !== undefined) [prevU[u], old] = [tb ? q.x : q.y, old + 1]
  })
  return { pinU, pinV, orderAcross, prevU, recall: old > 1 ? 1 : 0 }
}

const setup = (g: Layout.Graph, s: Layout.Spacing) => {
  const [n, dir] = [g.nodes.length, g.direction]
  const { sign, tb } = P.dirTransform(dir)
  const index = P.indexOf(g)
  const dag = G.acyclic(n, g.edges, index)
  const half = g.edges.some((e) => (e.label?.width ?? 0) > 0)
  const { rank, unmet } = ranks(g, index, dag, half ? 2 : 1, tb)
  const c = chains(g, dag, rank, P.sizes(g, index), tb)
  const { N } = c
  const layers = initialOrder(n, c)
  const pos = new Int32Array(N)
  for (const layer of layers) for (let i = 0; i < layer.length; i++) pos[v(layer, i)] = i
  let most = 1
  for (let u = 0; u < N; u++) most = Math.max(most, v(c.downStart, u + 1) - v(c.downStart, u))
  const f64 = () => new Float64Array(N)
  const scratch = {
    bary: f64(),
    want: f64(),
    weight: f64(),
    bw: f64(),
    bs: f64(),
    bn: new Int32Array(N),
    tree: new Int32Array(N + 2),
    ends: new Int32Array(most)
  }
  return {
    ...c,
    ...rulesAndRecall(g, index, N, tb, sign),
    phase: -1,
    sweep: 0,
    bestCross: Infinity,
    stale: 0,
    pass: 0,
    g,
    s,
    dir,
    half,
    n,
    rev: dag.rev,
    layers,
    pos,
    best: layers.map((l) => [...l]),
    x: f64(),
    y: f64(),
    unmet,
    index,
    anchor: f64().fill(NaN),
    scratch
  }
}
type State = ReturnType<typeof setup>

/** Crossings between one layer and the next, by inversion counting on a Fenwick tree. */
const layerCrossings = (st: State, layer: ReadonlyArray<number>, size: number): number => {
  const { ends, tree } = st.scratch
  const { down, downStart, pos } = st
  tree.fill(0, 0, size + 2)
  let total = 0, seen = 0
  for (let j = 0; j < layer.length; j++) {
    const u = layer[j] ?? 0
    let c = 0
    for (let i = downStart[u] ?? 0, s1 = downStart[u + 1] ?? 0; i < s1; i++) {
      const p = pos[down[i] ?? 0] ?? 0
      let at = c++
      for (; at > 0 && (ends[at - 1] ?? 0) > p; at--) ends[at] = ends[at - 1] ?? 0
      ends[at] = p
    }
    for (let e = 0; e < c; e++) {
      const p = ends[e] ?? 0
      let le = 0
      for (let i = p + 1; i > 0; i -= i & -i) le += tree[i] ?? 0
      total += seen - le
      for (let i = p + 1; i <= size; i += i & -i) tree[i] = (tree[i] ?? 0) + 1
      seen++
    }
  }
  return total
}

const crossings = (st: State): number => {
  let total = 0
  for (let l = 0; l + 1 < st.layers.length; l++) {
    const size = st.layers[l + 1]?.length ?? 0
    if (size >= 2) total += layerCrossings(st, st.layers[l] ?? [], size)
  }
  return total
}

const sortLayer = (layer: Array<number>, bary: Float64Array): void => {
  const k = layer.length
  if (k > SORT_INSERTION) {
    layer.sort((a, b) => (bary[a] ?? 0) - (bary[b] ?? 0))
    return
  }
  for (let i = 1; i < k; i++) {
    const u = layer[i] ?? 0
    const b = bary[u] ?? 0
    let j = i - 1
    for (; j >= 0 && (bary[layer[j] ?? 0] ?? 0) > b; j--) layer[j + 1] = layer[j] ?? 0
    layer[j + 1] = u
  }
}

/** One barycentre sweep, down or up, then crossings; the best order so far is kept. */
const sweep = (st: State, downward: boolean): number => {
  const { bary } = st.scratch
  const { pos } = st
  const L = st.layers.length, start = downward ? st.upStart : st.downStart, list = downward ? st.up : st.down
  let work = 0
  for (let step = 1; step < L; step++) {
    const layer = st.layers[downward ? step : L - 1 - step] ?? []
    const k = layer.length
    for (let j = 0; j < k; j++) {
      const u = layer[j] ?? 0
      let sum = 0
      const a = start[u] ?? 0, b = start[u + 1] ?? 0
      for (let i = a; i < b; i++) sum += pos[list[i] ?? 0] ?? 0
      bary[u] = b === a ? pos[u] ?? 0 : sum / (b - a)
      work += b - a + 1
    }
    sortLayer(layer, bary)
    for (const { t } of st.orderAcross) P.reorder(layer, t)
    for (let i = 0; i < k; i++) pos[layer[i] ?? 0] = i
  }
  const cross = crossings(st)
  if (cross < st.bestCross) {
    st.bestCross = cross
    st.best = st.layers.map((l) => [...l])
    st.stale = 0
  } else st.stale++
  return work + st.N
}

const gap = (st: State, a: number, b: number): number => {
  const da = a >= st.n || (st.W[a] === 0 && st.H[a] === 0), db = b >= st.n || (st.W[b] === 0 && st.H[b] === 0)
  const g = da && db ? st.s.edge : da || db ? (st.s.edge + st.s.node) / 2 : st.s.node
  return ((st.W[a] ?? 0) + (st.W[b] ?? 0)) / 2 + g
}

/** Weighted isotonic regression with separations: positions in a layer as close to `want` as order allows. */
const place = (st: State, layer: ReadonlyArray<number>, want: Float64Array, weight: Float64Array): void => {
  const { bary: off, bn, bs, bw } = st.scratch
  let top = 0, oi = 0, prev = 0
  for (let i = 0; i < layer.length; i++) {
    const u = layer[i] ?? 0
    if (i > 0) oi += gap(st, prev, u)
    off[i] = oi
    prev = u
    let bw0 = weight[u] ?? 1, bs0 = bw0 * ((want[u] ?? 0) - oi), bn0 = 1
    while (top > 0) {
      const pw = bw[top - 1] ?? 1, ps = bs[top - 1] ?? 0
      if (bs0 / bw0 >= ps / pw) break
      bw0 += pw
      bs0 += ps
      bn0 += bn[--top] ?? 0
    }
    bw[top] = bw0
    bs[top] = bs0
    bn[top++] = bn0
  }
  for (let b = 0, i = 0; b < top; b++) {
    const mean = (bs[b] ?? 0) / (bw[b] ?? 1)
    for (let end = i + (bn[b] ?? 0); i < end; i++) st.x[layer[i] ?? 0] = mean + (off[i] ?? 0)
  }
}

const pull = (n: number, u: number, o: number): number => (u >= n && o >= n ? 8 : u >= n || o >= n ? 2 : 1)

/** One positioning pass over every layer, pulling each node toward its neighbours (mode 0 up, 1 down, 2 both). */
const position = (st: State, mode: number): number => {
  const { want, weight } = st.scratch
  const { anchor, down, downStart, n, pinU, up, upStart, x } = st
  const L = st.layers.length
  let work = 0
  for (let step = 0; step < L; step++) {
    const layer = st.layers[mode === 1 ? L - 1 - step : step] ?? []
    for (let j = 0; j < layer.length; j++) {
      const u = layer[j] ?? 0
      let sum = 0, wsum = 0
      if (mode !== 1) {
        for (let i = vi(upStart, u), b = vi(upStart, u + 1); i < b; i++) {
          const o = vi(up, i), w = pull(n, u, o)
          sum += w * vf(x, o)
          wsum += w
        }
      }
      if (mode !== 0) {
        for (let i = vi(downStart, u), b = vi(downStart, u + 1); i < b; i++) {
          const o = vi(down, i), w = pull(n, u, o)
          sum += w * vf(x, o)
          wsum += w
        }
      }
      work += wsum + 1
      const near = anchor[u] ?? NaN
      if (!Number.isNaN(near)) {
        sum += NEAR * near
        wsum += NEAR
      }
      const pin = pinU[u] ?? NaN
      const hasPin = !Number.isNaN(pin)
      want[u] = hasPin ? pin : wsum > 0 ? sum / wsum : vf(x, u)
      weight[u] = hasPin ? 1e9 : wsum > 0 ? wsum : 0.01
    }
    place(st, layer, want, weight)
  }
  return work
}

const kept = (st: State): boolean =>
  st.layers.every((layer) => {
    let at = -Infinity
    for (const u of layer) {
      const q = u < st.n ? st.prevU[u] ?? NaN : NaN
      if (q < at) return false
      if (!Number.isNaN(q)) at = q
    }
    return true
  })

/** Restarts sweeps from the last scene's order, keeping a new one only with fewer crossings. */
const restart = (st: State): void => {
  const { chain, chainStart: cs, n, rank } = st
  const m = st.g.edges.length
  const c = new Float64Array(st.N).fill(NaN)
  c.set(st.prevU)
  const pairs: Array<readonly [number, number]> = []
  for (let k = 0; k < m; k++) {
    const [s, e] = [v(cs, k), v(cs, k + 1) - 1]
    if (e > s) pairs.push([v(chain, s), v(chain, e)])
  }
  P.recallAxes(n, pairs, (u) => !Number.isNaN(st.prevU[u] ?? NaN), [c])
  for (let k = 0; k < m; k++) {
    const [s, e] = [v(cs, k), v(cs, k + 1) - 1]
    if (e <= s + 1) continue
    const [a, b] = [v(chain, s), v(chain, e)]
    const [ca, cb, ra] = [c[a] ?? NaN, c[b] ?? NaN, v(rank, a)]
    const span = v(rank, b) - ra
    for (let i = s + 1; i < e; i++) {
      const d = v(chain, i)
      c[d] = Number.isNaN(ca) ? cb : Number.isNaN(cb) ? ca : ca + ((cb - ca) * (v(rank, d) - ra)) / span
    }
  }
  for (const layer of st.layers) {
    let at = -Infinity
    for (const u of layer) {
      const cu = c[u] ?? NaN
      if (Number.isNaN(cu)) c[u] = at
      else at = cu
    }
    layer.sort((a, b) => v(c, a) - v(c, b) || 0)
    for (const { t } of st.orderAcross) P.reorder(layer, t)
    for (let i = 0; i < layer.length; i++) st.pos[v(layer, i)] = i
  }
  ;[st.best, st.bestCross, st.sweep, st.stale, st.recall] = [st.layers.map((l) => [...l]), crossings(st), 0, 0, 2]
}

const pack = (st: State): void => {
  for (const layer of st.layers) {
    let at = 0
    for (let i = 0; i < layer.length; i++) {
      const u = v(layer, i)
      if (i > 0) at += gap(st, v(layer, i - 1), u)
      st.pos[u] = i
      st.x[u] = at
    }
  }
}

const still = (st: State): boolean => {
  const [pins, unmet] = [st.pinU.slice(), st.unmet.length]
  alignAcross(st)
  let [lo, hi, sum, count] = [Infinity, -Infinity, 0, 0]
  for (let u = 0; u < st.n; u++) {
    const d = v(st.x, u) - (st.prevU[u] ?? NaN)
    if (Number.isNaN(d)) continue
    ;[lo, hi] = [Math.min(lo, d), Math.max(hi, d)]
    if (Number.isNaN(pins[u] ?? NaN)) [sum, count] = [sum + d, count + 1]
  }
  if (hi - lo <= 1e-6) return true
  st.pinU.set(pins)
  st.unmet.length = unmet
  for (let u = 0; u < st.n; u++) st.anchor[u] = (st.prevU[u] ?? NaN) + sum / count
  return false
}

const alignSign = (at: string | undefined): number => (at === "start" ? -0.5 : at === "end" ? 0.5 : 0)

const sharedCoord = (st: State, t: ReadonlyArray<number>, s: number, owner: Int32Array): number => {
  let held = -1
  for (const u of t) if ((owner[u] ?? -1) > (held < 0 ? -1 : owner[held] ?? -1)) held = u
  if (held >= 0) return v(st.pinU, held) + s * v(st.W, held)
  const vals = t.map((u) => v(st.x, u) + s * v(st.W, u))
  return s < 0 ? Math.min(...vals) : s > 0 ? Math.max(...vals) : vals.reduce((a, b) => a + b, 0) / vals.length
}

const verifyAcross = (
  st: State,
  tb: boolean,
  aligns: ReadonlyArray<{ readonly r: Extract<Rule, { readonly _tag: "Align" }>; readonly t: ReadonlyArray<number> }>
) => {
  const edge = (u: number, s: number) => v(st.x, u) + s * v(st.W, u)
  for (const { r, t } of aligns) {
    const s = alignSign(r.at)
    if (t.length > 1 && t.some((u) => Math.abs(edge(u, s) - edge(v(t, 0), s)) > 0.5)) st.unmet.push(r)
  }
  for (const r of st.g.rules) {
    const u = r._tag === "Pin" ? st.index.get(r.part) : undefined
    const p = r._tag === "Pin" ? (tb ? r.x : r.y) : undefined
    if (u !== undefined && p !== undefined && Math.abs(v(st.x, u) - p) > 0.5) st.unmet.push(r)
  }
  for (const { rule, t } of st.orderAcross) {
    if (t.some((u, i) => i > 0 && v(st.x, u) <= v(st.x, v(t, i - 1)))) st.unmet.push(rule)
  }
}

/** `Align` across the flow, then verifies aligns, pins and `Order` across against final positions. */
const alignAcross = (st: State): void => {
  const { pinU, W, x } = st
  const { want, weight } = st.scratch
  const { tb } = P.dirTransform(st.dir)
  const owner = new Int32Array(st.N).fill(-1)
  const aligns: Array<
    { readonly r: Extract<Rule, { readonly _tag: "Align" }>; readonly i: number; readonly t: ReadonlyArray<number> }
  > = []
  st.g.rules.forEach((r, i) => {
    if (r._tag === "Pin") {
      const u = st.index.get(r.part)
      if (u !== undefined && !Number.isNaN(pinU[u] ?? NaN)) owner[u] = i
    } else if (r._tag === "Align" && (r.axis === "x") === tb) aligns.push({ r, i, t: P.members(r.targets, st.index) })
  })
  for (const { i, r, t } of aligns) {
    if (t.length < 2) continue
    const s = alignSign(r.at)
    const shared = sharedCoord(st, t, s, owner)
    for (const u of t) if ((owner[u] ?? -1) <= i) [pinU[u], owner[u]] = [shared - s * v(W, u), i]
    for (const layer of st.layers) {
      if (!layer.some((u) => t.includes(u))) continue
      for (const u of layer) {
        const p = pinU[u] ?? NaN
        ;[want[u], weight[u]] = Number.isNaN(p) ? [v(x, u), 1] : [p, 1e9]
      }
      place(st, layer, want, weight)
    }
  }
  verifyAcross(st, tb, aligns)
}

const shiftUnpinnedLeft = (st: State): void => {
  let left = Infinity
  for (let u = 0; u < st.N; u++) {
    if (!Number.isNaN(st.pinU[u] ?? NaN)) return
    left = Math.min(left, v(st.x, u) - v(st.W, u) / 2)
  }
  if (left !== Infinity) { for (let u = 0; u < st.N; u++) st.x[u] = v(st.x, u) - left }
}

/** Positions along the flow, layer by layer: a pinned node where it is pinned when the layer before allows. */
const along = (st: State) => {
  const { H, N, pinV, W, x, y } = st
  shiftUnpinnedLeft(st)
  const rankGap = st.half ? st.s.rank / 2 : st.s.rank, layerH = new Float64Array(st.layers.length)
  let top = 0, first = true
  for (let l = 0; l < st.layers.length; l++) {
    const layer = st.layers[l] ?? []
    let h = 0
    for (const u of layer) h = Math.max(h, v(H, u))
    layerH[l] = h
    if (layer.length === 0) continue
    if (first) {
      for (const u of layer) if (!Number.isNaN(pinV[u] ?? NaN)) top = Math.min(top, v(pinV, u) - v(H, u) / 2)
      first = false
    }
    let bottom = top + h
    for (const u of layer) {
      const p = pinV[u] ?? NaN, hu = v(H, u)
      if (!Number.isNaN(p) && p - hu / 2 >= top - 0.5) {
        y[u] = p
        bottom = Math.max(bottom, p + hu / 2)
        continue
      }
      if (!Number.isNaN(p)) {
        const pin = st.g.rules.find((r) => r._tag === "Pin" && r.part === st.g.nodes[u]?.id)
        if (pin !== undefined) st.unmet.push(pin)
      }
      y[u] = top + h / 2
    }
    top = bottom + rankGap
  }
  let right = 0, low = 0
  for (let u = 0; u < N; u++) {
    right = Math.max(right, v(x, u) + v(W, u) / 2)
    low = Math.max(low, v(y, u) + v(H, u) / 2)
  }
  const { tb } = P.dirTransform(st.dir)
  return { layerH, width: tb ? right : low, height: tb ? low : right }
}

const sortEnds = (ends: Int32Array, lo: number, count: number, order: Float64Array, toward: Float64Array): void => {
  for (let i = lo + 1; i < lo + count; i++) {
    const e = v(ends, i), oe = order[e] ?? Infinity, te = v(toward, e)
    let j = i - 1
    for (; j >= lo; j--) {
      const q = v(ends, j), oq = order[q] ?? Infinity
      if (oe > oq || (oe === oq && te >= v(toward, q))) break
      ends[j + 1] = q
    }
    ends[j + 1] = e
  }
}

const collectPortRules = (g: State["g"], dir: State["dir"]) => {
  const [sides, orders] = [new Map<string, number>(), new Map<string, number>()]
  for (const r of g.rules) {
    if (r._tag !== "Port") continue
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
  const endSide = new Uint8Array(m * 2), key = new Int32Array(m * 2).fill(-1)
  const toward = new Float64Array(m * 2), order = new Float64Array(m * 2).fill(Infinity)
  const add = (e: number, node: number, other: number, defSide: number, id: string, end: string) => {
    const k = has ? `${id}\u0000${end}` : ""
    const side = has ? sides.get(k) ?? defSide : defSide
    if (has) order[e] = orders.get(k) ?? Infinity
    endSide[e] = side
    key[e] = node * 4 + side
    toward[e] = v(side >= 2 ? x : y, other)
  }
  for (let k = 0; k < m; k++) {
    const a = v(st.chainStart, k), b = v(st.chainStart, k + 1)
    if (b - a < 2) continue
    const id = has ? g.edges[k]?.id ?? "" : "", rev = st.rev[k] === 1
    add(k * 2, v(st.chain, a), v(st.chain, a + 1), 3, id, rev ? "to" : "from")
    add(k * 2 + 1, v(st.chain, b - 1), v(st.chain, b - 2), 2, id, rev ? "from" : "to")
  }
  const keys = st.N * 4
  const { start, to: ends } = G.csr(keys, key, undefined, m * 2), portAt = new Float64Array(m * 4).fill(NaN)
  for (let kk = 0; kk < keys; kk++) {
    const lo = v(start, kk), count = v(start, kk + 1) - lo
    if (count === 0) continue
    sortEnds(ends, lo, count, order, toward)
    const u = kk >> 2, sx = v(NX, kk & 3), sy = v(NY, kk & 3)
    const xu = v(x, u), yu = v(y, u), wu = v(st.W, u), hu = v(st.H, u)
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

const buildRoute = (st: State, p: Ports, layerH: Float64Array, put: Put, k: number): Float64Array => {
  const a = vi(st.chainStart, k), count = vi(st.chainStart, k + 1) - a
  if (count < 2) {
    const e = st.g.edges[k]
    const u = e === undefined || e.from !== e.to ? undefined : st.index.get(e.from)
    if (u === undefined) return P.NONE
    const cx = vf(st.x, u), cy = vf(st.y, u), hw = vf(st.W, u) / 2, hh = vf(st.H, u) / 2
    const rad = Math.max(14, hh), out = new Float64Array(8), rx = cx + hw
    let at = put(out, 0, rx, cy - hh / 2)
    at = put(out, at, rx + rad, cy - hh / 2 - rad / 2)
    put(out, put(out, at, rx + rad, cy + hh / 2 + rad / 2), rx, cy + hh / 2)
    return out
  }
  let length = 2 + 6 * (count - 1)
  for (let i = 1; i < count - 1; i++) if (vf(layerH, vi(st.rank, vi(st.chain, a + i))) > 0) length += 6
  const r = new Float64Array(length)
  const s0 = p.endSide[k * 2] ?? 3, s1 = p.endSide[k * 2 + 1] ?? 2
  let ax = vf(p.portAt, k * 4), ay = vf(p.portAt, k * 4 + 1), adx = NX[s0] ?? 0, ady = NY[s0] ?? 0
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
    const c = vi(st.chain, a + i), band = vf(layerH, vi(st.rank, c)) / 2
    seg(vf(st.x, c), vf(st.y, c) - band, 0, 1, band)
  }
  seg(vf(p.portAt, k * 4 + 2), vf(p.portAt, k * 4 + 3), -(NX[s1] ?? 0), -(NY[s1] ?? 0))
  if (st.rev[k]) {
    for (let i = 0, j = r.length - 2; i < j; i += 2, j -= 2) {
      const tx = vf(r, i), ty = vf(r, i + 1)
      r[i] = vf(r, j)
      r[i + 1] = vf(r, j + 1)
      r[j] = tx
      r[j + 1] = ty
    }
  }
  return r
}

const finish = (st: State, aligned: boolean): Layout.Placed => {
  const { dir, n, x, y } = st
  const m = st.g.edges.length
  if (!aligned) alignAcross(st)
  const { height, layerH, width } = along(st)
  const p = ports(st), { tb } = P.dirTransform(dir)
  const put: Put = (out, at, u, vv) => {
    out[at] = tb ? u : dir === "LR" ? vv : width - vv
    out[at + 1] = !tb ? u : dir === "TB" ? vv : height - vv
    return at + 2
  }
  const routes = new Array<Float64Array>(m), labels = new Float64Array(m * 2).fill(NaN)
  for (let k = 0; k < m; k++) {
    routes[k] = buildRoute(st, p, layerH, put, k)
    const d = st.labelAt[k] ?? -1
    if (d >= 0) put(labels, k * 2, v(x, d), v(y, d))
  }
  const px = new Float64Array(n), py = new Float64Array(n)
  for (let u = 0; u < n; u++) {
    const xu = v(x, u), yu = v(y, u)
    px[u] = tb ? xu : dir === "LR" ? yu : width - yu
    py[u] = !tb ? xu : dir === "TB" ? yu : height - yu
  }
  const unmet = st.unmet.length === 0 ? st.unmet : [...new Set(st.unmet)]
  return { width, height, x: px, y: py, routes, groups: P.NONE, unmet, labels }
}

const advance = (st: State): { readonly units: number; readonly done?: Layout.Placed | undefined } => {
  if (st.phase < 0) {
    st.phase = 0
    const units = st.n + st.g.edges.length + st.N
    return st.n === 0 ? { units, done: { ...P.empty(st.g), labels: P.NONE } } : { units }
  }
  if (st.phase === 0) {
    const units = sweep(st, st.sweep % 2 === 0)
    if (++st.sweep >= 12 || st.stale >= 4 || st.bestCross === 0) {
      st.layers = st.best
      if (st.recall === 1 && !kept(st)) restart(st)
      else {
        pack(st)
        st.phase = 1
      }
    }
    return { units }
  }
  if (st.phase === 1) {
    const units = position(st, st.pass % 3)
    if (++st.pass < 8) return { units }
    if (st.recall > 0 && st.recall < 3) {
      st.recall = 3
      if (still(st)) st.phase = 3
      else st.pass = 0
    } else st.phase = 2
    return { units: units + (st.recall > 0 ? st.N : 0) }
  }
  return { units: st.N + st.g.edges.length, done: finish(st, st.phase === 3) }
}

/** Least width a placement of a flat graph with no rules spans, from its ranks alone. */
export const leastExtent = (g: Layout.Graph, s: Layout.Spacing): number => {
  const { tb } = P.dirTransform(g.direction)
  const index = P.indexOf(g)
  const half = g.edges.some((e) => (e.label?.width ?? 0) > 0)
  const { rank } = ranks(g, index, G.acyclic(g.nodes.length, g.edges, index), half ? 2 : 1, tb)
  const zero = g.nodes.some((n) => n.width === 0 && n.height === 0)
  const rankGap = !tb ? (half ? s.rank / 2 : s.rank) : zero ? Math.min(s.node, s.edge) : s.node
  const by = new Map<number, number>()
  g.nodes.forEach((n, u) => {
    const r = v(rank, u)
    const at = by.get(r)
    by.set(r, tb ? (at ?? -rankGap) + n.width + rankGap : Math.max(at ?? 0, n.width))
  })
  let [sum, most] = [-rankGap, 0]
  for (const w of by.values()) [sum, most] = [sum + w + rankGap, Math.max(most, w)]
  return tb ? most : Math.max(0, sum)
}

/** The flat layered engine; `Layout.layered` is this one run through the composer. */
export const layered: Layout.Engine = {
  name: "layered",
  honors: ["Pin", "Order", "Rank", "Align", "Port", "Group", "Size", "Nudge"],
  run: (graph, spacing) => Run.make({ init: () => setup(graph, spacing), step: advance })
}
