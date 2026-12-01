/**
 * The grid arrangement: boxes in rows and columns, with spans, and grids inside grids. Block diagrams and C4
 * diagrams place their parts this way and differ only in who decides the rows and columns, so they share this
 * module's arrangement and its router. `nested` takes a tree of grids (a grid holds nodes, spaces and grids, in
 * rows of so many columns) and sizes every grid around what it holds. A grid with an id and a frame is drawn as
 * a group's frame.
 *
 * Lines run by `route`: from the side of one box that faces the other, to the side that faces back, spread
 * along a side where several share it. A line may end at a frame instead of a node.
 */
import { Option } from "effect"
import type * as Algorithm from "../../draw/Algorithm.ts"
import { own, type Placement, type Sizes } from "./Arrange.ts"
import type { Indexed } from "../layout/Indexed.ts"
import type { Diagram } from "../../model/Diagram.ts"
import * as Geometry from "../model/Geometry.ts"
import type { Box, Curve, Point, Side } from "../model/Geometry.ts"
import * as Layout from "../layout/Layout.ts"
import * as Problem from "../../model/Problem.ts"
import * as Scene from "../scene/Scene.ts"

/** A node in a grid, by its id, across `columns` columns. */
export type Leaf = Readonly<{
  type: "node"
  id: string
  columns?: number | undefined
  /** Keeps its own size, in the middle of its cell, where a node would otherwise fill it. */
  natural?: boolean | undefined
}>

/** Empty cells, `columns` of them across. */
export type Space = Readonly<{ type: "space"; columns?: number | undefined }>

/** A grid inside a grid. With a `frame` it is drawn as that group's frame, with room for its label. */
export type Grid = Readonly<{
  type: "grid"
  /** The group this grid is the frame of. A grid without one is only a way to lay things out. */
  frame?: string | undefined
  /** How many columns a row has. Left out, everything is on one row. */
  columns?: number | undefined
  /** How many of the outer grid's columns it spans. */
  span?: number | undefined
  items: ReadonlyArray<Item>
}>

export type Item = Leaf | Space | Grid

export const node = (id: string, columns?: number, natural?: boolean): Leaf => ({
  type: "node",
  id,
  ...(columns === undefined ? {} : { columns }),
  ...(natural === true ? { natural } : {})
})

export const space = (columns?: number): Space => ({ type: "space", ...(columns === undefined ? {} : { columns }) })

export const grid = (items: ReadonlyArray<Item>, options: Readonly<{ frame?: string | undefined; columns?: number | undefined; span?: number | undefined }> = {}): Grid => ({
  type: "grid",
  items,
  ...options
})

export const DEFAULTS = {
  node: { width: 168, height: 56 },
  gap: 24,
  pad: 16,
  header: 28,
  margin: 16
} as const

export type Options = Readonly<{
  /** The size of a node that doesn't have its own in `sizes`. */
  node?: Readonly<{ width: number; height: number }> | undefined
  gap?: number | undefined
  /** The room between two columns, where it differs from `gap`: room for the words on a line between them. */
  gapX?: number | undefined
  /** The room between two rows. */
  gapY?: number | undefined
  /** The room inside a frame, around what it holds. */
  pad?: number | undefined
  /** The room at the top of a labelled frame for its label. */
  header?: number | undefined
  margin?: number | undefined
  /** Every column of a grid as wide as its widest, as a block diagram has them. */
  uniform?: boolean | undefined
  /** Every row that holds a node as tall as the tallest node of its grid. */
  evenRows?: boolean | undefined
  /** A grid inside a cell fills it, instead of keeping its own size. */
  fill?: boolean | undefined
  /** Per line, the frame it ends at in place of the node the diagram names. */
  lifts?: ReadonlyArray<Readonly<{ from?: string | undefined; to?: string | undefined }>> | undefined
}>

type Settings = Readonly<{
  node: Readonly<{ width: number; height: number }>
  gapX: number
  gapY: number
  pad: number
  header: number
  margin: number
  uniform: boolean
  evenRows: boolean
  fill: boolean
}>

const settingsOf = (options: Options): Settings => ({
  node: options.node ?? DEFAULTS.node,
  gapX: options.gapX ?? options.gap ?? DEFAULTS.gap,
  gapY: options.gapY ?? options.gap ?? DEFAULTS.gap,
  pad: options.pad ?? DEFAULTS.pad,
  header: options.header ?? DEFAULTS.header,
  margin: options.margin ?? DEFAULTS.margin,
  uniform: options.uniform ?? false,
  evenRows: options.evenRows ?? false,
  fill: options.fill ?? false
})

// ---------------------------------------------------------------------------------------------- nested

type Tree =
  | Readonly<{ t: "leaf"; id: string; span: number; w: number; h: number; natural: boolean }>
  | Readonly<{ t: "space"; span: number; w: number; h: number }>
  | Readonly<{
    t: "grid"
    frame: string | undefined
    span: number
    pad: number
    head: number
    cells: ReadonlyArray<Readonly<{ kid: Tree; column: number; row: number; span: number }>>
    columns: ReadonlyArray<number>
    rows: ReadonlyArray<number>
    w: number
    h: number
  }>

const spanOf = (item: Item): number => {
  const raw = item.type === "grid" ? item.span : item.columns
  return raw !== undefined && Number.isFinite(raw) && raw >= 1 ? Math.min(Math.floor(raw), 1000) : 1
}

const total = (sizes: ReadonlyArray<number>): number => sizes.reduce((sum, size) => sum + size, 0)

const measure = (item: Item, sizes: Sizes, s: Settings, labelled: ReadonlyMap<string, number>): Tree => {
  if (item.type === "node") {
    const own = sizes[item.id]
    return {
      t: "leaf",
      id: item.id,
      span: spanOf(item),
      w: item.natural === true && own !== undefined ? (own.width ?? s.node.width) : Math.max(s.node.width, own?.width ?? 0),
      h: item.natural === true && own !== undefined ? (own.height ?? s.node.height) : Math.max(s.node.height, own?.height ?? 0),
      natural: item.natural === true
    }
  }
  if (item.type === "space") return { t: "space", span: spanOf(item), w: 0, h: 0 }
  const kids = item.items.map((kid) => measure(kid, sizes, s, labelled))
  const per = item.columns !== undefined && item.columns >= 1 ? Math.floor(item.columns) : Number.POSITIVE_INFINITY
  let position = 0
  const cells = kids.map((kid) => {
    const column = Number.isFinite(per) ? position % per : position
    const row = Number.isFinite(per) ? Math.floor(position / per) : 0
    const span = Number.isFinite(per) ? Math.min(kid.span, per - column) : kid.span
    position += span
    return { kid, column, row, span }
  })
  const count = Math.max(0, ...cells.map((cell) => cell.column + cell.span))
  const lines = Math.max(0, ...cells.map((cell) => cell.row + 1))
  const columns = Array.from({ length: count }, () => 0)
  const rows = Array.from({ length: lines }, () => 0)
  for (const cell of cells) {
    if (cell.span === 1) columns[cell.column] = Math.max(columns[cell.column] ?? 0, cell.kid.w)
  }
  for (const cell of cells) {
    if (cell.span === 1) continue
    const spanned = columns.slice(cell.column, cell.column + cell.span)
    const have = total(spanned) + s.gapX * (cell.span - 1)
    if (have < cell.kid.w) {
      const extra = (cell.kid.w - have) / cell.span
      for (let at = cell.column; at < cell.column + cell.span; at++) columns[at] = (columns[at] ?? 0) + extra
    }
  }
  if (s.uniform && count > 0) {
    const widest = Math.max(...columns, ...cells.filter((cell) => cell.kid.t !== "space").map((cell) => (cell.kid.w - s.gapX * (cell.span - 1)) / cell.span))
    columns.fill(widest)
  }
  const tallest = Math.max(0, ...cells.filter((cell) => cell.kid.t === "leaf").map((cell) => cell.kid.h))
  const holdsLeaf = rows.map((_, row) => cells.some((cell) => cell.row === row && cell.kid.t === "leaf"))
  for (const cell of cells) rows[cell.row] = Math.max(rows[cell.row] ?? 0, cell.kid.h)
  if (s.evenRows) rows.forEach((_, row) => (rows[row] = holdsLeaf[row] === true ? Math.max(rows[row] ?? 0, tallest) : (rows[row] ?? 0)))
  const framed = item.frame !== undefined
  const pad = framed ? s.pad : 0
  const head = framed && labelled.has(item.frame ?? "") ? s.header : 0
  const wide = total(columns) + s.gapX * Math.max(0, count - 1) + pad * 2
  const w = Math.max(wide, framed ? (labelled.get(item.frame ?? "") ?? 0) + 2 * 16 : 0)
  const h = total(rows) + s.gapY * Math.max(0, lines - 1) + pad * 2 + head
  return { t: "grid", frame: item.frame, span: spanOf(item), pad, head, cells, columns, rows, w, h }
}

type Placed = {
  nodes: Map<string, Box>
  frames: Array<Readonly<{ id: string; box: Box }>>
}

const place = (tree: Tree, box: Box, s: Settings, out: Placed): void => {
  if (tree.t === "leaf") {
    out.nodes.set(
      tree.id,
      tree.natural
        ? { x: box.x + (box.width - tree.w) / 2, y: box.y + (box.height - tree.h) / 2, width: tree.w, height: tree.h }
        : box
    )
    return
  }
  if (tree.t === "space") return
  if (tree.frame !== undefined) out.frames.push({ id: tree.frame, box })
  const extraW = Math.max(0, box.width - tree.w)
  const extraH = Math.max(0, box.height - tree.h)
  const count = tree.columns.length
  const columns = tree.columns.map((width) => width + (count === 0 ? 0 : extraW / count))
  const naturalRows = total(tree.rows)
  const rows = tree.rows.map((height) =>
    naturalRows > 0 ? height + (extraH * height) / naturalRows : height + (tree.rows.length === 0 ? 0 : extraH / tree.rows.length)
  )
  const lefts: Array<number> = []
  columns.reduce((at, width) => {
    lefts.push(at)
    return at + width + s.gapX
  }, box.x + tree.pad)
  const tops: Array<number> = []
  rows.reduce((at, height) => {
    tops.push(at)
    return at + height + s.gapY
  }, box.y + tree.pad + tree.head)
  for (const cell of tree.cells) {
    const x = lefts[cell.column] ?? box.x
    const y = tops[cell.row] ?? box.y
    const width = total(columns.slice(cell.column, cell.column + cell.span)) + s.gapX * (cell.span - 1)
    const height = rows[cell.row] ?? 0
    if (cell.kid.t === "grid" && !s.fill) {
      place(cell.kid, { x, y, width: Math.min(width, Math.max(cell.kid.w, 0)), height: Math.min(height, cell.kid.h) }, s, out)
    } else place(cell.kid, { x, y, width, height }, s, out)
  }
}

const idsOf = (item: Item): ReadonlyArray<string> =>
  item.type === "node" ? [item.id] : item.type === "space" ? [] : item.items.flatMap(idsOf)

const framesOf = (item: Item): ReadonlyArray<string> =>
  item.type === "grid" ? [...(item.frame === undefined ? [] : [item.frame]), ...item.items.flatMap(framesOf)] : []

/**
 * The part a grid's problem about an id is at: the node or the group with the id, which a type that draws its model
 * as a graph says at the part of its model it came from, or the whole diagram where neither has it. A block or C4
 * model has no `layout` for the grid to be at: the grid is drawn from its parts.
 */
const partWith = (diagram: Diagram, id: string): string => {
  const node = diagram.nodes.findIndex((each) => each.id === id)
  if (node !== -1) return `nodes[${node}]`
  const group = (diagram.groups ?? []).findIndex((each) => each.id === id)
  return group === -1 ? "" : `groups[${group}]`
}

/** What keeps the grid from placing the diagram: a node it leaves out or names twice, a name that isn't one, a frame with no group. */
const checkGrid = (diagram: Diagram, ids: ReadonlyArray<string>, frames: ReadonlyArray<string>): ReadonlyArray<Problem.Problem> => {
  const known = new Set(diagram.nodes.map((node) => node.id))
  const groups = new Set((diagram.groups ?? []).map((group) => group.id))
  const seen = new Set<string>()
  const out: Array<Problem.Problem> = []
  for (const id of ids) {
    if (!known.has(id)) out.push(Problem.make({
      code: "grid-unknown-node",
      path: partWith(diagram, id),
      what: `The grid places "${id}", which isn't a node`,
      why: "There's nothing to draw there",
      fix: `Name one of the diagram's nodes, or remove "${id}" from the grid`
    }))
    else if (seen.has(id)) out.push(Problem.make({ code: "grid-twice", path: partWith(diagram, id), what: `The grid places "${id}" twice`, why: "A node is in one place", fix: `Keep one of them` }))
    seen.add(id)
  }
  diagram.nodes.forEach((node, index) => {
    if (!seen.has(node.id)) out.push(Problem.make({
      code: "grid-missing-node",
      path: `nodes[${index}]`,
      what: `The grid leaves "${node.id}" out`,
      why: "It would not be drawn",
      fix: `Put "${node.id}" in a cell of the grid`
    }))
  })
  for (const frame of frames) {
    if (!groups.has(frame)) out.push(Problem.make({
      code: "grid-unknown-frame",
      path: partWith(diagram, frame),
      what: `The grid frames "${frame}", which isn't a group`,
      why: "A frame is a group's",
      fix: `Name one of the diagram's groups`
    }))
  }
  return out
}

const reading = (nodes: ReadonlyArray<Readonly<{ id: string; box: Box }>>): Scene.Section["nodes"] =>
  Layout.readingOrderOf(nodes.map((placed) => placed.box)).flatMap((index) => {
    const found = nodes[index]
    return found === undefined ? [] : [found.id]
  })

/** The groups with a label, which need room above them for it. */
const labelledGroups = (diagram: Diagram): ReadonlyMap<string, number> =>
  new Map(
    (diagram.groups ?? []).flatMap((group): ReadonlyArray<readonly [string, number]> =>
      group.label === undefined || group.label.trim() === ""
        ? []
        : Option.toArray(Option.map(Layout.frameLabelBox({ x: 0, y: 0, width: 0, height: 0 }, group), (box) => [group.id, box.width] as const))
    )
  )

const placement = (
  checked: Indexed,
  nodes: ReadonlyArray<Readonly<{ id: string; box: Box }>>,
  frames: ReadonlyArray<Readonly<{ id: string; box: Box }>>,
  margin: number,
  options: Options
): Placement => {
  const routed = routing(checked, nodes, frames, options)
  const lines = routed.routes.flatMap((found) => Option.toArray(found).flat())
  const pills = routed.spots.flatMap((spot, index): ReadonlyArray<Box> => {
    const label = checked.diagram.edges[index]?.label
    return Option.isSome(spot) && labelled(label) ? [Layout.labelRoom(checked.diagram, index, label, spot.value)] : []
  })
  const reach = lines.flatMap((curve) => [curve.start, curve.end]).map((point): Box => ({ x: point.x, y: point.y, width: 0, height: 0 }))
  const everything = [...nodes.map((placed) => placed.box), ...frames.map((frame) => frame.box), ...reach, ...pills]
  const bounds = everything.length === 0 ? { x: 0, y: 0, width: 0, height: 0 } : Geometry.union(everything)
  const dx = margin - bounds.x
  const dy = margin - bounds.y
  const shift = (box: Box): Box => ({ ...box, x: box.x + dx, y: box.y + dy })
  const move = (point: Point): Point => ({ x: point.x + dx, y: point.y + dy })
  const moved = nodes.map((placed) => ({ id: placed.id, box: shift(placed.box) }))
  return {
    width: bounds.width + margin * 2,
    height: bounds.height + margin * 2,
    nodes: moved,
    frames: frames.map((frame) => ({ id: frame.id, box: shift(frame.box) })),
    headers: [],
    bands: [],
    dividers: [],
    order: [{ nodes: reading(moved) }],
    routes: routed.routes.map((found) => Option.map(found, (curves) => curves.map((curve): Curve => ({ start: move(curve.start), c1: move(curve.c1), c2: move(curve.c2), end: move(curve.end) })))),
    spots: routed.spots.map((spot) => Option.map(spot, move)),
    route: Option.none()
  }
}

/** A tree of grids as a graph's algorithm. `root` holds everything, and has no frame of its own. */
export const nested = (root: Grid, options: Options = {}): Algorithm.Graph => {
  const s = settingsOf(options)
  return {
    family: "graph",
    name: "grid",
    check: (diagram) => checkGrid(diagram, idsOf(root), framesOf(root)),
    place: (checked, { sizes }) => {
      const tree = measure(root, sizes, s, labelledGroups(checked.diagram))
      const out: Placed = { nodes: new Map(), frames: [] }
      place(tree, { x: 0, y: 0, width: tree.w, height: tree.h }, s, out)
      const nodes = checked.diagram.nodes.map((n) => ({ id: n.id, box: out.nodes.get(n.id) ?? { x: 0, y: 0, width: 0, height: 0 } }))
      return placement(checked, nodes, out.frames, s.margin, options)
    },
    route: own
  }
}

// ---------------------------------------------------------------------------------------------- route

const NOWHERE: Box = { x: 0, y: 0, width: 0, height: 0 }

/** The room between a line and a box it goes around. */
const MARGIN = 12

const SIDES: ReadonlyArray<Side> = ["right", "bottom", "left", "top"]

/** Whether two boxes share more than an edge. */
const crowds = (a: Box, b: Box): boolean =>
  a.x < b.x + b.width - 0.01 && b.x < a.x + a.width - 0.01 && a.y < b.y + b.height - 0.01 && b.y < a.y + a.height - 0.01

type Port = Readonly<{ side: Side; at: Point; cost: number }>

/**
 * The shortest line with right-angle bends from one of the start's ports to one of the end's, around every
 * obstacle: a search over the lines that run along the boxes' edges and through the middle of the gaps
 * between them, charging for each bend and for a port that doesn't face the other end.
 */
const DIR: ReadonlyArray<number> = [1, 0, -1, 0]

const lowerBound = (arr: ReadonlyArray<number>, val: number): number => {
  let lo = 0
  let hi = arr.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if ((arr[mid] ?? 0) < val) lo = mid + 1
    else hi = mid
  }
  return lo
}

const buildGridMasks = (
  X: ReadonlyArray<number>, Y: ReadonlyArray<number>, obstacles: ReadonlyArray<Box>
): readonly [Uint8Array, Uint8Array, Uint8Array] => {
  const nx = X.length, ny = Y.length, cells = nx * ny
  const ptBlocked = new Uint8Array(cells), hFlags = new Uint8Array(cells), vFlags = new Uint8Array(cells)
  for (const box of obstacles) {
    const bx0 = box.x, bx1 = bx0 + box.width, by0 = box.y, by1 = by0 + box.height
    const ixStart = lowerBound(X, bx0 + 0.01 + 1e-9), iyStart = lowerBound(Y, by0 + 0.01 + 1e-9)
    let ixEnd = ixStart, iyEnd = iyStart
    while (ixEnd < nx && (X[ixEnd] ?? 0) < bx1 - 0.01) ixEnd++
    while (iyEnd < ny && (Y[iyEnd] ?? 0) < by1 - 0.01) iyEnd++
    for (let j = iyStart; j < iyEnd; j++) ptBlocked.fill(1, j * nx + ixStart, j * nx + ixEnd)
    for (let i = Math.max(0, ixStart - 1); iyStart < iyEnd && i + 1 < nx && (X[i] ?? 0) < bx1 - 0.01; i++) {
      if ((X[i + 1] ?? 0) > bx0 + 0.01) for (let j = iyStart; j < iyEnd; j++) hFlags[j * nx + i] = (hFlags[j * nx + i] ?? 0) | 1
    }
    for (let j = Math.max(0, iyStart - 1); ixStart < ixEnd && j + 1 < ny && (Y[j] ?? 0) < by1 - 0.01; j++) {
      if ((Y[j + 1] ?? 0) > by0 + 0.01) for (let i = ixStart; i < ixEnd; i++) vFlags[j * nx + i] = (vFlags[j * nx + i] ?? 0) | 1
    }
    const hxStart = Math.max(0, lowerBound(X, bx0) - 1), vyStart = Math.max(0, lowerBound(Y, by0) - 1)
    for (const ey of [by0, by1]) for (let j = lowerBound(Y, ey - 1 + 1e-9); j < ny && (Y[j] ?? 0) < ey + 1; j++) for (let i = hxStart; i + 1 < nx && (X[i] ?? 0) < bx1; i++) if ((X[i + 1] ?? 0) > bx0) hFlags[j * nx + i] = (hFlags[j * nx + i] ?? 0) | 2
    for (const ex of [bx0, bx1]) for (let i = lowerBound(X, ex - 1 + 1e-9); i < nx && (X[i] ?? 0) < ex + 1; i++) for (let j = vyStart; j + 1 < ny && (Y[j] ?? 0) < by1; j++) if ((Y[j + 1] ?? 0) > by0) vFlags[j * nx + i] = (vFlags[j * nx + i] ?? 0) | 2
  }
  return [ptBlocked, hFlags, vFlags]
}

const around = (starts: ReadonlyArray<Port>, ends: ReadonlyArray<Port>, obstacles: ReadonlyArray<Box>): ReadonlyArray<Point> | undefined => {
  const xs = new Set<number>()
  const ys = new Set<number>()
  for (const box of obstacles) {
    xs.add(box.x - MARGIN).add(box.x + box.width + MARGIN)
    ys.add(box.y - MARGIN).add(box.y + box.height + MARGIN)
  }
  for (const port of [...starts, ...ends]) {
    xs.add(port.at.x)
    ys.add(port.at.y)
  }
  const spread = (values: Set<number>): ReadonlyArray<number> => {
    const sorted = [...values].sort((a, b) => a - b)
    const out = [...sorted]
    for (let index = 1; index < sorted.length; index++) {
      const low = sorted[index - 1] ?? 0
      const high = sorted[index] ?? 0
      if (high - low > 24) out.push((low + high) / 2)
    }
    return out.sort((a, b) => a - b)
  }
  const X = spread(xs)
  const Y = spread(ys)
  const nx = X.length
  const ny = Y.length
  const cells = nx * ny
  const states = cells * 4
  const [ptBlocked, hFlags, vFlags] = buildGridMasks(X, Y, obstacles)
  const best = new Float64Array(states).fill(Infinity), from = new Int32Array(states).fill(-1)
  const isTarget = new Uint8Array(states), isPort = new Uint8Array(cells)
  const heapCost: Array<number> = [], heapKey: Array<number> = []
  let heapLen = 0
  const push = (cost: number, k: number): void => {
    let at = heapLen++
    while (at > 0) {
      const up = (at - 1) >> 1, pCost = heapCost[up] ?? 0
      if (pCost <= cost) break
      heapCost[at] = pCost; heapKey[at] = heapKey[up] ?? 0; at = up
    }
    heapCost[at] = cost; heapKey[at] = k
  }
  const portCell = ({ at: { x, y } }: Port): number => {
    const i = lowerBound(X, x), j = lowerBound(Y, y)
    return X[i] === x && Y[j] === y ? j * nx + i : -1
  }
  for (const port of ends) {
    const cell = portCell(port)
    if (cell >= 0) { isPort[cell] = 1; isTarget[cell * 4 + ((SIDES.indexOf(port.side) + 2) & 3)] = 1 }
  }
  for (const port of starts) {
    const cell = portCell(port)
    if (cell < 0) continue
    isPort[cell] = 1
    const k = cell * 4 + SIDES.indexOf(port.side)
    if (port.cost < (best[k] ?? Infinity)) { best[k] = port.cost; push(port.cost, k) }
  }
  let found = -1
  let guard = 0
  while (heapLen > 0 && guard++ < 200000) {
    const itemCost = heapCost[0] ?? 0
    const here = heapKey[0] ?? 0
    heapLen--
    if (heapLen > 0) {
      const lastCost = heapCost[heapLen] ?? 0, lastKey = heapKey[heapLen] ?? 0
      let at = 0
      for (let l = 1; l < heapLen; l = at * 2 + 1) {
        const child = l + 1 < heapLen && (heapCost[l + 1] ?? 0) < (heapCost[l] ?? 0) ? l + 1 : l
        const cCost = heapCost[child] ?? 0
        if (cCost >= lastCost) break
        heapCost[at] = cCost; heapKey[at] = heapKey[child] ?? 0; at = child
      }
      heapCost[at] = lastCost; heapKey[at] = lastKey
    }
    if (itemCost > (best[here] ?? Infinity)) continue
    if (isTarget[here] === 1) {
      found = here
      break
    }
    const cell = here >>> 2
    const dir = here & 3
    const ci = cell % nx
    const cj = (cell - ci) / nx
    const turnCount = isPort[cell] === 1 ? 1 : 3
    for (let ti = 0; ti < turnCount; ti++) {
      const d = (dir + (ti === 2 ? 3 : ti)) & 3
      const ni = ci + (DIR[d] ?? 0), nj = cj + (DIR[(d + 3) & 3] ?? 0)
      if (ni < 0 || nj < 0 || ni >= nx || nj >= ny) continue
      const nCell = nj * nx + ni
      if (ptBlocked[nCell] === 1) continue
      const isH = (d & 1) === 0
      const segFlag = isH ? (hFlags[cj * nx + Math.min(ci, ni)] ?? 0) : (vFlags[Math.min(cj, nj) * nx + ci] ?? 0)
      if ((segFlag & 1) !== 0) continue
      const length = isH ? Math.abs((X[ni] ?? 0) - (X[ci] ?? 0)) : Math.abs((Y[nj] ?? 0) - (Y[cj] ?? 0))
      const cost = itemCost + ((segFlag & 2) !== 0 ? length * 4 : length) + (ti === 0 ? 0 : 14)
      const next = nCell * 4 + d
      if (cost < (best[next] ?? Infinity)) {
        best[next] = cost
        from[next] = here
        push(cost, next)
      }
    }
  }
  if (found < 0) return undefined
  const path: Array<Point> = []
  for (let at = found; at >= 0; at = from[at] ?? -1) {
    const cell = at >>> 2
    const ci = cell % nx
    path.push({ x: X[ci] ?? 0, y: Y[(cell - ci) / nx] ?? 0 })
  }
  path.reverse()
  return path.filter((point, index) => {
    const before = path[index - 1]
    const after = path[index + 1]
    return before === undefined || after === undefined || !((before.x === point.x && point.x === after.x) || (before.y === point.y && point.y === after.y))
  })
}

type Routed = Readonly<{ routes: ReadonlyArray<Option.Option<ReadonlyArray<Curve>>>; spots: ReadonlyArray<Option.Option<Point>> }>

const labelled = (text: string | undefined): text is string => text !== undefined && text.trim() !== ""

/**
 * The lines, run by the library's own curves where the way is clear and around the boxes where it isn't:
 * each leaves the side of its start that faces its end, or the side the diagram names, and reaches the side
 * of its end that faces back, spread along a side where several share it. Each label goes where it covers no
 * box and no other label.
 */
const routing = (
  checked: Indexed,
  nodes: ReadonlyArray<Readonly<{ id: string; box: Box }>>,
  frames: ReadonlyArray<Readonly<{ id: string; box: Box }>>,
  options: Options
): Routed => {
  const { diagram } = checked
  const box = new Map<string, Box>([...nodes.map((n) => [n.id, n.box] as const), ...frames.map((f) => [f.id, f.box] as const)])
  const edges = diagram.edges
  const marks = (diagram.groups ?? []).flatMap((group): ReadonlyArray<Box> => {
    const frame = frames.find((f) => f.id === group.id)
    return frame === undefined ? [] : Option.toArray(Layout.frameLabelBox(frame.box, group))
  })
  const ends = edges.map((edge, index) => {
    const lift = options.lifts?.[index]
    const fromId = lift?.from ?? edge.from
    const toId = lift?.to ?? edge.to
    const a = box.get(fromId) ?? NOWHERE
    const b = box.get(toId) ?? NOWHERE
    return { fromId, toId, a, b, from: Geometry.sideToward(a, b), to: Geometry.sideToward(b, a) }
  })
  const shares = new Map<string, { id: string; side: Side; list: Array<{ index: number; start: boolean; far: Point }> }>()
  ends.forEach((end, index) => {
    for (const start of [true, false]) {
      const id = start ? end.fromId : end.toId
      const side = start ? end.from : end.to
      const name = `${id}:${side}`
      let group = shares.get(name)
      if (group === undefined) {
        group = { id, side, list: [] }
        shares.set(name, group)
      }
      group.list.push({ index, start, far: Geometry.center(start ? end.b : end.a) })
    }
  })
  const offset = new Map<string, number>()
  for (const { id, side, list } of shares.values()) {
    const mine = box.get(id) ?? NOWHERE
    const along = (point: Point): number => (Geometry.isAcross(side) ? point.y : point.x)
    const sorted = [...list].sort((p, q) => along(p.far) - along(q.far) || p.index - q.index)
    const length = Geometry.sideLength(mine, side)
    const step = Math.min(Layout.PORT.gap, length / (sorted.length + 1))
    sorted.forEach((item, at) => offset.set(`${item.index}:${item.start}`, (at - (sorted.length - 1) / 2) * step))
  }
  const placed: Array<Box> = []
  const pillsFor = (route: ReadonlyArray<Curve>, index: number, label: string, others: ReadonlyArray<Box>): Point => {
    const longest = route
      .map((curve) => ({ curve, length: Math.hypot(curve.end.x - curve.start.x, curve.end.y - curve.start.y) }))
      .sort((p, q) => q.length - p.length)
    const spots = [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8, 0.1, 0.9].flatMap((t) => longest.map(({ curve }) => Geometry.pointAt(curve, t)))
    const free = spots.find((at) => {
      const pill = Layout.labelRoom(diagram, index, label, at)
      return !others.some((other) => crowds(pill, other)) && !placed.some((other) => crowds(pill, other))
    })
    return free ?? spots[0] ?? { x: 0, y: 0 }
  }
  const routes: Array<Option.Option<ReadonlyArray<Curve>>> = []
  const spots: Array<Option.Option<Point>> = []
  const everyone = [...nodes.map((n) => n.box), ...marks]
  edges.forEach((edge, index) => {
    const end = ends[index]
    if (end === undefined) {
      routes.push(Option.none())
      spots.push(Option.none())
      return
    }
    const start = Geometry.onSide(end.a, end.from, offset.get(`${index}:true`) ?? 0)
    const finish = Geometry.onSide(end.b, end.to, offset.get(`${index}:false`) ?? 0)
    const direct: ReadonlyArray<Curve> = Geometry.isAcross(end.from) && Geometry.isAcross(end.to)
      ? end.from === "right" ? [Geometry.across(start, finish)] : [Geometry.reverse(Geometry.across(finish, start))]
      : !Geometry.isAcross(end.from) && !Geometry.isAcross(end.to) ? [Geometry.upDown(start, finish)] : [Geometry.between(start, end.from, finish)]
    const blocked = everyone.some((other) => other !== end.a && other !== end.b && direct.some((curve) => Geometry.crosses(curve, other)))
    let route = direct
    if (blocked) {
      const portsOf = (on: Box, preferred: Side, shift: number): ReadonlyArray<Port> =>
        SIDES.map((side) => ({
          side,
          at: Geometry.onSide(on, side, side === preferred ? shift : 0),
          cost: side === preferred ? 0 : Geometry.opposite(side) === preferred ? 80 : 40
        }))
      const obstacles = everyone.includes(end.a) && everyone.includes(end.b) ? everyone : [...everyone, end.a, end.b]
      const found = around(portsOf(end.a, end.from, offset.get(`${index}:true`) ?? 0), portsOf(end.b, end.to, offset.get(`${index}:false`) ?? 0), obstacles)
      if (found !== undefined && found.length >= 2) {
        route = found.slice(1).map((point, at) => Geometry.straight(found[at] ?? point, point))
      }
    }
    routes.push(Option.some(route))
    if (labelled(edge.label)) {
      const spot = pillsFor(route, index, edge.label, everyone)
      placed.push(Layout.labelRoom(diagram, index, edge.label, spot))
      spots.push(Option.some(spot))
    } else spots.push(Option.none())
  })
  return { routes, spots }
}
