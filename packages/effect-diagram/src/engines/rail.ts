/**
 * The phone rail: one column of stops in reading order (the longest path is the trunk, branches indented under
 * the stop they leave), groups kept together as cards, a line's label just above the stop it leads to, and each line
 * that cannot run straight down on a lane left of the stops it passes, clear of their words. Honours Order and Nudge.
 */
import { empty, indexOf, members, once, reorder, sizes, straight } from "../internal/place.ts"
import type * as Layout from "../Layout.ts"

type Graph = Layout.Graph
type Index = ReadonlyMap<string, number>

/** Where the rail's line meets a stop: this far in from the stop's left and top edges. */
export const RAIL_ANCHOR = 10

/** Stops in reading order and their indent: back edges out by DFS, the longest path from each root as the trunk. */
const walk = (graph: Graph, index: Index): { readonly seq: Array<number>; readonly depth: Int32Array } => {
  const n = graph.nodes.length
  const succ: Array<Array<number>> = graph.nodes.map(() => [])
  for (const e of graph.edges) {
    const [a, b] = [index.get(e.from), index.get(e.to)]
    if (a !== undefined && b !== undefined && a !== b) succ[a]?.push(b)
  }
  const state = new Uint8Array(n)
  const dag: Array<Array<number>> = graph.nodes.map(() => [])
  const dfs = (v: number) => {
    state[v] = 1
    for (const t of succ[v] ?? []) {
      if (state[t] === 1) continue
      dag[v]?.push(t)
      if (state[t] === 0) dfs(t)
    }
    state[v] = 2
  }
  for (let v = 0; v < n; v++) if (state[v] === 0) dfs(v)
  const indeg = new Int32Array(n)
  for (const list of dag) for (const t of list) indeg[t] = (indeg[t] ?? 0) + 1
  const longest = new Int32Array(n).fill(-1)
  const down = (v: number): number => {
    if ((longest[v] ?? 0) >= 0) return longest[v] ?? 0
    longest[v] = 0
    let best = 0
    for (const t of dag[v] ?? []) best = Math.max(best, down(t) + 1)
    longest[v] = best
    return best
  }
  for (let v = 0; v < n; v++) down(v)
  const depth = new Int32Array(n)
  const seq: Array<number> = []
  const seen = new Uint8Array(n)
  const go = (v: number, d: number) => {
    seen[v] = 1
    depth[v] = d
    seq.push(v)
    const next = (dag[v] ?? []).filter((t) => !seen[t])
    let trunk = next[0]
    if (trunk === undefined) return
    for (const t of next) if ((longest[t] ?? 0) > (longest[trunk] ?? 0)) trunk = t
    // A fan-out to leaves ends the rail: every leaf is a branch.
    const leaves = next.length > 1 && longest[trunk] === 0
    for (const t of next) if ((leaves || t !== trunk) && !seen[t]) go(t, d + 1)
    if (!leaves && !seen[trunk]) go(trunk, d)
  }
  for (let v = 0; v < n; v++) if (indeg[v] === 0 && !seen[v]) go(v, 0)
  for (let v = 0; v < n; v++) if (!seen[v]) go(v, 0)
  // Every line runs down the rail: a stable topological order of the walk (a stop waits for all it comes from).
  const at = new Int32Array(n)
  seq.forEach((v, i) => (at[v] = i))
  const left = Int32Array.from(indeg)
  const ready = seq.filter((v) => left[v] === 0)
  const sorted: Array<number> = []
  while (ready.length > 0) {
    let best = 0
    for (let i = 1; i < ready.length; i++) if ((at[ready[i] ?? 0] ?? 0) < (at[ready[best] ?? 0] ?? 0)) best = i
    const v = ready.splice(best, 1)[0] ?? 0
    sorted.push(v)
    for (const t of dag[v] ?? []) {
      left[t] = (left[t] ?? 0) - 1
      if (left[t] === 0) ready.push(t)
    }
  }
  if (sorted.length === n) seq.splice(0, n, ...sorted)
  for (const r of graph.rules) if (r._tag === "Order") reorder(seq, members(r.targets, index))
  return { seq, depth }
}

/** Each stop's chain of groups, outermost first. */
const chainsOf = (graph: Graph, groupIx: Index): Array<Array<string>> =>
  graph.nodes.map((node) => {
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

const groupOf = (graph: Graph, groupIx: Index, id: string) => graph.groups[groupIx.get(id) ?? -1]

/** Groups kept together: each group's stops follow its first one, nested groups likewise. */
const cluster = (list: ReadonlyArray<number>, level: number, chains: ReadonlyArray<ReadonlyArray<string>>) => {
  const out: Array<number> = []
  const done = new Set<string>()
  for (const v of list) {
    const g = chains[v]?.[level]
    if (g === undefined) out.push(v)
    else if (!done.has(g)) {
      done.add(g)
      out.push(...cluster(list.filter((u) => chains[u]?.[level] === g), level + 1, chains))
    }
  }
  return out
}

interface Column {
  readonly x: Float64Array
  readonly y: Float64Array
  readonly groups: Float64Array
  /** Per stop: the top of the room made above it for the labels of the lines it receives. */
  readonly labelTop: Float64Array
  /** Per labelled line: its label's offset in that room. */
  readonly slotOf: ReadonlyMap<number, number>
  readonly height: number
}

/** Positions down the column; group cards open and close around their stops. */
const column = (
  graph: Graph,
  spacing: Layout.Spacing,
  index: Index,
  size: ReturnType<typeof sizes>,
  order: ReadonlyArray<number>,
  depth: Int32Array,
  chains: ReadonlyArray<ReadonlyArray<string>>
): Column => {
  const n = graph.nodes.length
  const { h, w } = size
  const groupIx = new Map(graph.groups.map((g, i) => [g.id, i] as const))
  const group = (id: string) => groupOf(graph, groupIx, id)
  const [x, y, labelTop, above] = [new Float64Array(n), new Float64Array(n), new Float64Array(n), new Float64Array(n)]
  const indent = Math.max(16, spacing.edge * 2)
  const gap = Math.max(12, spacing.rank / 2)
  const [top, bottom, left, right] = [
    new Map<string, number>(),
    new Map<string, number>(),
    new Map<string, number>(),
    new Map<string, number>()
  ]
  // A line's label sits just above the stop it leads to (r11), in the stop's text column; room is made there.
  const slotOf = new Map<number, number>()
  graph.edges.forEach((e, k) => {
    const [a, b] = [index.get(e.from), index.get(e.to)]
    if (a === undefined || b === undefined || a === b || e.label === undefined || e.label.height <= 0) return
    slotOf.set(k, above[b] ?? 0)
    above[b] = (above[b] ?? 0) + e.label.height + 4
  })
  let cursor = 0
  let open: Array<string> = []
  const close = (keep: number) => {
    for (let j = open.length - 1; j >= keep; j--) {
      const id = open[j] ?? ""
      cursor += (group(id)?.padding ?? 0) - gap
      bottom.set(id, cursor)
      cursor += gap
    }
    open = open.slice(0, keep)
  }
  for (const v of order) {
    const chain = chains[v] ?? []
    let keep = 0
    while (keep < open.length && open[keep] === chain[keep]) keep++
    close(keep)
    for (const id of chain.slice(keep)) {
      const g = group(id)
      top.set(id, cursor)
      cursor += (g?.padding ?? 0) + (g?.label === undefined ? 0 : g.label.height + 4)
      open.push(id)
    }
    const lx = (depth[v] ?? 0) * indent + open.reduce((s, id) => s + (group(id)?.padding ?? 0), 0)
    labelTop[v] = cursor
    cursor += above[v] ?? 0
    x[v] = lx + (w[v] ?? 0) / 2
    y[v] = cursor + (h[v] ?? 0) / 2
    for (const id of open) {
      left.set(id, Math.min(left.get(id) ?? Infinity, lx))
      right.set(id, Math.max(right.get(id) ?? 0, lx + (w[v] ?? 0)))
    }
    cursor += (h[v] ?? 0) + gap
  }
  close(0)
  const groups = new Float64Array(graph.groups.length * 4)
  graph.groups.forEach((g, i) => {
    const t = top.get(g.id)
    if (t === undefined) return
    const first = order.find((v) => chains[v]?.includes(g.id))
    const nest = first === undefined ? 0 : chains[first]?.indexOf(g.id) ?? 0
    const lx = Math.max(0, (left.get(g.id) ?? 0) - g.padding)
    const rx = Math.max(right.get(g.id) ?? 0, lx + g.padding * 2 + (g.label?.width ?? 0)) + g.padding * (nest + 1)
    groups.set([lx, t, rx - lx, (bottom.get(g.id) ?? t) - t], i * 4)
  })
  return { x, y, groups, labelTop, slotOf, height: Math.max(0, cursor - gap) }
}

/**
 * Square corners as cubics: straight between the points, each corner rounded `r` px (less where a side is short). A
 * drawing that squares lines puts each corner back where it was.
 */
const squared = (pts: ReadonlyArray<readonly [number, number]>, r: number): Float64Array => {
  const [s = [0, 0], t = [0, 0]] = [pts[0], pts.at(-1)]
  const out: Array<number> = [s[0], s[1]]
  const to = (qx: number, qy: number) => {
    const [px = 0, py = 0] = out.slice(-2)
    out.push(px + (qx - px) / 3, py + (qy - py) / 3, px + (2 * (qx - px)) / 3, py + (2 * (qy - py)) / 3, qx, qy)
  }
  for (let i = 1; i + 1 < pts.length; i++) {
    const [[px, py] = s, [cx, cy] = s, [nx, ny] = t] = [pts[i - 1], pts[i], pts[i + 1]]
    const [d0, d1] = [Math.hypot(cx - px, cy - py), Math.hypot(nx - cx, ny - cy)]
    const k = Math.min(r, d0 / 2, d1 / 2)
    if (!(k > 0)) {
      to(cx, cy)
      continue
    }
    const [ex, ey, fx, fy] = [
      cx + ((px - cx) * k) / d0,
      cy + ((py - cy) * k) / d0,
      cx + ((nx - cx) * k) / d1,
      cy + ((ny - cy) * k) / d1
    ]
    to(ex, ey)
    out.push(ex + (cx - ex) * 0.55, ey + (cy - ey) * 0.55, fx + (cx - fx) * 0.55, fy + (cy - fy) * 0.55, fx, fy)
  }
  to(t[0], t[1])
  return Float64Array.from(out)
}

/** A lane's first track: this far left of the dots it passes; each further track 6 px further out. */
const LANE = 14

/**
 * Routes: the next stop straight down the rail, branches stepping in, and the rest on lanes left of every stop they
 * pass, so no line crosses a stop's dot, its words or the labels above it: out of the stop downward, left in the gap
 * under it, along the lane and in from the left. A stop's lines share one lane.
 */
const routes = (
  graph: Graph,
  index: Index,
  size: ReturnType<typeof sizes>,
  order: ReadonlyArray<number>,
  c: Column
) => {
  const { h, w } = size
  const { x, y } = c
  const pos = new Int32Array(graph.nodes.length)
  order.forEach((v, i) => (pos[v] = i))
  const ax = (v: number) => (x[v] ?? 0) - (w[v] ?? 0) / 2 + RAIL_ANCHOR
  const ay = (v: number) => (y[v] ?? 0) - (h[v] ?? 0) / 2 + RAIL_ANCHOR
  const labels = new Float64Array(graph.edges.length * 2).fill(NaN)
  // A stop's right end: its words, or a label above it that reaches further.
  const right = Float64Array.from(x, (cx, v) => cx + (w[v] ?? 0) / 2)
  graph.edges.forEach((e, k) => {
    const b = index.get(e.to)
    if (b === undefined || c.slotOf.get(k) === undefined || e.label === undefined) return
    labels[k * 2] = ax(b) + RAIL_ANCHOR + 4 + e.label.width / 2
    labels[k * 2 + 1] = (c.labelTop[b] ?? 0) + (c.slotOf.get(k) ?? 0) + (e.label.height + 4) / 2
    right[b] = Math.max(right[b] ?? 0, ax(b) + RAIL_ANCHOR + 4 + e.label.width)
  })
  const spans = (u: number, at: number) => at >= (x[u] ?? 0) - (w[u] ?? 0) / 2 - 1 && at <= (right[u] ?? 0) + 1
  // The lines into one stop share its lane, joining it where they leave their stops: every way along it ends there.
  const bundles = new Map<number, {
    reach: number
    lo: number
    hi: number
    lines: Array<{ k: number; from: readonly [number, number, number]; to: readonly [number, number] }>
  }>()
  const out = graph.edges.map((e, k) => {
    const [a, b] = [index.get(e.from), index.get(e.to)]
    if (a === undefined || b === undefined) return new Float64Array(0)
    const [x0, y0, x1, y1] = [ax(a), ay(a), ax(b), ay(b)]
    if (a === b) return Float64Array.of(x0 - 6, y0, x0 - 26, y0 - 14, x0 - 26, y0 + 14, x0 - 6, y0 + 4)
    // A stop between the two whose dot, words or labels span the line's x blocks the straight way down.
    const between = order.slice(Math.min(pos[a] ?? 0, pos[b] ?? 0) + 1, Math.max(pos[a] ?? 0, pos[b] ?? 0))
    const blocked = between.some((u) => spans(u, x0))
    if (y1 > y0 && Math.abs(x1 - x0) < 1 && !blocked) return straight(x0, y0 + 6, x1, y1 - 6)
    if (y1 > y0 && x1 > x0 && !blocked) return Float64Array.of(x0, y0 + 6, x0, y1, x0, y1, x1 - 6, y1)
    if (y1 > y0 && x1 < x0 && !between.some((u) => spans(u, x1) || spans(u, x0))) {
      // Back out to an outer rail: an S-bend between the two lines.
      const mid = (y0 + y1) / 2
      return Float64Array.of(x0, y0 + 6, x0, mid, x1, mid, x1, y1 - 6)
    }
    // Out of the stop downward into the gap under it, then along a lane left of every dot it passes.
    const under = (y[a] ?? 0) + (h[a] ?? 0) / 2 + 4
    const reach = between.reduce((m, u) => Math.min(m, ax(u)), Math.min(x0, x1)) - LANE
    const lane = bundles.get(b) ?? { reach, lo: under, hi: under, lines: [] }
    lane.reach = Math.min(lane.reach, reach)
    lane.lo = Math.min(lane.lo, under, y1)
    lane.hi = Math.max(lane.hi, under, y1)
    lane.lines.push({ k, from: [x0, y0, under], to: [x1, y1] })
    bundles.set(b, lane)
    return new Float64Array(0)
  })
  // Each lane on the innermost track left of its reach that no lane beside it holds, the shortest first.
  const held: Array<{ x: number; lo: number; hi: number }> = []
  for (const lane of [...bundles.values()].sort((p, q) => p.hi - p.lo - (q.hi - q.lo) || p.lo - q.lo)) {
    const beside = held.filter((q) => q.lo <= lane.hi && lane.lo <= q.hi).map((q) => q.x).sort((p, q) => q - p)
    let lx = lane.reach
    for (const qx of beside) {
      if (qx <= lx - 3) break
      if (qx < lx + 3) lx -= 6
    }
    held.push({ x: lx, lo: lane.lo, hi: lane.hi })
    for (const { from: [x0, y0, under], k, to: [x1, y1] } of lane.lines) {
      out[k] = squared([[x0, y0 + 6], [x0, under], [lx, under], [lx, y1], [x1 - 6, y1]], 4)
    }
  }
  return { routes: out, labels }
}

const place = (graph: Graph, spacing: Layout.Spacing): Layout.Placed => {
  const n = graph.nodes.length
  if (n === 0) return empty(graph)
  const index = indexOf(graph)
  const size = sizes(graph, index)
  const { depth, seq } = walk(graph, index)
  const chains = chainsOf(graph, new Map(graph.groups.map((g, i) => [g.id, i] as const)))
  const order = cluster(seq, 0, chains)
  const c = column(graph, spacing, index, size, order, depth, chains)
  const { labels, routes: lines } = routes(graph, index, size, order, c)
  const { groups, x } = c
  let width = 0
  for (let v = 0; v < n; v++) width = Math.max(width, (x[v] ?? 0) + (size.w[v] ?? 0) / 2)
  for (let i = 0; i < graph.groups.length; i++) width = Math.max(width, (groups[i * 4] ?? 0) + (groups[i * 4 + 2] ?? 0))
  graph.edges.forEach((e, k) => {
    const lx = labels[k * 2] ?? NaN
    if (!Number.isNaN(lx)) width = Math.max(width, lx + (e.label?.width ?? 0) / 2)
  })
  // A lane leaves its stop into the gap under it: under the last stop, that is past the column's foot.
  let [minX, height] = [0, c.height]
  for (const r of lines) {
    for (let i = 0; i < r.length; i += 2) [minX, height] = [Math.min(minX, r[i] ?? 0), Math.max(height, r[i + 1] ?? 0)]
  }
  if (minX < 0) {
    for (let v = 0; v < n; v++) x[v] = (x[v] ?? 0) - minX
    for (const r of lines) for (let i = 0; i < r.length; i += 2) r[i] = (r[i] ?? 0) - minX
    for (let i = 0; i < graph.groups.length; i++) {
      if ((groups[i * 4 + 2] ?? 0) > 0) groups[i * 4] = (groups[i * 4] ?? 0) - minX
    }
    for (let k = 0; k < graph.edges.length; k++) labels[k * 2] = (labels[k * 2] ?? 0) - minX
    width -= minX
  }
  return { width, height, x, y: c.y, routes: lines, groups, unmet: [], labels }
}

/** The rail; it lays out groups as cards itself, so the composer runs it flat. */
export const rail: Layout.Engine = {
  name: "rail",
  honors: ["Order", "Nudge"],
  run: (graph, spacing) => once(graph, () => place(graph, spacing))
}
