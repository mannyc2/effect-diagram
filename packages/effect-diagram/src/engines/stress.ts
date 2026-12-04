/**
 * The stress engine for one flat level: stress majorization (Gansner, Koren and North, 2004). Each pair of parts
 * wants to sit as far apart as the fewest lines between them, a line as long as an average part plus the rank
 * spacing (a pair no path joins, one line past the longest path). From a spiral in node order, so a graph always
 * draws the same, each round moves each part to the weighted average of where its pairs want it, nearer pairs
 * weighing more, until no part moves a tenth of a pixel, the stress stops falling or 300 rounds pass; then parts that
 * overlap are pushed apart.
 * Honours Pin exactly (a pinned axis never moves), Align and Distribute (projected after each round), Gap (the pair
 * pushed apart along its axis), Near (a shorter, stronger pull between the parts named) and Size; the composer adds
 * groups and nudges. A rule the pins leave no room for comes back unmet.
 *
 * With `Graph.previous` (two parts or more in it), each part starts where it was, a new one at the mean of its
 * placed neighbours, or in a column beside the drawing when none is placed. When every part was there before, the
 * fresh drawing comes first and is kept if it holds them where they were, up to a shift (a drawing given its own last
 * scene); otherwise the rounds run again from there.
 */
import { empty, finishPlaced, indexOf, members, ordered, pinsOf, sizes } from "../internal/place.ts"
import * as Run from "../internal/run.ts"
import type * as Layout from "../Layout.ts"

const [ROUNDS, STILL, SETTLED, PASSES, GOLDEN] = [300, 0.1, 1e-4, 400, 2.399963229728653]

/** Each pair's wanted distance and weight, the start, and the axes pins hold. */
const setup = (graph: Layout.Graph, spacing: Layout.Spacing) => {
  const n = graph.nodes.length
  const index = indexOf(graph)
  const size = sizes(graph, index)
  const ext = Float64Array.from({ length: n }, (_, i) => Math.max(size.w[i] ?? 0, size.h[i] ?? 0))
  const unit = ext.reduce((s, e) => s + e, 0) / n + spacing.rank
  const near: Array<Array<number>> = Array.from({ length: n }, () => [])
  for (const e of graph.edges) {
    const [a, b] = [index.get(e.from), index.get(e.to)]
    if (a === undefined || b === undefined || a === b) continue
    near[a]?.push(b)
    near[b]?.push(a)
  }
  // Lines between each pair, breadth first from each part.
  const D = new Float64Array(n * n).fill(-1)
  let far = 1
  for (let s = 0; s < n; s++) {
    D[s * n + s] = 0
    const queue = [s]
    for (let q = 0; q < queue.length; q++) {
      const i = queue[q] ?? 0
      for (const j of near[i] ?? []) {
        if ((D[s * n + j] ?? 0) >= 0) continue
        far = Math.max(far, D[s * n + j] = (D[s * n + i] ?? 0) + 1)
        queue.push(j)
      }
    }
  }
  const W = new Float64Array(n * n)
  for (let k = 0; k < n * n; k++) {
    const d = ((D[k] ?? 0) < 0 ? far + 1 : D[k] ?? 0) * unit
    D[k] = d
    W[k] = d > 0 ? 1 / (d * d) : 0
  }
  for (const r of graph.rules) {
    if (r._tag !== "Near") continue
    const t = members(r.targets, index)
    for (const i of t) {
      for (const j of t) {
        const d = Math.min(D[i * n + j] ?? 0, ((ext[i] ?? 0) + (ext[j] ?? 0)) / 2 + (r.gap ?? spacing.node))
        if (i !== j) [D[i * n + j], W[i * n + j]] = [d, 4 / (d * d)]
      }
    }
  }
  const [x, y, fx, fy] = [new Float64Array(n), new Float64Array(n), new Uint8Array(n), new Uint8Array(n)]
  ordered(graph, index).forEach((i, k) => {
    ;[x[i], y[i]] = [Math.cos(k * GOLDEN) * unit * Math.sqrt(k) * 0.6, Math.sin(k * GOLDEN) * unit * Math.sqrt(k) * 0.6]
  })
  const pins = pinsOf(graph)
  graph.nodes.forEach((node, i) => {
    const pin = pins.get(node.id)
    if (pin?.x !== undefined) [x[i], fx[i]] = [pin.x, 1]
    if (pin?.y !== undefined) [y[i], fy[i]] = [pin.y, 1]
  })
  return { n, index, size, D, W, x, y, fx, fy, rounds: 0, last: Infinity, unit }
}
type State = ReturnType<typeof setup>
type Seeds = { readonly x: Float64Array; readonly y: Float64Array; readonly all: boolean }

/** Where each part starts from the last scene, and whether every part was in it; none with fewer than two. */
const recall = (graph: Layout.Graph, s: State): Seeds | undefined => {
  const [x, y] = [new Float64Array(s.n).fill(NaN), new Float64Array(s.n).fill(NaN)]
  let old = 0
  graph.nodes.forEach((node, i) => {
    const q = graph.previous?.get(node.id)
    if (q === undefined) return
    x[i] = q.x
    y[i] = q.y
    old++
  })
  if (old < 2) return undefined
  const ends = graph.edges.map((e) => [s.index.get(e.from) ?? -1, s.index.get(e.to) ?? -1] as const)
  // A new part at the mean of its placed neighbours, twice, so one beside a new part finds a place too.
  for (let pass = 0; pass < 2; pass++) {
    const [sx, sy, k] = [new Float64Array(s.n), new Float64Array(s.n), new Float64Array(s.n)]
    for (const [a, b] of ends) {
      for (const [i, j] of [[a, b], [b, a]] as const) {
        if (i < 0 || j < 0 || Number.isNaN(x[j] ?? NaN)) continue
        sx[i] = (sx[i] ?? 0) + (x[j] ?? 0)
        sy[i] = (sy[i] ?? 0) + (y[j] ?? 0)
        k[i] = (k[i] ?? 0) + 1
      }
    }
    graph.nodes.forEach((node, i) => {
      if (graph.previous?.has(node.id) || !k[i]) return
      x[i] = (sx[i] ?? 0) / (k[i] ?? 1)
      y[i] = (sy[i] ?? 0) / (k[i] ?? 1)
    })
  }
  let [right, top, below] = [-Infinity, Infinity, 0]
  for (let i = 0; i < s.n; i++) {
    if (Number.isNaN(x[i] ?? NaN)) continue
    right = Math.max(right, x[i] ?? 0)
    top = Math.min(top, y[i] ?? 0)
  }
  for (let i = 0; i < s.n; i++) {
    if (!Number.isNaN(x[i] ?? NaN)) continue
    x[i] = right + s.unit
    y[i] = top + s.unit * below++
  }
  return { x, y, all: old === s.n }
}

/** The rounds start again from the seeds, a pinned axis kept. */
const seed = (s: State, seeds: Seeds): void => {
  for (let i = 0; i < s.n; i++) {
    if (s.fx[i] === 0) s.x[i] = seeds.x[i] ?? 0
    if (s.fy[i] === 0) s.y[i] = seeds.y[i] ?? 0
  }
  s.rounds = 0
  s.last = Infinity
}

/** Whether the parts sit where the seeds put them, up to a shift on each axis. */
const held = (s: State, seeds: Seeds): boolean =>
  [[s.x, seeds.x], [s.y, seeds.y]].every(([p, q]) => {
    let [lo, hi] = [Infinity, -Infinity]
    for (let i = 0; i < s.n; i++) {
      const d = (p?.[i] ?? 0) - (q?.[i] ?? 0)
      lo = Math.min(lo, d)
      hi = Math.max(hi, d)
    }
    return hi - lo <= 1e-6
  })

/** Align, Distribute and Gap, projected: parts moved to meet them, pinned axes kept. What could not be met. */
const project = (s: State, rules: ReadonlyArray<Layout.Rule>): Array<Layout.Rule> => {
  const unmet: Array<Layout.Rule> = []
  const axis = (a: "x" | "y") => (a === "x" ? [s.x, s.fx, s.size.w] as const : [s.y, s.fy, s.size.h] as const)
  for (const r of rules) {
    if (r._tag === "Align") {
      const [p, fixed, ext] = axis(r.axis)
      const t = members(r.targets, s.index)
      const off = (i: number) => ((r.at === "start" ? -1 : r.at === "end" ? 1 : 0) * (ext[i] ?? 0)) / 2
      const held = t.find((i) => fixed[i] === 1)
      const to = held === undefined
        ? t.reduce((sum, i) => sum + (p[i] ?? 0) + off(i), 0) / t.length
        : (p[held] ?? 0) + off(held)
      for (const i of t) if (fixed[i] === 0) p[i] = to - off(i)
      if (t.some((i) => Math.abs((p[i] ?? 0) + off(i) - to) > 0.5)) unmet.push(r)
    } else if (r._tag === "Distribute") {
      const [p, fixed] = axis(r.axis)
      const t = members(r.targets, s.index).sort((a, b) => (p[a] ?? 0) - (p[b] ?? 0))
      const [lo, hi, k] = [p[t[0] ?? 0] ?? 0, p[t[t.length - 1] ?? 0] ?? 0, Math.max(1, t.length - 1)]
      t.forEach((i, at) => fixed[i] === 0 && (p[i] = lo + ((hi - lo) * at) / k))
      if (t.some((i, at) => Math.abs((p[i] ?? 0) - lo - ((hi - lo) * at) / k) > 0.5)) unmet.push(r)
    } else if (r._tag === "Gap") {
      const [p, fixed] = axis(r.axis)
      const [a, b] = [s.index.get(r.from), s.index.get(r.to)]
      if (a === undefined || b === undefined) continue
      const [short, ma, mb] = [r.min - ((p[b] ?? 0) - (p[a] ?? 0)), 1 - (fixed[a] ?? 0), 1 - (fixed[b] ?? 0)]
      if (short <= 0) continue
      if (ma + mb === 0) unmet.push(r)
      else [p[a], p[b]] = [(p[a] ?? 0) - (short * ma) / (ma + mb), (p[b] ?? 0) + (short * mb) / (ma + mb)]
    }
  }
  return unmet
}

/** One round: each part to the weighted average of where its pairs want it. The most any part moved, and the stress. */
const round = (s: State, rules: ReadonlyArray<Layout.Rule>): readonly [number, number] => {
  const { D, W, fx, fy, n, x, y } = s
  let [moved, stress] = [0, 0]
  for (let i = 0; i < n; i++) {
    if (fx[i] === 1 && fy[i] === 1) continue
    const [xi, yi] = [x[i] ?? 0, y[i] ?? 0]
    let [sx, sy, sw] = [0, 0, 0]
    for (let j = 0; j < n; j++) {
      const w = W[i * n + j] ?? 0
      if (j === i || w === 0) continue
      const dx = xi - (x[j] ?? 0)
      const dy = yi - (y[j] ?? 0)
      const d = D[i * n + j] ?? 0
      const len = Math.sqrt(dx * dx + dy * dy)
      // Two parts on one spot part along x, the earlier to the left.
      const k = len > 1e-6 ? d / len : 0
      sx += w * ((x[j] ?? 0) + (len > 1e-6 ? dx * k : i < j ? -d : d))
      sy += w * ((y[j] ?? 0) + dy * k)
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

/**
 * Parts that overlap pushed apart, each pair along the axis it overlaps least that a pin leaves free, a pixel past
 * touching. Each pass sweeps the parts by left edge, so only pairs that meet along x are tried.
 */
const separate = (s: State, gap: number): void => {
  const { fx, fy, n, size, x, y } = s
  const [order, left] = [Array.from({ length: n }, (_, i) => i), (i: number) => (x[i] ?? 0) - (size.w[i] ?? 0) / 2]
  for (let pass = 0, again = true; pass < PASSES && again; pass++) {
    again = false
    order.sort((a, b) => left(a) - left(b))
    for (let a = 0; a < n; a++) {
      const i = order[a] ?? 0
      for (let b = a + 1; b < n; b++) {
        const j = order[b] ?? 0
        if (left(j) >= left(i) + (size.w[i] ?? 0) + gap) break
        const [dx, dy] = [(x[j] ?? 0) - (x[i] ?? 0), (y[j] ?? 0) - (y[i] ?? 0)]
        const ox = ((size.w[i] ?? 0) + (size.w[j] ?? 0)) / 2 + gap - Math.abs(dx)
        const oy = ((size.h[i] ?? 0) + (size.h[j] ?? 0)) / 2 + gap - Math.abs(dy)
        const [freeX, freeY] = [fx[i] === 0 || fx[j] === 0, fy[i] === 0 || fy[j] === 0]
        if (ox <= 0.5 || oy <= 0.5 || (!freeX && !freeY)) continue
        again = true
        const [p, fixed, o, d] = (ox < oy && freeX) || !freeY ? [x, fx, ox + 1, dx] : [y, fy, oy + 1, dy]
        const [mi, mj, sign] = [1 - (fixed[i] ?? 0), 1 - (fixed[j] ?? 0), d > 0 || (d === 0 && i < j) ? 1 : -1]
        p[i] = (p[i] ?? 0) - (sign * o * mi) / (mi + mj)
        p[j] = (p[j] ?? 0) + (sign * o * mj) / (mi + mj)
      }
    }
  }
}

/** Overlaps pushed apart, the rules projected once more, and each axis no pin holds started at 0. */
const finish = (graph: Layout.Graph, s: State, spacing: Layout.Spacing): Layout.Placed => {
  separate(s, spacing.node / 2)
  const unmet = project(s, graph.rules)
  for (const [p, fixed, ext] of [[s.x, s.fx, s.size.w], [s.y, s.fy, s.size.h]] as const) {
    if (fixed.includes(1)) continue
    let lo = Infinity
    for (let i = 0; i < s.n; i++) lo = Math.min(lo, (p[i] ?? 0) - (ext[i] ?? 0) / 2)
    for (let i = 0; i < s.n; i++) p[i] = (p[i] ?? 0) - lo
  }
  return finishPlaced(graph, s.index, s.x, s.y, s.size, unmet)
}

/** The flat stress engine; `Layout.stress` is this one run through the composer. A round a slice. */
export const stress: Layout.Engine = {
  name: "stress",
  honors: ["Pin", "Align", "Distribute", "Gap", "Near", "Group", "Size", "Nudge"],
  run: (graph, spacing) =>
    graph.nodes.length === 0 ? Run.done(empty(graph)) : Run.make({
      init: () => {
        const s = setup(graph, spacing)
        const seeds = recall(graph, s)
        if (seeds !== undefined && !seeds.all) seed(s, seeds)
        // Every part was there before: the fresh drawing first, kept if it holds them there.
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
