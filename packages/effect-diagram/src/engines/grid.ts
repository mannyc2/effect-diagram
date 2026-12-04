/**
 * The grid engine, today's architecture placer ported. Every part takes a cell and every group a solid rectangle of
 * cells, so a group never holds a part that is not in it: each group is laid out on its own, innermost first, and
 * placed in its parent as one block. A line whose two ends have sides (`Port` rules: `a:R -- L:b` is a's right side
 * to b's left) puts its far end, or the block that holds it, in the next cell that way: facing sides in line, a
 * bend one cell along and one back, like sides side by side. `Align` rules join parts the same way, in a row (axis
 * y) or a column (axis x), and are followed first. A taken place moves the block on along its way, or aside to the
 * nearer free place when its line runs straight, and a part that several placed parts reach through the same sides
 * lines up with the middle one. Parts are placed from the first in order (`Order` rules first); each joined set,
 * and each part joined to none, is then packed in rows (columns for LR and RL, or as a `Group` rule's direction
 * says) about as long as they are deep. A pin takes the cell nearest it, as if every cell were the largest part's
 * size, when that cell is free and inside the part's groups only; else, or when the cell leaves the part more than a
 * pixel from the pin, it is unmet. Columns are as wide as their
 * widest part and rows as tall as their tallest, the same across groups, and each group's padding and caption take
 * room at its edge columns and rows; a part sits at the top of its row, in the middle of its column. A line leaves and
 * enters by its sides, square, with a turn or two between; one that would run through a part that way (its own ends
 * included) goes by the gaps instead, where no part stands: out of its side to the gap beside it, along the gaps
 * between columns and rows with the fewest turns, and into its far side. Honours Pin, Order, Align (followed, then
 * checked), Port, Group (its direction) and Size, and boxes its groups itself.
 */
import {
  empty,
  type End,
  facing,
  indexOf,
  members,
  misaligned,
  once,
  ordered,
  pinsOf,
  portSides,
  routeAll,
  sideVector,
  sizes,
  straight
} from "../internal/place.ts"
import type * as Layout from "../Layout.ts"

type Vec = readonly [number, number]
/** Two parts a line or an alignment joins, the way out of each, and the items of their common container holding them. */
interface Link {
  readonly a: number
  readonly b: number
  readonly sa: Vec
  readonly sb: Vec
  readonly ia: number
  readonly ib: number
}
const v = (a: ArrayLike<number>, i: number): number => a[i] ?? 0
const key = (x: number, y: number): number => (x + 2 ** 20) * 2 ** 21 + y + 2 ** 20
/** Values in order, each to its rank: columns and rows with nothing in them take no room. */
const rank = (values: Iterable<number>): Map<number, number> =>
  new Map([...new Set(values)].sort((p, q) => p - q).map((c, j) => [c, j] as const))

/** Parts (0..N-1) and groups (N..N+G-1) as items in containers (the groups, then the top, G), and their links. */
const treeOf = (graph: Layout.Graph, index: ReadonlyMap<string, number>) => {
  const [N, G] = [graph.nodes.length, graph.groups.length]
  const gIndex = new Map(graph.groups.map((g, i) => [g.id, i] as const))
  const up = new Int32Array(N + G).fill(G)
  graph.nodes.forEach((n, i) => (up[i] = gIndex.get(n.group ?? "") ?? G))
  graph.groups.forEach((g, i) => (up[N + i] = g.parent === g.id ? G : gIndex.get(g.parent ?? "") ?? G))
  const depth = new Int32Array(G + 1)
  for (let g = 0; g < G; g++) {
    let d = 1
    for (let c = v(up, N + g); c !== G && d <= G; c = v(up, N + c)) d++
    if (d > G) up[N + g] = G // A loop of parents is cut where it is found.
  }
  for (let g = 0; g < G; g++) for (let c = g; c !== G && v(depth, g) <= G; c = v(up, N + c)) depth[g] = v(depth, g) + 1
  const kids: Array<Array<number>> = Array.from({ length: G + 1 }, () => [])
  for (const i of ordered(graph, index)) kids[v(up, i)]?.push(i)
  for (let g = 0; g < G; g++) kids[v(up, N + g)]?.push(N + g)
  const ruled = new Map(graph.rules.flatMap((r) => (r._tag === "Group" ? [[r.group, r] as const] : [])))
  const directionOf = (c: number): Layout.Direction =>
    c === G ? graph.direction : ruled.get(graph.groups[c]?.id ?? "")?.direction ?? directionOf(v(up, N + c))

  // A link belongs to the innermost container holding both ends, where it joins the two items that hold them.
  const links: Array<Link> = []
  const hints: Array<Array<number>> = Array.from({ length: N + G }, () => [])
  const lines: Array<Array<number>> = Array.from({ length: N + G }, () => [])
  const join = (to: Array<Array<number>>, a: number, b: number, sa: Vec, sb: Vec) => {
    let [ia, ib, ca, cb] = [a, b, v(up, a), v(up, b)]
    while (ca !== cb) {
      if (v(depth, ca) >= v(depth, cb)) [ia, ca] = [N + ca, v(up, N + ca)]
      else [ib, cb] = [N + cb, v(up, N + cb)]
    }
    if (ia === ib) return
    to[ia]?.push(links.length)
    to[ib]?.push(links.length)
    links.push({ a, b, sa, sb, ia, ib })
  }
  for (const r of graph.rules) {
    const m = r._tag === "Align" ? members(r.targets, index) : []
    const row = r._tag === "Align" && r.axis === "y"
    for (let i = 1; i < m.length; i++) join(hints, v(m, i - 1), v(m, i), row ? [1, 0] : [0, 1], row ? [-1, 0] : [0, -1])
  }
  const sides = portSides(graph)
  const way = (id: string, end: string) => {
    const s = sides.get(`${id}\u0000${end}`)
    return s === undefined ? undefined : sideVector(s, graph.direction)
  }
  // Unlike sides first: a line between like sides says least about where its ends go.
  for (const like of [false, true]) {
    for (const e of graph.edges) {
      const [s, t, a, b] = [way(e.id, "from"), way(e.id, "to"), index.get(e.from), index.get(e.to)]
      if (s === undefined || t === undefined || a === undefined || b === undefined) continue
      if ((s[0] === t[0] && s[1] === t[1]) === like) join(lines, a, b, s, t)
    }
  }

  return { N, G, up, depth, kids, links, hints, lines, directionOf }
}
type Tree = ReturnType<typeof treeOf>

/** Each item's cell in its container, and each group's size in cells: containers innermost first. */
const cellsOf = (t: Tree) => {
  const { N, G, up, depth, kids, links, hints, lines, directionOf } = t
  // Each item's place and size in cells, in its container; groups get their size when laid out.
  const [x, y] = [new Int32Array(N + G), new Int32Array(N + G)]
  const [w, h] = [new Int32Array(N + G).fill(1), new Int32Array(N + G).fill(1)]
  const done = new Uint8Array(N + G)
  const order: Array<number> = []
  const cells = new Map<number, number>()
  /** Where a part sits in an item that holds it (itself, or a group round it). */
  const anchor = (part: number, item: number): Vec => {
    let [ax, ay] = [0, 0]
    for (let c = part; c !== item && c < N + G; c = N + v(up, c)) [ax, ay] = [ax + v(x, c), ay + v(y, c)]
    return [ax, ay]
  }
  const put = (i: number, px: number, py: number) => {
    x[i] = px
    y[i] = py
    done[i] = 1
    order.push(i)
    for (let cy = py; cy < py + v(h, i); cy++) for (let cx = px; cx < px + v(w, i); cx++) cells.set(key(cx, cy), i)
  }
  const collide = (rx: number, ry: number, rw: number, rh: number): number => {
    for (let cy = ry; cy < ry + rh; cy++) {
      for (let cx = rx; cx < rx + rw; cx++) {
        const hit = cells.get(key(cx, cy))
        if (hit !== undefined) return hit
      }
    }
    return -1
  }
  /** How far a block slides along (sx, sy) to be clear: past each block it hits. */
  const slide = (rx: number, ry: number, rw: number, rh: number, sx: number, sy: number): number => {
    let k = 0
    for (let hit = collide(rx, ry, rw, rh); hit >= 0; hit = collide(rx + k * sx, ry + k * sy, rw, rh)) {
      k = sx > 0
        ? v(x, hit) + v(w, hit) - rx
        : sx < 0
        ? rx + rw - v(x, hit)
        : sy > 0
        ? v(y, hit) + v(h, hit) - ry
        : ry + rh - v(y, hit)
    }
    return k
  }
  const follow = (from: number, l: Link | undefined) => {
    const to = l === undefined ? from : l.ia === from ? l.ib : l.ia
    if (l === undefined || done[to] === 1) return
    const [p, q, sp, sq] = l.ia === from ? [l.a, l.b, l.sa, l.sb] : [l.b, l.a, l.sb, l.sa]
    const [[pax, pay], [qax, qay]] = [anchor(p, from), anchor(q, to)]
    const facing = sp[0] + sq[0] === 0 && sp[1] + sq[1] === 0
    const like = sp[0] === sq[0] && sp[1] === sq[1]
    // Like sides: side by side across the way out. A bend: one along, then one back from the side it enters.
    const [dx, dy] = like ? (sp[0] === 0 ? [1, 0] : [0, 1]) : sp
    const [shx, shy] = facing || like ? [0, 0] : [-sq[0], -sq[1]]
    let [bx, by] = dx !== 0
      ? [dx > 0 ? v(x, from) + v(w, from) : v(x, from) - v(w, to), v(y, from) + pay + shy - qay]
      : [v(x, from) + pax + shx - qax, dy > 0 ? v(y, from) + v(h, from) : v(y, from) - v(h, to)]
    if (!facing) {
      const far = slide(bx, by, v(w, to), v(h, to), dx, dy)
      return put(to, bx + dx * far, by + dy * far)
    }
    // Several placed parts reach this one through the same sides: it lines up with the middle one.
    const wanted: Array<number> = []
    for (const j of lines[to] ?? []) {
      const o = links[j]
      if (o === undefined) continue
      const [other, os, ts, op, tp] = o.ib === to ? [o.ia, o.sa, o.sb, o.a, o.b] : [o.ib, o.sb, o.sa, o.b, o.a]
      if (done[other] !== 1 || os[0] !== sp[0] || os[1] !== sp[1] || ts[0] !== sq[0] || ts[1] !== sq[1]) continue
      const [[oax, oay], [tax, tay]] = [anchor(op, other), anchor(tp, to)]
      wanted.push(dx !== 0 ? v(y, other) + oay - tay : v(x, other) + oax - tax)
    }
    wanted.sort((m, n) => m - n)
    if (wanted.length > 1) {
      ;[bx, by] = dx !== 0
        ? [bx, v(wanted, (wanted.length - 1) >> 1)]
        : [v(wanted, (wanted.length - 1) >> 1), by]
    }
    // Taken: aside to the nearer free place, so the line still runs straight.
    const [px, py] = dx === 0 ? [1, 0] : [0, 1]
    const forth = slide(bx, by, v(w, to), v(h, to), px, py)
    const back = forth === 0 ? 0 : slide(bx, by, v(w, to), v(h, to), -px, -py)
    const near = forth <= back ? forth : -back
    put(to, bx + px * near, by + py * near)
  }
  /** A container's items: each joined set from its first item, alignments ahead of lines, then the sets packed. */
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
        const list = lines[v(order, line)] ?? []
        if (hint < order.length) {
          const from = v(order, hint++)
          for (const k of hints[from] ?? []) follow(from, links[k])
        } else if (at >= list.length) [line, at] = [line + 1, 0]
        else follow(v(order, line), links[list[at++] ?? -1])
      }
    }
    starts.push(order.length)
    // The sets in rows (columns for LR and RL), each row about as long as the rows are deep.
    const lr = directionOf(c) === "LR" || directionOf(c) === "RL"
    const [along, across, long, deep] = lr ? [y, x, h, w] : [x, y, w, h]
    const box = starts.slice(0, -1).map((s, j) => {
      const mine = order.slice(s, starts[j + 1])
      const a0 = Math.min(...mine.map((i) => v(along, i)))
      const c0 = Math.min(...mine.map((i) => v(across, i)))
      const a1 = Math.max(...mine.map((i) => v(along, i) + v(long, i)))
      return { mine, a0, c0, long: a1 - a0, deep: Math.max(...mine.map((i) => v(across, i) + v(deep, i))) - c0 }
    })
    const area = box.reduce((sum, b) => sum + b.long * b.deep, 0)
    const limit = Math.max(...box.map((b) => b.long), Math.ceil(Math.sqrt(area)))
    let [a, cc, shelf, most] = [0, 0, 0, 0]
    for (const b of box) {
      if (a > 0 && a + b.long > limit) [a, cc, shelf] = [0, cc + shelf, 0]
      for (const i of b.mine) {
        along[i] = v(along, i) - b.a0 + a
        across[i] = v(across, i) - b.c0 + cc
      }
      a += b.long
      shelf = Math.max(shelf, b.deep)
      most = Math.max(most, a)
    }
    if (c < G) [long[N + c], deep[N + c]] = [Math.max(1, most), Math.max(1, cc + shelf)]
  }
  const inward = [...Array(G).keys()].sort((p, q) => v(depth, q) - v(depth, p))
  for (const c of inward) lay(c)
  lay(G)

  return { x, y, w, h, inward }
}

type Pt = readonly [number, number]
type Box4 = readonly [number, number, number, number]

/** The square way a drawing takes between two ends: out of the first, a turn or two, into the second. */
const square = (s: End, t: End): Array<Pt> => {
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

/** Whether a square stretch runs inside any box (a pixel in from its edges). */
const through = (p: Pt, q: Pt, boxes: ReadonlyArray<Box4>): boolean =>
  boxes.some(([x0, y0, x1, y1]) =>
    Math.min(p[0], q[0]) < x1 - 1 && Math.max(p[0], q[0]) > x0 + 1 && Math.min(p[1], q[1]) < y1 - 1 &&
    Math.max(p[1], q[1]) > y0 + 1
  )

/**
 * Square corners as cubics, one a corner, each from the middle of the stretch before it to the middle of the stretch
 * after it: a drawing that squares lines puts each corner back where it was, and one that curves them rounds it.
 */
const cornered = (pts: ReadonlyArray<Pt>): Float64Array => {
  const [s = [0, 0], t = [0, 0]] = [pts[0], pts.at(-1)]
  if (pts.length < 3) return straight(s[0], s[1], t[0], t[1])
  const out: Array<number> = [s[0], s[1]]
  let from = s
  for (let k = 1; k < pts.length - 1; k++) {
    const [c = [0, 0], next = [0, 0]] = [pts[k], pts[k + 1]]
    const to: Pt = k === pts.length - 2 ? next : [(c[0] + next[0]) / 2, (c[1] + next[1]) / 2]
    out.push(from[0] + (c[0] - from[0]) * 0.55, from[1] + (c[1] - from[1]) * 0.55)
    out.push(to[0] + (c[0] - to[0]) * 0.55, to[1] + (c[1] - to[1]) * 0.55, to[0], to[1])
    from = to
  }
  return Float64Array.from(out)
}

/**
 * The way by the gaps from end `s` of part `a` to end `t` of part `b`: out of the side to the gap line beside it
 * (`gx` the lines between columns, the outer two past the first and last, and `gy` between rows), along the gap lines
 * (a line past the outer ones costs a turn more, and none crosses a group's caption), and into the far side. The
 * fewest turns, each worth `turn` px of way, then the shortest; undefined when there is none, or the two ends meet the
 * same point.
 */
const byGaps = (
  s: End,
  t: End,
  cell: { readonly a: Pt; readonly b: Pt },
  gaps: { readonly gx: Float64Array; readonly gy: Float64Array; readonly captions: ReadonlyArray<Box4> },
  turn: number
): Array<Pt> | undefined => {
  const { captions, gx, gy } = gaps
  const [nc, nr] = [gx.length, gy.length]
  const n = nc * nr
  const xy = (id: number): Pt => (id < n ? [v(gx, id % nc), v(gy, Math.floor(id / nc))] : id === n ? sAt : tAt)
  // Each end on the gap line beside its side, between the two crossings it lies on.
  const attach = (
    e: End,
    [c, r]: Pt
  ): { readonly at: Pt; readonly flat: boolean; readonly ids: readonly [number, number] } => {
    if (Math.abs(e[2]) > Math.abs(e[3])) {
      const k = c + (e[2] > 0 ? 1 : 0)
      return { at: [v(gx, k), e[1]], flat: true, ids: [r * nc + k, (r + 1) * nc + k] }
    }
    const k = r + (e[3] > 0 ? 1 : 0)
    return { at: [e[0], v(gy, k)], flat: false, ids: [k * nc + c, k * nc + c + 1] }
  }
  const [sa, ta] = [attach(s, cell.a), attach(t, cell.b)]
  const [sAt, tAt] = [sa.at, ta.at]
  if (Math.abs(sAt[0] - tAt[0]) < 0.5 && Math.abs(sAt[1] - tAt[1]) < 0.5) return undefined
  // Moves from a point: along its gap line to the next crossings, an end to its two, a crossing to an end beside it.
  const moves = (id: number): Array<number> => {
    if (id === n) {
      const same = sa.ids[0] === ta.ids[0] && sa.ids[1] === ta.ids[1]
      return same ? [...sa.ids, n + 1] : [...sa.ids]
    }
    if (id === n + 1) return []
    const [c, r] = [id % nc, Math.floor(id / nc)]
    const out: Array<number> = []
    if (c > 0) out.push(id - 1)
    if (c < nc - 1) out.push(id + 1)
    if (r > 0) out.push(id - nc)
    if (r < nr - 1) out.push(id + nc)
    if (ta.ids.includes(id)) out.push(n + 1)
    return out
  }
  const outer = (p: Pt, q: Pt) =>
    (p[0] === q[0] && (p[0] === v(gx, 0) || p[0] === v(gx, nc - 1))) ||
    (p[1] === q[1] && (p[1] === v(gy, 0) || p[1] === v(gy, nr - 1)))
  // Dijkstra over (point, way): the way 0 across, 1 down; a change of way is a turn.
  const best = new Float64Array((n + 2) * 2).fill(Infinity)
  const back = new Int32Array((n + 2) * 2).fill(-1)
  const heap: Array<readonly [number, number]> = []
  const push = (cost: number, state: number) => {
    heap.push([cost, state])
    for (let i = heap.length - 1; i > 0;) {
      const up = (i - 1) >> 1
      if ((heap[up]?.[0] ?? 0) <= cost) break
      ;[heap[i], heap[up]] = [heap[up] ?? [0, 0], heap[i] ?? [0, 0]]
      i = up
    }
  }
  const pop = (): readonly [number, number] | undefined => {
    const top = heap[0]
    const last = heap.pop()
    if (heap.length > 0 && last !== undefined) {
      heap[0] = last
      for (let i = 0;;) {
        const [l, r] = [2 * i + 1, 2 * i + 2]
        let m = i
        if ((heap[l]?.[0] ?? Infinity) < (heap[m]?.[0] ?? Infinity)) m = l
        if ((heap[r]?.[0] ?? Infinity) < (heap[m]?.[0] ?? Infinity)) m = r
        if (m === i) break
        ;[heap[i], heap[m]] = [heap[m] ?? [0, 0], heap[i] ?? [0, 0]]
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
    if (cost > v(best, state)) continue
    const [id, way] = [state >> 1, state & 1]
    if (id === n + 1) continue
    const p = xy(id)
    for (const next of moves(id)) {
      const q = xy(next)
      if (through(p, q, captions)) continue
      const w = Math.abs(q[0] - p[0]) > Math.abs(q[1] - p[1]) ? 0 : 1
      // The last stretch into the far side's own way: a turn there too, when it differs.
      const arrive = next === n + 1 && w !== (ta.flat ? 0 : 1) ? turn : 0
      const c = cost + Math.abs(q[0] - p[0]) + Math.abs(q[1] - p[1]) + (w === way ? 0 : turn) + arrive +
        (outer(p, q) ? turn : 0)
      const ns = next * 2 + w
      if (c < v(best, ns)) {
        best[ns] = c
        back[ns] = state
        push(c, ns)
      }
    }
  }
  const end = v(best, (n + 1) * 2) <= v(best, (n + 1) * 2 + 1) ? (n + 1) * 2 : (n + 1) * 2 + 1
  if (v(best, end) === Infinity) return undefined
  const way: Array<Pt> = [[t[0], t[1]]]
  for (let st = end; st >= 0; st = v(back, st)) way.push(xy(st >> 1))
  way.push([s[0], s[1]])
  way.reverse()
  // Corners only: a point on the straight between its neighbours goes.
  return way.filter((p, i) => {
    const [a, b] = [way[i - 1], way[i + 1]]
    if (a === undefined || b === undefined) return true
    return !((a[0] === p[0] && p[0] === b[0]) || (a[1] === p[1] && p[1] === b[1]))
  })
}

const place = (graph: Layout.Graph, spacing: Layout.Spacing): Layout.Placed => {
  if (graph.nodes.length === 0) return empty(graph)
  const index = indexOf(graph)
  const size = sizes(graph, index)
  const t = treeOf(graph, index)
  const { N, G, up, kids } = t
  const { x, y, w, h, inward } = cellsOf(t)
  // Cells across the whole drawing: each group's corner from the top down, then each part's.
  const [gc, gr] = [new Int32Array(G), new Int32Array(G)]
  for (const g of [...inward].reverse()) {
    const p = v(up, N + g)
    ;[gc[g], gr[g]] = [v(x, N + g) + (p === G ? 0 : v(gc, p)), v(y, N + g) + (p === G ? 0 : v(gr, p))]
  }
  const col = Int32Array.from(graph.nodes, (_, i) => v(x, i) + (v(up, i) === G ? 0 : v(gc, v(up, i))))
  const row = Int32Array.from(graph.nodes, (_, i) => v(y, i) + (v(up, i) === G ? 0 : v(gr, v(up, i))))
  // A pin takes the cell nearest it, when that is free and inside the part's groups and no other.
  const unmet: Array<Layout.Rule> = []
  const [cw, ch] = [Math.max(...size.w) + spacing.node, Math.max(...size.h) + spacing.rank]
  const taken = new Map(graph.nodes.map((_, i) => [key(v(col, i), v(row, i)), i] as const))
  for (const [id, pin] of pinsOf(graph)) {
    const i = index.get(id)
    if (i === undefined) continue
    const [cx, cy] = [Math.floor((pin.x ?? v(col, i) * cw) / cw), Math.floor((pin.y ?? v(row, i) * ch) / ch)]
    const holds = (g: number) => {
      for (let c = v(up, i); c !== G; c = v(up, N + c)) if (c === g) return true
      return false
    }
    const inside = (g: number) =>
      cx >= v(gc, g) && cx < v(gc, g) + v(w, N + g) && cy >= v(gr, g) && cy < v(gr, g) + v(h, N + g)
    if ((taken.get(key(cx, cy)) ?? i) !== i || graph.groups.some((_, g) => inside(g) !== holds(g))) {
      unmet.push(pin)
      continue
    }
    taken.delete(key(v(col, i), v(row, i)))
    taken.set(key(cx, cy), i)
    ;[col[i], row[i]] = [cx, cy]
  }

  // Columns as wide as their widest part, rows as tall as their tallest; an empty group takes a small cell.
  const edges = (start: Int32Array, extent: Int32Array) =>
    graph.groups.flatMap((_, g) => [v(start, g), v(start, g) + v(extent, N + g) - 1])
  const [colOf, rowOf] = [rank([...col, ...edges(gc, w)]), rank([...row, ...edges(gr, h)])]
  const [colW, rowH] = [new Float64Array(colOf.size), new Float64Array(rowOf.size)]
  const [gapX, gapY] = [
    new Float64Array(colOf.size).fill(spacing.node),
    new Float64Array(rowOf.size).fill(spacing.rank)
  ]
  const [cOf, rOf] = [(i: number) => colOf.get(v(col, i)) ?? 0, (i: number) => rowOf.get(v(row, i)) ?? 0]
  graph.nodes.forEach((_, i) => {
    colW[cOf(i)] = Math.max(v(colW, cOf(i)), v(size.w, i))
    rowH[rOf(i)] = Math.max(v(rowH, rOf(i)), v(size.h, i))
  })
  graph.groups.forEach((_, g) => {
    if ((kids[g]?.length ?? 0) > 0) return
    const [c, r] = [colOf.get(v(gc, g)) ?? 0, rowOf.get(v(gr, g)) ?? 0]
    ;[colW[c], rowH[r]] = [Math.max(v(colW, c), 48), Math.max(v(rowH, r), 24)]
  })
  // A line's label needs room in the gap it crosses, or across its column.
  for (const e of graph.edges) {
    const [a, b] = [index.get(e.from), index.get(e.to)]
    if (e.label === undefined || a === undefined || b === undefined) continue
    if (cOf(a) !== cOf(b)) {
      const c = Math.min(cOf(a), cOf(b))
      gapX[c] = Math.max(v(gapX, c), Math.ceil(e.label.width) + 28)
      continue
    }
    colW[cOf(a)] = Math.max(v(colW, cOf(a)), 2 * Math.ceil(e.label.width / 2) + 8)
    if (rOf(a) !== rOf(b)) {
      gapY[Math.min(rOf(a), rOf(b))] = Math.max(v(gapY, Math.min(rOf(a), rOf(b))), e.label.height + 24)
    }
  }
  // Room round each group at its edge columns and rows, its caption at the top; a group sharing an edge with one
  // inside it stands that much further out. Innermost first, so each is settled before the group round it.
  const [insL, insR, insT, insB] = [new Float64Array(G), new Float64Array(G), new Float64Array(G), new Float64Array(G)]
  const [colL, colR] = [new Float64Array(colOf.size), new Float64Array(colOf.size)]
  const [rowT, rowB] = [new Float64Array(rowOf.size), new Float64Array(rowOf.size)]
  const span = (g: number) =>
    [
      colOf.get(v(gc, g)) ?? 0,
      colOf.get(v(gc, g) + v(w, N + g) - 1) ?? 0,
      rowOf.get(v(gr, g)) ?? 0,
      rowOf.get(v(gr, g) + v(h, N + g) - 1) ?? 0
    ] as const
  for (const g of inward) {
    const { label, padding } = graph.groups[g] ?? { padding: 0 }
    const [c0, c1, r0, r1] = span(g)
    let across = v(insL, g) + v(insR, g)
    for (let c = c0; c <= c1; c++) across += v(colW, c) + (c < c1 ? v(colR, c) + v(gapX, c) + v(colL, c + 1) : 0)
    insL[g] = padding + v(insL, g)
    insR[g] = padding + v(insR, g) + Math.max(0, (label?.width ?? 0) - across)
    insT[g] = padding + (label === undefined ? 0 : label.height + 4) + v(insT, g)
    insB[g] = padding + v(insB, g)
    colL[c0] = Math.max(v(colL, c0), v(insL, g))
    colR[c1] = Math.max(v(colR, c1), v(insR, g))
    rowT[r0] = Math.max(v(rowT, r0), v(insT, g))
    rowB[r1] = Math.max(v(rowB, r1), v(insB, g))
    const p = v(up, N + g)
    if (p === G) continue
    const [p0, p1, q0, q1] = span(p)
    if (p0 === c0) insL[p] = Math.max(v(insL, p), v(insL, g))
    if (p1 === c1) insR[p] = Math.max(v(insR, p), v(insR, g))
    if (q0 === r0) insT[p] = Math.max(v(insT, p), v(insT, g))
    if (q1 === r1) insB[p] = Math.max(v(insB, p), v(insB, g))
  }
  const starts = (size: Float64Array, before: Float64Array, after: Float64Array, gap: Float64Array) => {
    const at = new Float64Array(size.length)
    for (let [c, sum] = [0, 0]; c < size.length; c++) {
      at[c] = sum + v(before, c)
      sum = v(at, c) + v(size, c) + v(after, c) + (c < size.length - 1 ? v(gap, c) : 0)
    }
    return at
  }
  const [X, Y] = [starts(colW, colL, colR, gapX), starts(rowH, rowT, rowB, gapY)]
  const px = Float64Array.from(graph.nodes, (_, i) => v(X, cOf(i)) + v(colW, cOf(i)) / 2)
  const py = Float64Array.from(graph.nodes, (_, i) => v(Y, rOf(i)) + v(size.h, i) / 2)
  const groups = new Float64Array(G * 4)
  graph.groups.forEach((_, g) => {
    const [c0, c1, r0, r1] = span(g)
    const [x0, y0] = [v(X, c0) - v(insL, g), v(Y, r0) - v(insT, g)]
    groups.set([x0, y0, v(X, c1) + v(colW, c1) + v(insR, g) - x0, v(Y, r1) + v(rowH, r1) + v(insB, g) - y0], g * 4)
  })
  const [C, R] = [colOf.size - 1, rowOf.size - 1]
  const routes = routeAll(graph, index, px, py, size.w, size.h)
  // The gap lines: between each two columns (rows), clear of the parts and of the groups' room, and one past each
  // outer column (row).
  const gaps = (at: Float64Array, extent: Float64Array, before: Float64Array, after: Float64Array, gap: number) => {
    const out = new Float64Array(at.length + 1)
    out[0] = v(at, 0) - v(before, 0) - gap / 2
    for (let c = 1; c < at.length; c++) {
      out[c] = (v(at, c - 1) + v(extent, c - 1) + v(after, c - 1) + v(at, c) - v(before, c)) / 2
    }
    out[at.length] = v(at, at.length - 1) + v(extent, at.length - 1) + v(after, at.length - 1) + gap / 2
    return out
  }
  const [gx, gy] = [gaps(X, colW, colL, colR, spacing.node), gaps(Y, rowH, rowT, rowB, spacing.rank)]
  // Each group's caption, in its top left corner (the room `insT` keeps for it).
  const captions = graph.groups.flatMap((g, i): Array<Box4> => {
    const [c0, , r0] = span(i)
    const [x0, y0] = [v(X, c0) - v(insL, i), v(Y, r0) - v(insT, i)]
    return g.label === undefined ? [] : [[x0, y0, x0 + g.padding + g.label.width + 8, y0 + g.padding + g.label.height]]
  })
  const boxes = graph.nodes.map((_, i): Box4 => {
    const [hw, top] = [v(size.w, i) / 2, v(py, i) - v(size.h, i) / 2]
    return [v(px, i) - hw, top, v(px, i) + hw, top + v(size.h, i)]
  })
  const sides = portSides(graph)
  graph.edges.forEach((e, k) => {
    const [a, b] = [index.get(e.from), index.get(e.to)]
    if (a === undefined || b === undefined || a === b) return
    const end = (i: number, o: number, which: string): End => {
      const side = sides.get(`${e.id}\u0000${which}`)
      const [cx, cy, bw, bh] = [v(px, i), v(py, i), v(size.w, i), v(size.h, i)]
      if (side === undefined) return facing(cx, cy, bw, bh, v(px, o), v(py, o))
      const [sx, sy] = sideVector(side, graph.direction)
      return [cx + (sx * bw) / 2, cy + (sy * bh) / 2, sx, sy]
    }
    const [s, t] = [end(a, b, "from"), end(b, a, "to")]
    const simple = square(s, t)
    if (!simple.some((p, j) => j > 0 && through(simple[j - 1] ?? p, p, boxes))) return
    const cell = { a: [cOf(a), rOf(a)] as const, b: [cOf(b), rOf(b)] as const }
    const way = byGaps(s, t, cell, { captions, gx, gy }, Math.max(cw, ch))
    if (way !== undefined) routes[k] = cornered(way)
  })
  unmet.push(...misaligned(graph, index, px, py, size))
  // A cell rarely puts its part at the pin: a part more than a pixel from its pin is unmet, said rather than kept.
  for (const [id, pin] of pinsOf(graph)) {
    const i = index.get(id) ?? -1
    const off = (at: number | undefined, p: Float64Array) => i >= 0 && at !== undefined && Math.abs(v(p, i) - at) > 1
    if (!unmet.includes(pin) && (off(pin.x, px) || off(pin.y, py))) unmet.push(pin)
  }
  return {
    width: v(X, C) + v(colW, C) + v(colR, C),
    height: v(Y, R) + v(rowH, R) + v(rowB, R),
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
  run: (graph, spacing) => once(graph, () => place(graph, spacing))
}
