// Follows Pele 1.13.0's layered layout (src/layout/layered.ts), which compoundLayout lays each level out with: its
// algorithm and constants. Portions Copyright (c) 2026 kepano, MIT License; the licence is in test/corpus/LICENSE-pele.
/**
 * The graph one level is laid out as: its boxes, the ports where lines cross its border, and the bends and labels
 * of lines that pass ranks, each a vertex in one rank, joined by segments that each cross the gap below a rank.
 * Along is the way the flow reads and across is the way the ranks read, so a level laid down the page and one laid
 * across it are the same graph.
 */

/** A box or a group's box; a bend or the label of a line that passes a rank; a port on the level's start or end; room for its group's title. */
export type Kind = "box" | "bend" | "label" | "start" | "end" | "title"

export type Vertex = {
  readonly kind: Kind
  /** The level's item it stands for, or -1 for a bend, a label or a title. */
  readonly item: number
  readonly across: number
  readonly along: number
  /** How much of a side its lines' ends may spread along. */
  readonly span: number
  /** First (-1) or last (1) in its rank, or 0 where its lines decide. */
  readonly pin: number
  /** Where a port's line goes outside the level, across the flow, which orders a rank of ports that all have one. */
  readonly hint: number | undefined
  /** Where it sat across the flow in an order of the whole diagram, which orders a rank whose vertices all have one. */
  readonly key: number | undefined
  readonly rank: number
  order: number
  x: number
  readonly ups: Array<Segment>
  readonly downs: Array<Segment>
}

export type Segment = {
  readonly upper: Vertex
  readonly lower: Vertex
  /** Where it meets each end, from that end's middle across the flow. */
  upperAt: number
  lowerAt: number
  /** An end that is held where it is, and isn't spread with the other ends on its side. */
  readonly isUpperHeld: boolean
  readonly isLowerHeld: boolean
  /** The vertex its line points to, where the line's arrowhead is. */
  readonly head: Vertex
}

/** Each rank's vertices, in their order across it. */
export type Ranks = ReadonlyArray<Array<Vertex>>

/** How a level's lines are drawn: as curves, at right angles on tracks of their own, or straight. */
export type Lines = "curved" | "square" | "straight"

export type Options = Readonly<{
  /** The room between two boxes in a rank, between two lines or a line and a box, and between two ranks. */
  nodeGap: number
  lineGap: number
  rankGap: number
  /** The room between a level's border and its first or last rank of boxes. */
  portGap: number
  lines: Lines
}>

/** Sets each vertex's order to its place in its rank. */
export const renumber = (rank: ReadonlyArray<Vertex>): void => rank.forEach((vertex, index) => (vertex.order = index))

/** Where a segment meets a vertex, as a place in its rank's order: the vertex's own, and a fraction for where on it. */
const placeAt = (vertex: Vertex, at: number): number => vertex.order + at / (vertex.across + 1)

export const upperPlace = (segment: Segment): number => placeAt(segment.upper, segment.upperAt)

export const lowerPlace = (segment: Segment): number => placeAt(segment.lower, segment.lowerAt)

/** Where a segment's ends are across the flow. */
export const upperX = (segment: Segment): number => segment.upper.x + segment.upperAt

export const lowerX = (segment: Segment): number => segment.lower.x + segment.lowerAt

/** Half the room a vertex takes across its rank, with its share of the gap beside it. */
export const halfRoom = (vertex: Vertex, options: Options): number =>
  vertex.across / 2 + (vertex.kind === "box" || vertex.kind === "title" ? options.nodeGap : options.lineGap) / 2

export const mean = (values: ReadonlyArray<number>): number => values.reduce((total, value) => total + value, 0) / Math.max(1, values.length)
