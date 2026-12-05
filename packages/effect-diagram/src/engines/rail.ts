/**
 * The phone rail: one column of stops in reading order (longest path as trunk, branches indented), groups as cards,
 * edge labels above the stop they lead to, and non-straight edges bundled onto left lanes. Honours Order and Nudge.
 */
import * as P from "../internal/place.ts"
import type * as Layout from "../Layout.ts"

type Graph = Layout.Graph
type Index = ReadonlyMap<string, number>

/** Where the rail's line meets a stop: this far in from the stop's left and top edges. */
export const RAIL_ANCHOR = 10
const LANE = 14

/** Stops in reading order and their indent: back edges out by DFS, longest path from each root as the trunk. */
const walk = (graph: Graph, index: Index): { readonly seq: Array<number>; readonly depth: Int32Array } => {
  const [n, succ] = [graph.nodes.length, P.adjOf(graph, index, false)]
  const [dag, state, indeg, longest] = [
    Array.from({ length: n }, (): Array<number> => []),
    new Uint8Array(n),
    new Int32Array(n),
    new Int32Array(n).fill(-1)
  ]
  const dfs = (u: number) => {
    state[u] = 1
    for (const t of succ[u] ?? []) {
      if (state[t] === 1) continue
      dag[u]?.push(t)
      indeg[t] = P.v(indeg, t) + 1
      if (state[t] === 0) dfs(t)
    }
    state[u] = 2
  }
  for (let u = 0; u < n; u++) if (state[u] === 0) dfs(u)
  const down = (u: number): number => {
    if (P.v(longest, u) >= 0) return P.v(longest, u)
    let best = 0
    for (const t of dag[u] ?? []) best = Math.max(best, down(t) + 1)
    return (longest[u] = best)
  }
  for (let u = 0; u < n; u++) down(u)
  const [depth, seq, seen] = [new Int32Array(n), new Array<number>(), new Uint8Array(n)]
  const go = (u: number, d: number) => {
    ;[seen[u], depth[u]] = [1, d]
    seq.push(u)
    const next = (dag[u] ?? []).filter((t) => !seen[t])
    let trunk = next[0]
    if (trunk === undefined) return
    for (const t of next) if (P.v(longest, t) > P.v(longest, trunk)) trunk = t
    const leaves = next.length > 1 && longest[trunk] === 0
    for (const t of next) if ((leaves || t !== trunk) && !seen[t]) go(t, d + 1)
    if (!leaves && !seen[trunk]) go(trunk, d)
  }
  for (let u = 0; u < n; u++) if (indeg[u] === 0 && !seen[u]) go(u, 0)
  for (let u = 0; u < n; u++) if (!seen[u]) go(u, 0)
  const topoStable = () => {
    const [at, left] = [new Int32Array(n), Int32Array.from(indeg)]
    seq.forEach((u, i) => (at[u] = i))
    const [ready, sorted] = [seq.filter((u) => left[u] === 0), new Array<number>()]
    while (ready.length > 0) {
      let best = 0
      for (let i = 1; i < ready.length; i++) if (P.v(at, P.v(ready, i)) < P.v(at, P.v(ready, best))) best = i
      const u = ready.splice(best, 1)[0] ?? 0
      sorted.push(u)
      for (const t of dag[u] ?? []) if ((left[t] = P.v(left, t) - 1) === 0) ready.push(t)
    }
    if (sorted.length === n) seq.splice(0, n, ...sorted)
  }
  topoStable()
  for (const r of graph.rules) if (r._tag === "Order") P.reorder(seq, P.members(r.targets, index))
  return { seq, depth }
}

const groupOf = (graph: Graph, groupIx: Index, id: string) => graph.groups[groupIx.get(id) ?? -1]

const cluster = (list: ReadonlyArray<number>, level: number, chains: ReadonlyArray<ReadonlyArray<string>>) => {
  const [out, done] = [new Array<number>(), new Set<string>()]
  for (const u of list) {
    const g = chains[u]?.[level]
    if (g === undefined) out.push(u)
    else if (!done.has(g)) {
      done.add(g)
      out.push(...cluster(list.filter((w) => chains[w]?.[level] === g), level + 1, chains))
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
  graph.edges.forEach((e, k) => {
    const [a, b] = [index.get(e.from), index.get(e.to)]
    if (a !== undefined && b !== undefined && a !== b && (e.label?.height ?? 0) > 0) {
      slotOf.set(k, P.v(above, b))
      above[b] = P.v(above, b) + (e.label?.height ?? 0) + 4
    }
  })
  let [cursor, open]: [number, Array<string>] = [0, []]
  const close = (keep: number) => {
    for (let j = open.length - 1; j >= keep; j--) {
      const [id, i] = [open[j] ?? "", groupIx.get(open[j] ?? "")]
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
    const lx = P.v(depth, u) * indent + open.reduce((s, id) => s + (group(id)?.padding ?? 0), 0)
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
  graph.groups.forEach((g, i) => {
    if (!seen[i]) return
    const [l, t, r, b] = [P.v(groups, i * 4), P.v(groups, i * 4 + 1), P.v(groups, i * 4 + 2), P.v(groups, i * 4 + 3)]
    const first = order.find((u) => chains[u]?.includes(g.id))
    const nest = first === undefined ? 0 : chains[first]?.indexOf(g.id) ?? 0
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
  order.forEach((u, i) => (pos[u] = i))
  const [ax, ay] = [
    (u: number) => P.v(x, u) - P.v(w, u) / 2 + RAIL_ANCHOR,
    (u: number) => P.v(y, u) - P.v(h, u) / 2 + RAIL_ANCHOR
  ]
  const [labels, right] = [
    new Float64Array(graph.edges.length * 2).fill(NaN),
    Float64Array.from(x, (cx, u) => cx + P.v(w, u) / 2)
  ]
  graph.edges.forEach((e, k) => {
    const [b, slot] = [index.get(e.to), c.slotOf.get(k)]
    if (b === undefined || slot === undefined || e.label === undefined) return
    labels[k * 2] = ax(b) + RAIL_ANCHOR + 4 + e.label.width / 2
    labels[k * 2 + 1] = P.v(c.labelTop, b) + slot + (e.label.height + 4) / 2
    right[b] = Math.max(P.v(right, b), ax(b) + RAIL_ANCHOR + 4 + e.label.width)
  })
  const spans = (u: number, at: number) => at >= P.v(x, u) - P.v(w, u) / 2 - 1 && at <= P.v(right, u) + 1
  type Leg = readonly [k: number, x0: number, y0: number, under: number, x1: number, y1: number]
  const bundles = new Map<number, { reach: number; lo: number; hi: number; lines: Array<Leg> }>()
  const out = graph.edges.map((e, k) => {
    const [a, b] = [index.get(e.from), index.get(e.to)]
    if (a === undefined || b === undefined) return P.NONE
    const [x0, y0, x1, y1] = [ax(a), ay(a), ax(b), ay(b)]
    if (a === b) return Float64Array.of(x0 - 6, y0, x0 - 26, y0 - 14, x0 - 26, y0 + 14, x0 - 6, y0 + 4)
    const between = order.slice(Math.min(P.v(pos, a), P.v(pos, b)) + 1, Math.max(P.v(pos, a), P.v(pos, b)))
    const blocked = between.some((u) => spans(u, x0))
    if (y1 > y0 && Math.abs(x1 - x0) < 1 && !blocked) return P.straight(x0, y0 + 6, x1, y1 - 6)
    if (y1 > y0 && x1 > x0 && !blocked) return Float64Array.of(x0, y0 + 6, x0, y1, x0, y1, x1 - 6, y1)
    if (y1 > y0 && x1 < x0 && !between.some((u) => spans(u, x1) || spans(u, x0))) {
      const mid = (y0 + y1) / 2
      return Float64Array.of(x0, y0 + 6, x0, mid, x1, mid, x1, y1 - 6)
    }
    const [under, reach] = [
      P.v(y, a) + P.v(h, a) / 2 + 4,
      between.reduce((m, u) => Math.min(m, ax(u)), Math.min(x0, x1)) - LANE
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
    const beside = held.filter(([, lo, hi]) => lo <= lane.hi && lane.lo <= hi).map(([qx]) => qx).sort((p, q) => q - p)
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
  const [index, groupIx] = [P.indexOf(graph), new Map(graph.groups.map((g, i) => [g.id, i] as const))]
  const [size, { depth, seq }] = [P.sizes(graph, index), walk(graph, index)]
  const chains = graph.nodes.map((node) => {
    const out: Array<string> = []
    for (
      let g = node.group;
      g !== undefined && groupIx.has(g) && !out.includes(g);
      g = groupOf(graph, groupIx, g)?.parent
    ) {
      out.unshift(g)
    }
    return out
  })
  const ctx: Ctx = { graph, spacing, index, groupIx, size, order: cluster(seq, 0, chains), depth, chains }
  const c = column(ctx)
  const { labels, routes: lines } = routes(ctx, c)
  const { groups, x } = c
  let width = 0
  for (let u = 0; u < n; u++) width = Math.max(width, P.v(x, u) + P.v(size.w, u) / 2)
  for (let i = 0; i < graph.groups.length; i++) width = Math.max(width, P.v(groups, i * 4) + P.v(groups, i * 4 + 2))
  graph.edges.forEach((e, k) => {
    const lx = labels[k * 2] ?? NaN
    if (!Number.isNaN(lx)) width = Math.max(width, lx + (e.label?.width ?? 0) / 2)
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
