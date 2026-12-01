/**
 * Where a columns layout puts the boxes: its lanes as columns, the gaps between them that lines run through,
 * each node's row and top in the lanes it stretches across, and bands as rows across every column. A pinned
 * layout's boxes, each centered on its pin, are here too.
 */
import type { Columns, Diagram, Lane, Node, Pinned } from "../../model/Diagram.ts"
import * as Label from "../../text/Label.ts"
import * as Geometry from "../model/Geometry.ts"
import type { Box } from "../model/Geometry.ts"
import type { Indexed } from "./Indexed.ts"
import { COLUMNS, NOWHERE, PINNED, TEXT, sizeOf, type PlacedBand } from "./Placed.ts"

export type Grid = Readonly<{
  lefts: ReadonlyArray<number>
  widths: ReadonlyArray<number>
  top: number
  margin: number
  labels: number
}>

export type Gap = Readonly<{ left: number; right: number }>


export const pinnedBoxes = (diagram: Diagram, layout: Pinned): ReadonlyArray<Box> => {
  const size = sizeOf(layout, PINNED.node)
  return diagram.nodes.map((node) => {
    const { width, height } = size(node)
    const pin = layout.at[node.id] ?? { x: 0, y: 0 }
    return { x: pin.x - width / 2, y: pin.y - height / 2, width, height }
  })
}

export const lanesIn = (diagram: Diagram): ReadonlyArray<Lane> => diagram.lanes ?? []

export const bandsIn = (diagram: Diagram): ReadonlyArray<Lane> => diagram.bands ?? []

export const gridOf = (diagram: Diagram, layout: Columns): Grid => {
  const lanes = lanesIn(diagram)
  const margin = layout.margin ?? COLUMNS.margin
  const gap = layout.gap ?? COLUMNS.gap
  const labels = bandsIn(diagram).length === 0 ? 0 : (layout.bandWidth ?? COLUMNS.band)
  const start = margin + (labels === 0 ? 0 : labels + gap)
  const widths = lanes.map((lane) => layout.widths?.[lane.id] ?? layout.width ?? COLUMNS.width)
  const lefts = widths.map((_, index) => start + widths.slice(0, index).reduce((sum, width) => sum + width + gap, 0))
  const top = margin + (lanes.some((lane) => lane.label !== undefined) ? COLUMNS.header : 0)
  return { lefts, widths, top, margin, labels }
}

export const gapsOf = (grid: Grid): ReadonlyArray<Gap> =>
  grid.lefts.slice(1).map((left, index) => ({ left: (grid.lefts[index] ?? 0) + (grid.widths[index] ?? 0), right: left }))

const spanOf = (grid: Grid, first: number, last: number): Readonly<{ x: number; width: number }> => {
  const x = grid.lefts[first] ?? 0
  return { x, width: (grid.lefts[last] ?? 0) + (grid.widths[last] ?? 0) - x }
}

/** The first and last lane a node stretches across, as indices into the diagram's lanes. */
export const lanesOf = (checked: Pick<Indexed, "laneOf">, node: Node): readonly [number, number] => {
  const first = node.lane === undefined ? 0 : (checked.laneOf.get(node.lane) ?? 0)
  const last = node.through === undefined ? first : (checked.laneOf.get(node.through) ?? first)
  return [first, last]
}

type Span = readonly [number, number]

/**
 * What placing a columns diagram's boxes in their cells reads of its indexes: the diagram, and its lanes and bands.
 */
export type Cells = Pick<Indexed, "laneOf" | "bandOf"> & Readonly<{ diagram: Diagram }>

/**
 * The row each of the nodes takes: the one the layout names for it, or else the first row free in every lane it
 * stretches across, the nodes taken in their order.
 */
const rowsAmong = (diagram: Diagram, layout: Columns, spans: ReadonlyArray<Span>, indices: ReadonlyArray<number>): Map<number, number> => {
  const rows = new Map<number, number>()
  const taken = new Map<number, Set<number>>()
  // NOTE: each lane keeps the first row that may be free in it, every row above it taken, so a node's search
  // starts at the lowest of those among its lanes instead of at row 0: a lane of n nodes is placed in n tries,
  // not n squared over two. The rows found are the same. No caller can tell.
  const open = new Map<number, number>()
  const take = (index: number, at: number): void => {
    rows.set(index, at)
    const [first, last] = spans[index] ?? [0, 0]
    for (let lane = first; lane <= last; lane++) {
      const used = taken.get(lane) ?? new Set<number>()
      taken.set(lane, used.add(at))
      let next = open.get(lane) ?? 0
      while (used.has(next)) next++
      open.set(lane, next)
    }
  }
  for (const index of indices) {
    const at = layout.rows?.[diagram.nodes[index]?.id ?? ""]
    if (at !== undefined) take(index, at)
  }
  for (const index of indices) {
    if (rows.has(index)) continue
    const [first, last] = spans[index] ?? [0, 0]
    let free = 0
    for (let lane = first; lane <= last; lane++) free = Math.max(free, open.get(lane) ?? 0)
    for (let lane = first; lane <= last; lane++) {
      if (taken.get(lane)?.has(free) === true) {
        free++
        lane = first - 1
      }
    }
    take(index, free)
  }
  return rows
}

/**
 * Each node's top: where its row starts, or lower when a box above it in one of its lanes is taller than a row,
 * so a card that needs more height pushes the ones under it down instead of covering them.
 */
const topsAmong = (
  rows: ReadonlyMap<number, number>,
  spans: ReadonlyArray<Span>,
  indices: ReadonlyArray<number>,
  start: number,
  pitch: number,
  below: (index: number) => number
): Map<number, number> => {
  const floors = new Map<number, number>()
  const tops = new Map<number, number>()
  ;[...indices]
    .sort((a, b) => (rows.get(a) ?? 0) - (rows.get(b) ?? 0) || a - b)
    .forEach((index) => {
      const [first, last] = spans[index] ?? [0, 0]
      let y = start + (rows.get(index) ?? 0) * pitch
      for (let lane = first; lane <= last; lane++) y = Math.max(y, floors.get(lane) ?? start)
      tops.set(index, y)
      for (let lane = first; lane <= last; lane++) floors.set(lane, y + below(index))
    })
  return tops
}

/**
 * Each node's box in its lanes, at a top it's given: as wide as the lanes it stretches across, or narrower and
 * centered where the layout gives it a width, and a row tall, or as tall as the layout gives it.
 */
const cellsOf = (diagram: Diagram, layout: Columns, grid: Grid, spans: ReadonlyArray<Span>) => {
  const heightOf = (index: number): number => layout.sizes?.[diagram.nodes[index]?.id ?? ""]?.height ?? layout.row ?? COLUMNS.row
  const cell = (index: number, y: number): Box => {
    const [first, last] = spans[index] ?? [0, 0]
    const span = spanOf(grid, first, last)
    const width = Math.min(layout.sizes?.[diagram.nodes[index]?.id ?? ""]?.width ?? span.width, span.width)
    return { x: span.x + (span.width - width) / 2, width, y, height: heightOf(index) }
  }
  return { heightOf, cell }
}

export const cellBoxes = (checked: Cells, layout: Columns, grid: Grid): ReadonlyArray<Box> => {
  const { diagram } = checked
  const row = layout.row ?? COLUMNS.row
  const rowGap = layout.rowGap ?? COLUMNS.rowGap
  const spans = diagram.nodes.map((node) => lanesOf(checked, node))
  const all = diagram.nodes.map((_, index) => index)
  const rows = rowsAmong(diagram, layout, spans, all)
  const { heightOf, cell } = cellsOf(diagram, layout, grid, spans)
  if ((layout.align ?? "top") === "top") {
    const tops = topsAmong(rows, spans, all, grid.top, row + rowGap, (index) => heightOf(index) + rowGap)
    return all.map((index) => cell(index, tops.get(index) ?? grid.top))
  }
  // Each column's stack is centered on the tallest; a node that stretches across lanes stacks in its first.
  const stacks = lanesIn(diagram).map((_, column) =>
    all.filter((index) => spans[index]?.[0] === column).sort((a, b) => (rows.get(a) ?? 0) - (rows.get(b) ?? 0) || a - b)
  )
  const stackHeight = (stack: ReadonlyArray<number>): number =>
    stack.reduce((total, index) => total + heightOf(index), 0) + Math.max(0, stack.length - 1) * rowGap
  const tallest = Math.max(0, ...stacks.map(stackHeight))
  const boxes = new Map<number, Box>()
  stacks.forEach((stack) => {
    let y = grid.top + (tallest - stackHeight(stack)) / 2
    stack.forEach((index) => {
      boxes.set(index, cell(index, y))
      y += heightOf(index) + rowGap
    })
  })
  return all.map((index) => boxes.get(index) ?? NOWHERE)
}

/** How tall a band's label is, wrapped by word in its column at 16 pixels a line. */
const labelHeight = (text: string, width: number): number =>
  Math.max(1, Label.layout(text, { size: TEXT.size, maxWidth: width }).lines.length) * COLUMNS.bandLine

/**
 * Each band a row of its own across every column, so a node sits at its lane and its band like a cell in a
 * table. Inside a band the nodes take rows as they would without bands, counted from the band's top, and the
 * next band starts below the tallest of them, in every column at once.
 */
export const bandedBoxes = (
  checked: Cells,
  layout: Columns,
  grid: Grid
): Readonly<{ boxes: ReadonlyArray<Box>; bands: ReadonlyArray<PlacedBand> }> => {
  const { diagram } = checked
  const bands = bandsIn(diagram)
  const row = layout.row ?? COLUMNS.row
  const rowGap = layout.rowGap ?? COLUMNS.rowGap
  const spans = diagram.nodes.map((node) => lanesOf(checked, node))
  // A node with no band, in a diagram that has them, goes in a band of its own after the rest, with no label.
  const bandOf = (node: Node): number => (node.band === undefined ? bands.length : (checked.bandOf.get(node.band) ?? bands.length))
  const members = Array.from({ length: bands.length + 1 }, (_, band) =>
    diagram.nodes.flatMap((node, index) => (bandOf(node) === band ? [index] : []))
  )
  const { heightOf, cell } = cellsOf(diagram, layout, grid, spans)
  const right = (grid.lefts[grid.lefts.length - 1] ?? grid.margin) + (grid.widths[grid.widths.length - 1] ?? 0)
  const boxes = new Map<number, Box>()
  const placed: Array<PlacedBand> = []
  let top = grid.top
  members.forEach((indices, band) => {
    const lane = bands[band]
    if (lane === undefined && indices.length === 0) return
    const rows = rowsAmong(diagram, layout, spans, indices)
    const inner = top + COLUMNS.bandPad
    const tops = topsAmong(rows, spans, indices, inner, row + rowGap, (index) => heightOf(index) + rowGap)
    indices.forEach((index) => boxes.set(index, cell(index, tops.get(index) ?? inner)))
    const label = lane === undefined ? 0 : labelHeight(lane.label ?? lane.id, Math.max(1, grid.labels - 12))
    const bottom = Math.max(
      inner + Math.max(row, label),
      ...indices.map((index) => Geometry.bottom(boxes.get(index) ?? NOWHERE))
    ) + COLUMNS.bandPad
    if (lane !== undefined) {
      placed.push({
        band: lane,
        box: { x: grid.margin, y: top, width: right - grid.margin, height: bottom - top },
        header: { x: grid.margin, y: top, width: grid.labels, height: bottom - top }
      })
    }
    top = bottom
  })
  return { boxes: diagram.nodes.map((_, index) => boxes.get(index) ?? NOWHERE), bands: placed }
}
