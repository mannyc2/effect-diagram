/**
 * Columns, a graph's algorithm: each of the diagram's lanes as a column, with its nodes in rows, and bands across.
 */
import { Option } from "effect"
import type * as Algorithm from "../../../draw/Algorithm.ts"
import type { Columns as ColumnsLayout, Layout as LayoutSpec } from "../../../model/Diagram.ts"
import { placementOf } from "../Arrange.ts"
import * as Geometry from "../../model/Geometry.ts"
import { bandedBoxes, bandsIn, cellBoxes, gapsOf, gridOf, lanesIn, lanesOf } from "../../layout/Columns.ts"
import { curvedEdges, readingOrder, routeOf, runsOf } from "../../layout/Edges.ts"
import type { Indexed } from "../../layout/Indexed.ts"
import { commonOf, framesAround } from "../../layout/Layout.ts"
import { COLUMNS, NOWHERE, withSizes, type Placed } from "../../layout/Placed.ts"

type ColumnsBase = Readonly<{
  lanes: Placed["diagram"]["lanes"]
  bands: Placed["diagram"]["bands"]
  groups: Placed["diagram"]["groups"]
  layout: ColumnsLayout
  grid: ReturnType<typeof gridOf>
  gaps: ReturnType<typeof gapsOf>
  boxes: ReadonlyArray<Geometry.Box>
  placedBands: Placed["bands"]
  placedGroups: Placed["groups"]
  width: number
  height: number
  nodes: Placed["nodes"]
  headers: Placed["headers"]
  dividers: Placed["dividers"]
}>

const columnsBaseCache = new WeakMap<Placed["diagram"]["nodes"], ColumnsBase>()

const baseOf = (checked: Indexed, layout: ColumnsLayout): ColumnsBase => {
  const { diagram } = checked
  const hit = columnsBaseCache.get(diagram.nodes)
  if (hit !== undefined && hit.lanes === diagram.lanes && hit.bands === diagram.bands && hit.groups === diagram.groups && hit.layout === layout) {
    return hit
  }
  const grid = gridOf(diagram, layout)
  const gaps = gapsOf(grid)
  const { boxes, bands: placedBands } = bandsIn(diagram).length > 0
    ? bandedBoxes(checked, layout, grid)
    : { boxes: cellBoxes(checked, layout, grid), bands: [] }
  const placedGroups = framesAround(checked, boxes)
  const width = Math.max((grid.lefts.at(-1) ?? grid.margin) + (grid.widths.at(-1) ?? 0), ...placedGroups.map((g) => Geometry.right(g.box))) + grid.margin
  const height = Math.max(grid.top, ...boxes.map(Geometry.bottom), ...placedGroups.map((g) => Geometry.bottom(g.box)), ...placedBands.map((b) => Geometry.bottom(b.box))) + grid.margin
  const lanes = lanesIn(diagram)
  const nodes = diagram.nodes.map((node, index) => ({ node, index, box: boxes[index] ?? NOWHERE }))
  const headers = lanes.flatMap((lane, i) => lane.label === undefined ? [] : [{ lane, box: { x: grid.lefts[i] ?? 0, y: grid.margin, width: grid.widths[i] ?? 0, height: COLUMNS.header } }])
  const dividers = layout.dividers === true
    ? gaps.map((gap) => ({ x: (gap.left + gap.right) / 2, top: grid.margin, bottom: height - grid.margin }))
    : []
  const base: ColumnsBase = {
    lanes: diagram.lanes, bands: diagram.bands, groups: diagram.groups, layout, grid, gaps, boxes, placedBands, placedGroups, width, height, nodes, headers, dividers
  }
  columnsBaseCache.set(diagram.nodes, base)
  return base
}

/** Every box, line, frame, head and band of the diagram, lane by lane in columns. false for `lines` runs no line. */
const placedCore = (checked: Indexed, layout: ColumnsLayout, lines: boolean | undefined, needArrows: boolean): Placed => {
  const { diagram } = checked, b = baseOf(checked, layout), lanes = lanesIn(diagram)
  let orderCache: Placed["order"] | undefined
  return {
    diagram, arrangement: layout.type, width: b.width, height: b.height, nodes: b.nodes,
    edges: lines === false ? [] : curvedEdges(checked, b.boxes, b.gaps, needArrows),
    headers: b.headers, bands: b.placedBands, dividers: b.dividers, groups: b.placedGroups,
    route: lines === false ? Option.none() : routeOf(runsOf(checked, b.boxes, Option.some(b.grid)), b.boxes, b.gaps),
    get order() {
      return (orderCache ??= lanes.map((lane, col) => ({
        label: lane.label, nodes: readingOrder(b.boxes, diagram.nodes.flatMap((n, i) => (lanesOf(checked, n)[0] === col ? [i] : [])))
      })))
    }
  }
}

export const placed = (checked: Indexed, layout: ColumnsLayout, lines?: boolean): Placed => placedCore(checked, layout, lines, true)

/** The columns layout as the diagram's data says it: its own where it names one, else one with the options every layout shares. */
const specOf = (layout: LayoutSpec | undefined): ColumnsLayout => (layout?.type === "columns" ? layout : { type: "columns", ...commonOf(layout) })

/** Columns as an algorithm: the diagram's lanes as columns, each node at its size or the least the drawing gives. */
export const algorithm: Algorithm.Graph = {
  family: "graph",
  name: "columns",
  place: (checked, placing) => placementOf(placedCore(checked, withSizes(specOf(checked.diagram.layout), placing.sizes), placing.lines, false))
}
