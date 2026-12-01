/**
 * What `place` gives, and the sizes it places by: each arrangement's sizes (pinned, columns, flow and along), the
 * sizes of frames, lanes, ports and a line's words, how a box grows to its words and its shape, how a label is
 * sized to its line, and the types of a placement's parts. `Layout` passes on what this exports.
 */
import { Option } from "effect"
import type { Diagram, Edge, Group, Lane, Layout as LayoutSpec, Node, Size } from "../../model/Diagram.ts"
import * as Label from "../../text/Label.ts"
import * as Rail from "./Rail.ts"
import * as Rows from "./Rows.ts"
import * as Shapes from "../picture/Shapes.ts"
import type { Box, Curve, Point } from "../model/Geometry.ts"

export const PINNED = { node: { width: 196, height: 56 }, margin: 24 } as const

export const COLUMNS = {
  width: 164,
  gap: 16,
  row: 52,
  rowGap: 12,
  margin: 16,
  header: 40,
  band: 176,
  bandPad: 10,
  bandLine: 16
} as const

export const FLOW = { node: { width: 196, height: 56 }, gap: 24, rankGap: 48, margin: 24 } as const

export const ALONG = { node: { width: 196, height: 56 }, gap: 32, spoke: 56, margin: 24 } as const

export const FRAME = { padding: 16, header: 24 } as const

export const LANE = { padding: 16, header: 24 } as const

export const PORT = { gap: 16, inset: 10 } as const

/** The size of a line's words, and the widest they run before they wrap, as Mermaid's wrappingWidth sets it. */
export const TEXT = { size: 12, wrap: 200 } as const

export const PILL = { height: 24, padding: 18 } as const

export const MARKER = { height: 22, padding: 14, bold: 1.04 } as const

/** The widest a line's words run in a diagram: a flow's own width or 200, as Mermaid's wrappingWidth; other arrangements don't wrap them. */
export const wrapOf = (diagram: Diagram): number | undefined =>
  diagram.layout === undefined || diagram.layout.type === "flow" ? diagram.layout?.words ?? TEXT.wrap : undefined

/**
 * The room a line's label takes on more lines than one: the lines it is written on, as with `<br>`, and with a
 * `wrap`, the lines it runs onto past it. As wide as its widest line and as tall as its lines, and as wide as it is
 * tall at least. Undefined where it keeps to one line, which `labelBox` sizes by its words.
 */
export const wrappedSize = (text: string, wrap: number | undefined): Size | undefined => {
  const words = Label.layout(text, { size: TEXT.size, maxWidth: wrap })
  return words.lines.length < 2
    ? undefined
    : { width: Math.max(PILL.height, Math.ceil(words.width) + PILL.padding), height: Math.max(PILL.height, Math.ceil(words.height) + 6) }
}

/**
 * A line's label as a pill about its middle: the room its words take on one line, as `Label` sets them, its codes
 * and marks read, or the room `size` gives, as a flow's `labels` and a wrapped label's lines do. A reader presses
 * the pill, so one letter's is as wide as it is tall.
 */
export const labelBox = (text: string, at: Point, size?: Size): Box => {
  const width = size?.width ?? Math.max(PILL.height, Math.ceil(Label.layout(text, { size: TEXT.size }).width) + PILL.padding)
  const height = size?.height ?? PILL.height
  return { x: at.x - width / 2, y: at.y - height / 2, width, height }
}

/** The room a layout gives the line at an index's label, where it gives one: every layout gives it the same way. */
export const labelSize = (layout: LayoutSpec | undefined, index: number): Size | undefined => layout?.labels?.[String(index)]

/**
 * The pill the line at an index's label takes in a diagram, about `at`: the room its layout gives it in `labels`,
 * else its words' wrapped where the diagram wraps them, else on one line. Every arrangement keeps a label's room by it.
 */
export const labelRoom = (diagram: Diagram, index: number, label: string, at: Point = { x: 0, y: 0 }): Box =>
  labelBox(label, at, labelSize(diagram.layout, index) ?? wrappedSize(label, wrapOf(diagram)))

export const markerBox = (label: string, at: Point): Box => {
  const width = Math.max(MARKER.height, Label.layout(label, { size: TEXT.size, weight: 600 }).width + MARKER.padding)
  return { x: at.x - width / 2, y: at.y - MARKER.height / 2, width, height: MARKER.height }
}

export type PlacedNode = Readonly<{ node: Node; index: number; box: Box }>

export type PlacedEdge = Readonly<{
  edge: Edge
  index: number
  from: number
  to: number
  route: ReadonlyArray<Curve>
  curves: ReadonlyArray<Curve>
  arrows: ReadonlyArray<ReadonlyArray<Point>>
  label: Option.Option<Point>
}>

export type Header = Readonly<{ lane: Lane; box: Box }>

export type Section = Readonly<{ label: string | undefined; nodes: ReadonlyArray<number> }>

export type PlacedGroup = Readonly<{ group: Group; index: number; box: Box }>

/** A band across the columns: the row it takes, label column included, and the cell its label is written in. */
export type PlacedBand = Readonly<{ band: Lane; box: Box; header: Box }>

export type Divider = Readonly<{ x: number; top: number; bottom: number }>

export type Marker = Readonly<{ label: string; first: number; last: number; node: string; at: Point }>

export type Route = Readonly<{
  legs: ReadonlyArray<ReadonlyArray<Curve>>
  markers: ReadonlyArray<Marker>
  lit: ReadonlySet<string>
}>

export type Placed = Readonly<{
  diagram: Diagram
  arrangement: string
  width: number
  height: number
  nodes: ReadonlyArray<PlacedNode>
  edges: ReadonlyArray<PlacedEdge>
  headers: ReadonlyArray<Header>
  bands: ReadonlyArray<PlacedBand>
  dividers: ReadonlyArray<Divider>
  groups: ReadonlyArray<PlacedGroup>
  route: Option.Option<Route>
  rows?: number | undefined
  rail?: Rail.Rail | undefined
  order: ReadonlyArray<Section>
}>

export const DEFAULT: LayoutSpec = { type: "flow" }

type Sized = Readonly<{ node?: Size | undefined; sizes?: Readonly<Record<string, Size>> | undefined }>

/**
 * The box a node takes, from the room its words take: a node with rows holds them all, and a node's shape
 * grows the box around its words, as a diamond's or a cylinder's does.
 */
export const shapedSize = (node: Node, words: Readonly<{ width: number; height: number }>, across = false): Readonly<{ width: number; height: number }> => {
  const rows = node.rows === undefined || node.rows.length === 0 ? undefined : Rows.size(node.rows, node.label)
  const room = rows === undefined ? words : { width: Math.max(words.width, rows.width), height: Math.max(words.height, rows.height) }
  return node.shape === undefined ? room : Shapes.grow(Shapes.of(node.shape), room, across)
}

export const sizeOf = (layout: Sized, fallback: Readonly<{ width: number; height: number }>, across = false) => (node: Node): Readonly<{ width: number; height: number }> => {
  const own = layout.sizes?.[node.id]
  return shapedSize(node, {
    width: own?.width ?? layout.node?.width ?? fallback.width,
    height: own?.height ?? layout.node?.height ?? fallback.height
  }, across)
}

const ownSize = (layout: LayoutSpec, id: string): Size => {
  const own = layout.sizes?.[id]
  if (layout.type === "columns") return { ...(own?.width === undefined ? {} : { width: own.width }), height: own?.height ?? layout.row ?? COLUMNS.row }
  const fallback = layout.type === "pinned" ? PINNED.node : layout.type === "flow" ? FLOW.node : ALONG.node
  return { width: own?.width ?? layout.node?.width ?? fallback.width, height: own?.height ?? layout.node?.height ?? fallback.height }
}

const atLeast = (own: number | undefined, least: number | undefined): Size =>
  least === undefined ? {} : { width: Math.max(own ?? 0, least) }

/**
 * The layout with the sizes a page measured as the least each box takes, such as the height its card's words
 * need at the width it's drawn. A box is drawn at the larger of that and the layout's own size. A column's
 * node keeps its lane's width unless the layout gives it a narrower one.
 */
export const withSizes = <L extends LayoutSpec>(layout: L, sizes: Readonly<Record<string, Size>>): L => {
  const ids = Object.keys(sizes)
  if (ids.length === 0) return layout
  const merged: Record<string, Size> = { ...layout.sizes }
  ids.forEach((id) => {
    const own = ownSize(layout, id)
    const least = sizes[id]
    const width = own.width === undefined ? {} : atLeast(own.width, least?.width)
    const height = least?.height === undefined ? {} : { height: Math.max(own.height ?? 0, least.height) }
    merged[id] = { ...merged[id], ...width, ...height }
  })
  return { ...layout, sizes: merged }
}

export const NOWHERE: Box = { x: 0, y: 0, width: 0, height: 0 }
