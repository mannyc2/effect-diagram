/**
 * The layered engine (Sugiyama) for one flat level: cycles broken by DFS, longest-path ranks tightened toward
 * their edges, long edges split into dummies (a label rides a dummy on a half rank), barycentre sweeps scored by
 * crossings, and positions across the flow by weighted isotonic regression (pool adjacent violators), so pins,
 * alignment and separation hold together. Plain typed-array code in resumable phases, laid out top to bottom and
 * turned for the direction at the end. The composer (internal/compose.ts) adds groups.
 */
import { empty, indexOf, members, NONE, reorder, sizes, targetIds } from "../internal/place.ts"
import * as Run from "../internal/run.ts"
import type * as Layout from "../Layout.ts"

type Rule = Layout.Rule
type Targeted = { readonly rule: Rule; readonly t: ReadonlyArray<number> }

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
const SORT_INSERTION = 256
const NEAR = 256

/** Counting-sort CSR over `0..count-1` keyed by non-negative `keys[i]`; omits `vals` to store item indices. */
const csr = (buckets: number, keys: Int32Array, vals: Int32Array | undefined, count: number, len?: Int32Array) => {
  const start = new Int32Array(buckets + 1)
  for (let i = 0; i < count; i++) {
    const k = keys[i] ?? -1
    if (k >= 0) start[k + 1] = (start[k + 1] ?? 0) + 1
  }
  for (let i = 1; i <= buckets; i++) start[i] = (start[i] ?? 0) + (start[i - 1] ?? 0)
  const fill = start.slice(0, buckets)
  const to = new Int32Array(start[buckets] ?? 0)
  const outLen = len === undefined ? to : new Int32Array(to.length)
  for (let i = 0; i < count; i++) {
    const k = keys[i] ?? -1
    if (k < 0) continue
    const at = fill[k] ?? 0
    to[at] = vals === undefined ? i : vals[i] ?? 0
    if (len !== undefined) outLen[at] = len[i] ?? 0
    fill[k] = at + 1
  }
  return { start, to, len: outLen }
}

interface Dag {
  readonly from: Int32Array
  readonly to: Int32Array
  readonly es: ReadonlyArray<number>
  readonly rev: Uint8Array
}

const endAt = (d: Dag, k: number, dst: boolean): number => ((d.rev[k] === 1) !== dst ? d.to : d.from)[k] ?? 0

/** Edge ends, and the edges that close a cycle, found by DFS in input order. */
const acyclic = (g: Layout.Graph, index: ReadonlyMap<string, number>): Dag => {
  const [n, m] = [g.nodes.length, g.edges.length]
  const es: Array<number> = []
  const [from, to] = [new Int32Array(m).fill(-1), new Int32Array(m).fill(-1)]
  for (let k = 0; k < m; k++) {
    const e = g.edges[k]
    const [a, b] = e === undefined ? [undefined, undefined] : [index.get(e.from), index.get(e.to)]
    if (a === undefined || b === undefined || a === b) continue
    from[k] = a
    to[k] = b
    es.push(k)
  }
  const { start: outStart, to: outEdges } = csr(n, from, undefined, m)
  const [rev, mark, stack, cursor] = [new Uint8Array(m), new Uint8Array(n), new Int32Array(n), new Int32Array(n)]
  for (let root = 0; root < n; root++) {
    if (mark[root] !== 0) continue
    let sp = 1
    stack[0] = root
    mark[root] = 1
    cursor[root] = outStart[root] ?? 0
    while (sp > 0) {
      const u = stack[sp - 1] ?? 0
      const c = cursor[u] ?? 0
      if (c >= (outStart[u + 1] ?? 0)) {
        mark[u] = 2
        sp--
        continue
      }
      cursor[u] = c + 1
      const k = outEdges[c] ?? 0
      const t = to[k] ?? 0
      if (mark[t] === 1) rev[k] = 1
      else if (mark[t] === 0) {
        mark[t] = 1
        cursor[t] = outStart[t] ?? 0
        stack[sp++] = t
      }
    }
  }
  return { from, to, es, rev }
}

/** Nodes' ids in topological order along the flow (cycles turned as ranks turn them, input order among equals). */
export const flowOrder = (g: Layout.Graph): Array<string> => {
  const dag = acyclic(g, indexOf(g))
  const n = g.nodes.length
  const into = new Int32Array(n)
  const next: Array<Array<number>> = Array.from({ length: n }, () => [])
  for (const k of dag.es) {
    const b = endAt(dag, k, true)
    next[endAt(dag, k, false)]?.push(b)
    into[b] = (into[b] ?? 0) + 1
  }
  const ready: Array<number> = []
  for (let u = 0; u < n; u++) if (into[u] === 0) ready.push(u)
  const order: Array<string> = []
  for (let u = ready.shift(); u !== undefined; u = ready.shift()) {
    order.push(g.nodes[u]?.id ?? "")
    for (const t of next[u] ?? []) {
      const deg = (into[t] ?? 0) - 1
      into[t] = deg
      if (deg > 0) continue
      let i = ready.length
      while (i > 0 && (ready[i - 1] ?? 0) > t) i--
      ready.splice(i, 0, t)
    }
  }
  return order
}

const rankGraph = (g: Layout.Graph, index: ReadonlyMap<string, number>, dag: Dag, unit: number, tb: boolean) => {
  const extra: Array<number> = []
  const same: Array<Targeted> = []
  for (const r of g.rules) {
    if (r._tag === "Order" && r.axis === "flow") {
      const t = members(r.targets, index)
      for (let i = 1; i < t.length; i++) extra.push(t[i - 1] ?? 0, t[i] ?? 0)
    } else if ((r._tag === "Rank" && r.rank === "same") || (r._tag === "Align" && (r.axis === "y") === tb)) {
      same.push({ rule: r, t: members(r.targets, index) })
    }
  }
  const total = dag.es.length + (extra.length >> 1)
  const [src, dst, len] = [new Int32Array(total), new Int32Array(total), new Int32Array(total)]
  let c = 0
  for (const k of dag.es) {
    src[c] = endAt(dag, k, false)
    dst[c] = endAt(dag, k, true)
    len[c++] = unit * Math.max(1, g.edges[k]?.minlen ?? 1)
  }
  for (let i = 0; i + 1 < extra.length; i += 2) {
    src[c] = extra[i] ?? 0
    dst[c] = extra[i + 1] ?? 0
    len[c++] = unit
  }
  return { fwd: csr(g.nodes.length, src, dst, total, len), bwd: csr(g.nodes.length, dst, src, total, len), same }
}

const topoOrder = (n: number, fwd: ReturnType<typeof csr>, bwd: ReturnType<typeof csr>): Array<number> => {
  const indeg = new Int32Array(n)
  const topo: Array<number> = []
  for (let u = 0; u < n; u++) {
    const deg = (bwd.start[u + 1] ?? 0) - (bwd.start[u] ?? 0)
    indeg[u] = deg
    if (deg === 0) topo.push(u)
  }
  for (let i = 0; i < topo.length; i++) {
    const u = topo[i] ?? 0
    const end = fwd.start[u + 1] ?? 0
    for (let j = fwd.start[u] ?? 0; j < end; j++) {
      const t = fwd.to[j] ?? 0
      if ((indeg[t] = (indeg[t] ?? 0) - 1) === 0) topo.push(t)
    }
  }
  if (topo.length < n) { for (let u = 0; u < n; u++) if ((indeg[u] ?? 0) > 0) topo.push(u) }
  return topo
}

const clampRanks = (rank: Int32Array, n: number, unit: number): void => {
  let [low, high] = [Infinity, -Infinity]
  for (let u = 0; u < n; u++) {
    const r = rank[u] ?? 0
    if (r > -1e6 && r < 1e6) [low, high] = [Math.min(low, r), Math.max(high, r)]
  }
  if (low === Infinity) low = high = 0
  for (let u = 0; u < n; u++) {
    const r = rank[u] ?? 0
    rank[u] = r <= -1e6 ? 0 : r >= 1e6 ? high - low + unit : r - low
  }
}

/** Longest-path ranks tightened toward edges; honours Rank same/first/last and Align/Order along flow. */
const ranks = (g: Layout.Graph, index: ReadonlyMap<string, number>, dag: Dag, unit: number, tb: boolean) => {
  const n = g.nodes.length
  const unmet: Array<Rule> = []
  const { bwd, fwd, same } = rankGraph(g, index, dag, unit, tb)
  const topo = topoOrder(n, fwd, bwd)
  const rank = new Int32Array(n)
  const propagate = () => {
    for (const u of topo) {
      const ru = rank[u] ?? 0
      const end = fwd.start[u + 1] ?? 0
      for (let j = fwd.start[u] ?? 0; j < end; j++) {
        const t = fwd.to[j] ?? 0
        const want = ru + (fwd.len[j] ?? 0)
        if ((rank[t] ?? 0) < want) rank[t] = want
      }
    }
  }
  const slide = (use: typeof fwd, other: typeof fwd, sign: number) => {
    for (let k = 0; k < topo.length; k++) {
      const u = topo[sign < 0 ? topo.length - 1 - k : k] ?? 0
      const s0 = use.start[u] ?? 0
      const s1 = use.start[u + 1] ?? 0
      if (s1 === s0 || (other.start[u + 1] ?? 0) - (other.start[u] ?? 0) >= s1 - s0) continue
      let best = -Infinity
      for (let j = s0; j < s1; j++) {
        best = Math.max(best, sign * ((rank[use.to[j] ?? 0] ?? 0) + sign * (use.len[j] ?? 0)))
      }
      if (best < sign * (rank[u] ?? 0)) rank[u] = sign * best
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
    for (const u of t) r = Math.max(r, rank[u] ?? 0)
    for (const u of t) rank[u] = r
    propagate()
  }
  for (const r of g.rules) {
    if (r._tag !== "Rank" || r.rank === "same") continue
    const first = r.rank === "first"
    const starts = (first ? bwd : fwd).start
    for (const u of members(r.targets, index)) {
      if ((starts[u + 1] ?? 0) > (starts[u] ?? 0)) unmet.push(r)
      else rank[u] = first ? -1e6 : 1e6
    }
  }
  clampRanks(rank, n, unit)
  for (const { rule, t } of same) if (t.some((u) => rank[u] !== rank[t[0] ?? 0])) unmet.push(rule)
  return { rank, unmet }
}

/** Every edge as a chain of nodes one rank apart (dummies between), a label riding the middle one. */
const chains = (g: Layout.Graph, dag: Dag, rank: Int32Array, size: ReturnType<typeof sizes>, tb: boolean) => {
  const [n, m] = [g.nodes.length, g.edges.length]
  let N = n
  for (const k of dag.es) N += Math.max(0, (rank[endAt(dag, k, true)] ?? 0) - (rank[endAt(dag, k, false)] ?? 0) - 1)
  const [W, H, R] = [new Float64Array(N), new Float64Array(N), new Int32Array(N)]
  W.set(tb ? size.w : size.h)
  H.set(tb ? size.h : size.w)
  R.set(rank)
  const segCount = dag.es.length + (N - n)
  const [segSrc, segDst] = [new Int32Array(segCount), new Int32Array(segCount)]
  const [chainStart, chain, labelAt] = [
    new Int32Array(m + 1),
    new Int32Array(dag.es.length + segCount),
    new Int32Array(m).fill(-1)
  ]
  let [c, d, s] = [0, n, 0]
  for (let k = 0; k < m; k++) {
    chainStart[k] = c
    if ((dag.from[k] ?? -1) === -1) continue
    const a = endAt(dag, k, false)
    const b = endAt(dag, k, true)
    const ra = rank[a] ?? 0
    const rb = rank[b] ?? 0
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
  const down = csr(N, segSrc, segDst, s)
  const up = csr(N, segDst, segSrc, s)
  return {
    N,
    W,
    H,
    rank: R,
    chainStart,
    chain,
    labelAt,
    upStart: up.start,
    up: up.to,
    downStart: down.start,
    down: down.to
  }
}

/** The first order: depth first from the nodes in rank, then input, order. */
const initialOrder = (n: number, c: ReturnType<typeof chains>): Array<Array<number>> => {
  const { down, downStart, N, rank } = c
  let layerCount = 0
  for (let u = 0; u < N; u++) layerCount = Math.max(layerCount, (rank[u] ?? 0) + 1)
  const layers: Array<Array<number>> = Array.from({ length: layerCount }, () => [])
  const seen = new Uint8Array(N)
  const { to: roots } = csr(layerCount, rank, undefined, n)
  const dfs: Array<number> = []
  for (let ri = 0; ri < n; ri++) {
    const root = roots[ri] ?? 0
    if (seen[root]) continue
    dfs.push(root)
    for (let u = dfs.pop(); u !== undefined; u = dfs.pop()) {
      if (seen[u]) continue
      seen[u] = 1
      layers[rank[u] ?? 0]?.push(u)
      const s0 = downStart[u] ?? 0
      for (let i = (downStart[u + 1] ?? 0) - 1; i >= s0; i--) if (!seen[down[i] ?? 0]) dfs.push(down[i] ?? 0)
    }
  }
  for (let u = 0; u < N; u++) if (!seen[u]) layers[rank[u] ?? 0]?.push(u)
  return layers
}

const rulesAndRecall = (g: Layout.Graph, index: ReadonlyMap<string, number>, N: number, tb: boolean) => {
  const dir = g.direction
  const [pinU, pinV] = [new Float64Array(N).fill(NaN), new Float64Array(N).fill(NaN)]
  const orderAcross: Array<Targeted> = []
  for (const r of g.rules) {
    if (r._tag === "Pin") {
      const u = index.get(r.part)
      if (u === undefined) continue
      const [across, alongFlow] = tb ? [r.x, r.y] : [r.y, r.x]
      if (across !== undefined) pinU[u] = across
      if (alongFlow !== undefined) pinV[u] = dir === "TB" || dir === "LR" ? alongFlow : -alongFlow
    } else if (r._tag === "Order" && r.axis !== "flow") {
      orderAcross.push({ rule: r, t: members(r.targets, index) })
    }
  }
  const prevU = new Float64Array(g.nodes.length).fill(NaN)
  let old = 0
  g.previous?.forEach((q, id) => {
    const u = index.get(id)
    if (u !== undefined) {
      prevU[u] = tb ? q.x : q.y
      old++
    }
  })
  return { pinU, pinV, orderAcross, prevU, recall: old > 1 ? 1 : 0 }
}

const setup = (g: Layout.Graph, s: Layout.Spacing) => {
  const [n, dir] = [g.nodes.length, g.direction]
  const tb = dir === "TB" || dir === "BT"
  const index = indexOf(g)
  const dag = acyclic(g, index)
  const half = g.edges.some((e) => (e.label?.width ?? 0) > 0)
  const { rank, unmet } = ranks(g, index, dag, half ? 2 : 1, tb)
  const c = chains(g, dag, rank, sizes(g, index), tb)
  const { N } = c
  const layers = initialOrder(n, c)
  const pos = new Int32Array(N)
  for (const layer of layers) for (let i = 0; i < layer.length; i++) pos[layer[i] ?? 0] = i
  let most = 1
  for (let u = 0; u < N; u++) most = Math.max(most, (c.downStart[u + 1] ?? 0) - (c.downStart[u] ?? 0))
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
    ...rulesAndRecall(g, index, N, tb),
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
  let total = 0
  let seen = 0
  for (let j = 0; j < layer.length; j++) {
    const u = layer[j] ?? 0
    let c = 0
    const s1 = downStart[u + 1] ?? 0
    for (let i = downStart[u] ?? 0; i < s1; i++) {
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
  const L = st.layers.length
  const start = downward ? st.upStart : st.downStart
  const list = downward ? st.up : st.down
  let work = 0
  for (let step = 1; step < L; step++) {
    const layer = st.layers[downward ? step : L - 1 - step] ?? []
    const k = layer.length
    for (let j = 0; j < k; j++) {
      const u = layer[j] ?? 0
      let sum = 0
      const a = start[u] ?? 0
      const b = start[u + 1] ?? 0
      for (let i = a; i < b; i++) sum += pos[list[i] ?? 0] ?? 0
      bary[u] = b === a ? pos[u] ?? 0 : sum / (b - a)
      work += b - a + 1
    }
    sortLayer(layer, bary)
    for (const { t } of st.orderAcross) reorder(layer, t)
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
  const da = a >= st.n || (st.W[a] === 0 && st.H[a] === 0)
  const db = b >= st.n || (st.W[b] === 0 && st.H[b] === 0)
  const g = da && db ? st.s.edge : da || db ? (st.s.edge + st.s.node) / 2 : st.s.node
  return ((st.W[a] ?? 0) + (st.W[b] ?? 0)) / 2 + g
}

/** Weighted isotonic regression with separations: positions in a layer as close to `want` as order allows. */
const place = (st: State, layer: ReadonlyArray<number>, want: Float64Array, weight: Float64Array): void => {
  const k = layer.length
  const { bary: off, bn, bs, bw } = st.scratch
  let top = 0
  let oi = 0
  let prev = 0
  for (let i = 0; i < k; i++) {
    const u = layer[i] ?? 0
    if (i > 0) oi += gap(st, prev, u)
    off[i] = oi
    prev = u
    let bw0 = weight[u] ?? 1
    let bs0 = bw0 * ((want[u] ?? 0) - oi)
    let bn0 = 1
    while (top > 0) {
      const pw = bw[top - 1] ?? 1
      const ps = bs[top - 1] ?? 0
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

const positionLayer = (
  st: State,
  layer: ReadonlyArray<number>,
  dirs: ReadonlyArray<readonly [Int32Array, Int32Array]>
): number => {
  const { want, weight } = st.scratch
  const { anchor, n, pinU, x } = st
  let work = 0
  for (let j = 0; j < layer.length; j++) {
    const u = layer[j] ?? 0
    let sum = 0
    let wsum = 0
    for (const [starts, adj] of dirs) {
      const b = starts[u + 1] ?? 0
      for (let i = starts[u] ?? 0; i < b; i++) {
        const o = adj[i] ?? 0
        const w = pull(n, u, o)
        sum += w * (x[o] ?? 0)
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
    want[u] = hasPin ? pin : wsum > 0 ? sum / wsum : x[u] ?? 0
    weight[u] = hasPin ? 1e9 : wsum > 0 ? wsum : 0.01
  }
  place(st, layer, want, weight)
  return work
}

/** One positioning pass over every layer, pulling each node toward its neighbours (mode 0 up, 1 down, 2 both). */
const position = (st: State, mode: number): number => {
  const dirs: ReadonlyArray<readonly [Int32Array, Int32Array]> = mode === 0
    ? [[st.upStart, st.up]]
    : mode === 1
    ? [[st.downStart, st.down]]
    : [[st.upStart, st.up], [st.downStart, st.down]]
  const L = st.layers.length
  let work = 0
  for (let step = 0; step < L; step++) {
    work += positionLayer(st, st.layers[mode === 1 ? L - 1 - step : step] ?? [], dirs)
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
  const [sum, count] = [new Float64Array(n), new Int32Array(n)]
  const add = (u: number, val: number) => {
    if (Number.isNaN(val)) return
    sum[u] = (sum[u] ?? 0) + val
    count[u] = (count[u] ?? 0) + 1
  }
  const propagate = () => {
    for (let round = 0; round < 2; round++) {
      sum.fill(0)
      count.fill(0)
      for (let k = 0; k < m; k++) {
        const [s, e] = [cs[k] ?? 0, (cs[k + 1] ?? 0) - 1]
        if (e <= s) continue
        const [a, b] = [chain[s] ?? 0, chain[e] ?? 0]
        add(a, c[b] ?? NaN)
        add(b, c[a] ?? NaN)
      }
      for (let u = 0; u < n; u++) {
        const k = count[u] ?? 0
        if (Number.isNaN(st.prevU[u] ?? NaN) && k > 0) c[u] = (sum[u] ?? 0) / k
      }
    }
  }
  const interp = () => {
    for (let k = 0; k < m; k++) {
      const [s, e] = [cs[k] ?? 0, (cs[k + 1] ?? 0) - 1]
      if (e <= s + 1) continue
      const [a, b] = [chain[s] ?? 0, chain[e] ?? 0]
      const [ca, cb, ra] = [c[a] ?? NaN, c[b] ?? NaN, rank[a] ?? 0]
      const span = (rank[b] ?? 0) - ra
      for (let i = s + 1; i < e; i++) {
        const d = chain[i] ?? 0
        c[d] = Number.isNaN(ca) ? cb : Number.isNaN(cb) ? ca : ca + ((cb - ca) * ((rank[d] ?? 0) - ra)) / span
      }
    }
  }
  propagate()
  interp()
  for (const layer of st.layers) {
    let at = -Infinity
    for (const u of layer) {
      const cu = c[u] ?? NaN
      if (Number.isNaN(cu)) c[u] = at
      else at = cu
    }
    layer.sort((a, b) => (c[a] ?? 0) - (c[b] ?? 0) || 0)
    for (const { t } of st.orderAcross) reorder(layer, t)
    for (let i = 0; i < layer.length; i++) st.pos[layer[i] ?? 0] = i
  }
  st.best = st.layers.map((l) => [...l])
  st.bestCross = crossings(st)
  st.sweep = st.stale = 0
  st.recall = 2
}

const pack = (st: State): void => {
  for (const layer of st.layers) {
    let at = 0
    for (let i = 0; i < layer.length; i++) {
      const u = layer[i] ?? 0
      st.pos[u] = i
      if (i > 0) at += gap(st, layer[i - 1] ?? 0, u)
      st.x[u] = at
    }
  }
}

const still = (st: State): boolean => {
  const [pins, unmet] = [st.pinU.slice(), st.unmet.length]
  alignAcross(st)
  let [lo, hi, sum, count] = [Infinity, -Infinity, 0, 0]
  for (let u = 0; u < st.n; u++) {
    const d = (st.x[u] ?? 0) - (st.prevU[u] ?? NaN)
    if (Number.isNaN(d)) continue
    ;[lo, hi] = [Math.min(lo, d), Math.max(hi, d)]
    if (Number.isNaN(pins[u] ?? NaN)) {
      sum += d
      count++
    }
  }
  if (hi - lo <= 1e-6) return true
  st.pinU.set(pins)
  st.unmet.length = unmet
  for (let u = 0; u < st.n; u++) st.anchor[u] = (st.prevU[u] ?? NaN) + sum / count
  return false
}

const advance = (st: State): { readonly units: number; readonly done?: Layout.Placed | undefined } => {
  if (st.phase < 0) {
    st.phase = 0
    const units = st.n + st.g.edges.length + st.N
    return st.n === 0 ? { units, done: { ...empty(st.g), labels: NONE } } : { units }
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

const alignSign = (at: string | undefined): number => (at === "start" ? -0.5 : at === "end" ? 0.5 : 0)

/** `Align` across the flow, then verifies aligns, pins and `Order` across against final positions. */
const alignAcross = (st: State): void => {
  const { pinU, W, x } = st
  const { want, weight } = st.scratch
  const tb = st.dir === "TB" || st.dir === "BT"
  const owner = new Int32Array(st.N).fill(-1)
  const aligns: Array<{
    readonly r: Extract<Rule, { readonly _tag: "Align" }>
    readonly i: number
    readonly t: ReadonlyArray<number>
  }> = []
  st.g.rules.forEach((r, i) => {
    if (r._tag === "Pin") {
      const u = st.index.get(r.part)
      if (u !== undefined && !Number.isNaN(pinU[u] ?? NaN)) owner[u] = i
    } else if (r._tag === "Align" && (r.axis === "x") === tb) aligns.push({ r, i, t: members(r.targets, st.index) })
  })
  const edge = (u: number, s: number) => (x[u] ?? 0) + s * (W[u] ?? 0)
  const targetOf = (s: number, t: ReadonlyArray<number>): number => {
    let held = -1
    for (const u of t) if ((owner[u] ?? -1) > (held < 0 ? -1 : owner[held] ?? -1)) held = u
    if (held >= 0) return (pinU[held] ?? 0) + s * (W[held] ?? 0)
    const vals = t.map((u) => edge(u, s))
    return s < 0 ? Math.min(...vals) : s > 0 ? Math.max(...vals) : vals.reduce((a, b) => a + b, 0) / vals.length
  }
  const apply = (i: number, at: string | undefined, t: ReadonlyArray<number>) => {
    const s = alignSign(at)
    const shared = targetOf(s, t)
    for (const u of t) {
      if ((owner[u] ?? -1) > i) continue
      pinU[u] = shared - s * (W[u] ?? 0)
      owner[u] = i
    }
    for (const layer of st.layers) {
      if (!layer.some((u) => t.includes(u))) continue
      for (const u of layer) {
        const p = pinU[u] ?? NaN
        want[u] = Number.isNaN(p) ? x[u] ?? 0 : p
        weight[u] = Number.isNaN(p) ? 1 : 1e9
      }
      place(st, layer, want, weight)
    }
  }
  for (const { i, r, t } of aligns) if (t.length >= 2) apply(i, r.at, t)
  const verify = () => {
    for (const { r, t } of aligns) {
      const s = alignSign(r.at)
      const base = edge(t[0] ?? 0, s)
      if (t.length > 1 && t.some((u) => Math.abs(edge(u, s) - base) > 0.5)) st.unmet.push(r)
    }
    for (const r of st.g.rules) {
      const u = r._tag === "Pin" ? st.index.get(r.part) : undefined
      const p = r._tag !== "Pin" ? undefined : tb ? r.x : r.y
      if (u !== undefined && p !== undefined && Math.abs((x[u] ?? 0) - p) > 0.5) st.unmet.push(r)
    }
    for (const { rule, t } of st.orderAcross) {
      for (let i = 1; i < t.length; i++) {
        if ((x[t[i] ?? 0] ?? 0) <= (x[t[i - 1] ?? 0] ?? 0)) {
          st.unmet.push(rule)
          break
        }
      }
    }
  }
  verify()
}

const shiftAcross = (st: State): void => {
  let left = Infinity
  for (let u = 0; u < st.N; u++) {
    if (!Number.isNaN(st.pinU[u] ?? NaN)) return
    left = Math.min(left, (st.x[u] ?? 0) - (st.W[u] ?? 0) / 2)
  }
  if (left !== Infinity) { for (let u = 0; u < st.N; u++) st.x[u] = (st.x[u] ?? 0) - left }
}

/** Positions along the flow, layer by layer: a pinned node where it is pinned when the layer before allows. */
const along = (st: State) => {
  shiftAcross(st)
  const { H, N, pinV, W, x, y } = st
  const rankGap = st.half ? st.s.rank / 2 : st.s.rank
  const layerH = new Float64Array(st.layers.length)
  let top = 0
  let first = true
  const placeLayer = (layer: ReadonlyArray<number>, h: number): number => {
    if (first && layer.length > 0) {
      for (const u of layer) {
        const p = pinV[u] ?? NaN
        if (!Number.isNaN(p)) top = Math.min(top, p - (H[u] ?? 0) / 2)
      }
      first = false
    }
    let bottom = top + h
    for (const u of layer) {
      const p = pinV[u] ?? NaN
      const hu = H[u] ?? 0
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
    return bottom
  }
  for (let l = 0; l < st.layers.length; l++) {
    const layer = st.layers[l] ?? []
    let h = 0
    for (const u of layer) h = Math.max(h, H[u] ?? 0)
    layerH[l] = h
    top = placeLayer(layer, h) + (layer.length > 0 ? rankGap : 0)
  }
  let [right, low] = [0, 0]
  for (let u = 0; u < N; u++) {
    right = Math.max(right, (x[u] ?? 0) + (W[u] ?? 0) / 2)
    low = Math.max(low, (y[u] ?? 0) + (H[u] ?? 0) / 2)
  }
  const tb = st.dir === "TB" || st.dir === "BT"
  return { layerH, width: tb ? right : low, height: tb ? low : right }
}

const portRules = (g: Layout.Graph, dir: Layout.Direction) => {
  const [sides, orders] = [new Map<string, number>(), new Map<string, number>()]
  for (const r of g.rules) {
    if (r._tag !== "Port") continue
    const side = FLOW[r.side] ?? FIXED[dir][r.side] ?? 3
    for (const id of targetIds(r.lines)) {
      for (const end of r.end === "both" ? ["from", "to"] : [r.end]) {
        sides.set(`${id}\u0000${end}`, side)
        if (r.order !== undefined) orders.set(`${id}\u0000${end}`, r.order)
      }
    }
  }
  return { sides, orders, has: sides.size > 0 || orders.size > 0 }
}

/** Spreads edge ends along each node side by asked `Port` order, then toward where each line goes. */
const ports = (st: State) => {
  const { g, x, y } = st
  const m = g.edges.length
  const rules = portRules(g, st.dir)
  const [endSide, key] = [new Uint8Array(m * 2), new Int32Array(m * 2).fill(-1)]
  const [toward, order] = [new Float64Array(m * 2), new Float64Array(m * 2).fill(Infinity)]
  const add = (e: number, node: number, other: number, defSide: number, id: string, end: string) => {
    const k = rules.has ? `${id}\u0000${end}` : ""
    const side = rules.has ? rules.sides.get(k) ?? defSide : defSide
    if (rules.has) order[e] = rules.orders.get(k) ?? Infinity
    endSide[e] = side
    key[e] = node * 4 + side
    toward[e] = (side >= 2 ? x[other] : y[other]) ?? 0
  }
  for (let k = 0; k < m; k++) {
    const a = st.chainStart[k] ?? 0
    const b = st.chainStart[k + 1] ?? 0
    if (b - a < 2) continue
    const id = rules.has ? g.edges[k]?.id ?? "" : ""
    const rev = st.rev[k] === 1
    add(k * 2, st.chain[a] ?? 0, st.chain[a + 1] ?? 0, 3, id, rev ? "to" : "from")
    add(k * 2 + 1, st.chain[b - 1] ?? 0, st.chain[b - 2] ?? 0, 2, id, rev ? "from" : "to")
  }
  const keys = st.N * 4
  const { start, to: ends } = csr(keys, key, undefined, m * 2)
  const portAt = new Float64Array(m * 4).fill(NaN)
  const sortEnds = (lo: number, count: number) => {
    for (let i = lo + 1; i < lo + count; i++) {
      const e = ends[i] ?? 0
      const oe = order[e] ?? Infinity
      const te = toward[e] ?? 0
      let j = i - 1
      for (; j >= lo; j--) {
        const q = ends[j] ?? 0
        const oq = order[q] ?? Infinity
        if (oe > oq || (oe === oq && te >= (toward[q] ?? 0))) break
        ends[j + 1] = q
      }
      ends[j + 1] = e
    }
  }
  const spread = (kk: number, lo: number, count: number) => {
    if (count > 1) sortEnds(lo, count)
    const u = kk >> 2
    const [sx, sy] = [NX[kk & 3] ?? 0, NY[kk & 3] ?? 0]
    const [xu, yu, wu, hu] = [x[u] ?? 0, y[u] ?? 0, st.W[u] ?? 0, st.H[u] ?? 0]
    const span = sy !== 0 ? wu : hu
    for (let i = 0; i < count; i++) {
      const e = ends[lo + i] ?? 0
      const t = count === 1 ? 0 : (i / (count - 1) - 0.5) * Math.min(span * 0.6, (count - 1) * 16)
      portAt[e * 2] = sx !== 0 ? xu + (sx * wu) / 2 : xu + t
      portAt[e * 2 + 1] = sy !== 0 ? yu + (sy * hu) / 2 : yu + t
    }
  }
  for (let kk = 0; kk < keys; kk++) {
    const lo = start[kk] ?? 0
    const count = (start[kk + 1] ?? 0) - lo
    if (count > 0) spread(kk, lo, count)
  }
  return { portAt, endSide }
}

const reversePairs = (r: Float64Array): void => {
  for (let i = 0, j = r.length - 2; i < j; i += 2, j -= 2) {
    const px = r[i] ?? 0
    const py = r[i + 1] ?? 0
    r[i] = r[j] ?? 0
    r[i + 1] = r[j + 1] ?? 0
    r[j] = px
    r[j + 1] = py
  }
}

const finish = (st: State, aligned: boolean): Layout.Placed => {
  const { chain, chainStart, dir, n, rank, x, y } = st
  const m = st.g.edges.length
  if (!aligned) alignAcross(st)
  const { height, layerH, width } = along(st)
  const p = ports(st)
  const tb = dir === "TB" || dir === "BT"
  const put = (out: Float64Array, at: number, u: number, v: number) => {
    out[at] = tb ? u : dir === "LR" ? v : width - v
    out[at + 1] = !tb ? u : dir === "TB" ? v : height - v
    return at + 2
  }
  const putSeg = (
    r: Float64Array,
    at: number,
    ux: number,
    uy: number,
    t0x: number,
    t0y: number,
    vx: number,
    vy: number,
    t1x: number,
    t1y: number,
    band = 0
  ) => {
    const r0 = Math.max(12, Math.abs(t0y !== 0 ? vy - uy : vx - ux) / 2)
    const r1 = Math.max(12, Math.abs(t1y !== 0 ? vy - uy : vx - ux) / 2)
    at = put(r, at, ux + t0x * r0, uy + t0y * r0)
    at = put(r, at, vx - t1x * r1, vy - t1y * r1)
    at = put(r, at, vx, vy)
    if (band <= 0) return at
    at = put(r, at, vx, vy + (2 * band) / 3)
    at = put(r, at, vx, vy + (4 * band) / 3)
    return put(r, at, vx, vy + 2 * band)
  }
  const routeLen = (a: number, count: number): number => {
    let length = 2 + 6 * (count - 1)
    for (let i = 1; i < count - 1; i++) if ((layerH[rank[chain[a + i] ?? 0] ?? 0] ?? 0) > 0) length += 6
    return length
  }
  const routeOf = (k: number): Float64Array => {
    const a = chainStart[k] ?? 0
    const count = (chainStart[k + 1] ?? 0) - a
    const r = new Float64Array(routeLen(a, count))
    const s0 = p.endSide[k * 2] ?? 3
    const s1 = p.endSide[k * 2 + 1] ?? 2
    let ux = p.portAt[k * 4] ?? 0
    let uy = p.portAt[k * 4 + 1] ?? 0
    let t0x = NX[s0] ?? 0
    let t0y = NY[s0] ?? 0
    let at = put(r, 0, ux, uy)
    for (let i = 1; i < count - 1; i++) {
      const c = chain[a + i] ?? 0
      const band = (layerH[rank[c] ?? 0] ?? 0) / 2
      const vx = x[c] ?? 0
      const vy = (y[c] ?? 0) - band
      at = putSeg(r, at, ux, uy, t0x, t0y, vx, vy, 0, 1, band)
      ux = vx
      uy = vy + 2 * band
      t0x = 0
      t0y = 1
    }
    putSeg(r, at, ux, uy, t0x, t0y, p.portAt[k * 4 + 2] ?? 0, p.portAt[k * 4 + 3] ?? 0, -(NX[s1] ?? 0), -(NY[s1] ?? 0))
    if (st.rev[k]) reversePairs(r)
    return r
  }
  const selfLoop = (k: number): Float64Array => {
    const e = st.g.edges[k]
    const u = e === undefined || e.from !== e.to ? undefined : st.index.get(e.from)
    if (u === undefined) return NONE
    const [cx, cy, hw, hh] = [x[u] ?? 0, y[u] ?? 0, (st.W[u] ?? 0) / 2, (st.H[u] ?? 0) / 2]
    const r = Math.max(14, hh)
    const out = new Float64Array(8)
    put(out, 0, cx + hw, cy - hh / 2)
    put(out, 2, cx + hw + r, cy - hh / 2 - r / 2)
    put(out, 4, cx + hw + r, cy + hh / 2 + r / 2)
    put(out, 6, cx + hw, cy + hh / 2)
    return out
  }
  const [routes, labels] = [new Array<Float64Array>(m), new Float64Array(m * 2).fill(NaN)]
  for (let k = 0; k < m; k++) {
    const count = (chainStart[k + 1] ?? 0) - (chainStart[k] ?? 0)
    routes[k] = count < 2 ? selfLoop(k) : routeOf(k)
    const d = st.labelAt[k] ?? -1
    if (d >= 0) put(labels, k * 2, x[d] ?? 0, y[d] ?? 0)
  }
  const [px, py] = [new Float64Array(n), new Float64Array(n)]
  for (let u = 0; u < n; u++) {
    const xu = x[u] ?? 0
    const yu = y[u] ?? 0
    px[u] = tb ? xu : dir === "LR" ? yu : width - yu
    py[u] = !tb ? xu : dir === "TB" ? yu : height - yu
  }
  return {
    width,
    height,
    x: px,
    y: py,
    routes,
    groups: NONE,
    unmet: st.unmet.length === 0 ? st.unmet : [...new Set(st.unmet)],
    labels
  }
}

const makeRun = (graph: Layout.Graph, spacing: Layout.Spacing): Run.Run<Layout.Placed> =>
  Run.make({ init: () => setup(graph, spacing), step: advance })

/** Least width a placement of a flat graph with no rules spans, from its ranks alone. */
export const leastExtent = (g: Layout.Graph, s: Layout.Spacing): number => {
  const tb = g.direction === "TB" || g.direction === "BT"
  const index = indexOf(g)
  const half = g.edges.some((e) => (e.label?.width ?? 0) > 0)
  const { rank } = ranks(g, index, acyclic(g, index), half ? 2 : 1, tb)
  const zero = g.nodes.some((n) => n.width === 0 && n.height === 0)
  const rankGap = !tb ? (half ? s.rank / 2 : s.rank) : zero ? Math.min(s.node, s.edge) : s.node
  const by = new Map<number, number>()
  g.nodes.forEach((n, u) => {
    const r = rank[u] ?? 0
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
  run: makeRun
}
