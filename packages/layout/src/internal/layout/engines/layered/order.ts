/**
 * The layered engine's order within ranks: barycentre sweeps, down then up, each scored by its crossings (inversions
 * counted on a Fenwick tree), the best order kept; and a restart from the last scene's order when the best drops it.
 * Under a sink that takes `SOLVER`, each sweep says its crossings and the nodes it moved (`order`), and a restart the
 * crossings it starts from (`restart`).
 */
import * as Observe from "@effect-diagram/doc/Observe"
import * as Array from "effect/Array"
import * as P from "../../place.ts"
import { ENGINE, movedSince, type State } from "./state.ts"

const { v } = P
const SORT_INSERTION = 256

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

/** Each rank after the first in the sweep's direction sorted by its nodes' barycentres; the work it took. */
const barycentre = (st: State, downward: boolean): number => {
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
    for (const { t } of st.orderAcross) P.reorder(layer, t)
    for (let i = 0; i < k; i++) pos[layer[i] ?? 0] = i
  }
  return work
}

/**
 * One barycentre sweep, down or up, then crossings; the best order so far is kept. Said to a sink that takes
 * `SOLVER` as the `order` round: its crossings, and the nodes it moved within their ranks.
 */
export const sweep = (st: State, downward: boolean): number => {
  const { pos, seen, sink } = st
  if (seen !== undefined) seen.set(pos)
  const work = barycentre(st, downward)
  const cross = crossings(st)
  if (sink !== undefined && (sink.mask & Observe.SOLVER) !== 0 && seen !== undefined) {
    const { moved } = movedSince(seen, pos, st.n)
    sink.emit({ _tag: "EngineRound", engine: ENGINE, phase: "order", round: st.sweep, value: cross, moved })
  }
  if (cross < st.bestCross) {
    st.bestCross = cross
    // pattern-exception: PAT-04 — the best order copied through effect/Array.map made the layered engine a tenth slower (bench: layered loop, 200-node random graph, 1.93 ms against 1.78 ms native)
    // oxlint-disable-next-line effecttsgo/prefer-effect-array
    st.best = st.layers.map((l) => [...l])
    st.stale = 0
  } else st.stale++
  return work + st.N
}

/** Whether the order keeps the last scene's order across each rank. */
export const kept = (st: State): boolean =>
  Array.every(st.layers, (layer) => {
    let at = -Infinity
    for (const u of layer) {
      const q = u < st.n ? st.prevU[u] ?? NaN : NaN
      if (q < at) return false
      if (!Number.isNaN(q)) at = q
    }
    return true
  })

/** Restarts sweeps from the last scene's order, keeping a new one only with fewer crossings. */
export const restart = (st: State): void => {
  const { chain, chainStart: cs, n, rank } = st
  const m = st.g.edges.length
  const c = new Float64Array(st.N).fill(NaN)
  c.set(st.prevU)
  const pairs: Array<readonly [number, number]> = []
  for (let k = 0; k < m; k++) {
    const s = v(cs, k)
    const e = v(cs, k + 1) - 1
    if (e > s) pairs.push([v(chain, s), v(chain, e)])
  }
  P.recallAxes(n, pairs, (u) => !Number.isNaN(st.prevU[u] ?? NaN), [c])
  for (let k = 0; k < m; k++) {
    const s = v(cs, k)
    const e = v(cs, k + 1) - 1
    if (e <= s + 1) continue
    const a = v(chain, s)
    const b = v(chain, e)
    const ca = c[a] ?? NaN
    const cb = c[b] ?? NaN
    const ra = v(rank, a)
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
  st.best = Array.map(st.layers, (l) => [...l])
  st.bestCross = crossings(st)
  st.sweep = 0
  st.stale = 0
  st.recall = 2
  const { sink } = st
  if (sink !== undefined && (sink.mask & Observe.SOLVER) !== 0) {
    sink.emit({ _tag: "EngineRound", engine: ENGINE, phase: "restart", round: 0, value: st.bestCross })
  }
}
