/**
 * The grid engine's cells: every part a cell and every group a solid rectangle of cells in its container, innermost
 * first, a part placed by the lines and `Port` and `Align` rules that join it to one already placed and sets
 * shelf-packed; then pins moved to their cells, and the columns and rows sized to their parts, labels, group insets
 * and captions.
 */
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import type * as Layout from "../../layoutTypes.ts"
import * as P from "../../place.ts"

type Vec = readonly [number, number]
type Link = readonly [a: number, b: number, sa: Vec, sb: Vec, ia: number, ib: number]

const key = (x: number, y: number): number => (x + 2 ** 20) * 2 ** 21 + y + 2 ** 20
const rank = (values: Iterable<number>): Map<number, number> =>
  new Map(Array.map([...new Set(values)].sort(Number.Order), (c, j) => [c, j] as const))

/** Parts (0..N-1) and groups (N..N+G-1) as items in containers (the groups, then the top, G), and their links. */
export const treeOf = (graph: Layout.Graph, index: ReadonlyMap<string, number>) => {
  const [N, G, gt] = [graph.nodes.length, graph.groups.length, P.groupTree(graph, index)]
  const [up, depth] = [new Int32Array(N + G).fill(G), new Int32Array(G + 1)]
  Array.forEach(graph.nodes, (n, i) => (up[i] = gt.groupIx.get(gt.containerOf(n.id)) ?? G))
  Array.forEach(graph.groups, (g, i) => {
    up[N + i] = gt.groupIx.get(gt.parentOf.get(g.id) ?? "") ?? G
    depth[i] = gt.chainOf(g.id).length
  })
  const kids = P.lists<number>(G + 1)
  for (const i of P.ordered(graph, index)) kids[P.v(up, i)]?.push(i)
  for (let g = 0; g < G; g++) kids[P.v(up, N + g)]?.push(N + g)
  const directionOf = (c: number): Layout.Direction =>
    c === G ? graph.direction : gt.directionOf(graph.groups[c]?.id ?? "")
  const [links, hints, lines] = [
    Array.empty<Link>(),
    P.lists<number>(N + G),
    P.lists<number>(N + G)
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
  for (const r of graph.rules) {
    if (r._tag !== "Align") continue
    const [m, row] = [P.members(r.targets, index), r.axis === "y"]
    for (let i = 1; i < m.length; i++) {
      join(hints, P.v(m, i - 1), P.v(m, i), row ? [1, 0] : [0, 1], row ? [-1, 0] : [0, -1])
    }
  }
  const sides = P.portSides(graph)
  const way = (id: string, end: string, nodeIdx: number) => {
    const s = sides.get(`${id}\u0000${end}`)
    return s === undefined ? undefined : P.sideVector(s, directionOf(P.v(up, nodeIdx)))
  }
  for (const like of [false, true]) {
    for (const e of graph.edges) {
      const [a, b] = [index.get(e.from), index.get(e.to)]
      if (a === undefined || b === undefined) continue
      const [s, t] = [way(e.id, "from", a), way(e.id, "to", b)]
      if (s && t && (s[0] === t[0] && s[1] === t[1]) === like) join(lines, a, b, s, t)
    }
  }
  return { N, G, up, depth, kids, links, hints, lines, directionOf }
}
/** Parts and groups as items in their containers, and the links between them. */
export type Tree = ReturnType<typeof treeOf>

/** Each item's cell in its container, and each group's size in cells: containers innermost first. */
export const cellsOf = (t: Tree) => {
  const { N, G, up, depth, kids, links, hints, lines, directionOf } = t
  const [x, y, w, h] = [
    new Int32Array(N + G),
    new Int32Array(N + G),
    new Int32Array(N + G).fill(1),
    new Int32Array(N + G).fill(1)
  ]
  const [done, order, cells] = [new Uint8Array(N + G), Array.empty<number>(), new Map<number, number>()]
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
    return wanted.length > 1 ? wanted.sort(Number.Order)[(wanted.length - 1) >> 1] : undefined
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
    const [along, across, long, deep] = !P.dirTransform(directionOf(c)).tb ? [y, x, h, w] : [x, y, w, h]
    const box = Array.map(starts.slice(0, -1), (s, j) => {
      const mine = order.slice(s, starts[j + 1])
      const [a0, c0] = [
        Number.ReducerMin.combineAll(Array.map(mine, (i) => P.v(along, i))),
        Number.ReducerMin.combineAll(Array.map(mine, (i) => P.v(across, i)))
      ]
      const a1 = Number.ReducerMax.combineAll(Array.map(mine, (i) => P.v(along, i) + P.v(long, i)))
      return {
        mine,
        a0,
        c0,
        long: a1 - a0,
        deep: Number.ReducerMax.combineAll(Array.map(mine, (i) => P.v(across, i) + P.v(deep, i))) - c0
      }
    })
    const limit = Math.max(
      Number.ReducerMax.combineAll(Array.map(box, (b) => b.long)),
      Math.ceil(Math.sqrt(Array.reduce(box, 0, (s, b) => s + b.long * b.deep)))
    )
    let [a, cc, shelf, most] = [0, 0, 0, 0]
    for (const b of box) {
      if (a > 0 && a + b.long > limit) [a, cc, shelf] = [0, cc + shelf, 0]
      for (const i of b.mine) [along[i], across[i]] = [P.v(along, i) - b.a0 + a, P.v(across, i) - b.c0 + cc]
      ;[a, shelf, most] = [a + b.long, Math.max(shelf, b.deep), Math.max(most, a + b.long)]
    }
    if (c < G) [long[N + c], deep[N + c]] = [Math.max(1, most), Math.max(1, cc + shelf)]
  }
  const inward = P.indices(G).sort((p, q) => P.v(depth, q) - P.v(depth, p))
  for (const c of inward) lay(c)
  lay(G)
  return { x, y, w, h, inward }
}

/** Pins moved to their cells, then the columns' and rows' widths, gaps, paddings and group insets. */
export const layoutTracks = (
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
    Number.ReducerMax.combineAll(size.w) + spacing.node || 1,
    Number.ReducerMax.combineAll(size.h) + spacing.rank || 1,
    Array.empty<Layout.Rule>()
  ]
  const applyPins = () => {
    const taken = new Map(Array.map(graph.nodes, (_, i) => [key(P.v(col, i), P.v(row, i)), i] as const))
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
      if ((taken.get(key(cx, cy)) ?? i) !== i || Array.some(graph.groups, (_, k) => inside(k) !== holds(k))) {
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
    Array.flatMap(graph.groups, (_, g) => [P.v(start, g), P.v(start, g) + P.v(extent, N + g) - 1])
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
  Array.forEach(graph.nodes, (_, i) => {
    colW[cOf(i)] = Math.max(P.v(colW, cOf(i)), P.v(size.w, i))
    rowH[rOf(i)] = Math.max(P.v(rowH, rOf(i)), P.v(size.h, i))
  })
  Array.forEach(graph.groups, (_, g) => {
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
      const r = Math.min(rOf(a), rOf(b))
      gapY[r] = Math.max(P.v(gapY, r), e.label.height + 24)
    }
  }
  const ins = [new Float64Array(G), new Float64Array(G), new Float64Array(G), new Float64Array(G)] as const
  const pad = [
    new Float64Array(colOf.size),
    new Float64Array(colOf.size),
    new Float64Array(rowOf.size),
    new Float64Array(rowOf.size)
  ] as const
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
    Array.forEach(ins, (a, d) => {
      const [val, sd, pd] = [P.v(a, g) + P.v(add, d), P.v(s, d), pad[d]]
      a[g] = val
      if (pd !== undefined) pd[sd] = Math.max(P.v(pd, sd), val)
      if (ps?.[d] === sd) a[p] = Math.max(P.v(a, p), val)
    })
  }
  const starts = (ext: Float64Array, before: Float64Array, after: Float64Array, gap: Float64Array) => {
    const at = new Float64Array(ext.length)
    for (let [c, sum] = [0, 0]; c < ext.length; c++) {
      at[c] = sum + P.v(before, c)
      sum = P.v(at, c) + P.v(ext, c) + P.v(after, c) + (c < ext.length - 1 ? P.v(gap, c) : 0)
    }
    return at
  }
  return {
    unmet,
    turn: Math.max(cw, ch),
    cOf,
    rOf,
    span,
    X: starts(colW, pad[0], pad[1], gapX),
    Y: starts(rowH, pad[2], pad[3], gapY),
    colW,
    rowH,
    pad,
    ins
  }
}
