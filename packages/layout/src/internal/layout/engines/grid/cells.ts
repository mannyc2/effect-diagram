/**
 * The grid engine's cells: every part a cell and every group a solid rectangle of cells in its container, innermost
 * first, a part placed by the lines and `Port` and `Align` rules that join it to one already placed and sets
 * shelf-packed; then pins moved to their cells, and the columns and rows sized to their parts, labels, group insets
 * and captions. Axis 0 is x and axis 1 is y throughout: columns and rows are the same tracks along either.
 */
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import type * as Layout from "../../layoutTypes.ts"
import * as P from "../../place.ts"

const { v } = P

type Vec = readonly [number, number]
type Axis = 0 | 1
type Both<A> = readonly [A, A]

/** A line or an `Align` as one of its two items sees it: the item it leads to, its part in each, and the sides. */
interface Link {
  readonly to: number
  readonly part: number
  readonly other: number
  readonly side: Vec
  readonly otherSide: Vec
}

const same = (a: Vec, b: Vec): boolean => a[0] === b[0] && a[1] === b[1]
const key = (x: number, y: number): number => (x + 2 ** 20) * 2 ** 21 + y + 2 ** 20
const raise = (xs: Float64Array, i: number, to: number): void => {
  xs[i] = Math.max(v(xs, i), to)
}

/** Parts (0..N-1) and groups (N..N+G-1) as items in containers (the groups, then the top, G), and their links. */
export const treeOf = (graph: Layout.Graph, index: ReadonlyMap<string, number>) => {
  const N = graph.nodes.length
  const G = graph.groups.length
  const gt = P.groupTree(graph, index)
  // A group's container by `parentOf`, not `containerOf`, which answers for a part when one has the group's name.
  const around = [
    ...Array.map(graph.nodes, (n) => gt.containerOf(n.id)),
    ...Array.map(graph.groups, (g) => gt.parentOf.get(g.id) ?? "")
  ]
  const up = Int32Array.from(around, (id) => gt.groupIx.get(id) ?? G)
  const depthOf = (c: number): number => c === G ? 0 : 1 + depthOf(v(up, N + c))
  const depth = [...Array.map(graph.groups, (_, g) => depthOf(g)), 0]
  const kids = P.lists<number>(G + 1)
  for (const i of [...P.ordered(graph, index), ...Array.map(graph.groups, (_, g) => N + g)]) kids[v(up, i)]?.push(i)
  const directionOf = (c: number): Layout.Direction =>
    c === G ? graph.direction : gt.directionOf(graph.groups[c]?.id ?? "")
  const hints = P.lists<Link>(N + G)
  const lines = P.lists<Link>(N + G)
  const join = (into: Array<Array<Link>>, a: number, b: number, sa: Vec, sb: Vec) => {
    let ia = a
    let ib = b
    while (v(up, ia) !== v(up, ib)) {
      if (v(depth, v(up, ia)) >= v(depth, v(up, ib))) ia = N + v(up, ia)
      else ib = N + v(up, ib)
    }
    if (ia === ib) return
    into[ia]?.push({ to: ib, part: a, other: b, side: sa, otherSide: sb })
    into[ib]?.push({ to: ia, part: b, other: a, side: sb, otherSide: sa })
  }
  for (const r of graph.rules) {
    if (!P.isAlign(r)) continue
    const m = P.members(r.targets, index)
    const [after, before]: Both<Vec> = r.axis === "y" ? [[1, 0], [-1, 0]] : [[0, 1], [0, -1]]
    for (let i = 1; i < m.length; i++) join(hints, v(m, i - 1), v(m, i), after, before)
  }
  const ports = P.portsOf(graph)
  const way = (id: string, end: "from" | "to", part: number) => {
    const side = ports(id, end)?.side
    return side === undefined ? undefined : P.sideVector(side, directionOf(v(up, part)))
  }
  for (const like of [false, true]) {
    for (const e of graph.edges) {
      const a = index.get(e.from)
      const b = index.get(e.to)
      if (a === undefined || b === undefined) continue
      const s = way(e.id, "from", a)
      const t = way(e.id, "to", b)
      if (s && t && same(s, t) === like) join(lines, a, b, s, t)
    }
  }
  return { N, G, up, depth, kids, hints, lines, directionOf }
}
/** Parts and groups as items in their containers, and the links between them. */
export type Tree = ReturnType<typeof treeOf>

/**
 * Cells being laid: each item's cell in its container and its size in cells (a group's, once its own are laid), which
 * items are laid, the order the current container's were laid in, and which item takes each of its cells.
 */
interface Cells {
  readonly t: Tree
  readonly at: Both<Int32Array>
  readonly size: Both<Int32Array>
  readonly done: Uint8Array
  readonly order: Array<number>
  readonly taken: Map<number, number>
}

/** Where a part sits along an axis within the item that holds it: its cell plus each of its containers' up to it. */
const within = ({ at, t: { G, N, up } }: Cells, axis: Axis, part: number, item: number): number => {
  let sum = 0
  for (let i = part; i !== item && i < N + G; i = N + (up[i] ?? 0)) sum += at[axis][i] ?? 0
  return sum
}

/** The first item to take a cell of those `i` would cover at (`x`, `y`). */
const collide = ({ size, taken }: Cells, i: number, [x, y]: Vec): number | undefined => {
  for (let cy = y; cy < y + (size[1][i] ?? 0); cy++) {
    for (let cx = x; cx < x + (size[0][i] ?? 0); cx++) {
      const hit = taken.get(key(cx, cy))
      if (hit !== undefined) return hit
    }
  }
  return undefined
}

/** `cell` moved along an axis. */
const moved = (
  cell: Vec,
  axis: Axis,
  by: number
): Vec => (axis === 0 ? [cell[0] + by, cell[1]] : [cell[0], cell[1] + by])

/** How many cells `i` slides from `cell` along an axis, forth (1) or back (-1), until it takes no cell another takes. */
const slide = (c: Cells, i: number, cell: Vec, axis: Axis, sign: number): number => {
  let by = 0
  for (let hit = collide(c, i, cell); hit !== undefined; hit = collide(c, i, moved(cell, axis, by))) {
    const start = c.at[axis][hit] ?? 0
    by = sign > 0 ? start + (c.size[axis][hit] ?? 0) - cell[axis] : start - (c.size[axis][i] ?? 0) - cell[axis]
  }
  return by
}

/** Lays an item at a cell: laid, in order, and taking each cell its size covers. */
const put = (c: Cells, i: number, [x, y]: Vec): void => {
  c.at[0][i] = x
  c.at[1][i] = y
  c.done[i] = 1
  c.order.push(i)
  for (let cy = y; cy < y + (c.size[1][i] ?? 0); cy++) {
    for (let cx = x; cx < x + (c.size[0][i] ?? 0); cx++) c.taken.set(key(cx, cy), i)
  }
}

/** Where along an axis the item `l` leads to lines its part up with this one's, `from` being laid. */
const linedUp = (c: Cells, axis: Axis, from: number, l: Link): number =>
  v(c.at[axis], from) + within(c, axis, l.part, from) - within(c, axis, l.other, l.to)

/**
 * Lays the item a link joins to `from` (laid), when it is not laid yet: beside `from` on the link's side, its joined
 * parts lined up, then slid clear along the link (sides that do not face), or across it to the nearer clear place
 * (sides that face each other, lined up first with the median of what lines by the same sides want, when two or more).
 */
const follow = (c: Cells, from: number, l: Link): void => {
  const { otherSide, side, to } = l
  if (c.done[to] === 1) return
  const like = same(side, otherSide)
  const facing = side[0] + otherSide[0] === 0 && side[1] + otherSide[1] === 0
  const axis = (side[0] !== 0) !== like ? 0 : 1
  const cross = axis === 0 ? 1 : 0
  const sign = like ? 1 : side[axis]
  const beside = v(c.at[axis], from) + (sign > 0 ? v(c.size[axis], from) : -v(c.size[axis], to))
  const cellAt = (across: number): Vec => (axis === 0 ? [beside, across] : [across, beside])
  if (!facing) {
    const cell = cellAt(linedUp(c, cross, from, l) - (like ? 0 : otherSide[cross]))
    return put(c, to, moved(cell, axis, slide(c, to, cell, axis, sign)))
  }
  const wants = Array.map(
    Array.filter(c.t.lines[to] ?? [], (o) => c.done[o.to] === 1 && same(o.otherSide, side) && same(o.side, otherSide)),
    (o) => linedUp(c, cross, o.to, { to, part: o.other, other: o.part, side, otherSide })
  ).sort(Number.Order)
  const cell = cellAt(wants.length > 1 ? v(wants, (wants.length - 1) >> 1) : linedUp(c, cross, from, l))
  const forth = slide(c, to, cell, cross, 1)
  const back = forth === 0 ? 0 : slide(c, to, cell, cross, -1)
  put(c, to, moved(cell, cross, forth <= -back ? forth : back))
}

/**
 * Lays the set of items joined to `start`, from a cell of its own: each laid item's hints (Align rules) first, then
 * its lines, in the order the items were laid.
 */
const laySet = (c: Cells, start: number): void => {
  let hint = c.order.length
  let line = c.order.length
  c.taken.clear()
  put(c, start, [0, 0])
  const hinted = () => {
    for (; hint < c.order.length; hint++) {
      const from = v(c.order, hint)
      for (const l of c.t.hints[from] ?? []) follow(c, from, l)
    }
  }
  hinted()
  for (; line < c.order.length; line++) {
    const from = v(c.order, line)
    for (const l of c.t.lines[from] ?? []) {
      follow(c, from, l)
      hinted()
    }
  }
}

/** The cells a set of items covers along an axis: the first, and how many. */
const covers = (c: Cells, axis: Axis, items: ReadonlyArray<number>) => {
  const from = Number.ReducerMin.combineAll(Array.map(items, (i) => v(c.at[axis], i)))
  const to = Number.ReducerMax.combineAll(Array.map(items, (i) => v(c.at[axis], i) + v(c.size[axis], i)))
  return { from, long: to - from }
}

/**
 * Lays a container: its sets each from a cell of its own, then shelf-packed along its flow, a shelf no longer than the
 * longest set or the square root of their area; a group's size in cells is then known.
 */
const lay = (c: Cells, container: number): void => {
  const { G, N } = c.t
  const axis = P.dirTransform(c.t.directionOf(container)).tb ? 0 : 1
  const cross = axis === 0 ? 1 : 0
  const sets: Array<{ readonly items: ReadonlyArray<number>; readonly a: Covers; readonly b: Covers }> = []
  for (const start of c.t.kids[container] ?? []) {
    if (c.done[start] === 1) continue
    c.order.length = 0
    laySet(c, start)
    const items = [...c.order]
    sets.push({ items, a: covers(c, axis, items), b: covers(c, cross, items) })
  }
  const area = Array.reduce(sets, 0, (sum, { a, b }) => sum + a.long * b.long)
  const limit = Array.reduce(sets, Math.ceil(Math.sqrt(area)), (most, { a }) => Math.max(most, a.long))
  let along = 0
  let down = 0
  let shelf = 0
  let most = 0
  for (const { a, b, items } of sets) {
    if (along > 0 && along + a.long > limit) {
      along = 0
      down += shelf
      shelf = 0
    }
    for (const i of items) {
      c.at[axis][i] = v(c.at[axis], i) - a.from + along
      c.at[cross][i] = v(c.at[cross], i) - b.from + down
    }
    along += a.long
    most = Math.max(most, along)
    shelf = Math.max(shelf, b.long)
  }
  if (container === G) return
  c.size[axis][N + container] = Math.max(1, most)
  c.size[cross][N + container] = Math.max(1, down + shelf)
}
type Covers = ReturnType<typeof covers>

/** Each item's cell from the top's corner, its size in cells, and the groups innermost first. */
export const cellsOf = (t: Tree) => {
  const { depth, G, N, up } = t
  const cells = (fill: number): Both<Int32Array> => [new Int32Array(N + G).fill(fill), new Int32Array(N + G).fill(fill)]
  const c: Cells = { t, at: cells(0), size: cells(1), done: new Uint8Array(N + G), order: [], taken: new Map() }
  const inward = P.indices(G).sort((p, q) => v(depth, q) - v(depth, p))
  for (const container of [...inward, G]) lay(c, container)
  for (const i of [...Array.map(Array.reverse(inward), (g) => N + g), ...P.indices(N)]) {
    if (v(up, i) < G) { for (const at of c.at) at[i] = v(at, i) + v(at, N + v(up, i)) }
  }
  return { at: c.at, size: c.size, inward }
}
type Laid = ReturnType<typeof cellsOf>

/** Moves each pinned part to the cell its pin falls in, when that is free and in the same groups as the part. */
const pinCells = (
  graph: Layout.Graph,
  index: ReadonlyMap<string, number>,
  { G, N, up }: Tree,
  { at, size }: Laid,
  unit: Vec
): void => {
  const keyOf = (i: number) => key(v(at[0], i), v(at[1], i))
  const taken = new Map(Array.map(graph.nodes, (_, i) => [keyOf(i), i] as const))
  for (const [id, pin] of P.pinsOf(graph)) {
    const i = index.get(id)
    if (i === undefined) continue
    const cellOn = (axis: Axis, asked: number | undefined) =>
      Math.floor((asked ?? v(at[axis], i) * unit[axis]) / unit[axis])
    const cell: Vec = [cellOn(0, pin.x), cellOn(1, pin.y)]
    const holds = (k: number) => {
      for (let g = v(up, i); g !== G; g = v(up, N + g)) if (g === k) return true
      return false
    }
    const spans = (axis: Axis, k: number) =>
      cell[axis] >= v(at[axis], N + k) && cell[axis] < v(at[axis], N + k) + v(size[axis], N + k)
    const free = (taken.get(key(...cell)) ?? i) === i
    if (!free || Array.some(graph.groups, (_, k) => (spans(0, k) && spans(1, k)) !== holds(k))) continue
    taken.delete(keyOf(i))
    at[0][i] = cell[0]
    at[1][i] = cell[1]
    taken.set(keyOf(i), i)
  }
}

/**
 * The columns or the rows, of those cells an item starts or ends in: each item's first and last, and of each its size,
 * the gap after it, the room before and after it for group edges, and where it starts; and how far each group's edges
 * stand off its first and last.
 */
const tracksOf = ({ at, size }: Laid, axis: Axis, gap: number) => {
  const from = at[axis]
  const to = from.map((q, i) => q + v(size[axis], i) - 1)
  const nth = new Map(Array.map([...new Set([...from, ...to])].sort(Number.Order), (q, j) => [q, j] as const))
  const each = () => new Float64Array(nth.size)
  return {
    first: from.map((q) => nth.get(q) ?? 0),
    last: to.map((q) => nth.get(q) ?? 0),
    size: each(),
    gap: each().fill(gap),
    before: each(),
    after: each(),
    start: each(),
    near: new Float64Array(from.length),
    far: new Float64Array(from.length)
  }
}
/** The columns or the rows. */
export type Tracks = ReturnType<typeof tracksOf>

/** Pins moved to their cells, then the columns' and rows' widths, gaps, paddings and group insets. */
export const layoutTracks = (
  graph: Layout.Graph,
  index: ReadonlyMap<string, number>,
  t: Tree,
  size: ReturnType<typeof P.sizes>,
  spacing: Layout.Spacing
) => {
  const { G, kids, N, up } = t
  const laid = cellsOf(t)
  const unit: Vec = [
    Number.ReducerMax.combineAll(size.w) + spacing.node || 1,
    Number.ReducerMax.combineAll(size.h) + spacing.rank || 1
  ]
  pinCells(graph, index, t, laid, unit)
  const cols = tracksOf(laid, 0, spacing.node)
  const rows = tracksOf(laid, 1, spacing.rank)
  const cell = (i: number): Vec => [v(cols.first, i), v(rows.first, i)]
  const hold = (i: number, w: number, h: number) => {
    raise(cols.size, v(cols.first, i), w)
    raise(rows.size, v(rows.first, i), h)
  }
  Array.forEach(graph.nodes, (_, i) => hold(i, v(size.w, i), v(size.h, i)))
  Array.forEach(graph.groups, (_, g) => {
    if (kids[g]?.length === 0) hold(N + g, 48, 24)
  })
  for (const e of graph.edges) {
    const a = index.get(e.from)
    const b = index.get(e.to)
    if (e.label === undefined || a === undefined || b === undefined) continue
    const [ca, ra] = cell(a)
    const [cb, rb] = cell(b)
    if (ca !== cb) raise(cols.gap, Math.min(ca, cb), Math.ceil(e.label.width) + 28)
    else {
      raise(cols.size, ca, 2 * Math.ceil(e.label.width / 2) + 8)
      if (ra !== rb) raise(rows.gap, Math.min(ra, rb), e.label.height + 24)
    }
  }
  /** Moves a group's edge `by` out from what it holds, making room for it, and its container's when at the same track. */
  const edge = (g: number, track: Int32Array, out: Float64Array, room: Float64Array, by: number) => {
    const i = N + g
    const c = N + v(up, i)
    out[i] = v(out, i) + by
    raise(room, v(track, i), v(out, i))
    if (c < N + G && v(track, c) === v(track, i)) raise(out, c, v(out, i))
  }
  for (const g of laid.inward) {
    const { label, padding } = graph.groups[g] ?? { padding: 0 }
    const last = v(cols.last, N + g)
    let across = v(cols.near, N + g) + v(cols.far, N + g)
    for (let c = v(cols.first, N + g); c <= last; c++) {
      across += v(cols.size, c) + (c < last ? v(cols.after, c) + v(cols.gap, c) + v(cols.before, c + 1) : 0)
    }
    edge(g, cols.first, cols.near, cols.before, padding)
    edge(g, cols.last, cols.far, cols.after, padding + Math.max(0, (label?.width ?? 0) - across))
    edge(g, rows.first, rows.near, rows.before, padding + (label === undefined ? 0 : label.height + 4))
    edge(g, rows.last, rows.far, rows.after, padding)
  }
  for (const { after, before, gap, size, start } of [cols, rows]) {
    let sum = 0
    for (let c = 0; c < start.length; c++) {
      start[c] = sum + v(before, c)
      sum = v(start, c) + v(size, c) + v(after, c) + v(gap, c)
    }
  }
  return { turn: Math.max(unit[0], unit[1]), cell, cols, rows }
}
