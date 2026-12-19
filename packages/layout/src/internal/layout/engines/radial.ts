/**
 * The radial engine for one flat level: rings around a centre, wedges proportional to subtree width, and radii spaced
 * past the ring inside and wide enough for neighbours. Honours Order, Rank and Size; the composer adds groups.
 */
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import type * as Layout from "../layoutTypes.ts"
import * as P from "../place.ts"

const TAU = Math.PI * 2

/** Rings by breadth from the middle, in node order, and each part's parent there; `Rank` rules move parts out. */
const ringsOf = (graph: Layout.Graph, index: ReadonlyMap<string, number>, seq: ReadonlyArray<number>) => {
  const n = graph.nodes.length
  const position = new Int32Array(n)
  Array.forEach(seq, (i, k) => (position[i] = k))
  const near = P.adjOf(graph, index)
  for (const list of near) list.sort((a, b) => P.v(position, a) - P.v(position, b))
  const ring = new Int32Array(n).fill(-1)
  const parent = new Int32Array(n).fill(-1)
  const ranks = Array.flatMap(graph.rules, (
    r
  ) => (r._tag === "Rank" ? [{ rank: r.rank, of: P.members(r.targets, index) }] : []))
  const firsts = Array.flatMap(ranks, (r) => (r.rank === "first" ? r.of : []))
  const queue: Array<number> = []
  for (const i of firsts.length > 0 ? firsts : seq.slice(0, 1)) {
    if (ring[i] === -1) {
      ring[i] = 0
      queue[queue.length] = i
    }
  }
  for (let q = 0; q < queue.length; q++) {
    const i = P.v(queue, q)
    for (const j of near[i] ?? []) {
      if (ring[j] === -1) {
        ring[j] = P.v(ring, i) + 1
        parent[j] = i
        queue[queue.length] = j
      }
    }
  }
  const deepest = Math.max(0, Number.ReducerMax.combineAll(ring))
  for (let i = 0; i < n; i++) if (ring[i] === -1) ring[i] = deepest + 1
  const last = Number.ReducerMax.combineAll(ring)
  for (const r of ranks) {
    if (r.rank === "last") { for (const i of r.of) ring[i] = last }
    else if (r.rank === "same") {
      const to = Math.max(0, Number.ReducerMax.combineAll(Array.map(r.of, (i) => P.v(ring, i))))
      for (const i of r.of) ring[i] = to
    }
  }
  return { ring, parent, position }
}

const place = (graph: Layout.Graph, spacing: Layout.Spacing): Layout.Placed => {
  const n = graph.nodes.length
  if (n === 0) return P.empty(graph)
  const index = P.indexOf(graph)
  const size = P.sizes(graph, index)
  const seq = P.ordered(graph, index)
  const { parent, position, ring } = ringsOf(graph, index, seq)
  const extent = (i: number) => Math.hypot(P.v(size.w, i), P.v(size.h, i))
  const inward = [...seq].sort((a, b) => P.v(ring, a) - P.v(ring, b) || P.v(position, a) - P.v(position, b))
  const wedgeAngles = () => {
    const kids = P.lists<number>(n)
    const tops = Array.empty<number>()
    for (const i of inward) {
      const p = P.v(parent, i)
      ;(p >= 0 && P.v(ring, p) < P.v(ring, i) ? kids[p] : tops)?.push(i)
    }
    const weight = new Float64Array(n)
    const angle = new Float64Array(n)
    for (let k = inward.length - 1; k >= 0; k--) {
      const i = P.v(inward, k)
      weight[i] = Math.max(extent(i) + spacing.node, Array.reduce(kids[i] ?? [], 0, (s, c) => s + P.v(weight, c)))
    }
    const cuts: Array<readonly [ReadonlyArray<number>, number, number]> = [[tops, 0, TAU]]
    for (let cut = cuts.pop(); cut !== undefined; cut = cuts.pop()) {
      const [list, from, span] = cut
      const total = Array.reduce(list, 0, (s, c) => s + P.v(weight, c))
      let at = from
      for (const c of list) {
        const share = (P.v(weight, c) / total) * span
        angle[c] = at + share / 2
        cuts.push([kids[c] ?? [], at, share])
        at += share
      }
    }
    return angle
  }
  const angle = wedgeAngles()
  const rings = P.lists<number>(Number.ReducerMax.combineAll(ring) + 1)
  for (const i of seq) rings[P.v(ring, i)]?.push(i)
  const radius = new Float64Array(n)
  let outer = 0
  let before = 0
  let inner = true
  let lead = -1
  for (const list of rings) {
    if (list.length === 0) continue
    list.sort((a, b) => P.v(angle, a) - P.v(angle, b))
    const chord = list.length < 2 ? 0 : Number.ReducerMax.combineAll(Array.map(list, (i, k) => {
      const j = list[(k + 1) % list.length] ?? i
      const gap = (P.v(angle, j) - P.v(angle, i) + TAU) % TAU || TAU
      return ((extent(i) + extent(j)) / 2 + spacing.node) / (2 * Math.sin(Math.min(Math.PI, gap) / 2))
    }))
    const widest = Number.ReducerMax.combineAll(Array.map(list, extent))
    const r = inner ? chord : Math.max(chord, outer + (before + widest) / 2 + spacing.rank)
    for (const i of list) radius[i] = r
    if (lead === -1 && r > 0) lead = list[0] ?? -1
    outer = r
    before = widest
    inner = false
  }
  const turn = lead === -1 ? 0 : -Math.PI / 2 - P.v(angle, lead)
  const x = Float64Array.from(angle, (a, i) => Math.cos(a + turn) * P.v(radius, i))
  const y = Float64Array.from(angle, (a, i) => Math.sin(a + turn) * P.v(radius, i))
  P.shiftToOrigin(x, size.w)
  P.shiftToOrigin(y, size.h)
  return P.finishPlaced(graph, index, x, y, size, [])
}

/** The flat radial engine; `Layout.radial` is this one run through the composer. */
export const radial: Layout.Engine = {
  name: "radial",
  honors: ["Order", "Rank", "Group", "Size", "Nudge"],
  run: /*#__PURE__*/ P.once("radial", place),
  resumable: /*#__PURE__*/ P.onceResumable("radial", place)
}
