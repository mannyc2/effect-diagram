/**
 * Where the pinned layout puts a diagram's boxes, lines and frames: each node at the center the layout gives it, its
 * lines straight between them. Its own module, below draw, so the drawing's checks place by it too.
 */
import { Option } from "effect"
import type { Pinned as PinnedLayout } from "../../model/Diagram.ts"
import * as Geometry from "../model/Geometry.ts"
import { pinnedBoxes } from "./Columns.ts"
import { readingOrder, routeOf, runsOf, straightEdges } from "./Edges.ts"
import type { Indexed } from "./Indexed.ts"
import { framesAround } from "./Layout.ts"
import { NOWHERE, PINNED, type Placed } from "./Placed.ts"

/** Every box, line and frame of the diagram, each node where the layout pins it. false for `lines` runs no line. */
export const placed = (checked: Indexed, layout: PinnedLayout, lines?: boolean): Placed => {
  const { diagram } = checked
  const boxes = pinnedBoxes(diagram, layout)
  const margin = layout.margin ?? PINNED.margin
  const groups = framesAround(checked, boxes)
  const bounds = Geometry.union([...boxes, ...groups.map(({ box }) => box)])
  return {
    diagram,
    arrangement: layout.type,
    width: Math.max(0, Geometry.right(bounds)) + margin,
    height: Math.max(0, Geometry.bottom(bounds)) + margin,
    nodes: diagram.nodes.map((node, index) => ({ node, index, box: boxes[index] ?? NOWHERE })),
    edges: lines === false ? [] : straightEdges(checked, boxes),
    headers: [],
    bands: [],
    dividers: [],
    groups,
    route: lines === false ? Option.none() : routeOf(runsOf(checked, boxes, Option.none()), boxes, []),
    order: [{ label: undefined, nodes: readingOrder(boxes, diagram.nodes.map((_, index) => index)) }]
  }
}
