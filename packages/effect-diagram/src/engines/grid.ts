/**
 * The grid engine, today's architecture placer ported. Every part takes a cell and every group a solid rectangle of
 * cells laid out innermost first. Lines with `Port` rules and `Align` rules drive relative cell placement; sets are
 * shelf-packed; columns and rows size to their parts plus group insets and captions; lines whose square route would
 * cross a part route along the inter-cell gaps with fewest turns. Honours Pin, Order, Align, Port, Group, Size.
 */
import * as P from "../internal/place.ts"
import type * as Layout from "../Layout.ts"

type Vec = readonly [number, number]
type Pt = readonly [number, number]
type Box4 = readonly [number, number, number, number]
type Link = readonly [a: number, b: number, sa: Vec, sb: Vec, ia: number, ib: number]

const key = (x: number, y: number): number => (x + 2 ** 20) * 2 ** 21 + y + 2 ** 20
const rank = (values: Iterable<number>): Map<number, number> =>
  new Map([...new Set(values)].sort((p, q) => p - q).map((c, j) => [c, j] as const))

/** Parts (0..N-1) and groups (N..N+G-1) as items in containers (the groups, then the top, G), and their links. */
const treeOf = (graph: Layout.Graph, index: ReadonlyMap<string, number>) => {
  const [N, G] = [graph.nodes.length, graph.groups.length]
  const gIndex = new Map(graph.groups.map((g, i) => [g.id, i] as const))
  const [up, depth] = [new Int32Array(N + G).fill(G), new Int32Array(G + 1)]
  graph.nodes.forEach((n, i) => (up[i] = gIndex.get(n.group ?? "") ?? G))
  graph.groups.forEach((g, i) => (up[N + i] = g.parent === g.id ? G : gIndex.get(g.parent ?? "") ?? G))
  for (let g = 0; g < G; g++) {
    let d = 1
    for (let c = P.v(up, N + g); c !== G && d <= G; c = P.v(up, N + c)) d++
    if (d > G) up[N + g] = G
  }
  for (let g = 0; g < G; g++) {
    for (let c = g; c !== G && P.v(depth, g) <= G; c = P.v(up, N + c)) depth[g] = P.v(depth, g) + 1
  }
  const kids: Array<Array<number>> = Array.from({ length: G + 1 }, () => [])
  for (const i of P.ordered(graph, index)) kids[P.v(up, i)]?.push(i)
  for (let g = 0; g < G; g++) kids[P.v(up, N + g)]?.push(N + g)
  const ruled = new Map(graph.rules.flatMap((r) => (r._tag === "Group" ? [[r.group, r] as const] : [])))
  const directionOf = (c: number): Layout.Direction =>
    c === G ? graph.direction : ruled.get(graph.groups[c]?.id ?? "")?.direction ?? directionOf(P.v(up, N + c))
  const [links, hints, lines] = [
    new Array<Link>(),
    Array.from({ length: N + G }, (): Array<number> => []),
    Array.from({ length: N + G }, (): Array<number> => [])
  ]
  const join = (to: Array<Array<number>>, a: number, b: number, sa: Vec, sb: Vec) => {
    let [ia, ib, ca, cb] = [a, b, P.v(up, a), P.v(up, b)]
    while (ca !== cb) {
      if (P.v(depth, ca) >= P.v(depth, cb)) [ia, ca] = [N + ca, P.v(up, N + ca)]
      else [ib, cb] = [N + cb, P.v(up, N + cb)]
    }
    if (ia === ib) return
    to[ia]?.push(links.length)
    to[ib]?.push(links.length)
    links.push([a, b, sa, sb, ia, ib])
  }
  const addLinks = () => {
    for (const r of graph.rules) {
      if (r._tag !== "Align") continue
      const [m, row] = [P.members(r.targets, index), r.axis === "y"]
      for (let i = 1; i < m.length; i++) {
        join(hints, P.v(m, i - 1), P.v(m, i), row ? [1, 0] : [0, 1], row ? [-1, 0] : [0, -1])
      }
    }
    const sides = P.portSides(graph)
    const way = (id: string, end: string) => {
      const s = sides.get(`${id}\u0000${end}`)
      return s === undefined ? undefined : P.sideVector(s, graph.direction)
    }
    for (const like of [false, true]) {
      for (const e of graph.edges) {
        const [s, t, a, b] = [way(e.id, "from"), way(e.id, "to"), index.get(e.from), index.get(e.to)]
        if (s && t && a !== undefined && b !== undefined && (s[0] === t[0] && s[1] === t[1]) === like) {
          join(lines, a, b, s, t)
        }
      }
    }
  }
  addLinks()
  return { N, G, up, depth, kids, links, hints, lines, directionOf }
}
type Tree = ReturnType<typeof treeOf>

/** Each item's cell in its container, and each group's size in cells: containers innermost first. */
const cellsOf = (t: Tree) => {
  const { N, G, up, depth, kids, links, hints, lines, directionOf } = t
  const [x, y, w, h] = [
    new Int32Array(N + G),
    new Int32Array(N + G),
    new Int32Array(N + G).fill(1),
    new Int32Array(N + G).fill(1)
  ]
  const [done, order, cells] = [new Uint8Array(N + G), new Array<number>(), new Map<number, number>()]
  const anchor = (part: number, item: number): Vec => {
    let [ax, ay] = [0, 0]
    for (let c = part; c !== item && c < N + G; c = N + P.v(up, c)) [ax, ay] = [ax + P.v(x, c), ay + P.v(y, c)]
    return [ax, ay]
  }
  const put = (i: number, px: number, py: number) => {
    ;[x[i], y[i], done[i]] = [px, py, 1]
    order.push(i)
    for (let cy = py; cy < py + P.v(h, i); cy++) for (let cx = px; cx < px + P.v(w, i); cx++) cells.set(key(cx, cy), i)
  }
  const slide = (rx: number, ry: number, rw: number, rh: number, sx: number, sy: number): number => {
    const collide = (bx: number, by: number): number => {
      for (let cy = by; cy < by + rh; cy++) {
        for (let cx = bx; cx < bx + rw; cx++) {
          const hit = cells.get(key(cx, cy))
          if (hit !== undefined) return hit
        }
      }
      return -1
    }
    let k = 0
    for (let hit = collide(rx, ry); hit >= 0; hit = collide(rx + k * sx, ry + k * sy)) {
      k = sx > 0
        ? P.v(x, hit) + P.v(w, hit) - rx
        : sx < 0
        ? rx + rw - P.v(x, hit)
        : sy > 0
        ? P.v(y, hit) + P.v(h, hit) - ry
        : ry + rh - P.v(y, hit)
    }
    return k
  }
  const medianFor = (to: number, sp: Vec, sq: Vec, horiz: boolean): number | undefined => {
    const wanted: Array<number> = []
    for (const j of lines[to] ?? []) {
      const o = links[j]
      if (o === undefined) continue
      const [other, os, ts, op, tp] = o[5] === to ? [o[4], o[2], o[3], o[0], o[1]] : [o[5], o[3], o[2], o[1], o[0]]
      if (done[other] !== 1 || os[0] !== sp[0] || os[1] !== sp[1] || ts[0] !== sq[0] || ts[1] !== sq[1]) continue
      const [[oax, oay], [tax, tay]] = [anchor(op, other), anchor(tp, to)]
      wanted.push(horiz ? P.v(y, other) + oay - tay : P.v(x, other) + oax - tax)
    }
    return wanted.length > 1 ? wanted.sort((m, n) => m - n)[(wanted.length - 1) >> 1] : undefined
  }
  const follow = (from: number, l: Link | undefined) => {
    if (l === undefined) return
    const [p, q, sp, sq, to] = l[4] === from ? [l[0], l[1], l[2], l[3], l[5]] : [l[1], l[0], l[3], l[2], l[4]]
    if (done[to] === 1) return
    const [[pax, pay], [qax, qay]] = [anchor(p, from), anchor(q, to)]
    const [facing, like] = [sp[0] + sq[0] === 0 && sp[1] + sq[1] === 0, sp[0] === sq[0] && sp[1] === sq[1]]
    const [dx, dy] = like ? (sp[0] === 0 ? [1, 0] : [0, 1]) : sp
    const [shx, shy] = facing || like ? [0, 0] : [-sq[0], -sq[1]]
    const [horiz, wt, ht] = [dx !== 0, P.v(w, to), P.v(h, to)]
    let [bx, by] = horiz
      ? [dx > 0 ? P.v(x, from) + P.v(w, from) : P.v(x, from) - wt, P.v(y, from) + pay + shy - qay]
      : [P.v(x, from) + pax + shx - qax, dy > 0 ? P.v(y, from) + P.v(h, from) : P.v(y, from) - ht]
    if (!facing) {
      const far = slide(bx, by, wt, ht, dx, dy)
      return put(to, bx + dx * far, by + dy * far)
    }
    const med = medianFor(to, sp, sq, horiz)
    if (med !== undefined) [bx, by] = horiz ? [bx, med] : [med, by]
    const [px, py] = horiz ? [0, 1] : [1, 0]
    const forth = slide(bx, by, wt, ht, px, py)
    const back = forth === 0 ? 0 : slide(bx, by, wt, ht, -px, -py)
    const near = forth <= back ? forth : -back
    put(to, bx + px * near, by + py * near)
  }
  const lay = (c: number) => {
    order.length = 0
    const starts: Array<number> = []
    for (const start of kids[c] ?? []) {
      if (done[start] === 1) continue
      const first = order.length
      starts.push(first)
      cells.clear()
      put(start, 0, 0)
      for (let [hint, line, at] = [first, first, 0]; line < order.length;) {
        const list = lines[P.v(order, line)] ?? []
        if (hint < order.length) {
          const from = P.v(order, hint++)
          for (const k of hints[from] ?? []) follow(from, links[k])
        } else if (at >= list.length) [line, at] = [line + 1, 0]
        else follow(P.v(order, line), links[list[at++] ?? -1])
      }
    }
    starts.push(order.length)
    const lr = directionOf(c) === "LR" || directionOf(c) === "RL"
    const [along, across, long, deep] = lr ? [y, x, h, w] : [x, y, w, h]
    const box = starts.slice(0, -1).map((s, j) => {
      const mine = order.slice(s, starts[j + 1])
      const [a0, c0] = [Math.min(...mine.map((i) => P.v(along, i))), Math.min(...mine.map((i) => P.v(across, i)))]
      const a1 = Math.max(...mine.map((i) => P.v(along, i) + P.v(long, i)))
      return { mine, a0, c0, long: a1 - a0, deep: Math.max(...mine.map((i) => P.v(across, i) + P.v(deep, i))) - c0 }
    })
    const limit = Math.max(
      ...box.map((b) => b.long),
      Math.ceil(Math.sqrt(box.reduce((s, b) => s + b.long * b.deep, 0)))
    )
    let [a, cc, shelf, most] = [0, 0, 0, 0]
    for (const b of box) {
      if (a > 0 && a + b.long > limit) [a, cc, shelf] = [0, cc + shelf, 0]
      for (const i of b.mine) [along[i], across[i]] = [P.v(along, i) - b.a0 + a, P.v(across, i) - b.c0 + cc]
      ;[a, shelf, most] = [a + b.long, Math.max(shelf, b.deep), Math.max(most, a + b.long)]
    }
    if (c < G) [long[N + c], deep[N + c]] = [Math.max(1, most), Math.max(1, cc + shelf)]
  }
  const inward = [...Array(G).keys()].sort((p, q) => P.v(depth, q) - P.v(depth, p))
  for (const c of inward) lay(c)
  lay(G)
  return { x, y, w, h, inward }
}

const square = (s: P.End, t: P.End): Array<Pt> => {
  const [x0, y0, x1, y1] = [s[0], s[1], t[0], t[1]]
  if (Math.abs(x1 - x0) <= 1 || Math.abs(y1 - y0) <= 1) return [[x0, y0], [x1, y1]]
  const [leaves, enters] = [Math.abs(s[2]) > Math.abs(s[3]), Math.abs(t[2]) > Math.abs(t[3])]
  const mid: Array<Pt> = leaves && enters
    ? [[(x0 + x1) / 2, y0], [(x0 + x1) / 2, y1]]
    : leaves || enters
    ? [leaves ? [x1, y0] : [x0, y1]]
    : [[x0, (y0 + y1) / 2], [x1, (y0 + y1) / 2]]
  return [[x0, y0], ...mid, [x1, y1]]
}

const through = (p: Pt, q: Pt, boxes: ReadonlyArray<Box4>): boolean =>
  boxes.some(([x0, y0, x1, y1]) =>
    Math.min(p[0], q[0]) < x1 - 1 && Math.max(p[0], q[0]) > x0 + 1 && Math.min(p[1], q[1]) < y1 - 1 &&
    Math.max(p[1], q[1]) > y0 + 1
  )

const cornered = (pts: ReadonlyArray<Pt>): Float64Array => {
  const [s = [0, 0], t = [0, 0]] = [pts[0], pts.at(-1)]
  if (pts.length < 3) return P.straight(s[0], s[1], t[0], t[1])
  const out: Array<number> = [s[0], s[1]]
  let from = s
  for (let k = 1; k < pts.length - 1; k++) {
    const [c = [0, 0], next = [0, 0]] = [pts[k], pts[k + 1]]
    const to: Pt = k === pts.length - 2 ? next : [(c[0] + next[0]) / 2, (c[1] + next[1]) / 2]
    out.push(
      from[0] + (c[0] - from[0]) * 0.55,
      from[1] + (c[1] - from[1]) * 0.55,
      to[0] + (c[0] - to[0]) * 0.55,
      to[1] + (c[1] - to[1]) * 0.55,
      to[0],
      to[1]
    )
    from = to
  }
  return Float64Array.from(out)
}

/** Shortest-turns path along gap lines between columns/rows, clear of group captions. */
const byGaps = (
  s: P.End,
  t: P.End,
  cell: readonly [Pt, Pt],
  gaps: { readonly gx: Float64Array; readonly gy: Float64Array; readonly captions: ReadonlyArray<Box4> },
  turn: number
): Array<Pt> | undefined => {
  const { captions, gx, gy } = gaps
  const [nc, nr] = [gx.length, gy.length]
  const n = nc * nr
  const attach = (
    e: P.End,
    [c, r]: Pt
  ): { readonly at: Pt; readonly flat: boolean; readonly ids: readonly [number, number] } => {
    if (Math.abs(e[2]) > Math.abs(e[3])) {
      const k = c + (e[2] > 0 ? 1 : 0)
      return { at: [P.v(gx, k), e[1]], flat: true, ids: [r * nc + k, (r + 1) * nc + k] }
    }
    const k = r + (e[3] > 0 ? 1 : 0)
    return { at: [e[0], P.v(gy, k)], flat: false, ids: [k * nc + c, k * nc + c + 1] }
  }
  const [sa, ta] = [attach(s, cell[0]), attach(t, cell[1])]
  const xy = (id: number): Pt => (id < n ? [P.v(gx, id % nc), P.v(gy, Math.floor(id / nc))] : id === n ? sa.at : ta.at)
  if (Math.abs(sa.at[0] - ta.at[0]) < 0.5 && Math.abs(sa.at[1] - ta.at[1]) < 0.5) return undefined
  const moves = (id: number): Array<number> => {
    if (id === n) return sa.ids[0] === ta.ids[0] && sa.ids[1] === ta.ids[1] ? [...sa.ids, n + 1] : [...sa.ids]
    if (id === n + 1) return []
    const [c, r] = [id % nc, Math.floor(id / nc)]
    return [
      c > 0 ? id - 1 : -1,
      c < nc - 1 ? id + 1 : -1,
      r > 0 ? id - nc : -1,
      r < nr - 1 ? id + nc : -1,
      ta.ids.includes(id) ? n + 1 : -1
    ].filter((x) => x >= 0)
  }
  const outer = (p: Pt, q: Pt) =>
    (p[0] === q[0] && (p[0] === P.v(gx, 0) || p[0] === P.v(gx, nc - 1))) ||
    (p[1] === q[1] && (p[1] === P.v(gy, 0) || p[1] === P.v(gy, nr - 1)))
  const [best, back, heap] = [
    new Float64Array((n + 2) * 2).fill(Infinity),
    new Int32Array((n + 2) * 2).fill(-1),
    new Array<readonly [number, number]>()
  ]
  const swap = (i: number, j: number) => ([heap[i], heap[j]] = [heap[j] ?? [0, 0], heap[i] ?? [0, 0]])
  const push = (cost: number, state: number) => {
    for (let i = heap.push([cost, state]) - 1; i > 0;) {
      const up = (i - 1) >> 1
      if ((heap[up]?.[0] ?? 0) <= cost) break
      swap(i, up)
      i = up
    }
  }
  const pop = () => {
    const [top, last] = [heap[0], heap.pop()]
    if (heap.length > 0 && last !== undefined) {
      heap[0] = last
      for (let i = 0;;) {
        const [l, r] = [2 * i + 1, 2 * i + 2]
        let m = (heap[l]?.[0] ?? Infinity) < (heap[i]?.[0] ?? Infinity) ? l : i
        if ((heap[r]?.[0] ?? Infinity) < (heap[m]?.[0] ?? Infinity)) m = r
        if (m === i) break
        swap(i, m)
        i = m
      }
    }
    return top
  }
  const start = n * 2 + (sa.flat ? 0 : 1)
  best[start] = 0
  push(0, start)
  for (let top = pop(); top !== undefined; top = pop()) {
    const [cost, state] = top
    const [id, way] = [state >> 1, state & 1]
    if (cost > P.v(best, state) || id === n + 1) continue
    const p = xy(id)
    for (const next of moves(id)) {
      const q = xy(next)
      if (through(p, q, captions)) continue
      const w = Math.abs(q[0] - p[0]) > Math.abs(q[1] - p[1]) ? 0 : 1
      const c = cost + Math.abs(q[0] - p[0]) + Math.abs(q[1] - p[1]) + (w === way ? 0 : turn) +
        (next === n + 1 && w !== (ta.flat ? 0 : 1) ? turn : 0) + (outer(p, q) ? turn : 0)
      const ns = next * 2 + w
      if (c < P.v(best, ns)) {
        ;[best[ns], back[ns]] = [c, state]
        push(c, ns)
      }
    }
  }
  const end = P.v(best, (n + 1) * 2) <= P.v(best, (n + 1) * 2 + 1) ? (n + 1) * 2 : (n + 1) * 2 + 1
  if (P.v(best, end) === Infinity) return undefined
  const way: Array<Pt> = [[t[0], t[1]]]
  for (let st = end; st >= 0; st = P.v(back, st)) way.push(xy(st >> 1))
  way.push([s[0], s[1]])
  way.reverse()
  return way.filter((p, i) => {
    const [a, b] = [way[i - 1], way[i + 1]]
    return a === undefined || b === undefined || !((a[0] === p[0] && p[0] === b[0]) || (a[1] === p[1] && p[1] === b[1]))
  })
}

const layoutTracks = (
  graph: Layout.Graph,
  index: ReadonlyMap<string, number>,
  t: Tree,
  size: ReturnType<typeof P.sizes>,
  spacing: Layout.Spacing,
  cells: ReturnType<typeof cellsOf>
) => {
  const [{ G, kids, N, up }, { h, inward, w, x, y }] = [t, cells]
  const [gc, gr] = [new Int32Array(G), new Int32Array(G)]
  for (const g of [...inward].reverse()) {
    const p = P.v(up, N + g)
    ;[gc[g], gr[g]] = [P.v(x, N + g) + (p === G ? 0 : P.v(gc, p)), P.v(y, N + g) + (p === G ? 0 : P.v(gr, p))]
  }
  const col = Int32Array.from(graph.nodes, (_, i) => P.v(x, i) + (P.v(up, i) === G ? 0 : P.v(gc, P.v(up, i))))
  const row = Int32Array.from(graph.nodes, (_, i) => P.v(y, i) + (P.v(up, i) === G ? 0 : P.v(gr, P.v(up, i))))
  const [cw, ch, unmet] = [
    Math.max(...size.w) + spacing.node,
    Math.max(...size.h) + spacing.rank,
    new Array<Layout.Rule>()
  ]
  const applyPins = () => {
    const taken = new Map(graph.nodes.map((_, i) => [key(P.v(col, i), P.v(row, i)), i] as const))
    for (const [id, pin] of P.pinsOf(graph)) {
      const i = index.get(id)
      if (i === undefined) continue
      const [cx, cy] = [Math.floor((pin.x ?? P.v(col, i) * cw) / cw), Math.floor((pin.y ?? P.v(row, i) * ch) / ch)]
      const holds = (k: number) => {
        for (let c = P.v(up, i); c !== G; c = P.v(up, N + c)) if (c === k) return true
        return false
      }
      const inside = (k: number) =>
        cx >= P.v(gc, k) && cx < P.v(gc, k) + P.v(w, N + k) && cy >= P.v(gr, k) && cy < P.v(gr, k) + P.v(h, N + k)
      if ((taken.get(key(cx, cy)) ?? i) !== i || graph.groups.some((_, k) => inside(k) !== holds(k))) {
        unmet.push(pin)
        continue
      }
      taken.delete(key(P.v(col, i), P.v(row, i)))
      taken.set(key(cx, cy), i)
      ;[col[i], row[i]] = [cx, cy]
    }
  }
  applyPins()
  const edges = (start: Int32Array, extent: Int32Array) =>
    graph.groups.flatMap((_, g) => [P.v(start, g), P.v(start, g) + P.v(extent, N + g) - 1])
  const [colOf, rowOf] = [rank([...col, ...edges(gc, w)]), rank([...row, ...edges(gr, h)])]
  const [colW, rowH] = [new Float64Array(colOf.size), new Float64Array(rowOf.size)]
  const [gapX, gapY] = [
    new Float64Array(colOf.size).fill(spacing.node),
    new Float64Array(rowOf.size).fill(spacing.rank)
  ]
  const [cOf, rOf] = [(i: number) => colOf.get(P.v(col, i)) ?? 0, (i: number) => rowOf.get(P.v(row, i)) ?? 0]
  const span = (g: number) =>
    [
      colOf.get(P.v(gc, g)) ?? 0,
      colOf.get(P.v(gc, g) + P.v(w, N + g) - 1) ?? 0,
      rowOf.get(P.v(gr, g)) ?? 0,
      rowOf.get(P.v(gr, g) + P.v(h, N + g) - 1) ?? 0
    ] as const
  const sizeTracks = () => {
    graph.nodes.forEach((_, i) => {
      colW[cOf(i)] = Math.max(P.v(colW, cOf(i)), P.v(size.w, i))
      rowH[rOf(i)] = Math.max(P.v(rowH, rOf(i)), P.v(size.h, i))
    })
    graph.groups.forEach((_, g) => {
      if ((kids[g]?.length ?? 0) > 0) return
      const [c, r] = [colOf.get(P.v(gc, g)) ?? 0, rowOf.get(P.v(gr, g)) ?? 0]
      ;[colW[c], rowH[r]] = [Math.max(P.v(colW, c), 48), Math.max(P.v(rowH, r), 24)]
    })
    for (const e of graph.edges) {
      const [a, b] = [index.get(e.from), index.get(e.to)]
      if (e.label === undefined || a === undefined || b === undefined) continue
      if (cOf(a) !== cOf(b)) {
        const c = Math.min(cOf(a), cOf(b))
        gapX[c] = Math.max(P.v(gapX, c), Math.ceil(e.label.width) + 28)
        continue
      }
      colW[cOf(a)] = Math.max(P.v(colW, cOf(a)), 2 * Math.ceil(e.label.width / 2) + 8)
      if (rOf(a) !== rOf(b)) {
        gapY[Math.min(rOf(a), rOf(b))] = Math.max(P.v(gapY, Math.min(rOf(a), rOf(b))), e.label.height + 24)
      }
    }
  }
  sizeTracks()
  const ins = [new Float64Array(G), new Float64Array(G), new Float64Array(G), new Float64Array(G)] as const
  const pad = [
    new Float64Array(colOf.size),
    new Float64Array(colOf.size),
    new Float64Array(rowOf.size),
    new Float64Array(rowOf.size)
  ] as const
  const groupInsets = () => {
    for (const g of inward) {
      const { label, padding } = graph.groups[g] ?? { padding: 0 }
      const s = span(g)
      let across = P.v(ins[0], g) + P.v(ins[1], g)
      for (let c = s[0]; c <= s[1]; c++) {
        across += P.v(colW, c) + (c < s[1] ? P.v(pad[1], c) + P.v(gapX, c) + P.v(pad[0], c + 1) : 0)
      }
      const add = [
        padding,
        padding + Math.max(0, (label?.width ?? 0) - across),
        padding + (label === undefined ? 0 : label.height + 4),
        padding
      ]
      const p = P.v(up, N + g)
      const ps = p === G ? undefined : span(p)
      ins.forEach((a, d) => {
        const [val, sd, pd] = [P.v(a, g) + P.v(add, d), P.v(s, d), pad[d]]
        a[g] = val
        if (pd !== undefined) pd[sd] = Math.max(P.v(pd, sd), val)
        if (ps?.[d] === sd) a[p] = Math.max(P.v(a, p), val)
      })
    }
  }
  groupInsets()
  const starts = (ext: Float64Array, before: Float64Array, after: Float64Array, gap: Float64Array) => {
    const at = new Float64Array(ext.length)
    for (let [c, sum] = [0, 0]; c < ext.length; c++) {
      at[c] = sum + P.v(before, c)
      sum = P.v(at, c) + P.v(ext, c) + P.v(after, c) + (c < ext.length - 1 ? P.v(gap, c) : 0)
    }
    return at
  }
  const [X, Y] = [starts(colW, pad[0], pad[1], gapX), starts(rowH, pad[2], pad[3], gapY)]
  return { unmet, turn: Math.max(cw, ch), cOf, rOf, span, X, Y, colW, rowH, pad, ins }
}

const place = (graph: Layout.Graph, spacing: Layout.Spacing): Layout.Placed => {
  if (graph.nodes.length === 0) return P.empty(graph)
  const index = P.indexOf(graph)
  const [t, size] = [treeOf(graph, index), P.sizes(graph, index)]
  const { cOf, colW, ins, pad, rOf, rowH, span, turn, unmet, X, Y } = layoutTracks(
    graph,
    index,
    t,
    size,
    spacing,
    cellsOf(t)
  )
  const px = Float64Array.from(graph.nodes, (_, i) => P.v(X, cOf(i)) + P.v(colW, cOf(i)) / 2)
  const py = Float64Array.from(graph.nodes, (_, i) => P.v(Y, rOf(i)) + P.v(size.h, i) / 2)
  const groups = new Float64Array(t.G * 4)
  graph.groups.forEach((_, g) => {
    const [c0, c1, r0, r1] = span(g)
    const [x0, y0] = [P.v(X, c0) - P.v(ins[0], g), P.v(Y, r0) - P.v(ins[2], g)]
    groups.set([
      x0,
      y0,
      P.v(X, c1) + P.v(colW, c1) + P.v(ins[1], g) - x0,
      P.v(Y, r1) + P.v(rowH, r1) + P.v(ins[3], g) - y0
    ], g * 4)
  })
  const routes = P.routeAll(graph, index, px, py, size.w, size.h)
  const gapLines = (at: Float64Array, ext: Float64Array, before: Float64Array, after: Float64Array, gap: number) => {
    const out = new Float64Array(at.length + 1)
    out[0] = P.v(at, 0) - P.v(before, 0) - gap / 2
    for (let c = 1; c < at.length; c++) {
      out[c] = (P.v(at, c - 1) + P.v(ext, c - 1) + P.v(after, c - 1) + P.v(at, c) - P.v(before, c)) / 2
    }
    out[at.length] = P.v(at, at.length - 1) + P.v(ext, at.length - 1) + P.v(after, at.length - 1) + gap / 2
    return out
  }
  const [gx, gy] = [gapLines(X, colW, pad[0], pad[1], spacing.node), gapLines(Y, rowH, pad[2], pad[3], spacing.rank)]
  const captions = graph.groups.flatMap((g, i): Array<Box4> => {
    const [c0, , r0] = span(i)
    const [x0, y0] = [P.v(X, c0) - P.v(ins[0], i), P.v(Y, r0) - P.v(ins[2], i)]
    return g.label === undefined ? [] : [[x0, y0, x0 + g.padding + g.label.width + 8, y0 + g.padding + g.label.height]]
  })
  const boxes = graph.nodes.map((_, i): Box4 => {
    const [hw, top] = [P.v(size.w, i) / 2, P.v(py, i) - P.v(size.h, i) / 2]
    return [P.v(px, i) - hw, top, P.v(px, i) + hw, top + P.v(size.h, i)]
  })
  const sides = P.portSides(graph)
  graph.edges.forEach((e, k) => {
    const [a, b] = [index.get(e.from), index.get(e.to)]
    if (a === undefined || b === undefined || a === b) return
    const end = (i: number, o: number, which: string): P.End =>
      P.portEnd(
        P.v(px, i),
        P.v(py, i),
        P.v(size.w, i),
        P.v(size.h, i),
        P.v(px, o),
        P.v(py, o),
        sides.get(`${e.id}\u0000${which}`),
        graph.direction
      )
    const [s, tEnd] = [end(a, b, "from"), end(b, a, "to")]
    const simple = square(s, tEnd)
    if (!simple.some((p, j) => j > 0 && through(simple[j - 1] ?? p, p, boxes))) return
    const way = byGaps(s, tEnd, [[cOf(a), rOf(a)], [cOf(b), rOf(b)]], { captions, gx, gy }, turn)
    if (way !== undefined) routes[k] = cornered(way)
  })
  unmet.push(...P.misaligned(graph, index, px, py, size))
  for (const [id, pin] of P.pinsOf(graph)) {
    const i = index.get(id) ?? -1
    const off = (at: number | undefined, p: Float64Array) => i >= 0 && at !== undefined && Math.abs(P.v(p, i) - at) > 1
    if (!unmet.includes(pin) && (off(pin.x, px) || off(pin.y, py))) unmet.push(pin)
  }
  const [C, R] = [colW.length - 1, rowH.length - 1]
  return {
    width: P.v(X, C) + P.v(colW, C) + P.v(pad[1], C),
    height: P.v(Y, R) + P.v(rowH, R) + P.v(pad[3], R),
    x: px,
    y: py,
    routes,
    groups,
    unmet
  }
}

/** The grid engine; `Layout.grid` is this one run through the composer, which hands it the groups whole. */
export const grid: Layout.Engine = {
  name: "grid",
  honors: ["Pin", "Order", "Align", "Port", "Group", "Size", "Nudge"],
  run: (graph, spacing) => P.once(graph, () => place(graph, spacing))
}
