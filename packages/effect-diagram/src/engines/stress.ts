/**
 * The stress engine for one flat level: stress majorization (Gansner, Koren and North, 2004) with overlap removal and
 * recall from `Graph.previous`. Honours Pin, Align, Distribute, Gap, Near and Size; the composer adds groups/nudges.
 */
import * as P from "../internal/place.ts"
import * as Run from "../internal/run.ts"
import type * as Layout from "../Layout.ts"

const [ROUNDS, STILL, SETTLED, PASSES, GOLDEN] = [300, 0.1, 1e-4, 400, 2.399963229728653]

/** Each pair's wanted distance and weight, the start, and the axes pins hold. */
const setup = (graph: Layout.Graph, spacing: Layout.Spacing) => {
  const [n, index] = [graph.nodes.length, P.indexOf(graph)]
  const size = P.sizes(graph, index)
  const ext = Float64Array.from({ length: n }, (_, i) => Math.max(P.v(size.w, i), P.v(size.h, i)))
  const unit = ext.reduce((s, e) => s + e, 0) / n + spacing.rank
  const [near, D, W] = [P.adjOf(graph, index), new Float64Array(n * n).fill(-1), new Float64Array(n * n)]
  let far = 1
  for (let s = 0; s < n; s++) {
    D[s * n + s] = 0
    const queue = [s]
    for (let q = 0; q < queue.length; q++) {
      const i = P.v(queue, q)
      for (const j of near[i] ?? []) {
        if (P.v(D, s * n + j) < 0) {
          far = Math.max(far, D[s * n + j] = P.v(D, s * n + i) + 1)
          queue.push(j)
        }
      }
    }
  }
  for (let k = 0; k < n * n; k++) {
    const d = (P.v(D, k) < 0 ? far + 1 : P.v(D, k)) * unit
    ;[D[k], W[k]] = [d, d > 0 ? 1 / (d * d) : 0]
  }
  const initPos = () => {
    for (const r of graph.rules) {
      if (r._tag !== "Near") continue
      const t = P.members(r.targets, index)
      for (const i of t) {
        for (const j of t) {
          const d = Math.min(P.v(D, i * n + j), (P.v(ext, i) + P.v(ext, j)) / 2 + (r.gap ?? spacing.node))
          if (i !== j) [D[i * n + j], W[i * n + j]] = [d, 4 / (d * d)]
        }
      }
    }
    const [x, y, fx, fy] = [new Float64Array(n), new Float64Array(n), new Uint8Array(n), new Uint8Array(n)]
    P.ordered(graph, index).forEach((i, k) => {
      const r = unit * Math.sqrt(k) * 0.6
      ;[x[i], y[i]] = [Math.cos(k * GOLDEN) * r, Math.sin(k * GOLDEN) * r]
    })
    const pins = P.pinsOf(graph)
    graph.nodes.forEach((node, i) => {
      const pin = pins.get(node.id)
      if (pin?.x !== undefined) [x[i], fx[i]] = [pin.x, 1]
      if (pin?.y !== undefined) [y[i], fy[i]] = [pin.y, 1]
    })
    return { x, y, fx, fy }
  }
  return { n, index, size, D, W, ...initPos(), rounds: 0, last: Infinity, unit }
}
type State = ReturnType<typeof setup>
type Seeds = { readonly x: Float64Array; readonly y: Float64Array; readonly all: boolean }

/** Where each part starts from the last scene, and whether every part was in it; none with fewer than two. */
const recall = (graph: Layout.Graph, s: State): Seeds | undefined => {
  const [x, y] = [new Float64Array(s.n).fill(NaN), new Float64Array(s.n).fill(NaN)]
  let old = 0
  graph.nodes.forEach((node, i) => {
    const q = graph.previous?.get(node.id)
    if (q !== undefined) [x[i], y[i], old] = [q.x, q.y, old + 1]
  })
  if (old < 2) return undefined
  const near = P.adjOf(graph, s.index)
  for (let pass = 0; pass < 2; pass++) {
    const [sx, sy, k] = [new Float64Array(s.n), new Float64Array(s.n), new Float64Array(s.n)]
    for (let i = 0; i < s.n; i++) {
      for (const j of near[i] ?? []) {
        if (!Number.isNaN(x[j] ?? NaN)) {
          ;[sx[i], sy[i], k[i]] = [P.v(sx, i) + P.v(x, j), P.v(sy, i) + P.v(y, j), P.v(k, i) + 1]
        }
      }
    }
    graph.nodes.forEach((node, i) => {
      if (!graph.previous?.has(node.id) && P.v(k, i) > 0) {
        ;[x[i], y[i]] = [P.v(sx, i) / P.v(k, i), P.v(sy, i) / P.v(k, i)]
      }
    })
  }
  let [right, top, below] = [-Infinity, Infinity, 0]
  for (let i = 0; i < s.n; i++) {
    if (!Number.isNaN(x[i] ?? NaN)) [right, top] = [Math.max(right, P.v(x, i)), Math.min(top, P.v(y, i))]
  }
  for (let i = 0; i < s.n; i++) {
    if (Number.isNaN(x[i] ?? NaN)) [x[i], y[i]] = [right + s.unit, top + s.unit * below++]
  }
  return { x, y, all: old === s.n }
}

const seed = (s: State, seeds: Seeds): void => {
  for (let i = 0; i < s.n; i++) {
    if (s.fx[i] === 0) s.x[i] = P.v(seeds.x, i)
    if (s.fy[i] === 0) s.y[i] = P.v(seeds.y, i)
  }
  ;[s.rounds, s.last] = [0, Infinity]
}

const held = (s: State, seeds: Seeds): boolean =>
  [[s.x, seeds.x], [s.y, seeds.y]].every(([p, q]) => {
    let [lo, hi] = [Infinity, -Infinity]
    for (let i = 0; i < s.n; i++) {
      const d = (p?.[i] ?? 0) - (q?.[i] ?? 0)
      ;[lo, hi] = [Math.min(lo, d), Math.max(hi, d)]
    }
    return hi - lo <= 1e-6
  })

/** Align, Distribute and Gap, projected: parts moved to meet them, pinned axes kept. What could not be met. */
const project = (s: State, rules: ReadonlyArray<Layout.Rule>): Array<Layout.Rule> => {
  const unmet: Array<Layout.Rule> = []
  const axis = (a: "x" | "y") => (a === "x" ? [s.x, s.fx, s.size.w] as const : [s.y, s.fy, s.size.h] as const)
  const applyAlign = (r: Extract<Layout.Rule, { readonly _tag: "Align" }>) => {
    const [p, fixed, ext] = axis(r.axis)
    const [t, sign] = [P.members(r.targets, s.index), r.at === "start" ? -0.5 : r.at === "end" ? 0.5 : 0]
    const off = (i: number) => sign * P.v(ext, i)
    const pin = t.find((i) => fixed[i] === 1)
    const to = pin === undefined ? t.reduce((sum, i) => sum + P.v(p, i) + off(i), 0) / t.length : P.v(p, pin) + off(pin)
    for (const i of t) if (fixed[i] === 0) p[i] = to - off(i)
    if (t.some((i) => Math.abs(P.v(p, i) + off(i) - to) > 0.5)) unmet.push(r)
  }
  const applyDistribute = (r: Extract<Layout.Rule, { readonly _tag: "Distribute" }>) => {
    const [p, fixed] = axis(r.axis)
    const t = P.members(r.targets, s.index).sort((a, b) => P.v(p, a) - P.v(p, b))
    const [lo, hi, k] = [P.v(p, P.v(t, 0)), P.v(p, P.v(t, t.length - 1)), Math.max(1, t.length - 1)]
    t.forEach((i, at) => fixed[i] === 0 && (p[i] = lo + ((hi - lo) * at) / k))
    if (t.some((i, at) => Math.abs(P.v(p, i) - lo - ((hi - lo) * at) / k) > 0.5)) unmet.push(r)
  }
  const applyGap = (r: Extract<Layout.Rule, { readonly _tag: "Gap" }>) => {
    const [p, fixed] = axis(r.axis)
    const [a, b] = [s.index.get(r.from), s.index.get(r.to)]
    if (a === undefined || b === undefined) return
    const [short, ma, mb] = [r.min - (P.v(p, b) - P.v(p, a)), 1 - P.v(fixed, a), 1 - P.v(fixed, b)]
    if (short <= 0) return
    if (ma + mb === 0) unmet.push(r)
    else [p[a], p[b]] = [P.v(p, a) - (short * ma) / (ma + mb), P.v(p, b) + (short * mb) / (ma + mb)]
  }
  for (const r of rules) {
    if (r._tag === "Align") applyAlign(r)
    else if (r._tag === "Distribute") applyDistribute(r)
    else if (r._tag === "Gap") applyGap(r)
  }
  return unmet
}

/** One round: each part to the weighted average of where its pairs want it. The most any part moved, and the stress. */
const round = (s: State, rules: ReadonlyArray<Layout.Rule>): readonly [number, number] => {
  const { D, W, fx, fy, n, x, y } = s
  let [moved, stress] = [0, 0]
  for (let i = 0; i < n; i++) {
    if (fx[i] === 1 && fy[i] === 1) continue
    const [xi, yi] = [P.v(x, i), P.v(y, i)]
    let [sx, sy, sw] = [0, 0, 0]
    for (let j = 0; j < n; j++) {
      const w = P.v(W, i * n + j)
      if (j === i || w === 0) continue
      const [xj, yj] = [P.v(x, j), P.v(y, j)]
      const [dx, dy, d] = [xi - xj, yi - yj, P.v(D, i * n + j)]
      const len = Math.hypot(dx, dy)
      const k = len > 1e-6 ? d / len : 0
      sx += w * (xj + (len > 1e-6 ? dx * k : i < j ? -d : d))
      sy += w * (yj + dy * k)
      sw += w
      stress += w * (len - d) * (len - d)
    }
    if (sw === 0) continue
    if (fx[i] === 0) [moved, x[i]] = [Math.max(moved, Math.abs(sx / sw - xi)), sx / sw]
    if (fy[i] === 0) [moved, y[i]] = [Math.max(moved, Math.abs(sy / sw - yi)), sy / sw]
  }
  project(s, rules)
  return [moved, stress]
}

/** Parts that overlap pushed apart along the axis of least overlap left free by pins, a pixel past touching. */
const separate = (s: State, gap: number): void => {
  const { fx, fy, n, size, x, y } = s
  const [order, left] = [Array.from({ length: n }, (_, i) => i), (i: number) => P.v(x, i) - P.v(size.w, i) / 2]
  for (let pass = 0, again = true; pass < PASSES && again; pass++) {
    again = false
    order.sort((a, b) => left(a) - left(b))
    for (let a = 0; a < n; a++) {
      const i = P.v(order, a)
      for (let b = a + 1; b < n; b++) {
        const j = P.v(order, b)
        if (left(j) >= left(i) + P.v(size.w, i) + gap) break
        const [dx, dy] = [P.v(x, j) - P.v(x, i), P.v(y, j) - P.v(y, i)]
        const [ox, oy] = [
          (P.v(size.w, i) + P.v(size.w, j)) / 2 + gap - Math.abs(dx),
          (P.v(size.h, i) + P.v(size.h, j)) / 2 + gap - Math.abs(dy)
        ]
        const [freeX, freeY] = [fx[i] === 0 || fx[j] === 0, fy[i] === 0 || fy[j] === 0]
        if (ox <= 0.5 || oy <= 0.5 || (!freeX && !freeY)) continue
        again = true
        const [p, fixed, o, d] = (ox < oy && freeX) || !freeY ? [x, fx, ox + 1, dx] : [y, fy, oy + 1, dy]
        const [mi, mj, sign] = [1 - P.v(fixed, i), 1 - P.v(fixed, j), d > 0 || (d === 0 && i < j) ? 1 : -1]
        ;[p[i], p[j]] = [P.v(p, i) - (sign * o * mi) / (mi + mj), P.v(p, j) + (sign * o * mj) / (mi + mj)]
      }
    }
  }
}

const finish = (graph: Layout.Graph, s: State, spacing: Layout.Spacing): Layout.Placed => {
  separate(s, spacing.node / 2)
  const unmet = project(s, graph.rules)
  if (!s.fx.includes(1)) P.shiftToOrigin(s.x, s.size.w)
  if (!s.fy.includes(1)) P.shiftToOrigin(s.y, s.size.h)
  return P.finishPlaced(graph, s.index, s.x, s.y, s.size, unmet)
}

/** The flat stress engine; `Layout.stress` is this one run through the composer. A round a slice. */
export const stress: Layout.Engine = {
  name: "stress",
  honors: ["Pin", "Align", "Distribute", "Gap", "Near", "Group", "Size", "Nudge"],
  run: (graph, spacing) =>
    graph.nodes.length === 0 ? Run.done(P.empty(graph)) : Run.make({
      init: () => {
        const s = setup(graph, spacing)
        const seeds = recall(graph, s)
        if (seeds !== undefined && !seeds.all) seed(s, seeds)
        return { s, again: seeds?.all === true ? seeds : undefined }
      },
      step: (at) => {
        const s = at.s
        const [moved, stress] = round(s, graph.rules)
        const settled = moved < STILL || Math.abs(s.last - stress) < SETTLED * s.last || ++s.rounds >= ROUNDS
        s.last = stress
        const done = settled ? finish(graph, s, spacing) : undefined
        if (done === undefined || at.again === undefined || held(s, at.again)) return { units: s.n * s.n, done }
        seed(s, at.again)
        at.again = undefined
        return { units: s.n * s.n }
      }
    })
}
