/**
 * The radial engine for one flat level: rings around a centre. The first part (or those a `Rank` first names) sits
 * in the middle and the rest on rings by how many lines away they are; parts no line reaches share a ring outside
 * the rest. Each part's first line from the ring inside makes it a child there, and a child's wedge of the circle is
 * cut from its parent's in proportion to what it holds (its own width, or its children's, whichever is more), so a
 * subtree keeps to its side and a part sits in the middle of its wedge; parts with no parent inside take wedges of
 * their own, after the rest. A ring is as far out as its largest parts need from the one inside it, and wide enough
 * that neighbours keep the node spacing; the first part on the first ring out sits at twelve o'clock. Honours Order
 * (around a parent, by node order), Rank (first: the middle; last: the outermost ring; same: one ring for all, the
 * outermost of theirs) and Size; the composer adds groups.
 */
import { empty, finishPlaced, indexOf, members, once, ordered, sizes } from "../internal/place.ts"
import type * as Layout from "../Layout.ts"

const TAU = Math.PI * 2

/** Rings by breadth from the middle, in node order, and each part's parent there; `Rank` rules move parts out. */
const ringsOf = (graph: Layout.Graph, index: ReadonlyMap<string, number>, seq: ReadonlyArray<number>) => {
  const n = graph.nodes.length
  const position = new Int32Array(n)
  seq.forEach((i, k) => (position[i] = k))
  const near: Array<Array<number>> = Array.from({ length: n }, () => [])
  for (const e of graph.edges) {
    const [a, b] = [index.get(e.from), index.get(e.to)]
    if (a === undefined || b === undefined || a === b) continue
    near[a]?.push(b)
    near[b]?.push(a)
  }
  for (const list of near) list.sort((a, b) => (position[a] ?? 0) - (position[b] ?? 0))
  const [ring, parent] = [new Int32Array(n).fill(-1), new Int32Array(n).fill(-1)]
  const ranks = graph.rules.flatMap((r) => (r._tag === "Rank" ? [{ rank: r.rank, of: members(r.targets, index) }] : []))
  const firsts = ranks.flatMap((r) => (r.rank === "first" ? r.of : []))
  const queue: Array<number> = []
  for (const i of firsts.length > 0 ? firsts : seq.slice(0, 1)) {
    if (ring[i] !== -1) continue
    ring[i] = 0
    queue.push(i)
  }
  for (let q = 0; q < queue.length; q++) {
    const i = queue[q] ?? 0
    for (const j of near[i] ?? []) {
      if (ring[j] !== -1) continue
      ring[j] = (ring[i] ?? 0) + 1
      parent[j] = i
      queue.push(j)
    }
  }
  // What no line reaches goes one ring past the deepest.
  const deepest = Math.max(0, ...ring)
  for (let i = 0; i < n; i++) if (ring[i] === -1) ring[i] = deepest + 1
  const last = Math.max(...ring)
  for (const r of ranks) if (r.rank === "last") { for (const i of r.of) ring[i] = last }
  for (const r of ranks) {
    if (r.rank !== "same") continue
    const to = Math.max(0, ...r.of.map((i) => ring[i] ?? 0))
    for (const i of r.of) ring[i] = to
  }
  return { ring, parent, position }
}

const place = (graph: Layout.Graph, spacing: Layout.Spacing): Layout.Placed => {
  const n = graph.nodes.length
  if (n === 0) return empty(graph)
  const index = indexOf(graph)
  const size = sizes(graph, index)
  const seq = ordered(graph, index)
  const { parent, position, ring } = ringsOf(graph, index, seq)
  const extent = (i: number) => Math.hypot(size.w[i] ?? 0, size.h[i] ?? 0)
  // Children in node order (so `Order` rules hold among them); a part whose parent is not inside it starts a tree.
  const kids: Array<Array<number>> = Array.from({ length: n }, () => [])
  const tops: Array<number> = []
  const inward = [...seq].sort((a, b) => (ring[a] ?? 0) - (ring[b] ?? 0) || (position[a] ?? 0) - (position[b] ?? 0))
  for (const i of inward) {
    const p = parent[i] ?? -1
    if (p >= 0 && (ring[p] ?? 0) < (ring[i] ?? 0)) kids[p]?.push(i)
    else tops.push(i)
  }
  const weight = new Float64Array(n)
  for (let k = inward.length - 1; k >= 0; k--) {
    const i = inward[k] ?? 0
    weight[i] = Math.max(extent(i) + spacing.node, (kids[i] ?? []).reduce((s, c) => s + (weight[c] ?? 0), 0))
  }
  // Wedges, cut from the whole circle for the tops and from a parent's wedge for its children.
  const angle = new Float64Array(n)
  const cuts: Array<readonly [ReadonlyArray<number>, number, number]> = [[tops, 0, TAU]]
  for (let cut = cuts.pop(); cut !== undefined; cut = cuts.pop()) {
    const [list, from, span] = cut
    const total = list.reduce((s, c) => s + (weight[c] ?? 0), 0)
    let at = from
    for (const c of list) {
      const share = ((weight[c] ?? 0) / total) * span
      angle[c] = at + share / 2
      cuts.push([kids[c] ?? [], at, share])
      at += share
    }
  }
  // Each ring as far out as it must be: past the ring inside, and wide enough for neighbours.
  const rings: Array<Array<number>> = Array.from({ length: Math.max(...ring) + 1 }, () => [])
  for (const i of seq) rings[ring[i] ?? 0]?.push(i)
  const radius = new Float64Array(n)
  let [outer, before, inner] = [0, 0, true]
  let lead = -1
  for (const list of rings) {
    if (list.length === 0) continue
    list.sort((a, b) => (angle[a] ?? 0) - (angle[b] ?? 0))
    const chord = list.length < 2 ? 0 : Math.max(...list.map((i, k) => {
      const j = list[(k + 1) % list.length] ?? i
      const gap = ((angle[j] ?? 0) - (angle[i] ?? 0) + TAU) % TAU || TAU
      return ((extent(i) + extent(j)) / 2 + spacing.node) / (2 * Math.sin(Math.min(Math.PI, gap) / 2))
    }))
    const widest = Math.max(...list.map(extent))
    const r = inner ? chord : Math.max(chord, outer + (before + widest) / 2 + spacing.rank)
    for (const i of list) radius[i] = r
    if (lead === -1 && r > 0) lead = list[0] ?? -1
    ;[outer, before, inner] = [r, widest, false]
  }
  const turn = lead === -1 ? 0 : -Math.PI / 2 - (angle[lead] ?? 0)
  const x = Float64Array.from(angle, (a, i) => Math.cos(a + turn) * (radius[i] ?? 0))
  const y = Float64Array.from(angle, (a, i) => Math.sin(a + turn) * (radius[i] ?? 0))
  const left = Math.min(...Array.from(x, (v, i) => v - (size.w[i] ?? 0) / 2))
  const top = Math.min(...Array.from(y, (v, i) => v - (size.h[i] ?? 0) / 2))
  for (let i = 0; i < n; i++) [x[i], y[i]] = [(x[i] ?? 0) - left, (y[i] ?? 0) - top]
  return finishPlaced(graph, index, x, y, size, [])
}

/** The flat radial engine; `Layout.radial` is this one run through the composer. */
export const radial: Layout.Engine = {
  name: "radial",
  honors: ["Order", "Rank", "Group", "Size", "Nudge"],
  run: (graph, spacing) => once(graph, () => place(graph, spacing))
}
