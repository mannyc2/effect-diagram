/**
 * The layered engine's positions: across the flow by weighted isotonic regression (pool adjacent violators), each
 * node pulled toward its neighbours and the last scene's place, pins and `Align` across honoured and checked; then
 * along the flow, rank by rank, a pinned node where its pin asks when the pins before it allow. Under a sink that takes
 * `SOLVER`, each positioning pass says how far it moved the nodes in all and how many (`position`), and the check
 * against the last scene how far the placement strays from it beyond one shift (`still`).
 */
import * as Observe from "@effect-diagram/doc/Observe"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import type * as Layout from "../../layoutTypes.ts"
import * as P from "../../place.ts"
import { ENGINE, movedSince, type State, vf, vi } from "./state.ts"

const { v } = P

type Rule = Layout.Rule
const NEAR = 256

const gap = (st: State, a: number, b: number): number => {
  const da = a >= st.n || (st.W[a] === 0 && st.H[a] === 0)
  const db = b >= st.n || (st.W[b] === 0 && st.H[b] === 0)
  const g = da && db ? st.s.edge : da || db ? (st.s.edge + st.s.node) / 2 : st.s.node
  return ((st.W[a] ?? 0) + (st.W[b] ?? 0)) / 2 + g
}

/** Weighted isotonic regression with separations: positions in a layer as close to `want` as order allows. */
const place = (st: State, layer: ReadonlyArray<number>, want: Float64Array, weight: Float64Array): void => {
  const { bary: off, bn, bs, bw } = st.scratch
  let top = 0
  let oi = 0
  let prev = 0
  for (let i = 0; i < layer.length; i++) {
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

/** One positioning pass over every layer, pulling each node toward its neighbours (mode 0 up, 1 down, 2 both). */
const pass = (st: State, mode: number): number => {
  const { want, weight } = st.scratch
  const { anchor, down, downStart, n, pinU, up, upStart, x } = st
  const L = st.layers.length
  let work = 0
  for (let step = 0; step < L; step++) {
    const layer = st.layers[mode === 1 ? L - 1 - step : step] ?? []
    for (let j = 0; j < layer.length; j++) {
      const u = layer[j] ?? 0
      let sum = 0
      let wsum = 0
      if (mode !== 1) {
        for (let i = vi(upStart, u), b = vi(upStart, u + 1); i < b; i++) {
          const o = vi(up, i)
          const w = pull(n, u, o)
          sum += w * vf(x, o)
          wsum += w
        }
      }
      if (mode !== 0) {
        for (let i = vi(downStart, u), b = vi(downStart, u + 1); i < b; i++) {
          const o = vi(down, i)
          const w = pull(n, u, o)
          sum += w * vf(x, o)
          wsum += w
        }
      }
      work += wsum + 1
      const near = anchor[u] ?? NaN
      if (!globalThis.Number.isNaN(near)) {
        sum += NEAR * near
        wsum += NEAR
      }
      const pin = pinU[u] ?? NaN
      const hasPin = !globalThis.Number.isNaN(pin)
      want[u] = hasPin ? pin : wsum > 0 ? sum / wsum : vf(x, u)
      weight[u] = hasPin ? 1e9 : wsum > 0 ? wsum : 0.01
    }
    place(st, layer, want, weight)
  }
  return work
}

/**
 * One positioning pass (`pass`); said to a sink that takes `SOLVER` as the `position` round: how far it moved the
 * nodes in all, and how many moved more than half a pixel.
 */
export const position = (st: State, mode: number): number => {
  const { seen, sink, x } = st
  if (seen !== undefined) seen.set(x)
  const work = pass(st, mode)
  if (sink !== undefined && (sink.mask & Observe.SOLVER) !== 0 && seen !== undefined) {
    const { moved, total } = movedSince(seen, x, st.n)
    sink.emit({ _tag: "EngineRound", engine: ENGINE, phase: "position", round: st.pass, value: total, moved })
  }
  return work
}

/** Each rank packed from zero, its nodes a gap apart: where positioning starts. */
export const pack = (st: State): void => {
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

/** Whether the placement keeps to the last scene's, up to one shift; if not, anchors each node to where it was. */
export const still = (st: State): boolean => {
  const pins = st.pinU.slice()
  const unmet = st.unmet.length
  alignAcross(st)
  let lo = Infinity
  let hi = -Infinity
  let sum = 0
  let count = 0
  for (let u = 0; u < st.n; u++) {
    const d = v(st.x, u) - (st.prevU[u] ?? NaN)
    if (globalThis.Number.isNaN(d)) continue
    lo = Math.min(lo, d)
    hi = Math.max(hi, d)
    if (globalThis.Number.isNaN(pins[u] ?? NaN)) {
      sum = sum + d
      count = count + 1
    }
  }
  const { sink } = st
  if (sink !== undefined && (sink.mask & Observe.SOLVER) !== 0) {
    sink.emit({ _tag: "EngineRound", engine: ENGINE, phase: "still", round: 0, value: Math.max(0, hi - lo) })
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
  const vals = Array.map(t, (u) => v(st.x, u) + s * v(st.W, u))
  return s < 0
    ? Number.ReducerMin.combineAll(vals)
    : s > 0
    ? Number.ReducerMax.combineAll(vals)
    : Number.sumAll(vals) / vals.length
}

const verifyAcross = (
  st: State,
  tb: boolean,
  aligns: ReadonlyArray<{ readonly r: Extract<Rule, { readonly _tag: "Align" }>; readonly t: ReadonlyArray<number> }>
) => {
  const edge = (u: number, s: number) => v(st.x, u) + s * v(st.W, u)
  for (const { r, t } of aligns) {
    const s = alignSign(r.at)
    if (t.length > 1 && Array.some(t, (u) => Math.abs(edge(u, s) - edge(v(t, 0), s)) > 0.5)) st.unmet.push(r)
  }
  for (const r of st.g.rules) {
    if (!P.isPin(r)) continue
    const u = st.index.get(r.part)
    const p = tb ? r.x : r.y
    if (u !== undefined && p !== undefined && Math.abs(v(st.x, u) - p) > 0.5) st.unmet.push(r)
  }
  for (const { rule, t } of st.orderAcross) {
    if (Array.some(t, (u, i) => i > 0 && v(st.x, u) <= v(st.x, v(t, i - 1)))) st.unmet.push(rule)
  }
}

/** `Align` across the flow, then verifies aligns, pins and `Order` across against final positions. */
export const alignAcross = (st: State): void => {
  const { pinU, W, x } = st
  const { want, weight } = st.scratch
  const { tb } = P.dirTransform(st.dir)
  const owner = new Int32Array(st.N).fill(-1)
  const aligns: Array<
    { readonly r: Extract<Rule, { readonly _tag: "Align" }>; readonly i: number; readonly t: ReadonlyArray<number> }
  > = []
  Array.forEach(st.g.rules, (r, i) => {
    if (P.isPin(r)) {
      const u = st.index.get(r.part)
      if (u !== undefined && !globalThis.Number.isNaN(pinU[u] ?? NaN)) owner[u] = i
    } else if (P.isAlign(r) && (r.axis === "x") === tb) aligns.push({ r, i, t: P.members(r.targets, st.index) })
  })
  for (const { i, r, t } of aligns) {
    if (t.length < 2) continue
    const s = alignSign(r.at)
    const shared = sharedCoord(st, t, s, owner)
    for (const u of t) {
      if ((owner[u] ?? -1) <= i) {
        pinU[u] = shared - s * v(W, u)
        owner[u] = i
      }
    }
    for (const layer of st.layers) {
      if (!Array.some(layer, (u) => t.includes(u))) continue
      for (const u of layer) {
        const p = pinU[u] ?? NaN
        ;[want[u], weight[u]] = globalThis.Number.isNaN(p) ? [v(x, u), 1] : [p, 1e9]
      }
      place(st, layer, want, weight)
    }
  }
  verifyAcross(st, tb, aligns)
}

const shiftUnpinnedLeft = (st: State): void => {
  let left = Infinity
  for (let u = 0; u < st.N; u++) {
    if (!globalThis.Number.isNaN(st.pinU[u] ?? NaN)) return
    left = Math.min(left, v(st.x, u) - v(st.W, u) / 2)
  }
  if (left !== Infinity) { for (let u = 0; u < st.N; u++) st.x[u] = v(st.x, u) - left }
}

/**
 * Each `Align` along the flow with the side of its parts it lines up (as the flow runs: a reversed direction's start
 * is its rank's far side), and each node's side in its rank's band from them: the middle unless a rule of two parts
 * or more asks for its start or its end.
 */
const alignsAlong = (st: State) => {
  const { sign, tb } = P.dirTransform(st.dir)
  const side = new Float64Array(st.N)
  const aligns: Array<{ readonly r: Rule; readonly s: number; readonly t: ReadonlyArray<number> }> = []
  for (const r of st.g.rules) {
    if (!P.isAlign(r) || (r.axis === "y") !== tb) continue
    const s = sign * alignSign(r.at)
    const t = P.members(r.targets, st.index)
    if (t.length < 2) continue
    aligns.push({ r, s, t })
    for (const u of t) side[u] = s
  }
  return { side, aligns }
}

const verifyAlong = (st: State, aligns: ReturnType<typeof alignsAlong>["aligns"]): void => {
  for (const { r, s, t } of aligns) {
    const edge = (u: number) => v(st.y, u) + s * v(st.H, u)
    if (Array.some(t, (u) => Math.abs(edge(u) - edge(v(t, 0))) > 0.5)) st.unmet.push(r)
  }
}

/**
 * Where the first rank starts along the flow: at zero, or as far before it as a pinned node needs for the ranks ahead
 * of its own to fit before it.
 */
const startAlong = (st: State, rankGap: number): number => {
  let start = 0
  let ahead = 0
  for (const layer of st.layers) {
    let h = 0
    for (const u of layer) {
      h = Math.max(h, v(st.H, u))
      const pin = st.pinV[u] ?? NaN
      if (!globalThis.Number.isNaN(pin)) start = Math.min(start, pin - v(st.H, u) / 2 - ahead)
    }
    if (layer.length > 0) ahead += h + rankGap
  }
  return start
}

/**
 * Positions along the flow, layer by layer: a pinned node where it is pinned when the pins before it allow, another
 * in the middle of its rank's band, or at the band's start or end when an `Align` along the flow asks. An `Align`
 * whose parts' sides still differ (a pin, another rule, another rank) is unmet.
 */
export const along = (st: State) => {
  const { H, N, pinV, W, x, y } = st
  shiftUnpinnedLeft(st)
  const { aligns, side } = alignsAlong(st)
  const rankGap = st.half ? st.s.rank / 2 : st.s.rank
  const layerH = new Float64Array(st.layers.length)
  let top = startAlong(st, rankGap)
  for (let l = 0; l < st.layers.length; l++) {
    const layer = st.layers[l] ?? []
    let h = 0
    for (const u of layer) h = Math.max(h, v(H, u))
    layerH[l] = h
    if (layer.length === 0) continue
    let bottom = top + h
    for (const u of layer) {
      const p = pinV[u] ?? NaN
      const hu = v(H, u)
      if (!globalThis.Number.isNaN(p) && p - hu / 2 >= top - 0.5) {
        y[u] = p
        bottom = Math.max(bottom, p + hu / 2)
        continue
      }
      if (!globalThis.Number.isNaN(p)) {
        const pin = Option.getOrUndefined(
          Array.findFirst(st.g.rules, (r) => P.isPin(r) && r.part === st.g.nodes[u]?.id)
        )
        if (pin !== undefined) st.unmet.push(pin)
      }
      y[u] = top + h / 2 + v(side, u) * (h - hu)
    }
    top = bottom + rankGap
  }
  verifyAlong(st, aligns)
  let right = 0
  let low = 0
  for (let u = 0; u < N; u++) {
    right = Math.max(right, v(x, u) + v(W, u) / 2)
    low = Math.max(low, v(y, u) + v(H, u) / 2)
  }
  const { tb } = P.dirTransform(st.dir)
  return { layerH, width: tb ? right : low, height: tb ? low : right }
}
