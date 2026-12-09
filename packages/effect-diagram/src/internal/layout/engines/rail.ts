/**
 * The phone rail: one column of stops in reading order (longest path as trunk, branches indented), groups as cards,
 * edge labels above the stop they lead to, and non-straight edges bundled onto left lanes. Honours Order and Nudge.
 */
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import { acyclic, csr, topoSort } from "../graphOps.ts"
import type * as Layout from "../layoutTypes.ts"
import * as P from "../place.ts"

type Graph = Layout.Graph
type Index = ReadonlyMap<string, number>

const [ANCHOR, LANE] = [10, 14]

/** Stops in reading order and their indent: back edges dropped by iterative DFS, longest path as the trunk. */
const walk = (graph: Graph, index: Index): { readonly seq: Array<number>; readonly depth: Int32Array } => {
  const n = graph.nodes.length
  const d = acyclic(n, graph.edges, index)
  const kept = Array.filter(d.es, (k) => d.rev[k] === 0)
  const [src, dst, indeg, longest] = [
    new Int32Array(kept.length),
    new Int32Array(kept.length),
    new Int32Array(n),
    new Int32Array(n)
  ]
  Array.forEach(kept, (k, i) => {
    const [a, b] = [P.v(d.from, k), P.v(d.to, k)]
    ;[src[i], dst[i], indeg[b]] = [a, b, P.v(indeg, b) + 1]
  })
  const fwd = csr(n, src, dst, kept.length)
  const topo = topoSort(n, fwd, Int32Array.from(indeg))
  for (let i = topo.length - 1; i >= 0; i--) {
    const u = P.v(topo, i)
    let best = 0
    for (let j = P.v(fwd.start, u), end = P.v(fwd.start, u + 1); j < end; j++) {
      best = Math.max(best, P.v(longest, P.v(fwd.to, j)) + 1)
    }
    longest[u] = best
  }
  const [depth, seq, seen] = [new Int32Array(n), Array.empty<number>(), new Uint8Array(n)]
  const go = (u: number, dep: number) => {
    ;[seen[u], depth[u]] = [1, dep]
    seq.push(u)
    const next: Array<number> = []
    for (let j = P.v(fwd.start, u), end = P.v(fwd.start, u + 1); j < end; j++) {
      const t = P.v(fwd.to, j)
      if (!seen[t]) next.push(t)
    }
    let trunk = next[0]
    if (trunk === undefined) return
    for (const t of next) if (P.v(longest, t) > P.v(longest, trunk)) trunk = t
    const leaves = next.length > 1 && longest[trunk] === 0
    for (const t of next) if ((leaves || t !== trunk) && !seen[t]) go(t, dep + 1)
    if (!leaves && !seen[trunk]) go(trunk, dep)
  }
  for (let u = 0; u < n; u++) if (indeg[u] === 0 && !seen[u]) go(u, 0)
  for (let u = 0; u < n; u++) if (!seen[u]) go(u, 0)
  const at = new Int32Array(n)
  Array.forEach(seq, (u, i) => (at[u] = i))
  const sorted = topoSort(n, fwd, Int32Array.from(indeg), (u) => P.v(at, u), false)
  const out = sorted.length === n ? sorted : seq
  for (const r of graph.rules) if (r._tag === "Order") P.reorder(out, P.members(r.targets, index))
  return { seq: out, depth }
}

const groupOf = (graph: Graph, groupIx: Index, id: string) => graph.groups[groupIx.get(id) ?? -1]

const cluster = (list: ReadonlyArray<number>, level: number, chains: ReadonlyArray<ReadonlyArray<string>>) => {
  const [out, done] = [Array.empty<number>(), new Set<string>()]
  for (const u of list) {
    const g = chains[u]?.[level]
    if (g === undefined) out.push(u)
    else if (!done.has(g)) {
      done.add(g)
      out.push(...cluster(Array.filter(list, (w) => chains[w]?.[level] === g), level + 1, chains))
    }
  }
  return out
}

interface Ctx {
  readonly graph: Graph
  readonly spacing: Layout.Spacing
  readonly index: Index
  readonly groupIx: Index
  readonly size: ReturnType<typeof P.sizes>
  readonly order: ReadonlyArray<number>
  readonly depth: Int32Array
  readonly chains: ReadonlyArray<ReadonlyArray<string>>
}

/** Positions down the column; group cards open and close around their stops. */
const column = ({ chains, depth, graph, groupIx, index, order, size: { h, w }, spacing }: Ctx) => {
  const n = graph.nodes.length
  const group = (id: string) => groupOf(graph, groupIx, id)
  const [x, y, labelTop, above] = [new Float64Array(n), new Float64Array(n), new Float64Array(n), new Float64Array(n)]
  const [indent, gap] = [Math.max(16, spacing.edge * 2), Math.max(12, spacing.rank / 2)]
  const [groups, seen, slotOf] = [
    new Float64Array(graph.groups.length * 4),
    new Uint8Array(graph.groups.length),
    new Map<number, number>()
  ]
  Array.forEach(graph.edges, (e, k) => {
    const [a, b] = [index.get(e.from), index.get(e.to)]
    if (a !== undefined && b !== undefined && a !== b && (e.label?.height ?? 0) > 0) {
      slotOf.set(k, P.v(above, b))
      above[b] = P.v(above, b) + (e.label?.height ?? 0) + 4
    }
  })
  let [cursor, open]: [number, Array<string>] = [0, []]
  const close = (keep: number) => {
    for (let j = open.length - 1; j >= keep; j--) {
      const id = open[j] ?? ""
      const i = groupIx.get(id)
      cursor += (group(id)?.padding ?? 0) - gap
      if (i !== undefined) groups[i * 4 + 3] = cursor
      cursor += gap
    }
    open = open.slice(0, keep)
  }
  for (const u of order) {
    const chain = chains[u] ?? []
    let keep = 0
    while (keep < open.length && open[keep] === chain[keep]) keep++
    close(keep)
    for (const id of chain.slice(keep)) {
      const [g, i] = [group(id), groupIx.get(id)]
      if (i !== undefined) {
        seen[i] = 1
        groups.set([Infinity, cursor, 0, cursor], i * 4)
      }
      cursor += (g?.padding ?? 0) + (g?.label === undefined ? 0 : g.label.height + 4)
      open.push(id)
    }
    const lx = P.v(depth, u) * indent + Array.reduce(open, 0, (s, id) => s + (group(id)?.padding ?? 0))
    ;[labelTop[u], cursor] = [cursor, cursor + P.v(above, u)]
    ;[x[u], y[u]] = [lx + P.v(w, u) / 2, cursor + P.v(h, u) / 2]
    for (const id of open) {
      const i = groupIx.get(id)
      if (i !== undefined) {
        groups[i * 4] = Math.min(groups[i * 4] ?? Infinity, lx)
        groups[i * 4 + 2] = Math.max(P.v(groups, i * 4 + 2), lx + P.v(w, u))
      }
    }
    cursor += P.v(h, u) + gap
  }
  close(0)
  Array.forEach(graph.groups, (g, i) => {
    if (!seen[i]) return
    const [l, t, r, b] = [P.v(groups, i * 4), P.v(groups, i * 4 + 1), P.v(groups, i * 4 + 2), P.v(groups, i * 4 + 3)]
    const nest = Option.match(Array.findFirst(order, (u) => chains[u]?.includes(g.id) === true), {
      onNone: () => 0,
      onSome: (u) => chains[u]?.indexOf(g.id) ?? 0
    })
    const lx = Math.max(0, l - g.padding)
    const rx = Math.max(r, lx + g.padding * 2 + (g.label?.width ?? 0)) + g.padding * (nest + 1)
    groups.set([lx, t, rx - lx, b - t], i * 4)
  })
  return { x, y, groups, labelTop, slotOf, height: Math.max(0, cursor - gap) }
}

/** Routes: next stop straight down, branches stepping in, and the rest on bundled lanes left of passed stops. */
const routes = ({ graph, index, order, size: { h, w } }: Ctx, c: ReturnType<typeof column>) => {
  const { x, y } = c
  const pos = new Int32Array(graph.nodes.length)
  Array.forEach(order, (u, i) => (pos[u] = i))
  const [ax, ay] = [
    (u: number) => P.v(x, u) - P.v(w, u) / 2 + ANCHOR,
    (u: number) => P.v(y, u) - P.v(h, u) / 2 + ANCHOR
  ]
  const [labels, right] = [
    new Float64Array(graph.edges.length * 2).fill(NaN),
    Float64Array.from(x, (cx, u) => cx + P.v(w, u) / 2)
  ]
  Array.forEach(graph.edges, (e, k) => {
    const [b, slot] = [index.get(e.to), c.slotOf.get(k)]
    if (b === undefined || slot === undefined || e.label === undefined) return
    labels[k * 2] = ax(b) + ANCHOR + 4 + e.label.width / 2
    labels[k * 2 + 1] = P.v(c.labelTop, b) + slot + (e.label.height + 4) / 2
    right[b] = Math.max(P.v(right, b), ax(b) + ANCHOR + 4 + e.label.width)
  })
  const spans = (u: number, at: number) =>
    Number.between(at, { minimum: P.v(x, u) - P.v(w, u) / 2 - 1, maximum: P.v(right, u) + 1 })
  type Leg = readonly [k: number, x0: number, y0: number, under: number, x1: number, y1: number]
  const bundles = new Map<number, { reach: number; lo: number; hi: number; lines: Array<Leg> }>()
  const out = Array.map(graph.edges, (e, k) => {
    const [a, b] = [index.get(e.from), index.get(e.to)]
    if (a === undefined || b === undefined) return P.NONE
    const [x0, y0, x1, y1] = [ax(a), ay(a), ax(b), ay(b)]
    if (a === b) return Float64Array.of(x0 - 6, y0, x0 - 26, y0 - 14, x0 - 26, y0 + 14, x0 - 6, y0 + 4)
    const between = order.slice(Math.min(P.v(pos, a), P.v(pos, b)) + 1, Math.max(P.v(pos, a), P.v(pos, b)))
    const blocked = Array.some(between, (u) => spans(u, x0))
    if (y1 > y0 && Math.abs(x1 - x0) < 1 && !blocked) return P.straight(x0, y0 + 6, x1, y1 - 6)
    if (y1 > y0 && x1 > x0 && !blocked) return Float64Array.of(x0, y0 + 6, x0, y1, x0, y1, x1 - 6, y1)
    if (y1 > y0 && x1 < x0 && !Array.some(between, (u) => spans(u, x1) || spans(u, x0))) {
      const mid = (y0 + y1) / 2
      return Float64Array.of(x0, y0 + 6, x0, mid, x1, mid, x1, y1 - 6)
    }
    const [under, reach] = [
      P.v(y, a) + P.v(h, a) / 2 + 4,
      Array.reduce(between, Math.min(x0, x1), (m, u) => Math.min(m, ax(u))) - LANE
    ]
    const lane = bundles.get(b) ?? { reach, lo: under, hi: under, lines: [] }
    ;[lane.reach, lane.lo, lane.hi] = [
      Math.min(lane.reach, reach),
      Math.min(lane.lo, under, y1),
      Math.max(lane.hi, under, y1)
    ]
    lane.lines.push([k, x0, y0, under, x1, y1])
    bundles.set(b, lane)
    return P.NONE
  })
  const held: Array<readonly [number, number, number]> = []
  for (const lane of [...bundles.values()].sort((p, q) => p.hi - p.lo - (q.hi - q.lo) || p.lo - q.lo)) {
    const beside = Array.map(Array.filter(held, ([, lo, hi]) => lo <= lane.hi && lane.lo <= hi), ([qx]) => qx).sort(
      Order.flip(Number.Order)
    )
    let lx = lane.reach
    for (const qx of beside) {
      if (qx <= lx - 3) break
      if (qx < lx + 3) lx -= 6
    }
    held.push([lx, lane.lo, lane.hi])
    for (const [k, x0, y0, under, x1, y1] of lane.lines) {
      out[k] = P.rounded([[x0, y0 + 6], [x0, under], [lx, under], [lx, y1], [x1 - 6, y1]], 4)
    }
  }
  return { routes: out, labels }
}

const place = (graph: Graph, spacing: Layout.Spacing): Layout.Placed => {
  const n = graph.nodes.length
  if (n === 0) return P.empty(graph)
  const index = P.indexOf(graph)
  const [gt, size, { depth, seq }] = [P.groupTree(graph, index), P.sizes(graph, index), walk(graph, index)]
  const chains = Array.map(graph.nodes, (node) => gt.chainOf(node.id).slice(0, -1).reverse())
  const ctx: Ctx = { graph, spacing, index, groupIx: gt.groupIx, size, order: cluster(seq, 0, chains), depth, chains }
  const c = column(ctx)
  const { labels, routes: lines } = routes(ctx, c)
  const { groups, x } = c
  let width = 0
  for (let u = 0; u < n; u++) width = Math.max(width, P.v(x, u) + P.v(size.w, u) / 2)
  for (let i = 0; i < graph.groups.length; i++) width = Math.max(width, P.v(groups, i * 4) + P.v(groups, i * 4 + 2))
  Array.forEach(graph.edges, (e, k) => {
    const lx = labels[k * 2] ?? NaN
    if (!globalThis.Number.isNaN(lx)) width = Math.max(width, lx + (e.label?.width ?? 0) / 2)
  })
  let [minX, height] = [0, c.height]
  for (const r of lines) {
    for (let i = 0; i < r.length; i += 2) [minX, height] = [Math.min(minX, P.v(r, i)), Math.max(height, P.v(r, i + 1))]
  }
  if (minX < 0) {
    P.moveFlat(x, -minX, 0, 1)
    for (const r of lines) P.moveFlat(r, -minX, 0)
    for (let i = 0; i < graph.groups.length; i++) {
      if (P.v(groups, i * 4 + 2) > 0) groups[i * 4] = P.v(groups, i * 4) - minX
    }
    P.moveFlat(labels, -minX, 0)
    width -= minX
  }
  return { width, height, x, y: c.y, routes: lines, groups, unmet: [], labels }
}

/** The rail; it lays out groups as cards itself, so the composer runs it flat. */
export const rail: Layout.Engine = {
  name: "rail",
  honors: ["Order", "Nudge"],
  run: (graph, spacing) => P.once(graph, () => place(graph, spacing))
}
