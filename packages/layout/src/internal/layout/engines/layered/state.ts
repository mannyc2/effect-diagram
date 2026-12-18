/**
 * The state a layered run starts from and works in: ranks and chains, a first order (depth first from the nodes in
 * rank, each rank in the rules' orders across), the rules' pins and orders across, the last scene's positions to keep
 * to, scratch arrays, and the sink the run says its rounds to (`RunOptions.sink`, read where it starts).
 */
import * as Observe from "@effect-diagram/doc/Observe"
import * as Array from "effect/Array"
import * as G from "../../graphOps.ts"
import type * as Layout from "../../layoutTypes.ts"
import * as P from "../../place.ts"
import { chains, ranks, type Targeted } from "./rank.ts"

const { v } = P
/** An entry of an index array, 0 past its end. */
export const vi = (a: Int32Array, i: number): number => a[i] ?? 0
/** An entry of a coordinate array, 0 past its end. */
export const vf = (a: Float64Array, i: number): number => a[i] ?? 0

/** The engine's name in what it says of its rounds (`EngineRound.engine`). */
export const ENGINE = "layout/layered"

/** How far a node moves, in px, before a positioning pass counts it as moved: the composer's tolerance. */
const MOVED = 0.5

/**
 * How the first `n` nodes moved from `seen` to `now`: in all (the sum of each one's distance), and how many moved
 * past `least`.
 */
export const movedSince = (
  seen: Float64Array,
  now: ArrayLike<number>,
  n: number,
  least = MOVED
): { readonly total: number; readonly moved: number } => {
  let total = 0
  let moved = 0
  for (let u = 0; u < n; u++) {
    const d = Math.abs(v(now, u) - v(seen, u))
    total += d
    if (d > least) moved++
  }
  return { total, moved }
}

/** The first order: depth first from the nodes in rank, then input, order. */
const initialOrder = (n: number, c: ReturnType<typeof chains>): Array<Array<number>> => {
  const { down, downStart, N, rank } = c
  let layerCount = 0
  for (let u = 0; u < N; u++) layerCount = Math.max(layerCount, v(rank, u) + 1)
  const layers = P.lists<number>(layerCount)
  const seen = new Uint8Array(N)
  const { to: roots } = G.csr(layerCount, rank, undefined, n)
  const dfs = Array.empty<number>()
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

/**
 * Drawn from a last scene, a node new to it with no line and no pin goes last in its rank, after the nodes it had: a
 * part added alone takes the free end of its rank, not the place of the ones the reader knows.
 */
const newLast = (
  layers: Array<Array<number>>,
  c: ReturnType<typeof chains>,
  prevU: Float64Array,
  pinU: Float64Array
) => {
  const { downStart, upStart } = c
  const alone = (u: number) =>
    u < prevU.length && globalThis.Number.isNaN(v(prevU, u)) && globalThis.Number.isNaN(v(pinU, u)) &&
    v(downStart, u + 1) === v(downStart, u) && v(upStart, u + 1) === v(upStart, u)
  for (let l = 0; l < layers.length; l++) {
    const layer = layers[l] ?? []
    const added = Array.filter(layer, alone)
    if (added.length > 0) layers[l] = [...Array.filter(layer, (u) => !alone(u)), ...added]
  }
}

const rulesAndRecall = (g: Layout.Graph, index: ReadonlyMap<string, number>, N: number, tb: boolean, sign: 1 | -1) => {
  const pinU = new Float64Array(N).fill(NaN)
  const pinV = new Float64Array(N).fill(NaN)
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
    if (u !== undefined) {
      prevU[u] = tb ? q.x : q.y
      old = old + 1
    }
  })
  return { pinU, pinV, orderAcross, prevU, recall: old > 1 ? 1 : 0 }
}

export const setup = (g: Layout.Graph, s: Layout.Spacing, sink?: Observe.Sink) => {
  const n = g.nodes.length
  const dir = g.direction
  const { sign, tb } = P.dirTransform(dir)
  const index = P.indexOf(g)
  const dag = G.acyclic(n, g.edges, index)
  const half = Array.some(g.edges, (e) => (e.label?.width ?? 0) > 0)
  const { rank, unmet } = ranks(g, index, dag, half ? 2 : 1, tb)
  const c = chains(g, dag, rank, P.sizes(g, index), tb)
  const { N } = c
  const layers = initialOrder(n, c)
  // The rules' orders across from the start: a downward sweep never re-sorts the first rank, and a chart of one rank
  // has no sweep, so its first order is the one drawn.
  const rules = rulesAndRecall(g, index, N, tb, sign)
  if (rules.recall > 0) newLast(layers, c, rules.prevU, rules.pinU)
  for (const layer of layers) for (const { t } of rules.orderAcross) P.reorder(layer, t)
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
    ...rules,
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
    best: Array.map(layers, (l) => [...l]),
    x: f64(),
    y: f64(),
    unmet,
    index,
    anchor: f64().fill(NaN),
    scratch,
    sink,
    /** Each node's place before a round, to measure the round by: made only when the sink takes `SOLVER`. */
    seen: sink !== undefined && (sink.mask & Observe.SOLVER) !== 0 ? f64() : undefined
  }
}
/** A layered run's state. */
export type State = ReturnType<typeof setup>
