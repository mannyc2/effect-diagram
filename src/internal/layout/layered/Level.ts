// Follows Pele 1.13.0's layered layout (src/layout/layered.ts), which compoundLayout lays each level out with: its
// algorithm and constants. Portions Copyright (c) 2026 kepano, MIT License; the licence is in test/corpus/LICENSE-pele.
/**
 * One level laid out on its own: the boxes in no group, or a group's members, with a port for each line that
 * crosses the group's border. Its lines are turned to run with the flow, its boxes ranked, each line cut at every
 * rank it passes by a bend or its label, each rank ordered and placed across the flow, and the lines routed.
 */
import { type Kind, type Options, type Ranks, renumber, type Segment, type Vertex } from "./Graph.ts"
import * as Order from "./Order.ts"
import * as Place from "./Place.ts"
import * as Rank from "./Rank.ts"
import * as Route from "./Route.ts"

export type Point = Route.Point

/** A size across the flow and along it. */
export type Size = Readonly<{ across: number; along: number }>

export type Item = Readonly<{
  size: Size
  /** How much of its sides its lines' ends may spread along. */
  span: number
  /** A port where a line crosses the level's border: at its start, where the flow comes in, or at its end. */
  port: "start" | "end" | undefined
  /** Where a port's line goes outside the level, across the flow, when it is known. */
  hint: number | undefined
  /** Where the item sat across the flow in an order of the whole diagram, when there is one. */
  key: number | undefined
}>

export type Line = Readonly<{
  from: number
  to: number
  label: Size | undefined
  /** Where the line meets an end that holds it in place, from the end's middle across the flow. */
  fromAt: number | undefined
  toAt: number | undefined
}>

export type LevelOptions = Options & Readonly<{
  /** Room for the group's title at the start of its first rank of boxes, and of its rank of ports on the start. */
  title: Size | undefined
}>

export type Laid = Readonly<{
  size: Size
  /** Each item's middle. */
  items: ReadonlyArray<Point>
  /** Each line's route from its `from` to its `to`. */
  routes: ReadonlyArray<ReadonlyArray<Point>>
  labels: ReadonlyArray<Point | undefined>
}>

/** Past this many bends in a level, its longest lines run straight from end to end instead, so a huge diagram still draws. */
const MOST_BENDS = 20_000

const NO_SIZE: Size = { across: 0, along: 0 }

/** Whether each line runs against the flow: one into a port at the start or out of one at the end, and one that closes a cycle among the boxes. */
export const turnedOf = (items: ReadonlyArray<Item>, lines: ReadonlyArray<Line>): ReadonlyArray<boolean> => {
  const boxes = items.flatMap((item, index) => (item.port === undefined ? [index] : []))
  const boxOf = new Map(boxes.map((item, box) => [item, box]))
  const links = lines.flatMap((line, index) => {
    const from = boxOf.get(line.from)
    const to = boxOf.get(line.to)
    return from === undefined || to === undefined ? [] : [{ from, to, index }]
  })
  const isTurned = Rank.turned(boxes.length, links)
  const turned = lines.map((line) => items[line.to]?.port === "start" || items[line.from]?.port === "end")
  links.forEach((link, at) => (turned[link.index] = isTurned[at] === true))
  return turned
}

/**
 * Each item's rank: the boxes ranked by their lines, the ports at the start a rank before the first and those at
 * the end a rank after the last. Where a line has a label, or two lines join the same two items, every line takes
 * two ranks, so there is a rank between each two of boxes for labels and for the bends that keep twins apart.
 */
const ranksOf = (items: ReadonlyArray<Item>, lines: ReadonlyArray<Line>, turned: ReadonlyArray<boolean>, step: number): ReadonlyArray<number> => {
  const boxes = items.flatMap((item, index) => (item.port === undefined ? [index] : []))
  const boxOf = new Map(boxes.map((item, box) => [item, box]))
  const links = lines.flatMap((line, index) => {
    const from = boxOf.get(line.from)
    const to = boxOf.get(line.to)
    return from === undefined || to === undefined ? [] : [{ link: { from, to }, isTurned: turned[index] === true }]
  })
  const ranked = Rank.ranks(boxes.length, links.map(({ link }) => link), links.map(({ isTurned }) => isTurned), step)
  const shift = items.some((item) => item.port === "start") ? step : 0
  const last = Math.max(0, ...ranked) + shift
  return items.map((item, index) =>
    item.port === "start" ? 0 : item.port === "end" ? last + step : (ranked[boxOf.get(index) ?? 0] ?? 0) + shift
  )
}

const stepOf = (lines: ReadonlyArray<Line>): number => {
  const pairs = lines.map((line) => `${Math.min(line.from, line.to)} ${Math.max(line.from, line.to)}`)
  return lines.some((line) => line.label !== undefined) || new Set(pairs).size < pairs.length ? 2 : 1
}

/**
 * The rank a line's label takes: between two neighbouring ranks of boxes, the rank between them; past more, a rank
 * of boxes halfway, beside them, where it takes no height of its own, or of the two either side of halfway the
 * one nearer the box the line starts from.
 */
const labelRank = (upper: number, lower: number, step: number, isTurned: boolean): number => {
  const middle = upper + Math.floor((lower - upper) / 2)
  const isBoxRank = step === 1 || middle % 2 === 0
  const toward = isTurned ? 1 : -1
  return lower - upper >= 4 ? (isBoxRank ? middle : middle + toward) : isBoxRank && step === 2 ? middle + toward : middle
}

const vertexOf = (kind: Kind, item: number, size: Size, rank: number, more: Partial<Pick<Vertex, "span" | "pin" | "hint" | "key">> = {}): Vertex => ({
  kind,
  item,
  across: size.across,
  along: size.along,
  span: more.span ?? 0,
  pin: more.pin ?? 0,
  hint: more.hint,
  key: more.key,
  rank,
  order: 0,
  x: 0,
  ups: [],
  downs: []
})

const join = (upper: Vertex, lower: Vertex, upperAt: number | undefined, lowerAt: number | undefined, head: Vertex): Segment => {
  const segment = { upper, lower, upperAt: upperAt ?? 0, lowerAt: lowerAt ?? 0, isUpperHeld: upperAt !== undefined, isLowerHeld: lowerAt !== undefined, head }
  upper.downs.push(segment)
  lower.ups.push(segment)
  return segment
}

/** A line cut into segments from its upper end to its lower end, with a bend in every rank it passes and its label in one. */
const chainOf = (line: Line, isTurned: boolean, ends: ReadonlyArray<Vertex>, step: number, add: (vertex: Vertex) => void): ReadonlyArray<Segment> => {
  const from = ends[line.from]
  const to = ends[line.to]
  if (from === undefined || to === undefined) return []
  const [upper, lower] = isTurned ? [to, from] : [from, to]
  const [upperAt, lowerAt] = isTurned ? [line.toAt, line.fromAt] : [line.fromAt, line.toAt]
  const labelled = line.label === undefined ? -1 : labelRank(upper.rank, lower.rank, step, isTurned)
  const keyAt = (rank: number): number | undefined =>
    upper.key === undefined || lower.key === undefined ? undefined : upper.key + ((lower.key - upper.key) * (rank - upper.rank)) / (lower.rank - upper.rank)
  const passed = Array.from({ length: Math.max(0, lower.rank - upper.rank - 1) }, (_, index) => {
    const rank = upper.rank + 1 + index
    const bend = rank === labelled ? vertexOf("label", -1, line.label ?? NO_SIZE, rank, { key: keyAt(rank) }) : vertexOf("bend", -1, NO_SIZE, rank, { key: keyAt(rank) })
    add(bend)
    return bend
  })
  const path = [upper, ...passed, lower]
  return path.slice(1).map((vertex, index) => join(path[index] ?? upper, vertex, index === 0 ? upperAt : undefined, index === path.length - 2 ? lowerAt : undefined, to))
}

/** The lines that run straight from end to end: the longest, until the rest have no more than MOST_BENDS between them. */
const directOf = (lines: ReadonlyArray<Line>, rankOf: ReadonlyArray<number>): ReadonlySet<number> => {
  const lengths = lines.map((line, index) => ({ index, bends: Math.abs((rankOf[line.to] ?? 0) - (rankOf[line.from] ?? 0)) - 1 }))
  let total = lengths.reduce((sum, { bends }) => sum + Math.max(0, bends), 0)
  const direct = new Set<number>()
  for (const { index, bends } of [...lengths].sort((a, b) => b.bends - a.bends || a.index - b.index)) {
    if (total <= MOST_BENDS) break
    direct.add(index)
    total -= bends
  }
  return direct
}

type Graph = Readonly<{
  ranks: Ranks
  vertices: ReadonlyArray<Vertex>
  /** Each item's vertex. */
  ends: ReadonlyArray<Vertex>
  /** Each line's chain from its upper end, empty for a line that runs straight. */
  chains: ReadonlyArray<ReadonlyArray<Segment>>
  turned: ReadonlyArray<boolean>
  step: number
}>

/** The level as a graph of ranks, ordered and placed across the flow. */
const placed = (items: ReadonlyArray<Item>, lines: ReadonlyArray<Line>, options: LevelOptions): Graph => {
  const turned = turnedOf(items, lines)
  const step = stepOf(lines)
  const rankOf = ranksOf(items, lines, turned, step)
  const ends = items.map((item, index) =>
    vertexOf(item.port ?? "box", index, item.size, rankOf[index] ?? 0, { span: item.span, hint: item.hint, key: item.key })
  )
  const vertices = [...ends]
  const firstBoxes = items.some((item) => item.port === "start") ? step : 0
  const title = options.title
  if (title !== undefined && items.some((item) => item.port === undefined)) {
    vertices.push(vertexOf("title", -1, title, firstBoxes, { pin: -1 }))
    if (firstBoxes > 0) vertices.push(vertexOf("title", -1, { across: title.across, along: 0 }, 0, { pin: -1 }))
  }
  const direct = directOf(lines, rankOf)
  const chains = lines.map((line, index) => (direct.has(index) ? [] : chainOf(line, turned[index] === true, ends, step, (vertex) => vertices.push(vertex))))
  const ranks = Array.from({ length: Math.max(0, ...vertices.map((vertex) => vertex.rank)) + 1 }, (): Array<Vertex> => [])
  for (const vertex of vertices) ranks[vertex.rank]?.push(vertex)
  ranks.forEach(renumber)
  Order.order(ranks, vertices)
  Place.spread(vertices)
  Place.across(ranks, options)
  return { ranks, vertices, ends, chains, turned, step }
}

/** Where each item sits across the flow when the level is ordered and placed, for an order of the whole diagram. */
export const keys = (items: ReadonlyArray<Item>, lines: ReadonlyArray<Line>, options: LevelOptions): ReadonlyArray<number> =>
  items.length === 0 ? [] : placed(items, lines, options).ends.map((vertex) => vertex.x)

/** The level laid out: each item's middle, each line's route and label, and the room it all takes, from 0 across and along. */
export const layOut = (items: ReadonlyArray<Item>, lines: ReadonlyArray<Line>, options: LevelOptions): Laid => {
  if (items.length === 0) return { size: NO_SIZE, items: [], routes: lines.map(() => []), labels: lines.map(() => undefined) }
  const { ranks, vertices, ends, chains, turned, step } = placed(items, lines, options)
  // Twice over, since a line's bends may only find room to line up once the next line's have moved.
  const bare = Route.bareRanks(ranks)
  for (const chain of [...chains, ...chains]) {
    const held = chain.slice(1).map((segment) => segment.upper).filter((vertex) => bare[vertex.rank] !== true)
    Place.straighten(chain, held, ranks, options)
  }
  const { bands, routes } = Route.route(ranks, chains, options, step)
  const left = Math.min(...vertices.map((vertex) => vertex.x - vertex.across / 2))
  const right = Math.max(...vertices.map((vertex) => vertex.x + vertex.across / 2))
  const at = (vertex: Vertex): Point => ({ x: vertex.x - left, y: Route.alongOf(bands, vertex) })
  const shifted = (points: ReadonlyArray<Point>): ReadonlyArray<Point> => points.map((point) => ({ x: point.x - left, y: point.y }))
  const straight = (line: Line): ReadonlyArray<Point> => {
    const [from, to] = [ends[line.from], ends[line.to]]
    return from === undefined || to === undefined ? [] : [at(from), at(to)]
  }
  return {
    size: { across: right - left, along: bands.at(-1)?.bottom ?? 0 },
    items: ends.map(at),
    routes: lines.map((line, index) => {
      const route = routes[index] ?? []
      return route.length === 0 ? straight(line) : turned[index] === true ? [...shifted(route)].reverse() : shifted(route)
    }),
    labels: chains.map((chain) => {
      const label = chain.map((segment) => segment.lower).find((vertex) => vertex.kind === "label")
      return label === undefined ? undefined : at(label)
    })
  }
}
