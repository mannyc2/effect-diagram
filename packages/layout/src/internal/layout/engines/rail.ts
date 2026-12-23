/**
 * The phone rail: one column of stops in reading order (longest path as trunk, branches indented), groups as cards,
 * edge labels above the stop they lead to, and non-straight edges bundled onto left lanes. Honours Order and Nudge.
 */
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import { type Extent, grow, growBox, growPts, rounded, straight } from "../geom.ts"
import { acyclic, csr, topoSort } from "../graphOps.ts"
import type * as Layout from "../layoutTypes.ts"
import * as P from "../place.ts"

const { v } = P

type Graph = Layout.Graph
type Index = ReadonlyMap<string, number>

const ANCHOR = 10
const LANE = 14

/** Stops in reading order and their indent: back edges dropped by iterative DFS, longest path as the trunk. */
const walk = (graph: Graph, index: Index): { readonly seq: Array<number>; readonly depth: Int32Array } => {
  const n = graph.nodes.length
  const { from, rev, to } = acyclic(n, graph.edges, index)
  const fwd = csr(n, from.map((a, k) => rev[k] === 1 ? -1 : a), to)
  const after = (u: number) => [...fwd.to.subarray(v(fwd.start, u), v(fwd.start, u + 1))]
  const longest = new Int32Array(n)
  for (const u of topoSort(n, fwd).reverse()) {
    longest[u] = Array.reduce(after(u), 0, (most, t) => Math.max(most, v(longest, t) + 1))
  }
  const depth = new Int32Array(n)
  /** Each stop's place in the walk: the trunk after the branches beside it, leaves alone all indented. */
  const at = new Map<number, number>()
  const go = (u: number, deep: number) => {
    if (at.has(u)) return
    at.set(u, at.size)
    depth[u] = deep
    const next = Array.filter(after(u), (t) => !at.has(t))
    const trunk = Array.reduce(next, next[0] ?? -1, (best, t) => v(longest, t) > v(longest, best) ? t : best)
    const leaves = next.length > 1 && v(longest, trunk) === 0
    for (const t of next) if (leaves || t !== trunk) go(t, deep + 1)
    if (trunk >= 0 && !leaves) go(trunk, deep)
  }
  const entered = new Set(fwd.to)
  for (let u = 0; u < n; u++) if (!entered.has(u)) go(u, 0)
  const seq = topoSort(n, fwd, (u) => at.get(u) ?? 0)
  for (const r of graph.rules) if (P.isOrder(r)) P.reorder(seq, P.members(r.targets, index))
  return { seq, depth }
}

interface Ctx {
  readonly graph: Graph
  readonly spacing: Layout.Spacing
  readonly index: Index
  readonly size: ReturnType<typeof P.sizes>
}

/** Positions down the column: a group is a card round its stops, come to where the first of them is. */
const column = ({ graph, index, size: { h, w }, spacing }: Ctx) => {
  const n = graph.nodes.length
  const { chainOf, groupIx } = P.groupTree(graph, index)
  const { depth, seq } = walk(graph, index)
  /** Each stop's groups, outermost first. */
  const chains = Array.map(graph.nodes, (node) => Array.reverse(chainOf(node.id).slice(0, -1)))
  const x = new Float64Array(n)
  const y = new Float64Array(n)
  const above = new Float64Array(n)
  const labelTop = new Float64Array(graph.edges.length).fill(NaN)
  Array.forEach(graph.edges, ({ from, label, to }, k) => {
    const b = index.get(to)
    if (b === undefined || !index.has(from) || from === to || !((label?.height ?? 0) > 0)) return
    labelTop[k] = v(above, b)
    above[b] = v(above, b) + (label?.height ?? 0) + 4
  })
  const indent = Math.max(16, spacing.edge * 2)
  const gap = Math.max(12, spacing.rank / 2)
  const groups = new Float64Array(graph.groups.length * 4)
  const order: Array<number> = []
  const slots = new Float64Array(n)
  let cursor: number = 0
  /** Lays stops of one group, `left` in by its padding and those around it, and says how far they reach each way. */
  const lay = (stops: ReadonlyArray<number>, level: number, left: number): readonly [number, number] => {
    let lo = Infinity
    let hi = 0
    const done = new Set<string>()
    for (const u of stops) {
      const id = chains[u]?.[level]
      const i = groupIx.get(id ?? "") ?? -1
      const card = graph.groups[i]
      if (id !== undefined && done.has(id)) continue
      let x0 = v(depth, u) * indent + left
      let x1 = x0 + v(w, u)
      if (id === undefined || card === undefined) {
        slots[u] = cursor
        cursor += v(above, u)
        x[u] = x0 + v(w, u) / 2
        y[u] = cursor + v(h, u) / 2
        cursor += v(h, u) + gap
        order.push(u)
      } else {
        done.add(id)
        const { label, padding } = card
        const top = cursor
        cursor += padding + (label === undefined ? 0 : label.height + 4)
        ;[x0, x1] = lay(Array.filter(stops, (o) => chains[o]?.[level] === id), level + 1, left + padding)
        cursor += padding - gap
        const start = Math.max(0, x0 - padding)
        const end = Math.max(x1, start + padding * 2 + (label?.width ?? 0)) + padding * (level + 1)
        groups.set([start, top, end - start, cursor - top], i * 4)
        cursor += gap
      }
      lo = Math.min(lo, x0)
      hi = Math.max(hi, x1)
    }
    return [lo, hi]
  }
  lay(seq, 0, 0)
  Array.forEach(graph.edges, (e, k) => (labelTop[k] = v(labelTop, k) + v(slots, index.get(e.to) ?? -1)))
  return { x, y, groups, order, labelTop, height: Math.max(0, cursor - gap) }
}

/** Routes: next stop straight down, branches stepping in, and the rest on bundled lanes left of passed stops. */
const routes = ({ graph, index, size: { h, w } }: Ctx, { labelTop, order, x, y }: ReturnType<typeof column>) => {
  const pos = new Map(Array.map(order, (u, i) => [u, i] as const))
  const ax = (u: number) => v(x, u) - v(w, u) / 2 + ANCHOR
  const ay = (u: number) => v(y, u) - v(h, u) / 2 + ANCHOR
  const labels = new Float64Array(graph.edges.length * 2).fill(NaN)
  const right = x.map((cx, u) => cx + v(w, u) / 2)
  Array.forEach(graph.edges, ({ label, to }, k) => {
    const b = index.get(to)
    if (b === undefined || label === undefined || globalThis.Number.isNaN(v(labelTop, k))) return
    const left = ax(b) + ANCHOR + 4
    labels.set([left + label.width / 2, v(labelTop, k) + (label.height + 4) / 2], k * 2)
    right[b] = Math.max(v(right, b), left + label.width)
  })
  type Leg = {
    readonly k: number
    readonly under: number
    readonly reach: number
    readonly ends: ReadonlyArray<number>
  }
  const bundles = new Map<number, Array<Leg>>()
  const out = Array.map(graph.edges, (e, k) => {
    const a = index.get(e.from)
    const b = index.get(e.to)
    if (a === undefined || b === undefined) return P.NONE
    const x0 = ax(a)
    const y0 = ay(a)
    const x1 = ax(b)
    const y1 = ay(b)
    if (a === b) return Float64Array.of(x0 - 6, y0, x0 - 26, y0 - 14, x0 - 26, y0 + 14, x0 - 6, y0 + 4)
    const places = [pos.get(a) ?? 0, pos.get(b) ?? 0].sort(Number.Order)
    const between = order.slice(v(places, 0) + 1, v(places, 1))
    const clear = (at: number) =>
      !Array.some(between, (u) => Number.between(at, { minimum: v(x, u) - v(w, u) / 2 - 1, maximum: v(right, u) + 1 }))
    if (y1 > y0 && clear(x0)) {
      if (Math.abs(x1 - x0) < 1) return straight(x0, y0 + 6, x1, y1 - 6)
      if (x1 > x0) return Float64Array.of(x0, y0 + 6, x0, y1, x0, y1, x1 - 6, y1)
      if (clear(x1)) return Float64Array.of(x0, y0 + 6, x0, (y0 + y1) / 2, x1, (y0 + y1) / 2, x1, y1 - 6)
    }
    const reach = Array.reduce(between, Math.min(x0, x1), (m, u) => Math.min(m, ax(u))) - LANE
    P.pushMap(bundles, b, { k, under: v(y, a) + v(h, a) / 2 + 4, reach, ends: [x0, y0, x1, y1] })
    return P.NONE
  })
  // The lines to one stop share a lane; the shortest lanes first, each a step further left than those it runs beside.
  const lanes = Array.map([...bundles], ([b, legs]) => {
    const ys = [ay(b), ...Array.map(legs, (l) => l.under)]
    const reach = Number.ReducerMin.combineAll(Array.map(legs, (l) => l.reach))
    return { legs, reach, lo: Number.ReducerMin.combineAll(ys), hi: Number.ReducerMax.combineAll(ys) }
  }).sort((p, q) => p.hi - p.lo - (q.hi - q.lo) || p.lo - q.lo)
  const held: Array<{ readonly at: number; readonly lo: number; readonly hi: number }> = []
  for (const { hi, legs, lo, reach } of lanes) {
    let at = reach
    for (const q of Array.filter(held, (q) => q.lo <= hi && lo <= q.hi).sort((p, q) => q.at - p.at)) {
      if (Math.abs(q.at - at) < 3) at -= 6
    }
    held.push({ at, lo, hi })
    for (const { ends: [x0 = 0, y0 = 0, x1 = 0, y1 = 0], k, under } of legs) {
      out[k] = rounded([[x0, y0 + 6], [x0, under], [at, under], [at, y1], [x1 - 6, y1]], 4)
    }
  }
  return { lines: out, labels }
}

const place = (graph: Graph, spacing: Layout.Spacing): Layout.Placed => {
  if (graph.nodes.length === 0) return P.empty(graph)
  const index = P.indexOf(graph)
  const size = P.sizes(graph, index)
  const ctx: Ctx = { graph, spacing, index, size }
  const c = column(ctx)
  const { groups, x, y } = c
  const { labels, lines } = routes(ctx, c)
  const box: Extent = [0, 0, 0, c.height]
  Array.forEach(graph.nodes, (_, u) => growBox(box, v(x, u), v(y, u), v(size.w, u), v(size.h, u)))
  Array.forEach(graph.groups, (_, i) => grow(box, 0, 0, v(groups, i * 4) + v(groups, i * 4 + 2), 0))
  Array.forEach(graph.edges, (e, k) => growBox(box, v(labels, k * 2), v(labels, k * 2 + 1), e.label?.width ?? 0, 0))
  for (const r of lines) growPts(box, r)
  const [left, , right, height] = box
  P.moveFlat(x, -left, 0, 1)
  for (const r of [...lines, labels]) P.moveFlat(r, -left, 0)
  Array.forEach(graph.groups, (_, i) => {
    if (v(groups, i * 4 + 2) > 0) groups[i * 4] = v(groups, i * 4) - left
  })
  return { width: right - left, height, x, y, routes: lines, groups, unmet: [], labels }
}

/** The rail; it lays out groups as cards itself, so the composer runs it flat. */
export const rail: Layout.Engine = {
  name: "rail",
  honors: ["Order", "Nudge"],
  run: /*#__PURE__*/ P.once("rail", place)
}
