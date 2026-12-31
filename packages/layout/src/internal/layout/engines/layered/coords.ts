/**
 * The layered engine's positions: across the flow by weighted isotonic regression (pool adjacent violators), each
 * node pulled toward its neighbours and the last scene's place, pins and `Align` across honoured; then
 * along the flow, rank by rank, a pinned node where its pin asks when the pins before it allow. Each positioning pass
 * says how far it moved the nodes in all and how many (`position`), and the check against the last scene how far the
 * placement strays from it beyond one shift (`still`).
 */
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as P from "../../place.ts"
import { half } from "./rank.ts"
import type { State } from "./state.ts"

const { v } = P

const NEAR = 256

/** A node's share of the gap beside it: a line's for a dummy and for a node with no size. */
const room = (st: State, u: number): number =>
  u >= st.n || ((st.W[u] ?? 0) === 0 && (st.H[u] ?? 0) === 0) ? st.s.edge : st.s.node

const gap = (st: State, a: number, b: number): number =>
  ((st.W[a] ?? 0) + (st.W[b] ?? 0)) / 2 + (room(st, a) + room(st, b)) / 2

/** Weighted isotonic regression with separations: a rank's nodes as close to `want` as their order allows. */
const place = (st: State, layer: ReadonlyArray<number>): void => {
  const { bn, bs, bw, off, want, weight, x } = st
  let top = 0
  let along = 0
  let i = 0
  let prev = -1
  for (const u of layer) {
    if (prev >= 0) along += gap(st, prev, u)
    off[i++] = along
    prev = u
    let w = weight[u] ?? 0
    let sum = w * ((want[u] ?? 0) - along)
    let count = 1
    while (top > 0 && sum / w < (bs[top - 1] ?? 0) / (bw[top - 1] ?? 0)) {
      top--
      w += bw[top] ?? 0
      sum += bs[top] ?? 0
      count += bn[top] ?? 0
    }
    bw[top] = w
    bs[top] = sum
    bn[top++] = count
  }
  i = 0
  for (let b = 0; b < top; b++) {
    const mean = (bs[b] ?? 0) / (bw[b] ?? 0)
    for (const end = i + (bn[b] ?? 0); i < end; i++) x[layer[i] ?? 0] = mean + (off[i] ?? 0)
  }
}

/** How hard a node pulls a neighbour: a line's own dummies hold it straight. */
const pull = (n: number, u: number, o: number): number => (u >= n && o >= n ? 8 : u >= n || o >= n ? 2 : 1)

/**
 * One positioning pass over every rank, pulling each node toward its neighbours (mode 0 up, 1 down, 2 both). By index:
 * iterators here are a sixth of what a layout of 20 nodes allocates in Node (bench: 0.91 MB with them, 0.75 without).
 */
const pass = (st: State, mode: number): number => {
  const { anchor, down, layers, n, pinU, up, want, weight, x } = st
  const sides = mode === 0 ? [up] : mode === 1 ? [down] : [up, down]
  let work = 0
  for (let step = 0; step < layers.length; step++) {
    const layer = layers[mode === 1 ? layers.length - 1 - step : step] ?? []
    for (let j = 0; j < layer.length; j++) {
      const u = v(layer, j)
      let sum = 0
      let all = 0
      for (let side = 0; side < sides.length; side++) {
        const { start, to } = sides[side] ?? up
        for (let i = start[u] ?? 0, end = start[u + 1] ?? 0; i < end; i++) {
          const o = to[i] ?? 0
          const w = pull(n, u, o)
          sum += w * (x[o] ?? 0)
          all += w
        }
      }
      work += all + 1
      const near = anchor[u] ?? 0
      if (!globalThis.Number.isNaN(near)) {
        sum += NEAR * near
        all += NEAR
      }
      want[u] = all > 0 ? sum / all : x[u] ?? 0
      weight[u] = all > 0 ? all : 0.01
      hold(st, u, pinU[u] ?? 0)
    }
    place(st, layer)
  }
  return work
}

/** Holds a node where it is pinned across. */
const hold = (st: State, u: number, pin: number): void => {
  if (globalThis.Number.isNaN(pin)) return
  st.want[u] = pin
  st.weight[u] = 1e9
}

/** Eight positioning passes: each says how far it moved the nodes in all, and how many more than half a pixel. */
export const positions = function*(st: State): Generator<number> {
  for (let round = 0; round < 8; round++) {
    const before = st.before(st.x)
    const work = pass(st, round % 3)
    if (before !== undefined) {
      const { moved, total } = st.since(before, st.x)
      st.say("position", round, total, moved)
    }
    yield work
  }
}

/** Each rank packed from zero, its nodes a gap apart: where positioning starts. */
export const pack = (st: State): void => {
  for (const layer of st.layers) {
    let at = 0
    for (let i = 0; i < layer.length; i++) {
      if (i > 0) at += gap(st, v(layer, i - 1), v(layer, i))
      st.x[v(layer, i)] = at
    }
  }
}

/** Whether the placement keeps to the last scene's, up to one shift; if not, anchors each node to where it was. */
export const still = (st: State): boolean => {
  const pins = st.pinU.slice()
  alignAcross(st)
  const free: Array<number> = []
  let lo = Infinity
  let hi = -Infinity
  for (let u = 0; u < st.n; u++) {
    const d = v(st.x, u) - v(st.prevU, u)
    if (globalThis.Number.isNaN(d)) continue
    lo = Math.min(lo, d)
    hi = Math.max(hi, d)
    if (globalThis.Number.isNaN(v(pins, u))) free.push(d)
  }
  st.say("still", 0, Math.max(0, hi - lo))
  if (hi - lo <= 1e-6) return true
  st.pinU.set(pins)
  const shift = Number.sumAll(free) / free.length
  st.anchor.set(st.prevU.map((q) => q + shift))
  return false
}

const alignSign = (at: string | undefined): number => (at === "start" ? -0.5 : at === "end" ? 0.5 : 0)

/** The `Align` rules of one axis with their places among the rules, each with the nodes it names. */
const aligns = (st: State, axis: "x" | "y") =>
  Array.flatMap(
    st.g.rules,
    (r, i) => P.isAlign(r) && r.axis === axis ? [{ i, s: alignSign(r.at), t: P.members(r.targets, st.index) }] : []
  )

/** `Align` across the flow, each over the pins and aligns before it. */
export const alignAcross = (st: State): void => {
  const { pinU, W, x } = st
  const across = P.dirTransform(st.g.direction).tb ? "x" : "y"
  /** The rule that says where each node is across the flow: its last pin's place among the rules, or its last align's. */
  const owner = new Int32Array(st.N).fill(-1)
  Array.forEach(st.g.rules, (r, i) => {
    const u = P.isPin(r) && r[across] !== undefined ? st.index.get(r.part) : undefined
    if (u !== undefined && !globalThis.Number.isNaN(v(pinU, u))) owner[u] = i
  })
  for (const { i, s, t } of aligns(st, across)) {
    if (t.length < 2) continue
    const held = Array.reduce(t, v(t, 0), (h, u) => v(owner, u) > v(owner, h) ? u : h)
    const edges = Array.map(t, (u) => v(x, u) + s * v(W, u))
    const shared = v(owner, held) >= 0
      ? v(pinU, held) + s * v(W, held)
      : s < 0
      ? Number.ReducerMin.combineAll(edges)
      : s > 0
      ? Number.ReducerMax.combineAll(edges)
      : Number.sumAll(edges) / edges.length
    for (const u of t) {
      if (v(owner, u) > i) continue
      pinU[u] = shared - s * v(W, u)
      owner[u] = i
    }
    for (const layer of st.layers) {
      if (!Array.some(layer, (u) => t.includes(u))) continue
      for (const u of layer) {
        st.want[u] = v(x, u)
        st.weight[u] = 1
        hold(st, u, v(pinU, u))
      }
      place(st, layer)
    }
  }
}

/** Whether every number is NaN: no node is pinned there. */
export const unset = (pins: Float64Array): boolean => {
  for (let u = 0; u < pins.length; u++) if (!globalThis.Number.isNaN(pins[u])) return false
  return true
}

/** With no pin across, moves everything so that the leftmost edge is at zero. */
const shiftLeft = ({ N, pinU, W, x }: State): void => {
  if (!unset(pinU)) return
  let left = Infinity
  for (let u = 0; u < N; u++) left = Math.min(left, v(x, u) - v(W, u) / 2)
  for (let u = 0; u < N; u++) x[u] = v(x, u) - left
}

/**
 * Positions along the flow, rank by rank: a pinned node where it is pinned when the pins before it allow, another in
 * the middle of its rank's band, or at the band's start or end (as the flow runs: a reversed direction's start is its
 * rank's far side) when an `Align` along the flow of two parts or more asks. The first rank is at zero, or as far
 * before it as a pinned node needs for the ranks ahead of its own to fit before it.
 */
export const along = (st: State) => {
  const { H, layers, N, pinV, W, x, y } = st
  shiftLeft(st)
  const { sign, tb } = P.dirTransform(st.g.direction)
  const side = new Float64Array(N)
  for (const { s, t } of aligns(st, tb ? "y" : "x")) if (t.length > 1) { for (const u of t) side[u] = sign * s }
  const apart = half(st.g) ? st.s.rank / 2 : st.s.rank
  const deep = new Float64Array(layers.length)
  let top = 0
  let ahead = 0
  for (let l = 0; l < layers.length; l++) {
    const layer = layers[l] ?? []
    for (let i = 0; i < layer.length; i++) {
      const u = v(layer, i)
      deep[l] = Math.max(v(deep, l), v(H, u))
      if (!globalThis.Number.isNaN(v(pinV, u))) top = Math.min(top, v(pinV, u) - v(H, u) / 2 - ahead)
    }
    if (layer.length > 0) ahead += v(deep, l) + apart
  }
  for (let l = 0; l < layers.length; l++) {
    const layer = layers[l] ?? []
    if (layer.length === 0) continue
    const h = v(deep, l)
    let bottom = top + h
    for (let i = 0; i < layer.length; i++) {
      const u = v(layer, i)
      const held = v(pinV, u) - v(H, u) / 2 >= top - 0.5
      y[u] = held ? v(pinV, u) : top + h / 2 + v(side, u) * (h - v(H, u))
      if (held) bottom = Math.max(bottom, v(pinV, u) + v(H, u) / 2)
    }
    top = bottom + apart
  }
  let right = 0
  let low = 0
  for (let u = 0; u < N; u++) {
    right = Math.max(right, v(x, u) + v(W, u) / 2)
    low = Math.max(low, v(y, u) + v(H, u) / 2)
  }
  return { deep, right, low }
}
