/**
 * What every graph layout shares, at `Layout` in the root entry: the frames around a group's nodes and where their
 * labels go, how a line's ends are trimmed, the route through the steps, and the options a layout gives another
 * algorithm (`commonOf`). Each layout's placer is its own algorithm, in graph/; the sizes and the placement's types
 * are in Placed.ts, the columns in Columns.ts, the lines in Edges.ts and the indexes a layout reads of a checked
 * diagram in Indexed.ts, and this module passes on what they export.
 */
import { Option } from "effect"
import type { Diagram, Direction, Edge, Group, Lines, Layout as LayoutSpec } from "../../model/Diagram.ts"
import * as Label from "../../text/Label.ts"
import * as Geometry from "../model/Geometry.ts"
import type { Box } from "../model/Geometry.ts"
import { FRAME, NOWHERE, TEXT, type PlacedGroup, type Route } from "./Placed.ts"
import type { Indexed } from "./Indexed.ts"
import { readingOrder, routeOf, runsOf } from "./Edges.ts"

export {
  ALONG, COLUMNS, DEFAULT, FLOW, FRAME, LANE, MARKER, PILL, PINNED, PORT, TEXT, labelBox, labelRoom, labelSize, markerBox,
  shapedSize, withSizes, wrapOf, wrappedSize
} from "./Placed.ts"
export type {
  Divider, Header, Marker, Placed, PlacedBand, PlacedEdge, PlacedGroup, PlacedNode, Route, Section
} from "./Placed.ts"
export { lanesOf } from "./Columns.ts"
export { straightRoutes, toOutlines, withArrows } from "./Edges.ts"
export { type Indexed, of as indexed } from "./Indexed.ts"

/**
 * What every algorithm of a family reads beside its own options, as `Algorithm.Common` says them: the way it reads,
 * how its lines bend, the space between two boxes side by side and between one rank and the next, and its margin.
 */
export type Common = Readonly<{
  direction?: Direction | undefined
  lines?: Lines | undefined
  gap?: number | undefined
  rankGap?: number | undefined
  margin?: number | undefined
}>

/**
 * The options a diagram's layout gives an algorithm of another name, the ones every graph algorithm reads: the way
 * it reads, how its lines bend, its gaps and its margin, each where the layout says it.
 */
export const commonOf = (layout: LayoutSpec | undefined): Common => {
  const { direction, lines, gap, rankGap, margin }: Common = layout ?? {}
  return {
    ...(direction === undefined ? {} : { direction }),
    ...(lines === undefined ? {} : { lines }),
    ...(gap === undefined ? {} : { gap }),
    ...(rankGap === undefined ? {} : { rankGap }),
    ...(margin === undefined ? {} : { margin })
  }
}

const ICON_PLACEHOLDER = (): { readonly path: string } => ({ path: "" })

/** The room a group's label takes at the top of its frame: none where it has no label. */
export const headerOf = (group: Group): Readonly<{ width: number; height: number }> | undefined =>
  group.label === undefined || group.label.trim() === ""
    ? undefined
    : { width: Label.layout(group.label, { size: TEXT.size, icons: ICON_PLACEHOLDER }).width, height: FRAME.header }

/** Where a frame's label is written: at its top, whichever way its flow reads. */
export const frameLabelBox = (frame: Box, group: Group): Option.Option<Box> =>
  Option.map(Option.fromUndefinedOr(headerOf(group)), (header) => ({
    x: frame.x + FRAME.padding,
    y: frame.y,
    width: header.width,
    height: header.height
  }))

const framed = (box: Box, group: Group): Box => {
  const header = headerOf(group)?.height ?? 0
  return {
    x: box.x - FRAME.padding,
    y: box.y - FRAME.padding - header,
    width: box.width + FRAME.padding * 2,
    height: box.height + FRAME.padding * 2 + header
  }
}

export const framesAround = (checked: Readonly<{ diagram: Diagram }>, boxes: ReadonlyArray<Box>): ReadonlyArray<PlacedGroup> => {
  const groups = checked.diagram.groups ?? []
  const frames = new Map<number, Option.Option<Box>>()
  const frameOf = (index: number, depth: number): Option.Option<Box> => {
    const known = frames.get(index)
    const group = groups[index]
    if (known !== undefined) return known
    if (group === undefined || depth > groups.length) return Option.none()
    const inside = [
      ...checked.diagram.nodes.flatMap((node, nodeIndex) => (node.group === group.id ? [boxes[nodeIndex] ?? NOWHERE] : [])),
      ...groups.flatMap((child, childIndex) => (child.group === group.id ? Option.toArray(frameOf(childIndex, depth + 1)) : []))
    ]
    const frame = inside.length === 0 ? Option.none<Box>() : Option.some(framed(Geometry.union(inside), group))
    frames.set(index, frame)
    return frame
  }
  return groups.flatMap((group, index) => Option.toArray(Option.map(frameOf(index, 0), (box) => ({ group, index, box }))))
}

/** Whether lines bend at right angles: halfway, as they leave or as they arrive. */
export const isSquare = (lines: Lines): boolean => lines.startsWith("square")

/** How far a line's end is cut for what's drawn there, as Pele's markerTrim: a head's length, or a cross's 4. */
export const trimOf = (edge: Pick<Edge, "ends" | "arrow">, at: "start" | "end"): number => {
  const own = edge.ends?.[at]
  const arrow = edge.arrow ?? "end"
  const isHeaded = arrow === "both" || (at === "end" && arrow === "end")
  return own === "cross" ? 4 : (own !== undefined && own !== "none") || isHeaded ? Geometry.ARROW.length : 0
}

/** The route through the steps' nodes, when the diagram draws its steps as one. */
export const routeFor = (checked: Indexed, boxes: ReadonlyArray<Box>): Option.Option<Route> =>
  routeOf(runsOf(checked, boxes, Option.none()), boxes, [])

export const readingOrderOf = (boxes: ReadonlyArray<Box>): ReadonlyArray<number> => readingOrder(boxes, boxes.map((_, index) => index))
