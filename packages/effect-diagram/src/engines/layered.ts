/**
 * The layered engine (Sugiyama) for one flat level: cycles broken by DFS, longest-path ranks tightened toward
 * their edges, long edges split into dummies (a label rides a dummy on a half rank), barycentre sweeps scored by
 * crossings, and positions across the flow by weighted isotonic regression (pool adjacent violators), so pins,
 * alignment and separation hold together. Plain typed-array code in resumable phases, laid out top to bottom and
 * turned for the direction at the end. The composer (internal/compose.ts) adds groups.
 *
 * Honours: Pin (exact, per axis), Order (across within ranks; along as rank order), Rank (same, first, last),
 * Align (across as a shared position, along as a shared rank), Port (side and order), Size.
 *
 * With `Graph.previous` (two nodes or more in it), an edit moves only what it must: where the fresh order breaks the
 * last scene's within a rank, the sweeps start again from that order and keep a new one only with fewer crossings
 * (ELK's interactive layering); where the fresh positions do not hold those nodes where they were, up to a shift,
 * the passes pull each toward its old place, below pins and aligns. Ranks stay as the graph gives them. A drawing
 * given its own last scene is drawn the same.
 */
import { indexOf, members, NONE, sizes, targetIds } from "../internal/place.ts"
import type * as Run from "../internal/run.ts"
import type * as Layout from "../Layout.ts"

type Rule = Layout.Rule
type Side = "u-" | "u+" | "v-" | "v+"

const FLOW: Readonly<Record<string, Side>> = { before: "v-", after: "v+", start: "u-", end: "u+" }
const FIXED: Readonly<Record<Layout.Direction, Readonly<Record<string, Side>>>> = {
  TB: { top: "v-", bottom: "v+", left: "u-", right: "u+" },
  BT: { top: "v+", bottom: "v-", left: "u-", right: "u+" },
  LR: { top: "u-", bottom: "u+", left: "v-", right: "v+" },
  RL: { top: "u-", bottom: "u+", left: "v+", right: "v-" }
}
const SIDES: ReadonlyArray<Side> = ["u-", "u+", "v-", "v+"]
/** Layers up to this size sort by insertion (orders change little between sweeps); larger ones by Array.sort. */
const SORT_INSERTION = 256
/** A node's pull toward its place in the last scene: far past its neighbours' (1 to 8), so it moves to make room. */
const NEAR = 256

interface Targeted {
  readonly rule: Rule
  readonly t: ReadonlyArray<number>
}

interface State {
  phase: number
  sweep: number
  bestCross: number
  stale: number
  pass: number
  readonly g: Layout.Graph
  readonly s: Layout.Spacing
  readonly dir: Layout.Direction
  readonly half: boolean
  readonly n: number
  readonly m: number
  readonly N: number
  readonly W: Float64Array
  readonly H: Float64Array
  readonly rank: Int32Array
  /** Per edge, in DAG direction: the chain of node indexes (dummies inside), as offsets into `chain`. */
  readonly chainStart: Int32Array
  readonly chain: Int32Array
  readonly rev: Uint8Array
  readonly labelAt: Int32Array
  layers: Array<Array<number>>
  readonly pos: Int32Array
  best: Array<Array<number>>
  /** Segments as CSR: up (predecessors) and down (successors) per expanded node. */
  readonly upStart: Int32Array
  readonly up: Int32Array
  readonly downStart: Int32Array
  readonly down: Int32Array
  readonly x: Float64Array
  readonly y: Float64Array
  readonly pinU: Float64Array
  readonly pinV: Float64Array
  readonly orderAcross: ReadonlyArray<Targeted>
  readonly unmet: Array<Rule>
  readonly index: ReadonlyMap<string, number>
  /** Each node's place across the flow in the last scene, NaN where it had none; `recall` when two or more had one. */
  readonly prevU: Float64Array
  readonly recall: boolean
  /** Where the near passes pull each node, NaN for none: set once the fresh positions miss the last scene. */
  readonly anchor: Float64Array
  /** The order restarted from the last scene's; the passes pulled toward it; the aligns met already. */
  reordered: boolean
  anchored: boolean
  aligned: boolean
  /** Scratch, allocated once per run: barycentres, pulls, pool-adjacent-violator blocks, crossing tree, edge ends. */
  readonly scratch: {
    readonly bary: Float64Array
    readonly want: Float64Array
    readonly weight: Float64Array
    readonly off: Float64Array
    readonly bw: Float64Array
    readonly bs: Float64Array
    readonly bn: Int32Array
    readonly tree: Int32Array
    readonly ends: Int32Array
  }
}

const bump = (a: Int32Array, i: number): void => {
  a[i] = (a[i] ?? 0) + 1
}

const prefix = (a: Int32Array): void => {
  for (let i = 1; i < a.length; i++) a[i] = (a[i] ?? 0) + (a[i - 1] ?? 0)
}

interface Dag {
  readonly from: Int32Array
  readonly to: Int32Array
  /** Edges between two nodes, in input order; self loops are drawn on their own. */
  readonly es: ReadonlyArray<number>
  /** 1 where DFS found the edge closing a cycle: it is laid out reversed. */
  readonly rev: Uint8Array
}

/** Edge ends, and the edges that close a cycle, found by DFS in input order. */
const acyclic = (g: Layout.Graph, index: ReadonlyMap<string, number>): Dag => {
  const n = g.nodes.length
  const m = g.edges.length
  const es: Array<number> = []
  const from = new Int32Array(m).fill(-1)
  const to = new Int32Array(m).fill(-1)
  for (let k = 0; k < m; k++) {
    const e = g.edges[k]
    const a = e === undefined ? undefined : index.get(e.from)
    const b = e === undefined ? undefined : index.get(e.to)
    if (a === undefined || b === undefined) continue
    from[k] = a
    to[k] = b
    if (a !== b) es.push(k)
  }
  const outStart = new Int32Array(n + 1)
  for (let i = 0; i < es.length; i++) bump(outStart, (from[es[i] ?? 0] ?? 0) + 1)
  prefix(outStart)
  const outEdges = new Int32Array(es.length)
  const fill = outStart.slice(0, n)
  for (let i = 0; i < es.length; i++) {
    const k = es[i] ?? 0
    const a = from[k] ?? 0
    const at = fill[a] ?? 0
    outEdges[at] = k
    fill[a] = at + 1
  }
  const rev = new Uint8Array(m)
  const mark = new Uint8Array(n)
  const stack = new Int32Array(n)
  const cursor = new Int32Array(n)
  for (let root = 0; root < n; root++) {
    if (mark[root] !== 0) continue
    let sp = 0
    stack[sp++] = root
    mark[root] = 1
    cursor[root] = outStart[root] ?? 0
    while (sp > 0) {
      const v = stack[sp - 1] ?? 0
      const c = cursor[v] ?? 0
      if (c < (outStart[v + 1] ?? 0)) {
        cursor[v] = c + 1
        const k = outEdges[c] ?? 0
        const t = to[k] ?? 0
        if (mark[t] === 1) rev[k] = 1
        else if (mark[t] === 0) {
          mark[t] = 1
          cursor[t] = outStart[t] ?? 0
          stack[sp++] = t
        }
      } else {
        mark[v] = 2
        sp--
      }
    }
  }
  return { from, to, es, rev }
}

const source = (d: Dag, k: number): number => (d.rev[k] ? d.to[k] : d.from[k]) ?? 0
const target = (d: Dag, k: number): number => (d.rev[k] ? d.from[k] : d.to[k]) ?? 0

/**
 * The nodes' ids in an order along the flow: each after the nodes whose lines lead to it, a line that closes a cycle
 * turned as the ranks turn it, the graph's order among equals. An `Order` along the flow over them never fights a line.
 */
export const flowOrder = (g: Layout.Graph): Array<string> => {
  const dag = acyclic(g, indexOf(g))
  const n = g.nodes.length
  const into = new Int32Array(n)
  const next: Array<Array<number>> = Array.from({ length: n }, () => [])
  for (const k of dag.es) {
    next[source(dag, k)]?.push(target(dag, k))
    bump(into, target(dag, k))
  }
  const ready: Array<number> = []
  for (let v = 0; v < n; v++) if (into[v] === 0) ready.push(v)
  const order: Array<string> = []
  for (let v = ready.shift(); v !== undefined; v = ready.shift()) {
    order.push(g.nodes[v]?.id ?? "")
    for (const t of next[v] ?? []) {
      into[t] = (into[t] ?? 0) - 1
      if ((into[t] ?? 0) > 0) continue
      let i = ready.length
      while (i > 0 && (ready[i - 1] ?? 0) > t) i--
      ready.splice(i, 0, t)
    }
  }
  return order
}

/**
 * Ranks: the longest path over a Kahn order (`Order` along the flow adds precedence), then two rounds sliding each
 * node toward the side with more edges; `Rank` same and `Align` along the flow share a rank, `Rank` first and last
 * go to the ends. Normalised to start at 0.
 */
const ranks = (g: Layout.Graph, index: ReadonlyMap<string, number>, dag: Dag, unit: number, tb: boolean) => {
  const n = g.nodes.length
  const unmet: Array<Rule> = []
  // Extra precedence from Order rules along the flow, as pairs: before, after.
  const extra: Array<number> = []
  const same: Array<Targeted> = []
  for (const r of g.rules) {
    if (r._tag === "Order" && r.axis === "flow") {
      const t = members(r.targets, index)
      for (let i = 1; i < t.length; i++) extra.push(t[i - 1] ?? 0, t[i] ?? 0)
    }
    if ((r._tag === "Rank" && r.rank === "same") || (r._tag === "Align" && (r.axis === "y") === tb)) {
      same.push({ rule: r, t: members(r.targets, index) })
    }
  }
  // Successors and predecessors as CSR: each node's list in edge order, then the rules' precedence.
  const sStart = new Int32Array(n + 1)
  const pStart = new Int32Array(n + 1)
  for (let i = 0; i < dag.es.length; i++) {
    const k = dag.es[i] ?? 0
    bump(sStart, source(dag, k) + 1)
    bump(pStart, target(dag, k) + 1)
  }
  for (let i = 0; i + 1 < extra.length; i += 2) {
    bump(sStart, (extra[i] ?? 0) + 1)
    bump(pStart, (extra[i + 1] ?? 0) + 1)
  }
  prefix(sStart)
  prefix(pStart)
  const total = sStart[n] ?? 0
  const sTo = new Int32Array(total)
  const sLen = new Int32Array(total)
  const pTo = new Int32Array(total)
  const pLen = new Int32Array(total)
  const sf = sStart.slice(0, n)
  const pf = pStart.slice(0, n)
  const join = (a: number, b: number, l: number) => {
    const i = sf[a] ?? 0
    const j = pf[b] ?? 0
    sTo[i] = b
    sLen[i] = l
    pTo[j] = a
    pLen[j] = l
    sf[a] = i + 1
    pf[b] = j + 1
  }
  for (let i = 0; i < dag.es.length; i++) {
    const k = dag.es[i] ?? 0
    join(source(dag, k), target(dag, k), unit * Math.max(1, g.edges[k]?.minlen ?? 1))
  }
  for (let i = 0; i + 1 < extra.length; i += 2) join(extra[i] ?? 0, extra[i + 1] ?? 0, unit)
  const outs = (v: number) => (sStart[v + 1] ?? 0) - (sStart[v] ?? 0)
  const ins = (v: number) => (pStart[v + 1] ?? 0) - (pStart[v] ?? 0)
  const indeg = new Int32Array(n)
  const topo: Array<number> = []
  for (let v = 0; v < n; v++) {
    indeg[v] = ins(v)
    if (indeg[v] === 0) topo.push(v)
  }
  for (let i = 0; i < topo.length; i++) {
    const v = topo[i] ?? 0
    for (let j = sStart[v] ?? 0; j < (sStart[v + 1] ?? 0); j++) {
      const t = sTo[j] ?? 0
      indeg[t] = (indeg[t] ?? 0) - 1
      if (indeg[t] === 0) topo.push(t)
    }
  }
  // An Order rule made a cycle: its nodes come last.
  if (topo.length < n) { for (let v = 0; v < n; v++) if ((indeg[v] ?? 0) > 0) topo.push(v) }
  const rank = new Int32Array(n)
  const propagate = () => {
    for (let i = 0; i < topo.length; i++) {
      const v = topo[i] ?? 0
      for (let j = sStart[v] ?? 0; j < (sStart[v + 1] ?? 0); j++) {
        const t = sTo[j] ?? 0
        const want = (rank[v] ?? 0) + (sLen[j] ?? 0)
        if ((rank[t] ?? 0) < want) rank[t] = want
      }
    }
  }
  propagate()
  for (let round = 0; round < 2; round++) {
    for (let i = topo.length - 1; i >= 0; i--) {
      const v = topo[i] ?? 0
      if (outs(v) === 0 || ins(v) >= outs(v)) continue
      let hi = Infinity
      for (let j = sStart[v] ?? 0; j < (sStart[v + 1] ?? 0); j++) {
        hi = Math.min(hi, (rank[sTo[j] ?? 0] ?? 0) - (sLen[j] ?? 0))
      }
      if (hi > (rank[v] ?? 0)) rank[v] = hi
    }
    for (let i = 0; i < topo.length; i++) {
      const v = topo[i] ?? 0
      if (ins(v) === 0 || outs(v) >= ins(v)) continue
      let lo = -Infinity
      for (let j = pStart[v] ?? 0; j < (pStart[v + 1] ?? 0); j++) {
        lo = Math.max(lo, (rank[pTo[j] ?? 0] ?? 0) + (pLen[j] ?? 0))
      }
      if (lo < (rank[v] ?? 0)) rank[v] = lo
    }
  }
  for (const { t } of same) {
    if (t.length === 0) continue
    let r = -Infinity
    for (const v of t) r = Math.max(r, rank[v] ?? 0)
    for (const v of t) rank[v] = r
    propagate()
  }
  for (const r of g.rules) {
    if (r._tag !== "Rank" || r.rank === "same") continue
    for (const v of members(r.targets, index)) {
      if (r.rank === "first" ? ins(v) > 0 : outs(v) > 0) unmet.push(r)
      else rank[v] = r.rank === "first" ? -1e6 : 1e6
    }
  }
  let low = Infinity
  let high = -Infinity
  for (let v = 0; v < n; v++) {
    const r = rank[v] ?? 0
    if (r <= -1e6 || r >= 1e6) continue
    low = Math.min(low, r)
    high = Math.max(high, r)
  }
  if (low === Infinity) [low, high] = [0, 0]
  for (let v = 0; v < n; v++) {
    const r = rank[v] ?? 0
    rank[v] = r <= -1e6 ? 0 : r >= 1e6 ? high - low + unit : r - low
  }
  for (const { rule, t } of same) if (t.some((v) => rank[v] !== rank[t[0] ?? 0])) unmet.push(rule)
  return { rank, unmet }
}

/** Every edge as a chain of nodes one rank apart (dummies between), a label riding the middle one. */
const chains = (g: Layout.Graph, dag: Dag, rank: Int32Array, size: ReturnType<typeof sizes>, tb: boolean) => {
  const n = g.nodes.length
  const m = g.edges.length
  let N = n
  for (let i = 0; i < dag.es.length; i++) {
    const k = dag.es[i] ?? 0
    N += Math.max(0, (rank[target(dag, k)] ?? 0) - (rank[source(dag, k)] ?? 0) - 1)
  }
  const W = new Float64Array(N)
  const H = new Float64Array(N)
  for (let v = 0; v < n; v++) {
    W[v] = (tb ? size.w[v] : size.h[v]) ?? 0
    H[v] = (tb ? size.h[v] : size.w[v]) ?? 0
  }
  const R = new Int32Array(N)
  R.set(rank)
  const chainStart = new Int32Array(m + 1)
  const chain = new Int32Array(dag.es.length * 2 + (N - n))
  const labelAt = new Int32Array(m).fill(-1)
  let c = 0
  let d = n
  for (let k = 0; k < m; k++) {
    chainStart[k] = c
    if (dag.from[k] === -1 || dag.from[k] === dag.to[k]) continue
    const a = source(dag, k)
    const b = target(dag, k)
    const ra = rank[a] ?? 0
    const rb = rank[b] ?? 0
    chain[c++] = a
    const mid = ra + Math.max(1, Math.floor((rb - ra) / 2))
    const label = g.edges[k]?.label
    for (let r = ra + 1; r < rb; r++) {
      R[d] = r
      if (r === mid && label !== undefined && label.width > 0) {
        W[d] = tb ? label.width : label.height
        H[d] = tb ? label.height : label.width
        labelAt[k] = d
      }
      chain[c++] = d++
    }
    chain[c++] = b
  }
  chainStart[m] = c
  // Segments as CSR, both ways.
  const upStart = new Int32Array(N + 1)
  const downStart = new Int32Array(N + 1)
  for (let i = 0, k = 0; k < m; k++) {
    for (i = chainStart[k] ?? 0; i + 1 < (chainStart[k + 1] ?? 0); i++) {
      bump(downStart, (chain[i] ?? 0) + 1)
      bump(upStart, (chain[i + 1] ?? 0) + 1)
    }
  }
  prefix(upStart)
  prefix(downStart)
  const up = new Int32Array(upStart[N] ?? 0)
  const down = new Int32Array(downStart[N] ?? 0)
  const uf = upStart.slice(0, N)
  const df = downStart.slice(0, N)
  for (let k = 0; k < m; k++) {
    for (let i = chainStart[k] ?? 0; i + 1 < (chainStart[k + 1] ?? 0); i++) {
      const a = chain[i] ?? 0
      const b = chain[i + 1] ?? 0
      const p = df[a] ?? 0
      const q = uf[b] ?? 0
      down[p] = b
      up[q] = a
      df[a] = p + 1
      uf[b] = q + 1
    }
  }
  return { N, W, H, R, chainStart, chain, labelAt, upStart, up, downStart, down }
}

/** The first order: depth first from the nodes in rank, then input, order. */
const initialOrder = (n: number, c: ReturnType<typeof chains>): Array<Array<number>> => {
  const { N, R, downStart, down } = c
  let layerCount = 0
  for (let v = 0; v < N; v++) layerCount = Math.max(layerCount, (R[v] ?? 0) + 1)
  const layers: Array<Array<number>> = Array.from({ length: layerCount }, () => [])
  const seen = new Uint8Array(N)
  // Roots in rank, then input, order: a counting sort over ranks keeps input order within a rank.
  const rootStart = new Int32Array(layerCount + 1)
  for (let v = 0; v < n; v++) bump(rootStart, (R[v] ?? 0) + 1)
  prefix(rootStart)
  const roots = new Int32Array(n)
  for (let v = 0; v < n; v++) {
    const r = R[v] ?? 0
    roots[rootStart[r] ?? 0] = v
    rootStart[r] = (rootStart[r] ?? 0) + 1
  }
  const dfs: Array<number> = []
  for (let ri = 0; ri < n; ri++) {
    const root = roots[ri] ?? 0
    if (seen[root]) continue
    dfs.push(root)
    for (let v = dfs.pop(); v !== undefined; v = dfs.pop()) {
      if (seen[v]) continue
      seen[v] = 1
      layers[R[v] ?? 0]?.push(v)
      for (let i = (downStart[v + 1] ?? 0) - 1; i >= (downStart[v] ?? 0); i--) {
        const t = down[i] ?? 0
        if (!seen[t]) dfs.push(t)
      }
    }
  }
  for (let v = 0; v < N; v++) if (!seen[v]) layers[R[v] ?? 0]?.push(v)
  return layers
}

const setup = (g: Layout.Graph, s: Layout.Spacing): State => {
  const n = g.nodes.length
  const dir = g.direction
  const tb = dir === "TB" || dir === "BT"
  const index = indexOf(g)
  const dag = acyclic(g, index)
  const half = g.edges.some((e) => e.label !== undefined && e.label.width > 0)
  const { rank, unmet } = ranks(g, index, dag, half ? 2 : 1, tb)
  const c = chains(g, dag, rank, sizes(g, index), tb)
  const { N } = c
  const layers = initialOrder(n, c)
  const pos = new Int32Array(N)
  for (let l = 0; l < layers.length; l++) {
    const layer = layers[l] ?? []
    for (let i = 0; i < layer.length; i++) pos[layer[i] ?? 0] = i
  }
  // Pins, in internal units from the drawing's origin.
  const pinU = new Float64Array(N).fill(NaN)
  const pinV = new Float64Array(N).fill(NaN)
  for (const r of g.rules) {
    const v = r._tag === "Pin" ? index.get(r.part) : undefined
    if (r._tag !== "Pin" || v === undefined) continue
    const [across, alongFlow] = tb ? [r.x, r.y] : [r.y, r.x]
    if (across !== undefined) pinU[v] = across
    if (alongFlow !== undefined) pinV[v] = dir === "TB" || dir === "LR" ? alongFlow : -alongFlow
  }
  const orderAcross = g.rules.flatMap((r) =>
    r._tag === "Order" && r.axis !== "flow" ? [{ rule: r, t: members(r.targets, index) }] : []
  )
  const prevU = new Float64Array(n).fill(NaN)
  let old = 0
  g.previous?.forEach((q, id) => {
    const v = index.get(id)
    if (v === undefined) return
    prevU[v] = tb ? q.x : q.y
    old++
  })
  let most = 1
  for (let v = 0; v < N; v++) most = Math.max(most, (c.downStart[v + 1] ?? 0) - (c.downStart[v] ?? 0))
  return {
    ...c,
    phase: 0,
    sweep: 0,
    bestCross: Infinity,
    stale: 0,
    pass: 0,
    g,
    s,
    dir,
    half,
    n,
    m: g.edges.length,
    rank: c.R,
    rev: dag.rev,
    layers,
    pos,
    best: layers.map((l) => [...l]),
    x: new Float64Array(N),
    y: new Float64Array(N),
    pinU,
    pinV,
    orderAcross,
    unmet,
    index,
    prevU,
    recall: old > 1,
    anchor: new Float64Array(N).fill(NaN),
    reordered: false,
    anchored: false,
    aligned: false,
    scratch: {
      bary: new Float64Array(N),
      want: new Float64Array(N),
      weight: new Float64Array(N),
      off: new Float64Array(N),
      bw: new Float64Array(N),
      bs: new Float64Array(N),
      bn: new Int32Array(N),
      tree: new Int32Array(N + 2),
      ends: new Int32Array(most)
    }
  }
}

/** Crossings between consecutive layers, by inversion counting on a Fenwick tree. */
const crossings = (st: State): number => {
  let total = 0
  const { tree, ends } = st.scratch
  const { downStart, down, pos } = st
  for (let l = 0; l + 1 < st.layers.length; l++) {
    const layer = st.layers[l] ?? []
    const size = st.layers[l + 1]?.length ?? 0
    if (size < 2) continue
    tree.fill(0, 0, size + 2)
    let seen = 0
    for (let j = 0; j < layer.length; j++) {
      const v = layer[j] ?? 0
      // The ends of v's segments, in order (insertion sort: degrees are small).
      let c = 0
      for (let i = downStart[v] ?? 0; i < (downStart[v + 1] ?? 0); i++) {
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
  }
  return total
}

/** `Order` across the flow: the rule's members in this layer take their slots in the rule's order. */
const enforceOrder = (st: State, layer: Array<number>) => {
  const r = st.rank[layer[0] ?? 0]
  for (const { t } of st.orderAcross) {
    const inLayer = t.filter((v) => st.rank[v] === r)
    if (inLayer.length < 2) continue
    const slots = inLayer.map((v) => layer.indexOf(v)).sort((a, b) => a - b)
    slots.forEach((slot, i) => (layer[slot] = inLayer[i] ?? 0))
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
      const v = layer[j] ?? 0
      let sum = 0
      const a = start[v] ?? 0
      const b = start[v + 1] ?? 0
      for (let i = a; i < b; i++) sum += pos[list[i] ?? 0] ?? 0
      bary[v] = b === a ? pos[v] ?? 0 : sum / (b - a)
      work += b - a + 1
    }
    // By barycentre, ties in the current order: the layer is in position order, and both sorts are stable.
    if (k <= SORT_INSERTION) {
      for (let i = 1; i < k; i++) {
        const v = layer[i] ?? 0
        const b = bary[v] ?? 0
        let j = i - 1
        for (; j >= 0 && (bary[layer[j] ?? 0] ?? 0) > b; j--) layer[j + 1] = layer[j] ?? 0
        layer[j + 1] = v
      }
    } else layer.sort((a, b) => (bary[a] ?? 0) - (bary[b] ?? 0))
    if (st.orderAcross.length > 0) enforceOrder(st, layer)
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

/** The least distance between two neighbours' centres: half of each, and a gap (smaller between dummies). */
const gap = (st: State, a: number, b: number): number => {
  const da = a >= st.n || (st.W[a] === 0 && st.H[a] === 0)
  const db = b >= st.n || (st.W[b] === 0 && st.H[b] === 0)
  const g = da && db ? st.s.edge : da || db ? (st.s.edge + st.s.node) / 2 : st.s.node
  return ((st.W[a] ?? 0) + (st.W[b] ?? 0)) / 2 + g
}

/** Weighted isotonic regression with separations: positions in a layer as close to `want` as order allows. */
const place = (st: State, layer: ReadonlyArray<number>, want: Float64Array, weight: Float64Array) => {
  const k = layer.length
  const { off, bw, bs, bn } = st.scratch
  if (k > 0) off[0] = 0
  for (let i = 1; i < k; i++) off[i] = (off[i - 1] ?? 0) + gap(st, layer[i - 1] ?? 0, layer[i] ?? 0)
  let top = 0
  for (let i = 0; i < k; i++) {
    const v = layer[i] ?? 0
    const wv = weight[v] ?? 0
    bw[top] = wv
    bs[top] = wv * ((want[v] ?? 0) - (off[i] ?? 0))
    bn[top] = 1
    top++
    while (top > 1 && (bs[top - 1] ?? 0) / (bw[top - 1] ?? 1) < (bs[top - 2] ?? 0) / (bw[top - 2] ?? 1)) {
      bw[top - 2] = (bw[top - 2] ?? 0) + (bw[top - 1] ?? 0)
      bs[top - 2] = (bs[top - 2] ?? 0) + (bs[top - 1] ?? 0)
      bn[top - 2] = (bn[top - 2] ?? 0) + (bn[top - 1] ?? 0)
      top--
    }
  }
  for (let b = 0, i = 0; b < top; b++) {
    const mean = (bs[b] ?? 0) / (bw[b] ?? 1)
    for (let j = 0; j < (bn[b] ?? 0); j++, i++) st.x[layer[i] ?? 0] = mean + (off[i] ?? 0)
  }
}

/** Pull from neighbours: 8 between dummies, 2 between a dummy and a node, 1 between nodes. */
const pull = (n: number, v: number, o: number): number => (v >= n && o >= n ? 8 : v >= n || o >= n ? 2 : 1)

/** One positioning pass over every layer, pulling each node toward its neighbours (mode 0 up, 1 down, 2 both). */
const position = (st: State, mode: number): number => {
  const { want, weight } = st.scratch
  const { n, x, upStart, up, downStart, down, pinU } = st
  const L = st.layers.length
  let work = 0
  for (let step = 0; step < L; step++) {
    const layer = st.layers[mode === 1 ? L - 1 - step : step] ?? []
    for (let j = 0; j < layer.length; j++) {
      const v = layer[j] ?? 0
      let sum = 0
      let wsum = 0
      if (mode !== 1) {
        for (let i = upStart[v] ?? 0; i < (upStart[v + 1] ?? 0); i++) {
          const o = up[i] ?? 0
          const w = pull(n, v, o)
          sum += w * (x[o] ?? 0)
          wsum += w
        }
      }
      if (mode !== 0) {
        for (let i = downStart[v] ?? 0; i < (downStart[v + 1] ?? 0); i++) {
          const o = down[i] ?? 0
          const w = pull(n, v, o)
          sum += w * (x[o] ?? 0)
          wsum += w
        }
      }
      work += wsum + 1
      const near = st.anchor[v] ?? NaN
      if (!Number.isNaN(near)) [sum, wsum] = [sum + NEAR * near, wsum + NEAR]
      const pin = pinU[v] ?? NaN
      want[v] = !Number.isNaN(pin) ? pin : wsum === 0 ? x[v] ?? 0 : sum / wsum
      weight[v] = !Number.isNaN(pin) ? 1e9 : wsum === 0 ? 0.01 : wsum
    }
    place(st, layer, want, weight)
  }
  return work
}

/** Whether each layer holds the nodes of the last scene in that scene's order across the flow. */
const kept = (st: State): boolean =>
  st.layers.every((layer) => {
    let at = -Infinity
    for (const v of layer) {
      const q = v < st.n ? st.prevU[v] ?? NaN : NaN
      if (q < at) return false
      if (!Number.isNaN(q)) at = q
    }
    return true
  })

/**
 * The last scene's order, for the sweeps to start from and keep unless one crosses less: each node at its old place,
 * a new node at the mean of its neighbours' (twice, so a new node beside a new node finds one), a dummy between its
 * line's ends by rank, and one with nothing to go by just after the node before it in the fresh order.
 */
const restart = (st: State): void => {
  const { n, chainStart: cs, chain, rank } = st
  const c = new Float64Array(st.N).fill(NaN)
  c.set(st.prevU)
  const known = (v: number) => !Number.isNaN(c[v] ?? NaN)
  for (let round = 0; round < 2; round++) {
    const [sum, count] = [new Float64Array(n), new Int32Array(n)]
    for (let k = 0; k < st.m; k++) {
      const [s, e] = [cs[k] ?? 0, (cs[k + 1] ?? 0) - 1]
      const [a, b] = [chain[s] ?? 0, chain[e] ?? 0]
      if (e <= s) continue
      if (known(b)) sum[a] = (sum[a] ?? 0) + (c[b] ?? 0)
      if (known(a)) sum[b] = (sum[b] ?? 0) + (c[a] ?? 0)
      if (known(b)) bump(count, a)
      if (known(a)) bump(count, b)
    }
    for (let v = 0; v < n; v++) {
      if (Number.isNaN(st.prevU[v] ?? NaN) && (count[v] ?? 0) > 0) c[v] = (sum[v] ?? 0) / (count[v] ?? 1)
    }
  }
  for (let k = 0; k < st.m; k++) {
    const [s, e] = [cs[k] ?? 0, (cs[k + 1] ?? 0) - 1]
    const [a, b] = [chain[s] ?? 0, chain[e] ?? 0]
    const [ca = NaN, cb = NaN, ra = 0, rb = 1] = [c[a], c[b], rank[a], rank[b]]
    for (let i = s + 1; i < e; i++) {
      const d = chain[i] ?? 0
      c[d] = !known(a) ? cb : !known(b) ? ca : ca + ((cb - ca) * ((rank[d] ?? 0) - ra)) / (rb - ra)
    }
  }
  for (const layer of st.layers) {
    let at = -Infinity
    for (const v of layer) {
      if (known(v)) at = c[v] ?? at
      else c[v] = at
    }
    // Stable: ties keep the fresh order (two with nothing to go by subtract to NaN, a tie too).
    layer.sort((a, b) => (c[a] ?? 0) - (c[b] ?? 0) || 0)
    if (st.orderAcross.length > 0) enforceOrder(st, layer)
    for (let i = 0; i < layer.length; i++) st.pos[layer[i] ?? 0] = i
  }
  st.best = st.layers.map((l) => [...l])
  st.bestCross = crossings(st)
  st.sweep = 0
  st.stale = 0
  st.reordered = true
}

/** Each layer from zero in its order at the least gaps, where the passes start. */
const pack = (st: State): void => {
  for (const layer of st.layers) {
    let at = 0
    for (let i = 0; i < layer.length; i++) {
      const v = layer[i] ?? 0
      st.pos[v] = i
      if (i > 0) at += gap(st, layer[i - 1] ?? 0, v)
      st.x[v] = at
    }
  }
}

/**
 * Whether the positions, aligns met, hold the last scene's nodes where they were up to a shift (a drawing given its
 * own last scene). If not, the aligns are taken back and each such node is pulled toward its old place, shifted by
 * the mean of the free ones (a pin holds its own frame), so only the shape counts, not where the last frame began.
 */
const still = (st: State): boolean => {
  const [pins, unmet] = [st.pinU.slice(), st.unmet.length]
  alignAcross(st)
  let lo = Infinity
  let hi = -Infinity
  let sum = 0
  let count = 0
  for (let v = 0; v < st.n; v++) {
    const d = (st.x[v] ?? 0) - (st.prevU[v] ?? NaN)
    if (Number.isNaN(d)) continue
    lo = Math.min(lo, d)
    hi = Math.max(hi, d)
    if (!Number.isNaN(pins[v] ?? NaN)) continue
    sum += d
    count++
  }
  st.aligned = hi - lo <= 1e-6
  if (st.aligned) return true
  st.pinU.set(pins)
  st.unmet.length = unmet
  for (let v = 0; v < st.n; v++) st.anchor[v] = (st.prevU[v] ?? NaN) + sum / count
  return false
}

const advance = (st: State): { readonly units: number; readonly done?: Layout.Placed | undefined } => {
  if (st.phase === 0) {
    // Ordering: up to 12 sweeps, stopping after 4 without improvement or at no crossings.
    const units = sweep(st, st.sweep % 2 === 0)
    st.sweep++
    if (st.sweep >= 12 || st.stale >= 4 || st.bestCross === 0) {
      st.layers = st.best
      if (st.recall && !st.reordered && !kept(st)) restart(st)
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
    if (st.recall && !st.anchored && !still(st)) {
      st.anchored = true
      st.pass = 0
    } else st.phase = 2
    return { units: units + (st.recall ? st.N : 0) }
  }
  return { units: st.N + st.m, done: finish(st) }
}

/**
 * `Align` across the flow: the targets share their start, centre or end, re-placed within their layers. Two rules
 * owning one part's place across (a pin, an align) are met together where they agree, the align taking the line of
 * the latest rule that holds a member; where they cannot, the later wins and the earlier is unmet.
 */
const alignAcross = (st: State): void => {
  const { x, W, pinU } = st
  const tb = st.dir === "TB" || st.dir === "BT"
  // The rule that owns each node's place across the flow: its pin's, then each align's as it is applied.
  const owner = new Int32Array(st.N).fill(-1)
  st.g.rules.forEach((r, i) => {
    const v = r._tag === "Pin" ? st.index.get(r.part) : undefined
    if (v !== undefined && !Number.isNaN(pinU[v] ?? NaN)) owner[v] = i
  })
  const aligns = st.g.rules.flatMap((r, i) =>
    r._tag === "Align" && (r.axis === "x") === tb ? [{ r, i, t: members(r.targets, st.index) }] : []
  )
  for (const { r, i, t } of aligns) {
    if (t.length < 2) continue
    const at = r.at ?? "center"
    const half = (v: number) => (at === "start" ? -(W[v] ?? 0) / 2 : at === "end" ? (W[v] ?? 0) / 2 : 0)
    let held = -1
    for (const v of t) if ((owner[v] ?? -1) > (held < 0 ? -1 : owner[held] ?? -1)) held = v
    let shared = at === "start" ? Infinity : at === "end" ? -Infinity : 0
    for (const v of t) {
      const xv = x[v] ?? 0
      const wv = W[v] ?? 0
      shared = at === "start"
        ? Math.min(shared, xv - wv / 2)
        : at === "end"
        ? Math.max(shared, xv + wv / 2)
        : shared + xv
    }
    if (at === "center") shared /= t.length
    if (held >= 0) shared = (pinU[held] ?? 0) + half(held)
    for (const v of t) {
      // A later rule keeps its member where it put it.
      if ((owner[v] ?? -1) > i) continue
      pinU[v] = shared - half(v)
      owner[v] = i
    }
    for (const layer of st.layers) {
      if (!layer.some((v) => t.includes(v))) continue
      const want = new Float64Array(st.N)
      const weight = new Float64Array(st.N)
      for (const v of layer) {
        const p = pinU[v] ?? NaN
        want[v] = Number.isNaN(p) ? x[v] ?? 0 : p
        weight[v] = Number.isNaN(p) ? 1 : 1e9
      }
      place(st, layer, want, weight)
    }
  }
  // Each rule against where its parts ended, so one a later rule moved is unmet: an align's members on one line, a
  // pin's part at its own place.
  for (const { r, t } of aligns) {
    const at = r.at ?? "center"
    const line = (v: number) => (x[v] ?? 0) + (at === "start" ? -1 : at === "end" ? 1 : 0) * (W[v] ?? 0) / 2
    if (t.length > 1 && t.some((v) => Math.abs(line(v) - line(t[0] ?? 0)) > 0.5)) st.unmet.push(r)
  }
  for (const r of st.g.rules) {
    const v = r._tag === "Pin" ? st.index.get(r.part) : undefined
    const p = r._tag !== "Pin" ? undefined : tb ? r.x : r.y
    if (v !== undefined && p !== undefined && Math.abs((x[v] ?? 0) - p) > 0.5) st.unmet.push(r)
  }
  for (const { rule, t } of st.orderAcross) {
    for (let i = 1; i < t.length; i++) {
      if ((x[t[i] ?? 0] ?? 0) > (x[t[i - 1] ?? 0] ?? 0)) continue
      st.unmet.push(rule)
      break
    }
  }
}

/** Positions along the flow, layer by layer: a pinned node where it is pinned when the layer before allows. */
const along = (st: State) => {
  const { N, W, H, x, y, pinV } = st
  let left = Infinity
  for (let v = 0; v < N; v++) left = Math.min(left, (x[v] ?? 0) - (W[v] ?? 0) / 2)
  // Left edge at zero, unless a pin fixed the frame.
  let pinned = false
  for (let v = 0; v < N && !pinned; v++) pinned = !Number.isNaN(st.pinU[v] ?? NaN)
  if (!pinned && left !== Infinity) {
    for (let v = 0; v < N; v++) x[v] = (x[v] ?? 0) - left
  }
  const rankGap = st.half ? st.s.rank / 2 : st.s.rank
  // Each layer's height: a line through a layer runs straight across its band, so it never cuts a box's corner.
  const layerH = new Float64Array(st.layers.length)
  let top = 0
  let first = true
  for (let l = 0; l < st.layers.length; l++) {
    const layer = st.layers[l] ?? []
    let h = 0
    for (let i = 0; i < layer.length; i++) h = Math.max(h, H[layer[i] ?? 0] ?? 0)
    layerH[l] = h
    // The first layer may sit above the origin: pins place centres from it, and nothing comes before.
    if (first && layer.length > 0) {
      for (let i = 0; i < layer.length; i++) {
        const v = layer[i] ?? 0
        if (!Number.isNaN(pinV[v] ?? NaN)) top = Math.min(top, (pinV[v] ?? 0) - (H[v] ?? 0) / 2)
      }
      first = false
    }
    let bottom = top + h
    for (let i = 0; i < layer.length; i++) {
      const v = layer[i] ?? 0
      const p = pinV[v] ?? NaN
      const hv = H[v] ?? 0
      if (!Number.isNaN(p) && p - hv / 2 >= top - 0.5) {
        y[v] = p
        bottom = Math.max(bottom, p + hv / 2)
        continue
      }
      const pin = Number.isNaN(p) ? undefined : st.g.rules.find((r) => r._tag === "Pin" && r.part === st.g.nodes[v]?.id)
      if (pin !== undefined) st.unmet.push(pin)
      y[v] = top + h / 2
    }
    top = bottom + (layer.length > 0 ? rankGap : 0)
  }
  let right = 0
  let low = 0
  for (let v = 0; v < N; v++) {
    right = Math.max(right, (x[v] ?? 0) + (W[v] ?? 0) / 2)
    low = Math.max(low, (y[v] ?? 0) + (H[v] ?? 0) / 2)
  }
  const tb = st.dir === "TB" || st.dir === "BT"
  return { layerH, width: tb ? right : low, height: tb ? low : right }
}

/**
 * Ports: each edge end's side (flow-relative or fixed) and its order among the ends on that side, spread along
 * the side. `portAt` holds per edge the start's x, y and the finish's x, y (internal units); `endSide` each end's
 * side as an index into SIDES (the start at k * 2, the finish at k * 2 + 1).
 */
const ports = (st: State) => {
  const { g, x, y, W, H, m } = st
  const sides = new Map<string, Side>()
  const orders = new Map<string, number>()
  for (const r of g.rules) {
    if (r._tag !== "Port") continue
    const side = FLOW[r.side] ?? FIXED[st.dir][r.side] ?? "v+"
    for (const id of targetIds(r.lines)) {
      for (const end of r.end === "both" ? ["from", "to"] : [r.end]) {
        sides.set(`${id}\u0000${end}`, side)
        if (r.order !== undefined) orders.set(`${id}\u0000${end}`, r.order)
      }
    }
  }
  // Each end's node side (node * 4 + side), the coordinate it looks toward, and its asked order.
  const endSide = new Uint8Array(m * 2)
  const key = new Int32Array(m * 2).fill(-1)
  const toward = new Float64Array(m * 2)
  const order = new Float64Array(m * 2).fill(Infinity)
  const add = (e: number, node: number, side: number, other: number) => {
    endSide[e] = side
    key[e] = node * 4 + side
    toward[e] = side >= 2 ? x[other] ?? 0 : y[other] ?? 0
  }
  for (let k = 0; k < m; k++) {
    const a = st.chainStart[k] ?? 0
    const b = st.chainStart[k + 1] ?? 0
    if (b - a < 2) continue
    let s0 = 3
    let s1 = 2
    if (sides.size > 0 || orders.size > 0) {
      const id = g.edges[k]?.id ?? ""
      const first = st.rev[k] ? "to" : "from"
      const last = st.rev[k] ? "from" : "to"
      s0 = SIDES.indexOf(sides.get(`${id}\u0000${first}`) ?? "v+")
      s1 = SIDES.indexOf(sides.get(`${id}\u0000${last}`) ?? "v-")
      order[k * 2] = orders.get(`${id}\u0000${first}`) ?? Infinity
      order[k * 2 + 1] = orders.get(`${id}\u0000${last}`) ?? Infinity
    }
    add(k * 2, st.chain[a] ?? 0, s0, st.chain[a + 1] ?? 0)
    add(k * 2 + 1, st.chain[b - 1] ?? 0, s1, st.chain[b - 2] ?? 0)
  }
  // The ends on each node side, grouped by counting sort, then ordered: asked order, then where they look.
  const keys = st.N * 4
  const start = new Int32Array(keys + 1)
  for (let e = 0; e < m * 2; e++) if ((key[e] ?? -1) >= 0) bump(start, (key[e] ?? 0) + 1)
  prefix(start)
  const fill = start.slice(0, keys)
  const ends = new Int32Array(start[keys] ?? 0)
  for (let e = 0; e < m * 2; e++) {
    const kk = key[e] ?? -1
    if (kk < 0) continue
    const at = fill[kk] ?? 0
    ends[at] = e
    fill[kk] = at + 1
  }
  const before = (p: number, q: number) =>
    (order[p] ?? 0) < (order[q] ?? 0) || ((order[p] ?? 0) === (order[q] ?? 0) && (toward[p] ?? 0) < (toward[q] ?? 0))
  const portAt = new Float64Array(m * 4).fill(NaN)
  for (let kk = 0; kk < keys; kk++) {
    const lo = start[kk] ?? 0
    const count = (start[kk + 1] ?? 0) - lo
    if (count === 0) continue
    for (let i = lo + 1; i < lo + count; i++) {
      const e = ends[i] ?? 0
      let j = i - 1
      for (; j >= lo && before(e, ends[j] ?? 0); j--) ends[j + 1] = ends[j] ?? 0
      ends[j + 1] = e
    }
    const v = Math.floor(kk / 4)
    const side = SIDES[kk % 4] ?? "v+"
    const xv = x[v] ?? 0
    const yv = y[v] ?? 0
    const wv = W[v] ?? 0
    const hv = H[v] ?? 0
    const span = side === "v-" || side === "v+" ? wv : hv
    for (let i = 0; i < count; i++) {
      const e = ends[lo + i] ?? 0
      const t = count === 1 ? 0 : (i / (count - 1) - 0.5) * Math.min(span * 0.6, (count - 1) * 16)
      portAt[e * 2] = side === "u-" ? xv - wv / 2 : side === "u+" ? xv + wv / 2 : xv + t
      portAt[e * 2 + 1] = side === "v+" ? yv + hv / 2 : side === "v-" ? yv - hv / 2 : yv + t
    }
  }
  return { portAt, endSide }
}

const nx = (side: Side): number => (side === "u-" ? -1 : side === "u+" ? 1 : 0)
const ny = (side: Side): number => (side === "v+" ? 1 : side === "v-" ? -1 : 0)

/** Internal (u across, v along) to drawing coordinates, for the direction, written at `at`. */
const put = (st: State, size: readonly [number, number], out: Float64Array, at: number, u: number, v: number) => {
  const tb = st.dir === "TB" || st.dir === "BT"
  out[at] = tb ? u : st.dir === "LR" ? v : size[0] - v
  out[at + 1] = !tb ? u : st.dir === "TB" ? v : size[1] - v
  return at + 2
}

/** One edge's route: from the start port through each dummy to the finish port, one cubic per segment. */
const routeOf = (
  st: State,
  k: number,
  layerH: Float64Array,
  p: ReturnType<typeof ports>,
  size: readonly [number, number]
): Float64Array => {
  const { x, y } = st
  const a = st.chainStart[k] ?? 0
  const count = (st.chainStart[k + 1] ?? 0) - a
  // Three points a segment, three more down each band a dummy's layer has.
  let length = 2 + 6 * (count - 1)
  for (let i = 1; i < count - 1; i++) if ((layerH[st.rank[st.chain[a + i] ?? 0] ?? 0] ?? 0) > 0) length += 6
  const r = new Float64Array(length)
  const s0 = SIDES[p.endSide[k * 2] ?? 3] ?? "v+"
  const s1 = SIDES[p.endSide[k * 2 + 1] ?? 2] ?? "v-"
  let ux = p.portAt[k * 4] ?? 0
  let uy = p.portAt[k * 4 + 1] ?? 0
  let t0x = nx(s0)
  let t0y = ny(s0)
  let at = put(st, size, r, 0, ux, uy)
  for (let i = 1; i < count; i++) {
    const c = st.chain[a + i] ?? 0
    const inner = i < count - 1
    const band = inner ? (layerH[st.rank[c] ?? 0] ?? 0) / 2 : 0
    const vx = inner ? x[c] ?? 0 : p.portAt[k * 4 + 2] ?? 0
    const vy = inner ? (y[c] ?? 0) - band : p.portAt[k * 4 + 3] ?? 0
    const t1x = inner ? 0 : -nx(s1)
    const t1y = inner ? 1 : -ny(s1)
    const reach = Math.max(12, Math.abs(t0y !== 0 ? vy - uy : vx - ux) / 2)
    const reach1 = Math.max(12, Math.abs(t1y !== 0 ? vy - uy : vx - ux) / 2)
    at = put(st, size, r, at, ux + t0x * reach, uy + t0y * reach)
    at = put(st, size, r, at, vx - t1x * reach1, vy - t1y * reach1)
    at = put(st, size, r, at, vx, vy)
    ux = vx
    uy = vy
    t0x = t1x
    t0y = t1y
    if (band > 0) {
      // Straight down the layer's band to its far edge.
      at = put(st, size, r, at, vx, vy + (2 * band) / 3)
      at = put(st, size, r, at, vx, vy + (4 * band) / 3)
      at = put(st, size, r, at, vx, vy + 2 * band)
      uy = vy + 2 * band
    }
  }
  if (st.rev[k]) {
    for (let i = 0, j = length - 2; i < j; i += 2, j -= 2) {
      const px = r[i] ?? 0
      const py = r[i + 1] ?? 0
      r[i] = r[j] ?? 0
      r[i + 1] = r[j + 1] ?? 0
      r[j] = px
      r[j + 1] = py
    }
  }
  return r
}

/** Checks, positions along the flow, ports, routes and labels, and the turn for the direction. */
const finish = (st: State): Layout.Placed => {
  const { n, x, y } = st
  if (!st.aligned) alignAcross(st)
  const { layerH, width, height } = along(st)
  const size = [width, height] as const
  const p = ports(st)
  const routes: Array<Float64Array> = new Array(st.m)
  const labels = new Float64Array(st.m * 2).fill(NaN)
  for (let k = 0; k < st.m; k++) {
    const count = (st.chainStart[k + 1] ?? 0) - (st.chainStart[k] ?? 0)
    routes[k] = count < 2 ? selfLoop(st, k, size) : routeOf(st, k, layerH, p, size)
    const d = st.labelAt[k] ?? -1
    if (d >= 0) put(st, size, labels, k * 2, x[d] ?? 0, y[d] ?? 0)
  }
  const turned = new Float64Array(n * 2)
  const px = new Float64Array(n)
  const py = new Float64Array(n)
  for (let v = 0; v < n; v++) {
    put(st, size, turned, v * 2, x[v] ?? 0, y[v] ?? 0)
    px[v] = turned[v * 2] ?? 0
    py[v] = turned[v * 2 + 1] ?? 0
  }
  const unmet = st.unmet.length === 0 ? st.unmet : [...new Set(st.unmet)]
  return { width, height, x: px, y: py, routes, groups: NONE, unmet, labels }
}

/** A loop on the node's far side across the flow. */
const selfLoop = (st: State, k: number, size: readonly [number, number]): Float64Array => {
  const e = st.g.edges[k]
  const v = e === undefined || e.from !== e.to ? undefined : st.index.get(e.from)
  if (v === undefined) return NONE
  const cx = st.x[v] ?? 0
  const cy = st.y[v] ?? 0
  const w = st.W[v] ?? 0
  const h = st.H[v] ?? 0
  const r = Math.max(14, h / 2)
  const out = new Float64Array(8)
  put(st, size, out, 0, cx + w / 2, cy - h / 4)
  put(st, size, out, 2, cx + w / 2 + r, cy - h / 4 - r / 2)
  put(st, size, out, 4, cx + w / 2 + r, cy + h / 4 + r / 2)
  put(st, size, out, 6, cx + w / 2, cy + h / 4)
  return out
}

const makeRun = (graph: Layout.Graph, spacing: Layout.Spacing): Run.Run<Layout.Placed> => {
  let st: State | undefined
  let out: Layout.Placed | undefined
  let units = 0
  return {
    get units() {
      return units
    },
    step(budget) {
      if (out !== undefined) return out
      if (st === undefined) {
        st = setup(graph, spacing)
        const cost = graph.nodes.length + graph.edges.length + st.N
        units += cost
        budget -= cost
        if (st.n === 0) {
          const routes = graph.edges.map(() => NONE)
          return (out = { width: 0, height: 0, x: NONE, y: NONE, routes, groups: NONE, unmet: [], labels: NONE })
        }
      }
      while (budget > 0) {
        const r = advance(st)
        units += r.units
        budget -= r.units
        if (r.done !== undefined) return (out = r.done)
      }
      return undefined
    }
  }
}

/**
 * The least width a placement of a flat graph with no rules spans, from its ranks alone. Left to right, each rank as
 * wide as its widest node, a gap between ranks (half a rank's when lines carry labels, which ride half ranks); top to
 * bottom, its widest rank, the rank's nodes side by side, a node gap apart (a line's where a part has no size, as
 * `gap` keeps them).
 */
export const leastExtent = (g: Layout.Graph, s: Layout.Spacing): number => {
  const tb = g.direction === "TB" || g.direction === "BT"
  const [index, half] = [indexOf(g), g.edges.some((e) => (e.label?.width ?? 0) > 0)]
  const { rank } = ranks(g, index, acyclic(g, index), half ? 2 : 1, tb)
  const zero = g.nodes.some((n) => n.width === 0 && n.height === 0)
  const gap = !tb ? (half ? s.rank / 2 : s.rank) : zero ? Math.min(s.node, s.edge) : s.node
  const by = new Map<number, number>()
  g.nodes.forEach((n, v) => {
    const at = by.get(rank[v] ?? 0)
    by.set(rank[v] ?? 0, tb ? (at ?? -gap) + n.width + gap : Math.max(at ?? 0, n.width))
  })
  let [sum, most] = [-gap, 0]
  for (const w of by.values()) [sum, most] = [sum + w + gap, Math.max(most, w)]
  return tb ? most : Math.max(0, sum)
}

/** The flat layered engine; `Layout.layered` is this one run through the composer. */
export const layered: Layout.Engine = {
  name: "layered",
  honors: ["Pin", "Order", "Rank", "Align", "Port", "Group", "Size", "Nudge"],
  run: makeRun
}
