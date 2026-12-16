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
  const N = graph.nodes.length
  const G = graph.groups.length
  const gt = P.groupTree(graph, index)
  const up = new Int32Array(N + G).fill(G)
  const depth = new Int32Array(G + 1)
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
  const links = Array.empty<Link>()
  const hints = P.lists<number>(N + G)
  const lines = P.lists<number>(N + G)
  const join = (to: Array<Array<number>>, a: number, b: number, sa: Vec, sb: Vec) => {
    let ia = a
    let ib = b
    let ca = P.v(up, a)
    let cb = P.v(up, b)
    while (ca !== cb) {
      if (P.v(depth, ca) >= P.v(depth, cb)) {
        ia = N + ca
        ca = P.v(up, N + ca)
      } else {
        ib = N + cb
        cb = P.v(up, N + cb)
      }
    }
    if (ia === ib) return
    to[ia]?.push(links.length)
    to[ib]?.push(links.length)
    links.push([a, b, sa, sb, ia, ib])
  }
  for (const r of graph.rules) {
    if (r._tag !== "Align") continue
    const m = P.members(r.targets, index)
    const row = r.axis === "y"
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
      const a = index.get(e.from)
      const b = index.get(e.to)
      if (a === undefined || b === undefined) continue
      const s = way(e.id, "from", a)
      const t = way(e.id, "to", b)
      if (s && t && (s[0] === t[0] && s[1] === t[1]) === like) join(lines, a, b, s, t)
    }
  }
  return { N, G, up, depth, kids, links, hints, lines, directionOf }
}
/** Parts and groups as items in their containers, and the links between them. */
export type Tree = ReturnType<typeof treeOf>

/**
 * Cells being laid: each item's cell in its container and its size in cells (a group's, once its own are laid), which
 * items are laid, the order the current container's were laid in, and which item takes each of its cells.
 */
interface Cells {
  readonly t: Tree
  readonly x: Int32Array
  readonly y: Int32Array
  readonly w: Int32Array
  readonly h: Int32Array
  readonly done: Uint8Array
  readonly order: Array<number>
  readonly taken: Map<number, number>
}

/** Where a part sits within the item `item` that holds it: its cell plus each of its containers' up to that item. */
const anchorIn = (c: Cells, part: number, item: number): Vec => {
  const { N, G, up } = c.t
  let ax = 0
  let ay = 0
  for (let at = part; at !== item && at < N + G; at = N + P.v(up, at)) {
    ax = ax + P.v(c.x, at)
    ay = ay + P.v(c.y, at)
  }
  return [ax, ay]
}

/** Lays an item at a cell: laid, in order, and taking each cell its size covers. */
const put = (c: Cells, i: number, px: number, py: number): void => {
  c.x[i] = px
  c.y[i] = py
  c.done[i] = 1
  c.order.push(i)
  for (let cy = py; cy < py + P.v(c.h, i); cy++) {
    for (let cx = px; cx < px + P.v(c.w, i); cx++) c.taken.set(key(cx, cy), i)
  }
}

/** The item taking any cell of a `rw` by `rh` rectangle at (`rx`, `ry`), else -1. */
const collide = (c: Cells, rx: number, ry: number, rw: number, rh: number): number => {
  for (let cy = ry; cy < ry + rh; cy++) {
    for (let cx = rx; cx < rx + rw; cx++) {
      const hit = c.taken.get(key(cx, cy))
      if (hit !== undefined) return hit
    }
  }
  return -1
}

/** How many cells a rectangle slides by (`sx`, `sy`) a step until it takes no cell another item takes. */
const slide = (c: Cells, rx: number, ry: number, rw: number, rh: number, sx: number, sy: number): number => {
  let k = 0
  for (let hit = collide(c, rx, ry, rw, rh); hit >= 0; hit = collide(c, rx + k * sx, ry + k * sy, rw, rh)) {
    k = sx > 0
      ? P.v(c.x, hit) + P.v(c.w, hit) - rx
      : sx < 0
      ? rx + rw - P.v(c.x, hit)
      : sy > 0
      ? P.v(c.y, hit) + P.v(c.h, hit) - ry
      : ry + rh - P.v(c.y, hit)
  }
  return k
}

/**
 * Where across its link the item `to` lines up with every laid item a line joins it by the same sides: the median of
 * their wants, when there are two or more.
 */
const medianFor = (c: Cells, to: number, sp: Vec, sq: Vec, horiz: boolean): number | undefined => {
  const wanted: Array<number> = []
  for (const j of c.t.lines[to] ?? []) {
    const o = c.t.links[j]
    if (o === undefined) continue
    const [other, os, ts, op, tp] = o[5] === to ? [o[4], o[2], o[3], o[0], o[1]] : [o[5], o[3], o[2], o[1], o[0]]
    if (c.done[other] !== 1 || os[0] !== sp[0] || os[1] !== sp[1] || ts[0] !== sq[0] || ts[1] !== sq[1]) continue
    const [oax, oay] = anchorIn(c, op, other)
    const [tax, tay] = anchorIn(c, tp, to)
    wanted.push(horiz ? P.v(c.y, other) + oay - tay : P.v(c.x, other) + oax - tax)
  }
  return wanted.length > 1 ? wanted.sort(Number.Order)[(wanted.length - 1) >> 1] : undefined
}

/**
 * Lays the item a link joins to `from` (laid), when it is not laid yet: beside `from` on the link's side, its joined
 * parts lined up, then slid clear along the link (sides that do not face), or across it to the nearer clear place
 * (sides that face each other, lined up first with the median of its other links).
 */
const follow = (c: Cells, from: number, l: Link | undefined): void => {
  if (l === undefined) return
  const [p, q, sp, sq, to] = l[4] === from ? [l[0], l[1], l[2], l[3], l[5]] : [l[1], l[0], l[3], l[2], l[4]]
  if (c.done[to] === 1) return
  const [pax, pay] = anchorIn(c, p, from)
  const [qax, qay] = anchorIn(c, q, to)
  const facing = sp[0] + sq[0] === 0 && sp[1] + sq[1] === 0
  const like = sp[0] === sq[0] && sp[1] === sq[1]
  const [dx, dy] = like ? (sp[0] === 0 ? [1, 0] : [0, 1]) : sp
  const [shx, shy] = facing || like ? [0, 0] : [-sq[0], -sq[1]]
  const horiz = dx !== 0
  const wt = P.v(c.w, to)
  const ht = P.v(c.h, to)
  const bx = horiz ? (dx > 0 ? P.v(c.x, from) + P.v(c.w, from) : P.v(c.x, from) - wt) : P.v(c.x, from) + pax + shx - qax
  const by = horiz ? P.v(c.y, from) + pay + shy - qay : (dy > 0 ? P.v(c.y, from) + P.v(c.h, from) : P.v(c.y, from) - ht)
  if (facing) return faceAcross(c, to, sp, sq, horiz, bx, by)
  const far = slide(c, bx, by, wt, ht, dx, dy)
  put(c, to, bx + dx * far, by + dy * far)
}

/**
 * Lays `to`, whose joined side faces the laid item's, from (bx, by): lined up with the median of its other links
 * (when it has them), then moved across the link to the nearer clear place.
 */
const faceAcross = (
  c: Cells,
  to: number,
  sp: Vec,
  sq: Vec,
  horiz: boolean,
  bx: number,
  by: number
): void => {
  const med = medianFor(c, to, sp, sq, horiz)
  const x = med !== undefined && !horiz ? med : bx
  const y = med !== undefined && horiz ? med : by
  const wt = P.v(c.w, to)
  const ht = P.v(c.h, to)
  const px = horiz ? 0 : 1
  const py = horiz ? 1 : 0
  const forth = slide(c, x, y, wt, ht, px, py)
  const back = forth === 0 ? 0 : slide(c, x, y, wt, ht, -px, -py)
  const near = forth <= back ? forth : -back
  put(c, to, x + px * near, y + py * near)
}

/**
 * Lays the set of items joined to `start`, from a cell of its own: each laid item's hints (Align rules) first, then
 * its lines, in the order the items were laid.
 */
const laySet = (c: Cells, start: number): void => {
  const first = c.order.length
  c.taken.clear()
  put(c, start, 0, 0)
  let hint = first
  let line = first
  let at = 0
  while (line < c.order.length) {
    const list = c.t.lines[P.v(c.order, line)] ?? []
    if (hint < c.order.length) {
      const from = P.v(c.order, hint++)
      for (const k of c.t.hints[from] ?? []) follow(c, from, c.t.links[k])
    } else if (at >= list.length) {
      line = line + 1
      at = 0
    } else follow(c, P.v(c.order, line), c.t.links[list[at++] ?? -1])
  }
}

/**
 * Shelf-packs a container's sets (`starts`: where each begins in the order laid) along its flow, a shelf no longer than
 * the longest set or the square root of their area, and gives a group its size in cells.
 */
const shelve = (c: Cells, container: number, starts: ReadonlyArray<number>): void => {
  const { N, G } = c.t
  const [along, across, long, deep] = !P.dirTransform(c.t.directionOf(container)).tb
    ? [c.y, c.x, c.h, c.w]
    : [c.x, c.y, c.w, c.h]
  const box = Array.map(starts.slice(0, -1), (s, j) => {
    const mine = c.order.slice(s, starts[j + 1])
    const a0 = Number.ReducerMin.combineAll(Array.map(mine, (i) => P.v(along, i)))
    const c0 = Number.ReducerMin.combineAll(Array.map(mine, (i) => P.v(across, i)))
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
  let a = 0
  let cc = 0
  let shelf = 0
  let most = 0
  for (const b of box) {
    if (a > 0 && a + b.long > limit) {
      a = 0
      cc = cc + shelf
      shelf = 0
    }
    for (const i of b.mine) {
      along[i] = P.v(along, i) - b.a0 + a
      across[i] = P.v(across, i) - b.c0 + cc
    }
    most = Math.max(most, a + b.long)
    a = a + b.long
    shelf = Math.max(shelf, b.deep)
  }
  if (container < G) {
    long[N + container] = Math.max(1, most)
    deep[N + container] = Math.max(1, cc + shelf)
  }
}

/** Each item's cell in its container, and each group's size in cells: containers innermost first. */
export const cellsOf = (t: Tree) => {
  const { N, G, depth, kids } = t
  const c: Cells = {
    t,
    x: new Int32Array(N + G),
    y: new Int32Array(N + G),
    w: new Int32Array(N + G).fill(1),
    h: new Int32Array(N + G).fill(1),
    done: new Uint8Array(N + G),
    order: [],
    taken: new Map()
  }
  const lay = (container: number) => {
    c.order.length = 0
    const starts: Array<number> = []
    for (const start of kids[container] ?? []) {
      if (c.done[start] === 1) continue
      starts.push(c.order.length)
      laySet(c, start)
    }
    starts.push(c.order.length)
    shelve(c, container, starts)
  }
  const inward = P.indices(G).sort((p, q) => P.v(depth, q) - P.v(depth, p))
  for (const container of inward) lay(container)
  lay(G)
  return { x: c.x, y: c.y, w: c.w, h: c.h, inward }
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
  const { G, kids, N, up } = t
  const { h, inward, w, x, y } = cells
  const gc = new Int32Array(G)
  const gr = new Int32Array(G)
  for (const g of [...inward].reverse()) {
    const p = P.v(up, N + g)
    gc[g] = P.v(x, N + g) + (p === G ? 0 : P.v(gc, p))
    gr[g] = P.v(y, N + g) + (p === G ? 0 : P.v(gr, p))
  }
  const col = Int32Array.from(graph.nodes, (_, i) => P.v(x, i) + (P.v(up, i) === G ? 0 : P.v(gc, P.v(up, i))))
  const row = Int32Array.from(graph.nodes, (_, i) => P.v(y, i) + (P.v(up, i) === G ? 0 : P.v(gr, P.v(up, i))))
  const cw = Number.ReducerMax.combineAll(size.w) + spacing.node || 1
  const ch = Number.ReducerMax.combineAll(size.h) + spacing.rank || 1
  const unmet = Array.empty<Layout.Rule>()
  const applyPins = () => {
    const taken = new Map(Array.map(graph.nodes, (_, i) => [key(P.v(col, i), P.v(row, i)), i] as const))
    for (const [id, pin] of P.pinsOf(graph)) {
      const i = index.get(id)
      if (i === undefined) continue
      const cx = Math.floor((pin.x ?? P.v(col, i) * cw) / cw)
      const cy = Math.floor((pin.y ?? P.v(row, i) * ch) / ch)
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
      col[i] = cx
      row[i] = cy
    }
  }
  applyPins()
  const edges = (start: Int32Array, extent: Int32Array) =>
    Array.flatMap(graph.groups, (_, g) => [P.v(start, g), P.v(start, g) + P.v(extent, N + g) - 1])
  const colOf = rank([...col, ...edges(gc, w)])
  const rowOf = rank([...row, ...edges(gr, h)])
  const colW = new Float64Array(colOf.size)
  const rowH = new Float64Array(rowOf.size)
  const gapX = new Float64Array(colOf.size).fill(spacing.node)
  const gapY = new Float64Array(rowOf.size).fill(spacing.rank)
  const cOf = (i: number) => colOf.get(P.v(col, i)) ?? 0
  const rOf = (i: number) => rowOf.get(P.v(row, i)) ?? 0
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
    const c = colOf.get(P.v(gc, g)) ?? 0
    const r = rowOf.get(P.v(gr, g)) ?? 0
    colW[c] = Math.max(P.v(colW, c), 48)
    rowH[r] = Math.max(P.v(rowH, r), 24)
  })
  for (const e of graph.edges) {
    const a = index.get(e.from)
    const b = index.get(e.to)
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
      const val = P.v(a, g) + P.v(add, d)
      const sd = P.v(s, d)
      const pd = pad[d]
      a[g] = val
      if (pd !== undefined) pd[sd] = Math.max(P.v(pd, sd), val)
      if (ps?.[d] === sd) a[p] = Math.max(P.v(a, p), val)
    })
  }
  const starts = (ext: Float64Array, before: Float64Array, after: Float64Array, gap: Float64Array) => {
    const at = new Float64Array(ext.length)
    let sum = 0
    for (let c = 0; c < ext.length; c++) {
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
