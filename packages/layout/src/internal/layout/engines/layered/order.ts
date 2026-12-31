/**
 * The layered engine's order within ranks: barycentre sweeps, down then up, each scored by its crossings (inversions
 * counted on a Fenwick tree), the best order kept; and the last scene's order, to sweep from again when the best drops
 * it. Each sweep says its crossings and the nodes it moved (`order`), the end the order kept (`kept`), and a restart
 * the crossings it starts from (`restart`).
 */
import * as Array from "effect/Array"
import * as P from "../../place.ts"
import { arrange, type State } from "./state.ts"

const { v } = P

/** Crossings between each rank and the next, by inversion counting on a Fenwick tree. */
const crossings = ({ down: { start, to }, layers, pos, tree }: State): number => {
  let total = 0
  for (let l = 0; l + 1 < layers.length; l++) {
    const size = layers[l + 1]?.length ?? 0
    if (size < 2) continue
    tree.fill(0, 0, size + 1)
    let seen = 0
    for (const u of layers[l] ?? []) {
      const lo = start[u] ?? 0
      const hi = start[u + 1] ?? 0
      for (let i = lo; i < hi; i++) {
        total += seen
        for (let at = (pos[to[i] ?? 0] ?? 0) + 1; at > 0; at -= at & -at) total -= tree[at] ?? 0
      }
      for (let i = lo; i < hi; i++) {
        for (let at = (pos[to[i] ?? 0] ?? 0) + 1; at <= size; at += at & -at) tree[at] = (tree[at] ?? 0) + 1
      }
      seen += hi - lo
    }
  }
  return total
}

/** A rank sorted by `bary`: by insertion up to 256 nodes, being nearly sorted from one sweep to the next. */
const sort = (layer: Array<number>, bary: Float64Array): void => {
  if (layer.length > 256) layer.sort((a, b) => (bary[a] ?? 0) - (bary[b] ?? 0))
  else {
    for (let i = 1; i < layer.length; i++) {
      const u = layer[i] ?? 0
      const b = bary[u] ?? 0
      let j = i - 1
      for (; j >= 0 && (bary[layer[j] ?? 0] ?? 0) > b; j--) layer[j + 1] = layer[j] ?? 0
      layer[j + 1] = u
    }
  }
}

/** Each rank after the first in the sweep's direction sorted by its nodes' barycentres; the work it took. */
const barycentre = (st: State, downward: boolean): number => {
  const { layers, off: bary, pos } = st
  const { start, to } = downward ? st.up : st.down
  let work = 0
  for (let step = 1; step < layers.length; step++) {
    const layer = layers[downward ? step : layers.length - 1 - step] ?? []
    for (const u of layer) {
      const lo = start[u] ?? 0
      const hi = start[u + 1] ?? 0
      let sum = 0
      for (let i = lo; i < hi; i++) sum += pos[to[i] ?? 0] ?? 0
      bary[u] = hi === lo ? (pos[u] ?? 0) : sum / (hi - lo)
      work += hi - lo + 1
    }
    sort(layer, bary)
    arrange(st, layer)
  }
  return work
}

const copy = (layers: ReadonlyArray<ReadonlyArray<number>>) => Array.map(layers, (l) => [...l])

/** Sweeps down and up until four in turn better nothing, twelve at most, and keeps the best order under `least`. */
export const sweeps = function*(st: State, least: number): Generator<number> {
  // With no score to better, the first sweep's order is the best so far: the one before it is not needed again.
  let best = least === Infinity ? st.layers : copy(st.layers)
  let round = 0
  let stale = 0
  do {
    const before = st.before(st.pos)
    const work = barycentre(st, round % 2 === 0)
    const cross = crossings(st)
    if (before !== undefined) st.say("order", round, cross, st.since(before, st.pos).moved)
    stale++
    if (cross < least) {
      least = cross
      best = copy(st.layers)
      stale = 0
    }
    yield work + st.N
  } while (++round < 12 && stale < 4 && least > 0)
  st.layers = best
  st.say("kept", round, least)
}

/** Whether the order keeps the last scene's order across each rank. */
export const kept = (st: State): boolean =>
  Array.every(st.layers, (layer) => {
    const were = Array.filter(Array.map(layer, (u) => v(st.prevU, u)), (q) => !Number.isNaN(q))
    return Array.every(were, (q, i) => i === 0 || q >= v(were, i - 1))
  })

/** Puts the ranks in the last scene's order, what is new to it by its neighbours; the crossings that has. */
export const recalled = (st: State): number => {
  const { es, first, from, prevU, rank, to } = st
  const at = prevU.slice()
  P.recallAxes(st.n, Array.map(es, (k) => [v(from, k), v(to, k)] as const), (u) => !Number.isNaN(v(prevU, u)), [at])
  for (const k of es) {
    const a = v(from, k)
    const b = v(to, k)
    const ca = v(at, a)
    const cb = v(at, b)
    for (let d = v(first, k); d < v(first, k + 1); d++) {
      const part = (cb - ca) * (v(rank, d) - v(rank, a)) / (v(rank, b) - v(rank, a))
      at[d] = Number.isNaN(ca) ? cb : Number.isNaN(cb) ? ca : ca + part
    }
  }
  for (const layer of st.layers) {
    let last = -Infinity
    for (const u of layer) last = at[u] = Number.isNaN(v(at, u)) ? last : v(at, u)
    layer.sort((a, b) => v(at, a) - v(at, b) || 0)
    arrange(st, layer)
  }
  const cross = crossings(st)
  st.say("restart", 0, cross)
  return cross
}
