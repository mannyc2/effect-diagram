import * as Geometry from "../model/Geometry.ts"
import type { Box, Curve, Point } from "../model/Geometry.ts"

/** The way a flow reads: right or down, or left or up, which read along the same line the other way. */
export type Direction = "right" | "down" | "left" | "up"

/** The line a flow reads along: across the page, or down it. */
type Axis = "right" | "down"

const axisOf = (direction: Direction): Axis => (direction === "right" || direction === "left" ? "right" : "down")

export type Lines = "curved" | "square"

export type Size = Readonly<{ width: number; height: number }>

export type Input = Readonly<{
  direction: Direction
  lines: Lines
  gap: number
  rankGap: number
  padding: number
  port: Readonly<{ gap: number; inset: number }>
  /**
   * `lane` is the first and last lane a node stretches across. A group sits in the lanes of the nodes it holds, at
   * its own size, so a node in a group gives its lanes too, though the group's own flow reads none.
   */
  nodes: ReadonlyArray<Readonly<{ size: Size; group: number | undefined; lane?: readonly [number, number] | undefined }>>
  /**
   * A group's direction is the way its own flow reads. As in Mermaid, a group a line crosses reads the way the
   * group around it does, since the line's port is on the side facing the flow.
   */
  groups: ReadonlyArray<Readonly<{ group: number | undefined; header: Size | undefined; direction?: Direction | undefined }>>
  /**
   * An edge's length is the fewest steps of the flow it spans; a label takes a step of its own, so it spans two at least.
   * `fromGroup` and `toGroup` name the group an end meets, for a line drawn to a group's frame rather than to its
   * node `from` or `to`: the line then ends at the frame and crosses no frame inside it, so that group keeps its
   * direction. A group that holds the other end is no end of the line, and the node is.
   */
  edges: ReadonlyArray<Readonly<{
    from: number
    to: number
    label: Size | undefined
    length?: number | undefined
    fromGroup?: number | undefined
    toGroup?: number | undefined
  }>>
  lanes?: ReadonlyArray<Readonly<{ header: Size | undefined }>> | undefined
  wrap?: number | undefined
  wrapAtLeast?: number | undefined
  /** A drawing before this one, such as the one on screen before an edit. */
  near?: Near | undefined
  /** The search's whole budget, where it isn't ITERATIONS' `work`: a host's `Limits` `effort`. */
  effort?: number | undefined
  /** False to skip generating edge curves and labels when only box and frame placements are needed. */
  routeLines?: boolean | undefined
}>

/**
 * A drawing before, such as the one on screen before an edit, as the flow reads it to draw near it. `Near.of` in
 * `./Near.ts` makes one from where its boxes, frames and lines stood, so a page that never draws near loads none of
 * it. Where a loop needs a line turned back, the flow turns one that ran back before, and of the orders with the
 * fewest crossings it finds, it keeps the one nearest the drawing before, so an edit moves what it must.
 */
export type Near = Readonly<{
  /**
   * How the drawing before read one level, by its vertices and links and the way it reads now: nothing where it
   * read the level another way, which says nothing of which lines ran back or of the order across them.
   */
  level: (vertices: ReadonlyArray<Vertex>, links: ReadonlyArray<Readonly<{ a: number; b: number; isMain: boolean }>>, reading: Direction) => NearLevel | undefined
}>

/** A level as a drawing before read it. */
export type NearLevel = Readonly<{
  /** Which of the level's links to turn first, by index: one that ran back before, where it closes a loop. */
  turned: ReadonlyArray<boolean>
  /** How the level's vertices stood in their ranks before, or nothing where none had a place. */
  ranks: (vertices: ReadonlyArray<Vertex>, rank: ReadonlyArray<number>, top: number, isAcross: boolean) => Ranks | undefined
}>

/** How a level's vertices stood in their ranks before. */
export type Ranks = Readonly<{
  /** How many pairs of each rank's vertices stand the other way round from where they stood. */
  away: (order: ReadonlyArray<ReadonlyArray<number>>) => number
  /** Fast flat-buffer version of `away` avoiding nested array allocation. */
  awayFlat?: ((buf: Int32Array, layerStart: Int32Array, layerCount: number) => number) | undefined
  /** The order given with, in each rank, the vertices that had a place put in the slots they hold, by that place. */
  kept: (order: ReadonlyArray<ReadonlyArray<number>>) => ReadonlyArray<ReadonlyArray<number>>
}>

export type PlacedEdge = Readonly<{ curves: ReadonlyArray<Curve>; label: Point | undefined }>

export type Output = Readonly<{
  width: number
  height: number
  nodes: ReadonlyArray<Box>
  groups: ReadonlyArray<Box>
  edges: ReadonlyArray<PlacedEdge>
  heads: ReadonlyArray<Box>
  rows: number
}>

/** A track's run into a box past its last turn, the room between two tracks, and a corner's radius at most, Pele's 12. */
export const TRACK = { end: 14, gap: 8, radius: 12 } as const

const ROOT = -1

export const WRAP = { pad: 38, lines: 4, radius: 10 } as const

/** The room between a lane's band and the nodes in it, across the band and at both its ends, as a frame keeps around its nodes. */
export const LANE = { inset: 16 } as const

// The search for an order of each layer: rounds from one start, passes of neighbour swaps in a round, starts
// in a random order besides the two written ones, and its whole budget, counted as the vertices and segments
// one round visits, summed over every round of every start (MAP.md's rule 4). Past the budget the search
// keeps the best order it has found. Each group's layout has a budget of its own. Of the bench's graphs, only
// the 200-node graph and the dense and deep stress graphs reach it.
const ITERATIONS = { order: 12, swap: 8, starts: 6, work: 40_000 } as const

type Ref = Readonly<{ kind: "node" | "group"; index: number }>

type Side = "lead" | "trail"

export type Vertex =
  | Readonly<{ kind: "item"; ref: Ref }>
  | Readonly<{ kind: Side; edge: number }>
  | Readonly<{ kind: "dummy"; edge: number; isLabel: boolean }>
  | Readonly<{ kind: "header" }>

// Compact vertex kind codes for flat typed-array inner loops.
const VK_NODE = 0
const VK_GROUP = 1
const VK_LEAD = 2
const VK_TRAIL = 3
const VK_DUMMY = 4
const VK_DUMMY_LABEL = 5
const VK_HEADER = 6

const takeI32 = (n: number): Int32Array => new Int32Array(n)
const takeF64 = (n: number): Float64Array => new Float64Array(n)
const takeU8 = (n: number): Uint8Array => new Uint8Array(n)

type Link = Readonly<{ edge: number; lo: number; hi: number; isMain: boolean; isReversed: boolean }>

type Graph = Readonly<{
  level: number
  vertices: ReadonlyArray<Vertex>
  rank: Int32Array
  links: ReadonlyArray<Link>
  near: NearLevel | undefined
}>

type Crossing = Readonly<{
  edge: number
  level: number
  from: Ref
  to: Ref
  fromEnd: Ref
  toEnd: Ref
  outFrom: ReadonlyArray<number>
  outTo: ReadonlyArray<number>
}>

type Solved = Readonly<{
  along: number
  across: number
  ports: ReadonlyMap<number, number>
  laneLine: number | undefined
  nodeItems: ReadonlyArray<readonly [index: number, box: Box]>
  groupItems: ReadonlyArray<readonly [index: number, box: Box]>
  routes: ReadonlyArray<Readonly<{ edge: number; isMain: boolean; curves: ReadonlyArray<Curve> }>>
  labels: ReadonlyMap<number, Point>
  heads: ReadonlyArray<Box>
  rows: number
}>

type Hierarchy = Readonly<{
  groupParent: Int32Array
  lanesMin: Int32Array
  lanesMax: Int32Array
  ownLanes: Int32Array
  hasAnyLanes: boolean
}>

const buildHierarchy = (input: Input): Hierarchy => {
  const gCount = input.groups.length
  const groupParent = Int32Array.from(input.groups, (g) => g.group ?? ROOT)
  const hasAnyLanes = (input.lanes?.length ?? 0) > 0
  const lanesMin = takeI32(gCount).fill(-1), lanesMax = takeI32(gCount).fill(-1), ownLanes = takeI32(gCount).fill(-1)
  if (hasAnyLanes && gCount > 0) {
    for (const node of input.nodes) {
      if (node.lane === undefined) continue
      const [lo, hi] = node.lane
      for (let at = node.group ?? ROOT, s = 0; at !== ROOT && s <= gCount; at = groupParent[at] ?? ROOT, s++) {
        if ((lanesMin[at] ?? -1) < 0 || lo < (lanesMin[at] ?? 0)) lanesMin[at] = lo
        if ((lanesMax[at] ?? -1) < 0 || hi > (lanesMax[at] ?? 0)) lanesMax[at] = hi
      }
    }
    for (let g = 0; g < gCount; g++) {
      const lo = lanesMin[g] ?? -1, hi = lanesMax[g] ?? -1
      if (lo < 0 || hi - lo !== 1) continue
      let ok = true
      for (let at = groupParent[g] ?? ROOT, s = 0; at !== ROOT && s <= gCount; at = groupParent[at] ?? ROOT, s++) {
        if (lanesMin[at] !== lo || lanesMax[at] !== hi) { ok = false; break }
      }
      if (ok) ownLanes[g] = lo
    }
  }
  return { groupParent, lanesMin, lanesMax, ownLanes, hasAnyLanes }
}

/** Whether the group holds the node, at any depth. */
const holds = (input: Input, groupParent: Int32Array, group: number, node: number): boolean => {
  for (let at = input.nodes[node]?.group ?? ROOT, steps = 0; at !== ROOT && steps <= input.groups.length; at = groupParent[at] ?? ROOT, steps++) {
    if (at === group) return true
  }
  return false
}

const breakCycles = (
  count: number,
  links: ReadonlyArray<Readonly<{ a: number; b: number; isMain: boolean }>>,
  turned: ReadonlyArray<boolean> | undefined
): Uint8Array => {
  const reversed = takeU8(links.length)
  const out: Array<Array<number>> = Array.from({ length: count }, () => [])
  links.forEach((link, i) => {
    if (!link.isMain) return
    if (turned?.[i] === true) reversed[i] = 1
    out[reversed[i] === 1 ? link.b : link.a]?.push(i)
  })
  const state = takeU8(count)
  const visit = (vertex: number): void => {
    state[vertex] = 1
    for (const idx of out[vertex] ?? []) {
      const link = links[idx]
      if (link === undefined) continue
      const next = reversed[idx] === 1 ? link.a : link.b
      if (state[next] === 1) reversed[idx] = reversed[idx] === 1 ? 0 : 1
      else if (state[next] === 0) visit(next)
    }
    state[vertex] = 2
  }
  for (let v = 0; v < count; v++) if (state[v] === 0) visit(v)
  return reversed
}

const along = (axis: Axis, size: Size): number => (axis === "right" ? size.width : size.height)

const across = (axis: Axis, size: Size): number => (axis === "right" ? size.height : size.width)

const toBox = (axis: Axis, box: Box): Box =>
  axis === "right" ? box : { x: box.y, y: box.x, width: box.height, height: box.width }

/**
 * Turns a level's placing, solved as if it read along its axis from the start, into the page's: across or down,
 * and turned around for a level that reads left or up, within the length the level spans.
 */
const onPage = (direction: Direction, extent: number): Readonly<{ box: (box: Box) => Box; point: (point: Point) => Point; curve: (curve: Curve, ox: number, oy: number) => Curve }> => {
  const isRight = axisOf(direction) === "right"
  const isBack = direction === "left" || direction === "up"
  const ptAt = (p: Point, ox: number, oy: number): Point => {
    const x = isBack ? extent - p.x : p.x
    return isRight ? { x: x + ox, y: p.y + oy } : { x: p.y + ox, y: x + oy }
  }
  return {
    box: (box) => {
      const x = isBack ? extent - box.x - box.width : box.x
      return isRight ? { x, y: box.y, width: box.width, height: box.height } : { x: box.y, y: x, width: box.height, height: box.width }
    },
    point: (p) => ptAt(p, 0, 0),
    curve: (c, ox, oy) =>
      isRight && !isBack && ox === 0 && oy === 0
        ? c
        : { start: ptAt(c.start, ox, oy), c1: ptAt(c.c1, ox, oy), c2: ptAt(c.c2, ox, oy), end: ptAt(c.end, ox, oy) }
  }
}

const backward = (curves: ReadonlyArray<Curve>): ReadonlyArray<Curve> => [...curves].reverse().map(Geometry.reverse)

const distSq = (a: Point, b: Point): number => {
  const dx = b.x - a.x
  const dy = b.y - a.y
  return dx * dx + dy * dy
}

const distance = (a: Point, b: Point): number => Math.hypot(b.x - a.x, b.y - a.y)

const isCollinear = (a: Point, b: Point, c: Point): boolean => Math.abs((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x)) < 0.01

/**
 * How far a leg runs straight into a marked end before it may bend, as Pele's routePath leads a line into a
 * marker: the marker's own length, and a quarter of the rest of the leg up to 6 more.
 */
export const leadInto = (trim: number, leg: number): number => (trim === 0 ? 0 : Math.min(leg, trim + Math.min(6, Math.max(0, leg - trim) / 4)))

/** The points a path through points turns at, from its start to its end: none it repeats or runs straight through. */
export const turnsOf = (points: ReadonlyArray<Point>): ReadonlyArray<Point> => {
  const distinct = points.reduce<Array<Point>>((kept, p) => {
    const prev = kept.at(-1)
    if (prev === undefined || distSq(prev, p) > 0.0001) kept.push(p)
    return kept
  }, [])
  return distinct.filter((p, i) => {
    const before = distinct[i - 1], after = distinct[i + 1]
    return before === undefined || after === undefined || !isCollinear(before, p, after)
  })
}

/**
 * A path through points, each corner rounded as Pele rounds a stepped line's: a quadratic turn of `radius` at
 * most, that takes the whole of a leg that ends the path, short of the straight run into a marker there (`trims`,
 * at the path's start and its end), and half of a leg it shares with the next corner.
 */
export const rounded = (points: ReadonlyArray<Point>, radius: number, trims: readonly [number, number] = [0, 0]): ReadonlyArray<Curve> => {
  const turns = turnsOf(points)
  const first = turns[0]
  const last = turns[turns.length - 1]
  if (first === undefined || last === undefined || turns.length < 2) return []
  const curves: Array<Curve> = []
  let from = first
  const cornerCount = turns.length - 2
  for (let index = 0; index < cornerCount; index++) {
    const before = turns[index]
    const corner = turns[index + 1]
    const after = turns[index + 2]
    if (before === undefined || corner === undefined || after === undefined) continue
    const legIn = distance(before, corner)
    const legOut = distance(corner, after)
    const size = Math.max(0, Math.min(radius, index === 0 ? legIn - leadInto(trims[0], legIn) : legIn / 2, index === cornerCount - 1 ? legOut - leadInto(trims[1], legOut) : legOut / 2))
    const inX = (corner.x - before.x) / legIn
    const inY = (corner.y - before.y) / legIn
    const outX = (after.x - corner.x) / legOut
    const outY = (after.y - corner.y) / legOut
    const start = { x: corner.x - inX * size, y: corner.y - inY * size }
    const end = { x: corner.x + outX * size, y: corner.y + outY * size }
    if (distSq(from, start) > 0.0001) curves.push(Geometry.straight(from, start))
    if (size > 0.01) {
      const k = size * (2 / 3)
      curves.push({
        start,
        c1: { x: start.x + inX * k, y: start.y + inY * k },
        c2: { x: end.x - outX * k, y: end.y - outY * k },
        end
      })
    }
    from = end
  }
  if (distSq(from, last) > 0.0001) curves.push(Geometry.straight(from, last))
  return curves
}

const spread = (port: Input["port"], length: number, count: number, position: number): number => {
  if (count < 2) return 0
  const room = length - port.inset * 2
  const step = Math.max(0, Math.min(port.gap, room / (count - 1)))
  return (position - (count - 1) / 2) * step
}

type LevelCrossing = Readonly<{ crossing: Crossing; role: "main" | "from" | "to"; at: number }>

const buildLevelGraph = (
  input: Input, level: number, items: ReadonlyArray<Ref>, levelCrossings: ReadonlyArray<LevelCrossing>,
  direction: Direction, sides: Array<Readonly<{ from: Side; to: Side }> | undefined>
): Graph => {
  const isGroup = level !== ROOT, itemCount = items.length
  const nodeVertex = takeI32(input.nodes.length), groupVertex = takeI32(input.groups.length)
  const vertices: Array<Vertex> = items.map((ref, i): Vertex => {
    if (ref.kind === "node") nodeVertex[ref.index] = i
    else groupVertex[ref.index] = i
    return { kind: "item", ref }
  })
  const vertexOf = (ref: Ref): number => (ref.kind === "node" ? (nodeVertex[ref.index] ?? 0) : (groupVertex[ref.index] ?? 0))
  const wanted = levelCrossings.map(({ crossing, role, at }) => {
    if (role === "main") {
      const edge = input.edges[crossing.edge]
      return { edge: crossing.edge, a: vertexOf(crossing.from), b: vertexOf(crossing.to), length: Math.max(edge?.length ?? 1, edge?.label === undefined ? 1 : 2), isMain: true }
    }
    const isFrom = role === "from"
    const inner = (isFrom ? crossing.outFrom : crossing.outTo)[at - 1]
    const ref: Ref = inner === undefined ? (isFrom ? crossing.fromEnd : crossing.toEnd) : { kind: "group", index: inner }
    const side = sides[crossing.edge]?.[isFrom ? "from" : "to"] ?? "trail"
    const port = vertices.push({ kind: side, edge: crossing.edge }) - 1
    return side === "lead" ? { edge: crossing.edge, a: port, b: vertexOf(ref), length: 1, isMain: false } : { edge: crossing.edge, a: vertexOf(ref), b: port, length: 1, isMain: false }
  })
  const vCount = vertices.length
  const near = level === ROOT && input.wrap !== undefined ? undefined : input.near?.level(vertices, wanted, direction)
  const reversed = breakCycles(vCount, wanted, near?.turned)
  const directed = wanted.map((w, i) => {
    const rev = reversed[i] === 1
    return { edge: w.edge, lo: rev ? w.b : w.a, hi: rev ? w.a : w.b, length: w.length, isMain: w.isMain, isReversed: rev }
  })
  const out: Array<Array<number>> = Array.from({ length: vCount }, () => [])
  const incoming = takeI32(vCount)
  directed.forEach((d, i) => {
    out[d.lo]?.push(i)
    incoming[d.hi] = (incoming[d.hi] ?? 0) + 1
  })
  const rank = takeI32(vCount)
  const waiting = incoming.slice()
  const queue: Array<number> = []
  for (let v = 0; v < vCount; v++) {
    if (isGroup && v < itemCount) rank[v] = 1
    if (waiting[v] === 0) queue.push(v)
  }
  for (let qi = 0; qi < queue.length; qi++) {
    const v = queue[qi] ?? 0
    for (const idx of out[v] ?? []) {
      const d = directed[idx]
      if (d === undefined) continue
      const cand = (rank[v] ?? 0) + d.length
      if (cand > (rank[d.hi] ?? 0)) rank[d.hi] = cand
      const rem = (waiting[d.hi] ?? 1) - 1
      waiting[d.hi] = rem
      if (rem === 0) queue.push(d.hi)
    }
  }
  for (let qi = queue.length - 1; qi >= 0; qi--) {
    const v = queue[qi] ?? 0
    if (v >= itemCount || (incoming[v] ?? 0) !== 0) continue
    let minPull = Infinity
    for (const idx of out[v] ?? []) {
      const d = directed[idx]
      if (d === undefined || vertices[d.hi]?.kind === "trail") continue
      minPull = Math.min(minPull, (rank[d.hi] ?? 0) - d.length)
    }
    if (minPull < Infinity) rank[v] = minPull
  }
  let lowest = 0
  let last = isGroup ? 0 : -Infinity
  for (let v = 0; v < itemCount; v++) {
    const r = rank[v] ?? 0
    if (!isGroup && r < lowest) lowest = r
    if (r > last) last = r
  }
  for (let v = 0; v < vCount; v++) {
    const kind = vertices[v]?.kind
    rank[v] = kind === "trail" ? last + 1 : kind === "lead" ? 0 : (rank[v] ?? 0) - lowest
  }
  for (const d of directed) if (d.isMain) sides[d.edge] = d.isReversed ? { from: "lead", to: "trail" } : { from: "trail", to: "lead" }
  return { level, vertices, rank, links: directed, near }
}

const buildCrossingsAndBuckets = (input: Input, groupParent: Int32Array) => {
  const gCount = input.groups.length
  const buckets: Array<Array<LevelCrossing>> = Array.from({ length: gCount + 1 }, () => [])
  const crossed = takeU8(gCount)
  const chain = (start: number): Array<number> => {
    const out: Array<number> = []
    for (let at = start; at !== ROOT && out.length <= gCount; at = groupParent[at] ?? ROOT) out.push(at)
    out.push(ROOT)
    return out
  }
  const parentOf = (ref: Ref): number => (ref.kind === "node" ? input.nodes[ref.index]?.group : groupParent[ref.index]) ?? ROOT
  const crossings = input.edges.map((edge, i): Crossing => {
    const meets = (g: number | undefined, other: number): g is number => g !== undefined && g >= 0 && g < gCount && !holds(input, groupParent, g, other)
    const fromEnd: Ref = meets(edge.fromGroup, edge.to) ? { kind: "group", index: edge.fromGroup } : { kind: "node", index: edge.from }
    const toEnd: Ref = meets(edge.toGroup, edge.from) ? { kind: "group", index: edge.toGroup } : { kind: "node", index: edge.to }
    const up = chain(parentOf(fromEnd)), down = chain(parentOf(toEnd))
    const level = up.find((g) => down.includes(g)) ?? ROOT
    const outFrom = up.slice(0, Math.max(0, up.indexOf(level))), outTo = down.slice(0, Math.max(0, down.indexOf(level)))
    const itemAt = (end: Ref, out: ReadonlyArray<number>): Ref => { const g = out.at(-1); return g === undefined ? end : { kind: "group", index: g } }
    const c: Crossing = { edge: i, level, from: itemAt(fromEnd, outFrom), to: itemAt(toEnd, outTo), fromEnd, toEnd, outFrom, outTo }
    buckets[level + 1]?.push({ crossing: c, role: "main", at: 0 })
    outFrom.forEach((g, k) => { crossed[g] = 1; buckets[g + 1]?.push({ crossing: c, role: "from", at: k }) })
    outTo.forEach((g, k) => { crossed[g] = 1; buckets[g + 1]?.push({ crossing: c, role: "to", at: k }) })
    return c
  })
  return { crossings, buckets, crossed }
}

const assembleOutput = (
  input: Input,
  levels: ReadonlyArray<number>,
  crossings: ReadonlyArray<Crossing>,
  directions: ReadonlyArray<Direction>,
  solvedList: ReadonlyArray<Solved | undefined>,
  sides: ReadonlyArray<Readonly<{ from: Side; to: Side }> | undefined>,
  routeLines: boolean
): Output => {
  const root = solvedList[0]
  if (root === undefined) return { width: 0, height: 0, nodes: [], groups: [], edges: [], heads: [], rows: 1 }
  const levelCount = levels.length
  const pages = Array.from({ length: levelCount }, (_, slot) => onPage(directions[slot] ?? input.direction, solvedList[slot]?.along ?? 0))
  const originX = takeF64(levelCount), originY = takeF64(levelCount)
  const emptyBox: Box = { x: 0, y: 0, width: 0, height: 0 }
  const nodeBoxes: Array<Box> = new Array<Box>(input.nodes.length).fill(emptyBox)
  const groupBoxes: Array<Box> = new Array<Box>(input.groups.length).fill(emptyBox)
  const routesByLevel = routeLines ? Array.from({ length: levelCount }, () => new Map<number, ReadonlyArray<Curve>>()) : []
  const labels: Array<Point | undefined> = routeLines ? new Array<Point | undefined>(crossings.length) : []
  for (const level of levels) {
    const slot = level + 1, result = solvedList[slot], page = pages[slot]
    if (result === undefined || page === undefined) continue
    const ox = originX[slot] ?? 0, oy = originY[slot] ?? 0
    for (const [idx, raw] of result.nodeItems) { const b = page.box(raw); nodeBoxes[idx] = { x: ox + b.x, y: oy + b.y, width: b.width, height: b.height } }
    for (const [idx, raw] of result.groupItems) {
      const b = page.box(raw), at = { x: ox + b.x, y: oy + b.y, width: b.width, height: b.height }
      originX[idx + 1] = at.x; originY[idx + 1] = at.y; groupBoxes[idx] = at
    }
    if (routeLines) {
      const map = routesByLevel[slot]
      for (const entry of result.routes) {
        map?.set(entry.edge, entry.curves.map((c) => page.curve(c, ox, oy)))
        if (entry.isMain) {
          const local = result.labels.get(entry.edge)
          if (local !== undefined) { const lp = page.point(local); labels[entry.edge] = { x: ox + lp.x, y: oy + lp.y } }
        }
      }
    }
  }
  const edges = !routeLines ? [] : crossings.map((c): PlacedEdge => {
    const side = sides[c.edge], fromFwd = side === undefined || side.from === "trail", toFwd = side === undefined || side.to === "lead"
    const pick = (level: number, fwd: boolean): ReadonlyArray<Curve> => {
      const p = routesByLevel[level + 1]?.get(c.edge)
      return p === undefined || p.length === 0 ? [] : fwd ? p : backward(p)
    }
    return {
      curves: [...c.outFrom.flatMap((g) => pick(g, fromFwd)), ...pick(c.level, fromFwd), ...[...c.outTo].reverse().flatMap((g) => pick(g, toFwd))],
      label: labels[c.edge]
    }
  })
  const size = toBox(axisOf(input.direction), { x: 0, y: 0, width: root.along, height: root.across })
  return { width: size.width, height: size.height, nodes: nodeBoxes, groups: groupBoxes, edges, heads: pages[0] === undefined ? [] : root.heads.map(pages[0].box), rows: root.rows }
}

export const place = (input: Input): Output => {
  const nCount = input.nodes.length, gCount = input.groups.length, levelCount = gCount + 1
  const hierarchy = buildHierarchy(input)
  const { groupParent, ownLanes } = hierarchy
  const depthOf = (g: number): number => { let d = 0; for (let at = g; at !== ROOT && d <= gCount; at = groupParent[at] ?? ROOT) d++; return d }
  const levels = [ROOT, ...Array.from({ length: gCount }, (_, g) => g).sort((a, b) => depthOf(a) - depthOf(b) || a - b)]
  const itemsByLevel: Array<Array<Ref>> = Array.from({ length: levelCount }, () => [])
  input.nodes.forEach((n, i) => itemsByLevel[(n.group ?? ROOT) + 1]?.push({ kind: "node", index: i }))
  for (let i = 0; i < gCount; i++) itemsByLevel[(groupParent[i] ?? ROOT) + 1]?.push({ kind: "group", index: i })
  if (gCount > 0) {
    const firstNode = takeI32(levelCount).fill(nCount + gCount + 1)
    for (let node = 0; node < nCount; node++) {
      for (let at = input.nodes[node]?.group ?? ROOT, s = 0; at !== ROOT && s <= gCount; at = groupParent[at] ?? ROOT, s++) {
        if (node < (firstNode[at + 1] ?? nCount)) firstNode[at + 1] = node
      }
    }
    const firstOf = (ref: Ref): number => ref.kind === "node" ? ref.index : Math.min(firstNode[ref.index + 1] ?? nCount + ref.index, nCount + ref.index)
    for (const list of itemsByLevel) {
      if (list.length > 1) list.sort((a, b) => firstOf(a) - firstOf(b) || (a.kind === b.kind ? a.index - b.index : a.kind === "node" ? -1 : 1))
    }
  }
  const { crossings, buckets, crossed } = buildCrossingsAndBuckets(input, groupParent)
  const directions = new Array<Direction>(levelCount)
  directions[0] = input.direction
  for (let i = 1; i < levelCount; i++) {
    const level = levels[i] ?? 0, own = input.groups[level]?.direction
    const parentDir = directions[(groupParent[level] ?? ROOT) + 1] ?? input.direction
    directions[level + 1] = own === undefined || crossed[level] === 1 || (ownLanes[level] ?? -1) >= 0 ? parentDir : own
  }
  const sides = new Array<Readonly<{ from: Side; to: Side }> | undefined>(input.edges.length)
  const graphs = new Array<Graph | undefined>(levelCount)
  for (const level of levels) graphs[level + 1] = buildLevelGraph(input, level, itemsByLevel[level + 1] ?? [], buckets[level + 1] ?? [], directions[level + 1] ?? input.direction, sides)
  const routeLines = input.routeLines !== false
  const solvedList = new Array<Solved | undefined>(levelCount)
  for (let i = levelCount - 1; i >= 0; i--) {
    const slot = (levels[i] ?? ROOT) + 1, graph = graphs[slot]
    if (graph !== undefined) solvedList[slot] = solve(input, graph, solvedList, directions, hierarchy, routeLines)
  }
  return assembleOutput(input, levels, crossings, directions, solvedList, sides, routeLines)
}

const beside = (port: Input["port"], length: number, count: number, position: number, straight: number): number => {
  const sharing = position < straight ? straight : count - 1 - straight
  const step = Math.max(0, Math.min(port.gap, (length / 2 - port.inset) / Math.max(1, sharing)))
  return (position - straight) * step
}

type Row = Readonly<{ first: number; last: number }>

const rowsFor = (
  bands: Float64Array,
  betweenStart: Int32Array,
  rankGap: number,
  wrap: number | undefined,
  steps: Uint8Array,
  least: number
): ReadonlyArray<Row> => {
  const n = bands.length, top = n - 1
  if (wrap === undefined || n === 0) return [{ first: 0, last: top }]
  const prefix = takeF64(n + 1), stepPrefix = takeI32(n + 1)
  for (let i = 0; i < n; i++) { prefix[i + 1] = (prefix[i] ?? 0) + (bands[i] ?? 0); stepPrefix[i + 1] = (stepPrefix[i] ?? 0) + (steps[i] ?? 0) }
  const len = (a: number, b: number): number => (prefix[b + 1] ?? 0) - (prefix[a] ?? 0) + (b - a) * rankGap
  if (len(0, top) <= wrap) return [{ first: 0, last: top }]
  const room = wrap - WRAP.pad * 2
  const plan: Array<Readonly<{ rows: number; cuts: number; spread: number; first: number }> | undefined> = new Array(n)
  for (let last = 0; last <= top; last++) {
    let best: Readonly<{ rows: number; cuts: number; spread: number; first: number }> | undefined
    for (let first = last; first >= 0; first--) {
      const l = len(first, last)
      if (first < last && l > room) break
      if (last < top && ((stepPrefix[last + 1] ?? 0) - (stepPrefix[first] ?? 0)) < least) continue
      const prev = first === 0 ? { rows: 0, cuts: 0, spread: 0 } : plan[first - 1]
      if (prev === undefined) continue
      const crossed = first === 0 ? 0 : (betweenStart[first] ?? 0) - (betweenStart[first - 1] ?? 0)
      const cand = { rows: prev.rows + 1, cuts: prev.cuts + crossed + (crossed > WRAP.lines ? 100 : 0), spread: prev.spread + l * l, first }
      if (best === undefined || cand.rows < best.rows || (cand.rows === best.rows && (cand.cuts < best.cuts || (cand.cuts === best.cuts && cand.spread < best.spread)))) best = cand
    }
    plan[last] = best
  }
  if (plan[top] === undefined) return [{ first: 0, last: top }]
  const out: Array<Row> = []
  for (let end = top; end >= 0;) { const start = plan[end]?.first ?? 0; out.push({ first: start, last: end }); end = start - 1 }
  return out.reverse()
}

const buildAdjacencyCsr = (vCount: number, top: number, segCount: number, rank: Int32Array, segUpper: Int32Array, segLower: Int32Array) => {
  const rankCount = top + 1
  const bStart = takeI32(rankCount + 1), dStart = takeI32(vCount + 1), uStart = takeI32(vCount + 1)
  for (let s = 0; s < segCount; s++) {
    const ru = rank[segUpper[s] ?? 0] ?? 0, u = segUpper[s] ?? 0, l = segLower[s] ?? 0
    bStart[ru + 1] = (bStart[ru + 1] ?? 0) + 1
    dStart[u + 1] = (dStart[u + 1] ?? 0) + 1
    uStart[l + 1] = (uStart[l + 1] ?? 0) + 1
  }
  for (let i = 0; i < rankCount; i++) bStart[i + 1] = (bStart[i + 1] ?? 0) + (bStart[i] ?? 0)
  for (let i = 0; i < vCount; i++) { dStart[i + 1] = (dStart[i + 1] ?? 0) + (dStart[i] ?? 0); uStart[i + 1] = (uStart[i + 1] ?? 0) + (uStart[i] ?? 0) }
  const bList = takeI32(segCount), dList = takeI32(segCount), uList = takeI32(segCount), downOther = takeI32(segCount), upOther = takeI32(segCount)
  const bCur = bStart.slice(0, rankCount), dCur = dStart.slice(0, vCount), uCur = uStart.slice(0, vCount)
  for (let s = 0; s < segCount; s++) {
    const u = segUpper[s] ?? 0, l = segLower[s] ?? 0, ru = rank[u] ?? 0
    const bp = bCur[ru] ?? 0; bList[bp] = s; bCur[ru] = bp + 1
    const dp = dCur[u] ?? 0; dList[dp] = s; downOther[dp] = l; dCur[u] = dp + 1
    const up = uCur[l] ?? 0; uList[up] = s; upOther[up] = u; uCur[l] = up + 1
  }
  return { between: { start: bStart, list: bList }, down: { start: dStart, list: dList }, up: { start: uStart, list: uList }, downOther, upOther }
}

const computeLanes = (
  input: Input, graph: Graph, hierarchy: Hierarchy, solvedList: ReadonlyArray<Solved | undefined>,
  isGroup: boolean, vCount: number, vKind: Uint8Array, vRef: Int32Array,
  linkCount: number, linkSegStart: Int32Array, segUpper: Int32Array, segLower: Int32Array
) => {
  const ownMin = isGroup && hierarchy.hasAnyLanes ? (hierarchy.ownLanes[graph.level] ?? -1) : -1
  const base = Math.max(0, ownMin), laneCount = !isGroup ? (input.lanes?.length ?? 0) : ownMin < 0 ? 0 : 2, hasLanes = laneCount > 0
  const spanLo = takeI32(hasLanes ? vCount : 0), spanHi = takeI32(hasLanes ? vCount : 0)
  const laneKeyArr = hasLanes ? takeF64(vCount) : undefined
  if (!hasLanes) return { laneCount, hasLanes, spanLo, spanHi, laneKeyArr }
  spanLo.fill(laneCount); spanHi.fill(laneCount)
  for (let v = 0; v < vCount; v++) {
    const k = vKind[v] ?? 0, ref = vRef[v] ?? 0
    if (k === VK_HEADER) { spanLo[v] = 0; spanHi[v] = laneCount - 1 }
    else if (k === VK_LEAD || k === VK_TRAIL) {
      const e = input.edges[ref]
      const l = e === undefined ? undefined : input.nodes[holds(input, hierarchy.groupParent, graph.level, e.from) ? e.from : e.to]?.lane
      if (l !== undefined) spanLo[v] = spanHi[v] = l[0] - base
    } else if (k === VK_NODE) {
      const l = input.nodes[ref]?.lane
      if (l !== undefined) { spanLo[v] = l[0] - base; spanHi[v] = l[1] - base }
    } else if (k === VK_GROUP && (hierarchy.lanesMin[ref] ?? -1) >= 0) {
      spanLo[v] = (hierarchy.lanesMin[ref] ?? 0) - base; spanHi[v] = (hierarchy.lanesMax[ref] ?? 0) - base
    }
  }
  for (let i = 0; i < linkCount; i++) {
    const s0 = linkSegStart[i] ?? 0, s1 = linkSegStart[i + 1] ?? s0
    if (s1 - s0 <= 1) continue
    const first = segUpper[s0] ?? 0, last = segLower[s1 - 1] ?? 0
    const lane = spanLo[last] === spanHi[last] ? (spanLo[last] ?? 0) : spanLo[first] === spanHi[first] ? (spanLo[first] ?? 0) : (spanLo[last] ?? 0)
    for (let s = s0; s < s1 - 1; s++) { const dv = segLower[s] ?? 0; spanLo[dv] = spanHi[dv] = lane }
  }
  if (laneKeyArr !== undefined) {
    for (let v = 0; v < vCount; v++) laneKeyArr[v] = (spanLo[v] ?? 0) + (vKind[v] === VK_GROUP && solvedList[(vRef[v] ?? 0) + 1]?.laneLine !== undefined ? 0.5 : 0)
  }
  return { laneCount, hasLanes, spanLo, spanHi, laneKeyArr }
}

const rankedOf = (
  input: Input,
  graph: Graph,
  solvedList: ReadonlyArray<Solved | undefined>,
  directions: ReadonlyArray<Direction>,
  hierarchy: Hierarchy
) => {
  const { gap } = input
  const reading = directions[graph.level + 1] ?? input.direction
  const direction = axisOf(reading)
  const isGroup = graph.level !== ROOT
  const isSquare = input.lines === "square"
  const header = isGroup ? input.groups[graph.level]?.header : undefined
  const shift = header !== undefined && direction === "down" ? 1 : 0
  const baseCount = graph.vertices.length
  const links = graph.links
  const linkCount = links.length
  let dummyCount = 0
  for (let i = 0; i < linkCount; i++) {
    const link = links[i]
    if (link === undefined) continue
    const span = (graph.rank[link.hi] ?? 0) - (graph.rank[link.lo] ?? 0)
    if (span > 1) dummyCount += span - 1
  }
  const vCount = baseCount + shift + dummyCount
  const needVertices = graph.near !== undefined
  const vertices: Array<Vertex> = needVertices ? new Array<Vertex>(vCount) : []
  const vKind = takeU8(vCount)
  const vRef = takeI32(vCount)
  const rank = takeI32(vCount)
  const lenAlong = takeF64(vCount)
  const lenAcross = takeF64(vCount)
  if (shift === 1 && header !== undefined) {
    if (needVertices) vertices[0] = { kind: "header" }
    vKind[0] = VK_HEADER; lenAlong[0] = header.height; lenAcross[0] = header.width
  }
  let hasGroupVertex = false
  for (let i = 0; i < baseCount; i++) {
    const v = i + shift, vertex = graph.vertices[i]
    if (vertex === undefined) continue
    if (needVertices) vertices[v] = vertex
    rank[v] = graph.rank[i] ?? 0
    if (vertex.kind === "item") {
      const idx = vertex.ref.index
      vRef[v] = idx
      if (vertex.ref.kind === "group") {
        vKind[v] = VK_GROUP; hasGroupVertex = true
        const child = solvedList[idx + 1], isTurned = axisOf(directions[idx + 1] ?? reading) !== direction
        lenAlong[v] = isTurned ? (child?.across ?? 0) : (child?.along ?? 0)
        lenAcross[v] = isTurned ? (child?.along ?? 0) : (child?.across ?? 0)
      } else {
        vKind[v] = VK_NODE
        const size = input.nodes[idx]?.size
        if (size !== undefined) { lenAlong[v] = along(direction, size); lenAcross[v] = across(direction, size) }
      }
    } else if (vertex.kind === "lead" || vertex.kind === "trail") {
      vKind[v] = vertex.kind === "lead" ? VK_LEAD : VK_TRAIL; vRef[v] = vertex.edge
    }
  }
  const segCount = linkCount + dummyCount
  const segLink = takeI32(segCount), segUpper = takeI32(segCount), segLower = takeI32(segCount), segEdge = takeI32(segCount)
  const linkSegStart = takeI32(linkCount + 1), isShort = takeU8(linkCount)
  let nextV = baseCount + shift, nextSeg = 0
  const pushSeg = (li: number, u: number, l: number, edge: number): void => {
    segLink[nextSeg] = li; segUpper[nextSeg] = u; segLower[nextSeg] = l; segEdge[nextSeg++] = edge
  }
  for (let i = 0; i < linkCount; i++) {
    linkSegStart[i] = nextSeg
    const link = links[i]
    if (link === undefined) continue
    const lo = link.lo + shift, hi = link.hi + shift, rLo = rank[lo] ?? 0, span = (rank[hi] ?? 0) - rLo
    const label = link.isMain ? input.edges[link.edge]?.label : undefined
    const middle = Math.floor(span / 2)
    let prev = lo, short = 1
    for (let step = 0, dummies = span - 1; step < dummies; step++) {
      const isLabel = label !== undefined && step + 1 === middle
      if (!isLabel) short = 0
      const dv = nextV++
      if (needVertices) vertices[dv] = { kind: "dummy", edge: link.edge, isLabel }
      vKind[dv] = isLabel ? VK_DUMMY_LABEL : VK_DUMMY
      vRef[dv] = link.edge
      rank[dv] = rLo + step + 1
      if (isLabel && label !== undefined) { lenAlong[dv] = along(direction, label); lenAcross[dv] = across(direction, label) }
      pushSeg(i, prev, dv, link.edge)
      prev = dv
    }
    isShort[i] = short
    pushSeg(i, prev, hi, link.edge)
  }
  linkSegStart[linkCount] = nextSeg
  let top = isGroup ? 1 : 0
  for (let v = 0; v < vCount; v++) {
    const r = rank[v] ?? 0, k = vKind[v] ?? 0
    const hi = isGroup && (k === VK_NODE || k === VK_GROUP) ? r + 1 : r
    if (hi > top) top = hi
  }
  if (shift > 0 && reading === "up") rank[0] = top
  const adj = buildAdjacencyCsr(vCount, top, nextSeg, rank, segUpper, segLower)
  const lanes = computeLanes(input, graph, hierarchy, solvedList, isGroup, vCount, vKind, vRef, linkCount, linkSegStart, segUpper, segLower)
  const offsetAt = (vertex: number, edge: number): number =>
    vKind[vertex] === VK_GROUP ? (solvedList[(vRef[vertex] ?? 0) + 1]?.ports.get(edge) ?? 0) : 0
  const fraction = (vertex: number, edge: number): number => {
    const size = lenAcross[vertex] ?? 0
    return size <= 0 ? 0 : Math.max(-0.45, Math.min(0.45, offsetAt(vertex, edge) / size))
  }
  const upperShare = takeF64(hasGroupVertex ? nextSeg : 0), lowerShare = takeF64(hasGroupVertex ? nextSeg : 0)
  let hasShares = false
  let layerHasShare: Uint8Array | undefined, vHasDownShare: Uint8Array | undefined, vHasUpShare: Uint8Array | undefined
  if (hasGroupVertex) {
    for (let s = 0; s < nextSeg; s++) {
      const u = segUpper[s] ?? 0, l = segLower[s] ?? 0, e = segEdge[s] ?? 0
      const us = vKind[u] === VK_GROUP ? fraction(u, e) : 0, ls = vKind[l] === VK_GROUP ? fraction(l, e) : 0
      if (us === 0 && ls === 0) continue
      if (!hasShares) {
        hasShares = true
        layerHasShare = takeU8(top + 1); vHasDownShare = takeU8(vCount); vHasUpShare = takeU8(vCount)
      }
      upperShare[s] = us; lowerShare[s] = ls
      if (layerHasShare !== undefined) layerHasShare[rank[u] ?? 0] = 1
      if (ls !== 0 && vHasDownShare !== undefined) vHasDownShare[u] = 1
      if (us !== 0 && vHasUpShare !== undefined) vHasUpShare[l] = 1
    }
  }
  return {
    gap, reading, direction, isGroup, isSquare, header, vertices, vCount, vKind, vRef, rank, lenAlong, lenAcross,
    shift, isShort, offsetAt, fraction, segCount: nextSeg, segLink, segUpper, segLower, segEdge, linkSegStart,
    top, ...adj, upperShare, lowerShare, hasShares, layerHasShare, vHasDownShare, vHasUpShare,
    ...lanes, near: graph.near, solvedList
  }
}

type Ranked = ReturnType<typeof rankedOf>

const inversionsOf = (a: Float64Array, tmp: Float64Array, lo: number, hi: number): number => {
  if (hi - lo <= 1) return 0
  const mid = (lo + hi) >> 1
  let inv = inversionsOf(a, tmp, lo, mid) + inversionsOf(a, tmp, mid, hi), i = lo, j = mid, k = lo
  while (i < mid && j < hi) {
    if ((a[j] ?? 0) < (a[i] ?? 0)) { inv += mid - i; tmp[k++] = a[j++] ?? 0 } else tmp[k++] = a[i++] ?? 0
  }
  while (i < mid) tmp[k++] = a[i++] ?? 0
  while (j < hi) tmp[k++] = a[j++] ?? 0
  for (let p = lo; p < hi; p++) a[p] = tmp[p] ?? 0
  return inv
}

const sortAndDelta = (a: Int32Array | Float64Array, nA: number, b: Int32Array | Float64Array, nB: number): number => {
  if (nA > 1) a.subarray(0, nA).sort()
  if (nB > 1) b.subarray(0, nB).sort()
  let d = 0, p = 0, q = 0
  for (let i = 0; i < nA; i++) {
    const x = a[i] ?? 0
    while (p < nB && (b[p] ?? 0) < x) p++
    while (q < nB && (b[q] ?? 0) <= x) q++
    d += (nB - q) - p
  }
  return d
}

const deltaIntFn = (
  other: Int32Array, bufA: Int32Array, bufB: Int32Array,
  sA: number, eA: number, sB: number, eB: number, position: Int32Array
): number => {
  const nA = eA - sA, nB = eB - sB
  if (nA * nB <= 32) {
    let d = 0
    for (let i = sA; i < eA; i++) {
      const pa = position[other[i] ?? 0] ?? 0
      for (let j = sB; j < eB; j++) { const pb = position[other[j] ?? 0] ?? 0; if (pb > pa) d++; else if (pb < pa) d-- }
    }
    return d
  }
  for (let i = 0; i < nA; i++) bufA[i] = position[other[sA + i] ?? 0] ?? 0
  for (let j = 0; j < nB; j++) bufB[j] = position[other[sB + j] ?? 0] ?? 0
  return sortAndDelta(bufA, nA, bufB, nB)
}

const deltaShareFn = (
  list: Int32Array, other: Int32Array, share: Float64Array, bufA: Float64Array, bufB: Float64Array,
  sA: number, eA: number, sB: number, eB: number, position: Int32Array
): number => {
  const nA = eA - sA, nB = eB - sB
  for (let i = 0; i < nA; i++) bufA[i] = (position[other[sA + i] ?? 0] ?? 0) + (share[list[sA + i] ?? 0] ?? 0)
  for (let j = 0; j < nB; j++) bufB[j] = (position[other[sB + j] ?? 0] ?? 0) + (share[list[sB + j] ?? 0] ?? 0)
  return sortAndDelta(bufA, nA, bufB, nB)
}

const crossingsLayerIntFn = (
  downStart: Int32Array, downOther: Int32Array, bit: Int32Array, orderBuf: Int32Array,
  ls: number, le: number, nextLen: number, position: Int32Array
): number => {
  if (nextLen <= 1 || le - ls <= 1) return 0
  let hiP = 0, inserted = 0, found = 0, bitInit = false
  for (let idx = ls; idx < le; idx++) {
    const v = orderBuf[idx] ?? 0, ds = downStart[v] ?? 0, de = downStart[v + 1] ?? 0
    if (ds === de) continue
    if (inserted > 0) {
      for (let k = ds; k < de; k++) {
        const p0 = (position[downOther[k] ?? 0] ?? 0) + 1
        if (p0 >= hiP) continue
        if (!bitInit) {
          bitInit = true; bit.fill(0, 1, nextLen + 1)
          for (let j = ls; j < idx; j++) {
            for (let m = downStart[orderBuf[j] ?? 0] ?? 0, me = downStart[(orderBuf[j] ?? 0) + 1] ?? 0; m < me; m++) {
              for (let p = (position[downOther[m] ?? 0] ?? 0) + 1; p <= nextLen; p += p & -p) bit[p] = (bit[p] ?? 0) + 1
            }
          }
        }
        let leq = 0
        for (let p = p0; p > 0; p &= p - 1) leq += bit[p] ?? 0
        found += inserted - leq
      }
    }
    if (idx === le - 1) break
    for (let k = ds; k < de; k++) {
      const p0 = (position[downOther[k] ?? 0] ?? 0) + 1
      if (p0 > hiP) hiP = p0
      if (bitInit) for (let p = p0; p <= nextLen; p += p & -p) bit[p] = (bit[p] ?? 0) + 1
      inserted++
    }
  }
  return found
}

const counterOf = (ranked: Ranked) => {
  const { vCount, segCount, upperShare, lowerShare, hasShares, layerHasShare, vHasDownShare, vHasUpShare, down, up, downOther, upOther } = ranked
  const bit = takeI32(vCount + 2)
  const ownUpper = takeF64(hasShares ? segCount : 0), ownLower = takeF64(hasShares ? segCount : 0), mergeLowers = takeF64(hasShares ? segCount : 0)
  let maxDeg = 0
  for (let v = 0; v < vCount; v++) {
    maxDeg = Math.max(maxDeg, (down.start[v + 1] ?? 0) - (down.start[v] ?? 0), (up.start[v + 1] ?? 0) - (up.start[v] ?? 0))
  }
  const bufIntA = takeI32(maxDeg), bufIntB = takeI32(maxDeg)
  const bufFltA = takeF64(hasShares ? maxDeg : 0), bufFltB = takeF64(hasShares ? maxDeg : 0)
  const crossingsRank = (orderBuf: Int32Array, layerStart: Int32Array, r: number, position: Int32Array): number => {
    const ls = layerStart[r] ?? 0, le = layerStart[r + 1] ?? ls
    if (layerHasShare === undefined || layerHasShare[r] !== 1) {
      return crossingsLayerIntFn(down.start, downOther, bit, orderBuf, ls, le, (layerStart[r + 2] ?? le) - le, position)
    }
    let len = 0
    for (let idx = ls; idx < le; idx++) {
      const v = orderBuf[idx] ?? 0, ds = down.start[v] ?? 0, de = down.start[v + 1] ?? 0
      if (ds === de) continue
      const first = len, pv = position[v] ?? 0
      for (let k = ds; k < de; k++) {
        const seg = down.list[k] ?? 0, u = pv + (upperShare[seg] ?? 0), l = (position[downOther[k] ?? 0] ?? 0) + (lowerShare[seg] ?? 0)
        let at = len++
        while (at > first && ((ownUpper[at - 1] ?? 0) > u || ((ownUpper[at - 1] ?? 0) === u && (ownLower[at - 1] ?? 0) > l))) {
          ownUpper[at] = ownUpper[at - 1] ?? 0; ownLower[at] = ownLower[at - 1] ?? 0; at--
        }
        ownUpper[at] = u; ownLower[at] = l
      }
    }
    let sorted = true
    for (let i = 1; i < len; i++) if ((ownLower[i] ?? 0) < (ownLower[i - 1] ?? 0)) { sorted = false; break }
    return sorted ? 0 : inversionsOf(ownLower, mergeLowers, 0, len)
  }
  const isFewer = (position: Int32Array, a: number, b: number): boolean => {
    const dsA = down.start[a] ?? 0, deA = down.start[a + 1] ?? 0, dsB = down.start[b] ?? 0, deB = down.start[b + 1] ?? 0
    const usA = up.start[a] ?? 0, ueA = up.start[a + 1] ?? 0, usB = up.start[b] ?? 0, ueB = up.start[b + 1] ?? 0
    const nDA = deA - dsA, nDB = deB - dsB, nUA = ueA - usA, nUB = ueB - usB
    const downHas = nDA > 0 && nDB > 0, upHas = nUA > 0 && nUB > 0
    if (!downHas && !upHas) return false
    const shareDown = vHasDownShare !== undefined && (vHasDownShare[a] === 1 || vHasDownShare[b] === 1)
    const shareUp = vHasUpShare !== undefined && (vHasUpShare[a] === 1 || vHasUpShare[b] === 1)
    if (nDA <= 1 && nDB <= 1 && nUA <= 1 && nUB <= 1 && !shareDown && !shareUp) {
      let d = 0
      if (downHas) {
        const pa = position[downOther[dsA] ?? 0] ?? 0, pb = position[downOther[dsB] ?? 0] ?? 0
        if (pb > pa) return false
        if (pb < pa) d = -1
      }
      if (upHas) {
        const pa = position[upOther[usA] ?? 0] ?? 0, pb = position[upOther[usB] ?? 0] ?? 0
        d += pb > pa ? 1 : pb < pa ? -1 : 0
      }
      return d < 0
    }
    const dDown = !downHas ? 0 : shareDown
      ? deltaShareFn(down.list, downOther, lowerShare, bufFltA, bufFltB, dsA, deA, dsB, deB, position)
      : deltaIntFn(downOther, bufIntA, bufIntB, dsA, deA, dsB, deB, position)
    const maxUp = nUA * nUB
    if (dDown >= maxUp) return false
    if (dDown < -maxUp) return true
    const dUp = shareUp
      ? deltaShareFn(up.list, upOther, upperShare, bufFltA, bufFltB, usA, ueA, usB, ueB, position)
      : deltaIntFn(upOther, bufIntA, bufIntB, usA, ueA, usB, ueB, position)
    return dDown + dUp < 0
  }
  return { crossingsRank, isFewer }
}

type Counter = ReturnType<typeof counterOf>

type FlatOrder = Readonly<{ buf: Int32Array; layerStart: Int32Array; layerCount: number }>

const hashFlatOrder = (buf: Int32Array, layerStart: Int32Array, layerCount: number): number => {
  let h1 = 0x811c9dc5, h2 = 0x9e3779b1
  for (let r = 0; r < layerCount; r++) {
    for (let i = layerStart[r] ?? 0, e = layerStart[r + 1] ?? 0; i < e; i++) {
      const v = (buf[i] ?? 0) + 1
      h1 = Math.imul(h1 ^ v, 0x01000193)
      h2 = Math.imul(h2 ^ (v + (r << 16)), 0x85ebca6b)
    }
    h1 = Math.imul(h1 ^ 0x55555555, 0x01000193)
    h2 = Math.imul(h2 ^ 0xaaaaaaaa, 0x85ebca6b)
  }
  return (h1 >>> 0) * 4294967296 + (h2 >>> 0)
}

const toNested = (buf: Int32Array, layerStart: Int32Array, layerCount: number): ReadonlyArray<ReadonlyArray<number>> =>
  Array.from({ length: layerCount }, (_, r) => Array.from(buf.subarray(layerStart[r] ?? 0, layerStart[r + 1] ?? 0)))

const sortSlots = (
  idx: Int32Array,
  tmp: Int32Array,
  lo: number,
  hi: number,
  keys: Float64Array,
  held?: Int32Array,
  laneKeyArr?: Float64Array
): void => {
  const hasL = laneKeyArr !== undefined && held !== undefined
  if (hi - lo <= 16) {
    for (let i = lo + 1; i < hi; i++) {
      const sl = idx[i] ?? 0, kv = keys[sl] ?? 0, lv = hasL ? (laneKeyArr[held[sl] ?? 0] ?? 0) : 0
      let j = i - 1
      while (j >= lo) {
        const aj = idx[j] ?? 0, dl = hasL ? (laneKeyArr[held[aj] ?? 0] ?? 0) - lv : 0
        if (dl < 0 || (dl === 0 && (keys[aj] ?? 0) <= kv)) break
        idx[j + 1] = aj; j--
      }
      idx[j + 1] = sl
    }
    return
  }
  const mid = (lo + hi) >> 1
  sortSlots(idx, tmp, lo, mid, keys, held, laneKeyArr)
  sortSlots(idx, tmp, mid, hi, keys, held, laneKeyArr)
  let i = lo, j = mid, k = lo
  while (i < mid && j < hi) {
    const li = idx[i] ?? 0, rj = idx[j] ?? 0, dl = hasL ? (laneKeyArr[held[li] ?? 0] ?? 0) - (laneKeyArr[held[rj] ?? 0] ?? 0) : 0
    tmp[k++] = dl > 0 || (dl === 0 && (keys[li] ?? 0) > (keys[rj] ?? 0)) ? (j++, rj) : (i++, li)
  }
  while (i < mid) tmp[k++] = idx[i++] ?? 0
  while (j < hi) tmp[k++] = idx[j++] ?? 0
  for (let p = lo; p < hi; p++) idx[p] = tmp[p] ?? 0
}

const makeLayerOps = (
  ranked: Ranked, counter: Counter, layerStart: Int32Array, layerCount: number, maxLayer: number, position: Int32Array
) => {
  const { down, up, downOther, upOther, upperShare, lowerShare, hasShares, layerHasShare, laneKeyArr } = ranked
  const { isFewer } = counter
  const keyAt = takeF64(maxLayer), keyed = takeI32(maxLayer), merging = takeI32(maxLayer), held = takeI32(maxLayer), isKeyed = takeU8(maxLayer)
  const swapDirty = takeU8(layerCount), sortedDown = takeU8(layerCount), sortedUp = takeU8(layerCount), rankCrossDirty = takeU8(layerCount)
  const markDirty = (r: number, markSwaps: boolean): void => {
    if (markSwaps) swapDirty[r] = 1
    sortedDown[r] = 0; sortedUp[r] = 0; rankCrossDirty[r] = 1
    if (r > 0) { if (markSwaps) swapDirty[r - 1] = 1; sortedUp[r - 1] = 0; rankCrossDirty[r - 1] = 1 }
    if (r + 1 < layerCount) { if (markSwaps) swapDirty[r + 1] = 1; sortedDown[r + 1] = 0 }
  }
  const reorderLayer = (buf: Int32Array, r: number, isDown: boolean): boolean => {
    const sorted = isDown ? sortedDown : sortedUp
    if (sorted[r] === 1) return false
    const ls = layerStart[r] ?? 0, le = layerStart[r + 1] ?? ls, length = le - ls
    if (length <= 1) { sorted[r] = 1; return false }
    const adjStart = isDown ? up.start : down.start, adjOther = isDown ? upOther : downOther
    const adjList = isDown ? up.list : down.list, adjShare = isDown ? upperShare : lowerShare
    const useShare = hasShares && layerHasShare !== undefined && (isDown ? r > 0 && layerHasShare[r - 1] === 1 : layerHasShare[r] === 1)
    let moving = 0, inOrder = true, prevKey = -Infinity, prevLane = -Infinity
    for (let slot = 0; slot < length; slot++) {
      const v = buf[ls + slot] ?? 0
      held[slot] = v
      const s = adjStart[v] ?? 0, e = adjStart[v + 1] ?? 0, deg = e - s
      if (deg === 0) { isKeyed[slot] = 0; continue }
      isKeyed[slot] = 1
      let kv: number
      if (deg === 1) {
        kv = (position[adjOther[s] ?? 0] ?? 0) + (useShare ? (adjShare[adjList[s] ?? 0] ?? 0) : 0)
      } else {
        let total = 0
        if (!useShare) for (let k = s; k < e; k++) total += position[adjOther[k] ?? 0] ?? 0
        else for (let k = s; k < e; k++) total += (position[adjOther[k] ?? 0] ?? 0) + (adjShare[adjList[k] ?? 0] ?? 0)
        kv = total / deg
      }
      keyAt[slot] = kv; keyed[moving++] = slot
      if (inOrder) {
        if (laneKeyArr !== undefined) {
          const lv = laneKeyArr[v] ?? 0
          if (lv < prevLane || (lv === prevLane && kv < prevKey)) inOrder = false
          prevLane = lv; prevKey = kv
        } else {
          if (kv < prevKey) inOrder = false
          prevKey = kv
        }
      }
    }
    if (moving <= 1 || inOrder) { sorted[r] = 1; return false }
    sortSlots(keyed, merging, 0, moving, keyAt, held, laneKeyArr)
    let next = 0
    for (let slot = 0; slot < length; slot++) {
      if (isKeyed[slot] === 0) continue
      const v = held[keyed[next++] ?? 0] ?? 0
      buf[ls + slot] = v; position[v] = slot
    }
    markDirty(r, true)
    sorted[r] = 1
    return true
  }
  const swapped = (buf: Int32Array): boolean => {
    let anyMoved = false
    for (let round = 0, improved = true; improved && round < ITERATIONS.swap; round++) {
      improved = false
      for (let r = 0; r < layerCount; r++) {
        if (swapDirty[r] === 0) continue
        const ls = layerStart[r] ?? 0, limit = (layerStart[r + 1] ?? ls) - ls - 1
        swapDirty[r] = 0
        if (limit <= 0) continue
        let changed = false
        for (let slot = 0; slot < limit; slot++) {
          const idx = ls + slot, a = buf[idx] ?? 0, b = buf[idx + 1] ?? 0
          if ((laneKeyArr !== undefined && laneKeyArr[a] !== laneKeyArr[b]) || !isFewer(position, a, b)) continue
          buf[idx] = b; buf[idx + 1] = a; position[a] = slot + 1; position[b] = slot
          improved = changed = anyMoved = true
        }
        if (changed) markDirty(r, true)
      }
    }
    return anyMoved
  }
  const resetDirty = (): void => { swapDirty.fill(1); sortedDown.fill(0); sortedUp.fill(0); rankCrossDirty.fill(0) }
  return { reorderLayer, swapped, merging, rankCrossDirty, resetDirty }
}

const orderOf = (ranked: Ranked, counter: Counter, work: number): FlatOrder => {
  const { vertices, vCount, vKind, rank, shift, direction, segCount, top, down, downOther, laneKeyArr, near } = ranked
  const { crossingsRank } = counter
  const layerCount = top + 1, layerCounts = takeI32(layerCount)
  for (let v = 0; v < vCount; v++) { const r = rank[v] ?? 0; layerCounts[r] = (layerCounts[r] ?? 0) + 1 }
  const layerStart = takeI32(layerCount + 1)
  layerStart[0] = 0
  let maxLayer = 0
  for (let r = 0; r < layerCount; r++) {
    const c = layerCounts[r] ?? 0
    if (c > maxLayer) maxLayer = c
    layerStart[r + 1] = (layerStart[r] ?? 0) + c
  }
  const written = takeI32(vCount), cur = layerStart.slice(0, layerCount)
  for (let v = 0; v < vCount; v++) { const r = rank[v] ?? 0, at = cur[r] ?? 0; written[at] = v; cur[r] = at + 1 }
  const walked = takeI32(vCount), isWalked = takeU8(vCount)
  cur.set(layerStart.subarray(0, layerCount))
  const walk = (v: number): void => {
    if (isWalked[v] === 1) return
    isWalked[v] = 1
    const r = rank[v] ?? 0, at = cur[r] ?? 0
    walked[at] = v; cur[r] = at + 1
    for (let k = down.start[v] ?? 0, de = down.start[v + 1] ?? 0; k < de; k++) walk(downOther[k] ?? 0)
  }
  if (shift > 0) walk(0)
  for (let i = 0; i < vCount; i++) walk(written[i] ?? 0)
  const before = near === undefined ? undefined : near.ranks(vertices, Array.from(rank), top, direction === "right")
  const workBuf = takeI32(vCount), position = takeI32(vCount), rankCross = takeI32(layerCount)
  const { reorderLayer, swapped, merging, rankCrossDirty, resetDirty } = makeLayerOps(ranked, counter, layerStart, layerCount, maxLayer, position)
  const perRound = vCount + segCount
  let spent = 0
  const awayOf = (buf: Int32Array): number =>
    before === undefined ? 0 : before.awayFlat !== undefined ? before.awayFlat(buf, layerStart, layerCount) : before.away(toNested(buf, layerStart, layerCount))
  const refined = (startBuf: Int32Array, outBuf: Int32Array): Readonly<{ buf: Int32Array; crossings: number; away: number }> => {
    workBuf.set(startBuf)
    if (laneKeyArr !== undefined) {
      for (let r = 0; r < layerCount; r++) {
        for (let s = layerStart[r] ?? 0, e = layerStart[r + 1] ?? s, i = s + 1; i < e; i++) {
          const v = workBuf[i] ?? 0, kv = laneKeyArr[v] ?? 0
          let j = i - 1
          while (j >= s && (laneKeyArr[workBuf[j] ?? 0] ?? 0) > kv) { workBuf[j + 1] = workBuf[j] ?? 0; j-- }
          workBuf[j + 1] = v
        }
      }
    }
    for (let r = 0; r < layerCount; r++) {
      for (let ls = layerStart[r] ?? 0, le = layerStart[r + 1] ?? ls, i = ls; i < le; i++) position[workBuf[i] ?? 0] = i - ls
    }
    outBuf.set(workBuf)
    let curCross = 0
    for (let r = 0; r + 1 < layerCount; r++) curCross += (rankCross[r] = crossingsRank(workBuf, layerStart, r, position))
    let fewest = curCross, away = awayOf(workBuf)
    if (fewest === 0) return { buf: outBuf, crossings: 0, away }
    resetDirty()
    const seen = new Set<number>()
    for (let round = 0; round < ITERATIONS.order && fewest > 0; round++) {
      const key = hashFlatOrder(workBuf, layerStart, layerCount)
      if (seen.has(key)) break
      seen.add(key)
      if (spent > 0 && spent + perRound > work) break
      spent += perRound
      let moved = false
      for (let r = 1; r <= top; r++) if (reorderLayer(workBuf, r, true)) moved = true
      for (let r = top - 1; r >= 0; r--) if (reorderLayer(workBuf, r, false)) moved = true
      if (swapped(workBuf)) moved = true
      if (!moved) break
      for (let r = 0; r + 1 < layerCount; r++) {
        if (rankCrossDirty[r] !== 1) continue
        const nc = crossingsRank(workBuf, layerStart, r, position)
        curCross += nc - (rankCross[r] ?? 0)
        rankCross[r] = nc; rankCrossDirty[r] = 0
      }
      if (curCross < fewest || (curCross === fewest && before !== undefined)) {
        const a = before === undefined ? 0 : awayOf(workBuf)
        if (curCross < fewest || a < away) { fewest = curCross; away = a; outBuf.set(workBuf) }
      }
    }
    return { buf: outBuf, crossings: fewest, away }
  }
  const mixedBuf = takeI32(vCount), mixKeys = takeF64(maxLayer), mixSlots = takeI32(maxLayer)
  const makeMixed = (seed: number): Int32Array => {
    let state = seed
    for (let r = 0; r < layerCount; r++) {
      const ls = layerStart[r] ?? 0, len = (layerStart[r + 1] ?? ls) - ls
      for (let i = 0; i < len; i++) {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0
        mixSlots[i] = i
        mixKeys[i] = vKind[written[ls + i] ?? 0] === VK_HEADER ? -1 : state / 4294967296
      }
      if (len > 1) sortSlots(mixSlots, merging, 0, len, mixKeys)
      for (let i = 0; i < len; i++) mixedBuf[ls + i] = written[ls + (mixSlots[i] ?? 0)] ?? 0
    }
    return mixedBuf
  }
  let kept: Readonly<{ buf: Int32Array; crossings: number; away: number }> | undefined
  if (before !== undefined) {
    const keptStart = takeI32(vCount)
    let p = 0
    for (const layer of before.kept(toNested(walked, layerStart, layerCount))) for (const v of layer) keptStart[p++] = v
    kept = refined(keptStart, takeI32(vCount))
    if (kept.crossings === 0) return { buf: kept.buf, layerStart, layerCount }
  }
  let bestBuf = takeI32(vCount), candBuf = takeI32(vCount)
  spent = 0
  let found = refined(walked, bestBuf)
  const tryOrder = (buf: Int32Array): void => {
    const other = refined(buf, candBuf)
    if (other.crossings < found.crossings || (other.crossings === found.crossings && other.away < found.away)) {
      found = other; const tmp = bestBuf; bestBuf = candBuf; candBuf = tmp
    }
  }
  if (found.crossings > 0 && spent + perRound <= work) tryOrder(written)
  for (let seed = 1; seed <= ITERATIONS.starts && found.crossings > 0 && spent + perRound <= work; seed++) tryOrder(makeMixed(seed))
  const chosen = kept !== undefined && !(found.crossings < kept.crossings || (found.crossings === kept.crossings && found.away < kept.away)) ? kept.buf : found.buf
  return { buf: chosen, layerStart, layerCount }
}

const alignSegments = (ranked: Ranked, best: FlatOrder, position: Int32Array, rowOf: Int32Array): Int32Array => {
  const { vCount, vKind, rank, isShort, segLink, segUpper, segLower, between, hasLanes, spanLo, spanHi } = ranked
  const above = takeI32(vCount).fill(-1)
  for (let r = 0; r < best.layerCount; r++) {
    const bs = between.start[r] ?? 0, be = between.start[r + 1] ?? 0
    if (bs === be) continue
    const open: Array<number> = []
    for (let k = bs; k < be; k++) {
      const s = between.list[k] ?? 0, u = segUpper[s] ?? 0, l = segLower[s] ?? 0
      if (rowOf[rank[u] ?? 0] !== rowOf[rank[l] ?? 0]) continue
      if (hasLanes && (spanLo[u] !== spanHi[u] || spanLo[l] !== spanHi[l] || spanLo[u] !== spanLo[l])) continue
      open.push(s)
    }
    if (open.length === 0) continue
    open.sort((a, b) => (position[segUpper[a] ?? 0] ?? 0) - (position[segUpper[b] ?? 0] ?? 0) || (position[segLower[a] ?? 0] ?? 0) - (position[segLower[b] ?? 0] ?? 0) || (segLink[a] ?? 0) - (segLink[b] ?? 0))
    const totals = takeI32(open.length), befores = takeI32(open.length)
    let bestEnd = -1, bestTotal = 0
    for (let i = 0; i < open.length; i++) {
      const s = open[i] ?? 0, u = segUpper[s] ?? 0, l = segLower[s] ?? 0, pu = position[u] ?? 0, pl = position[l] ?? 0
      let most = 0, before = -1
      for (let j = 0; j < i; j++) {
        const o = open[j] ?? 0, tot = totals[j] ?? 0
        if (tot > most && (position[segUpper[o] ?? 0] ?? 0) < pu && (position[segLower[o] ?? 0] ?? 0) < pl) { most = tot; before = j }
      }
      const tot = most + ((vKind[u] ?? 0) >= VK_LEAD && (vKind[l] ?? 0) >= VK_LEAD ? 100 : isShort[segLink[s] ?? 0] === 1 ? 10 : 1)
      totals[i] = tot; befores[i] = before
      if (bestEnd < 0 || tot > bestTotal) { bestTotal = tot; bestEnd = i }
    }
    while (bestEnd >= 0) { const s = open[bestEnd] ?? 0; above[segLower[s] ?? 0] = s; bestEnd = befores[bestEnd] ?? -1 }
  }
  return above
}

const packAcross = (
  input: Input, ranked: Ranked, best: FlatOrder, above: Int32Array, o: Float64Array, laneEdges: Float64Array
): void => {
  const { gap, direction, isGroup, vCount, vKind, vRef, lenAcross, offsetAt, segEdge, segUpper, laneCount, hasLanes, spanLo, spanHi, solvedList } = ranked
  const { buf, layerStart, layerCount } = best
  const lineOf = (v: number): number | undefined => (vKind[v] === VK_GROUP ? solvedList[(vRef[v] ?? 0) + 1]?.laneLine : undefined)
  let hasTies = false
  for (let v = 0; v < vCount; v++) if (lineOf(v) !== undefined) { hasTies = true; break }
  const totalIds = vCount + laneCount + 2
  const block = takeI32(vCount), lean = takeF64(vCount), tieVertex = takeI32(totalIds), tieBy = takeF64(totalIds)
  const indeg = takeI32(totalIds), head = takeI32(totalIds), queue = takeI32(totalIds), at = takeF64(totalIds)
  const maxC = vCount * 3 + laneCount + 6
  const cTo = takeI32(maxC), cBy = takeF64(maxC), cNext = takeI32(maxC)
  const packed = (isAligned: boolean, isTied: boolean): boolean => {
    for (let v = 0; v < vCount; v++) block[v] = v
    lean.fill(0); tieVertex.fill(-1); indeg.fill(-1); head.fill(-1)
    if (isAligned) {
      for (let i = 0; i < vCount; i++) {
        const v = buf[i] ?? 0, seg = above[v] ?? -1
        if (seg < 0) continue
        const u = segUpper[seg] ?? 0, edge = segEdge[seg] ?? 0
        block[v] = block[u] ?? v; lean[v] = (lean[u] ?? 0) + offsetAt(u, edge) - offsetAt(v, edge)
      }
    }
    if (isTied) {
      for (let v = 0; v < vCount; v++) {
        const by = lineOf(v)
        if (by === undefined) continue
        const eid = vCount + (spanLo[v] ?? 0) + 1, ex = tieVertex[eid] ?? -1
        if (ex < 0) { tieVertex[eid] = v; tieBy[eid] = by } else { block[v] = ex; lean[v] = (tieBy[eid] ?? 0) - by }
      }
    }
    let activeCount = 0, cLen = 0, isKept = true
    const activate = (id: number): void => { if ((indeg[id] ?? -1) < 0) { indeg[id] = 0; activeCount++ } }
    const need = (from: number, to: number, by: number): void => {
      const ta = tieVertex[from] ?? -1, aId = ta >= 0 ? ta : from, aBy = ta >= 0 ? (tieBy[from] ?? 0) : 0
      const tb = tieVertex[to] ?? -1, bId = tb >= 0 ? tb : to, bBy = tb >= 0 ? (tieBy[to] ?? 0) : 0
      if (aId === bId) { if (aBy + by > bBy + 0.01) isKept = false; return }
      activate(aId); activate(bId)
      cTo[cLen] = bId; cBy[cLen] = by + aBy - bBy; cNext[cLen] = head[aId] ?? -1; head[aId] = cLen++
      indeg[bId] = (indeg[bId] ?? 0) + 1
    }
    for (let r = 0; r < layerCount; r++) {
      const ls = layerStart[r] ?? 0, le = layerStart[r + 1] ?? ls
      for (let i = ls; i < le; i++) {
        const v = buf[i] ?? 0, bv = block[v] ?? v, lv = lean[v] ?? 0
        activate(bv)
        if (i > ls) {
          const prev = buf[i - 1] ?? 0
          const sep = ((lenAcross[prev] ?? 0) + (lenAcross[v] ?? 0)) / 2 + ((vKind[prev] ?? 0) >= VK_LEAD || (vKind[v] ?? 0) >= VK_LEAD ? gap / 2 : gap)
          need(block[prev] ?? prev, bv, sep + (lean[prev] ?? 0) - lv)
        }
        if (hasLanes) {
          const half = (lenAcross[v] ?? 0) / 2
          need(vCount + (spanLo[v] ?? 0), bv, LANE.inset + half - lv)
          need(bv, vCount + (spanHi[v] ?? 0) + 1, lv + half + LANE.inset + gap)
        }
      }
    }
    if (hasLanes) {
      for (let lane = 0; lane <= laneCount; lane++) {
        const h = isGroup ? undefined : input.lanes?.[lane]?.header
        need(vCount + lane, vCount + lane + 1, h === undefined ? 0 : across(direction, h) + gap)
      }
    }
    at.fill(0)
    let qHead = 0, qTail = 0, placed = 0
    for (let id = 0; id < totalIds; id++) if (indeg[id] === 0) queue[qTail++] = id
    while (qHead < qTail) {
      const id = queue[qHead++] ?? 0, here = at[id] ?? 0
      placed++
      for (let e = head[id] ?? -1; e >= 0; e = cNext[e] ?? -1) {
        const to = cTo[e] ?? 0, cand = here + (cBy[e] ?? 0)
        if (cand > (at[to] ?? 0)) at[to] = cand
        if ((indeg[to] = (indeg[to] ?? 1) - 1) === 0) queue[qTail++] = to
      }
    }
    if (placed < activeCount || !isKept) return false
    for (let v = 0; v < vCount; v++) o[v] = (at[block[v] ?? v] ?? 0) + (lean[v] ?? 0)
    if (hasLanes) {
      for (let lane = 0; lane <= laneCount + 1; lane++) {
        const eid = vCount + lane, tv = tieVertex[eid] ?? -1
        laneEdges[lane] = tv >= 0 ? (at[tv] ?? 0) + (tieBy[eid] ?? 0) : (at[eid] ?? 0)
      }
    }
    return true
  }
  if (!packed(true, hasTies) && !packed(false, hasTies) && hasTies && !packed(true, false)) packed(false, false)
}

const acrossOf = (input: Input, ranked: Ranked, best: FlatOrder) => {
  const { gap, isGroup, vCount, vKind, lenAlong, lenAcross, between, laneCount, hasLanes, spanLo, spanHi } = ranked
  const { buf, layerStart, layerCount } = best
  const position = takeI32(vCount), bands = takeF64(layerCount), steps = takeU8(layerCount)
  for (let r = 0; r < layerCount; r++) {
    const ls = layerStart[r] ?? 0, le = layerStart[r + 1] ?? ls
    let maxAlong = 0, hasItem = 0
    for (let i = ls; i < le; i++) {
      const v = buf[i] ?? 0, al = lenAlong[v] ?? 0, k = vKind[v] ?? 0
      position[v] = i - ls
      if (al > maxAlong) maxAlong = al
      if (k === VK_NODE || k === VK_GROUP) hasItem = 1
    }
    bands[r] = maxAlong; steps[r] = hasItem
  }
  const rows = rowsFor(bands, between.start, input.rankGap, isGroup || hasLanes ? undefined : input.wrap, steps, input.wrapAtLeast ?? 1)
  const rowOf = takeI32(layerCount)
  rows.forEach((row, ri) => { for (let r = row.first; r <= row.last; r++) rowOf[r] = ri })
  const above = alignSegments(ranked, best, position, rowOf)
  const o = takeF64(vCount), laneEdges = takeF64(hasLanes ? laneCount + 2 : 0)
  packAcross(input, ranked, best, above, o, laneEdges)
  if (hasLanes) {
    const laneLow = (lane: number): number => laneEdges[lane] ?? 0
    const laneHigh = (lane: number): number => (laneEdges[lane + 1] ?? 0) - gap
    for (let lane = 0; lane < laneCount; lane++) {
      const inside: Array<number> = []
      let low = Infinity, high = -Infinity
      for (let v = 0; v < vCount; v++) {
        if (spanLo[v] !== spanHi[v] || spanLo[v] !== lane) continue
        inside.push(v)
        const half = (lenAcross[v] ?? 0) / 2, ov = o[v] ?? 0
        if (ov - half < low) low = ov - half
        if (ov + half > high) high = ov + half
      }
      if (inside.length === 0) continue
      let isShared = false
      for (let r = 0; r < layerCount && !isShared; r++) {
        let hasCover = false, hasIn = false
        for (let i = layerStart[r] ?? 0, le = layerStart[r + 1] ?? 0; i < le; i++) {
          const v = buf[i] ?? 0, lo = spanLo[v] ?? 0, hi = spanHi[v] ?? 0
          if (lo !== hi && lo <= lane && hi >= lane) hasCover = true
          else if (lo === hi && lo === lane) hasIn = true
        }
        if (hasCover && hasIn) isShared = true
      }
      const push = isShared && isGroup ? low - laneLow(lane) + (lane === 0 ? LANE.inset : 0) - (laneHigh(lane) - high) : 0
      if (push !== 0) {
        const threshold = laneLow(lane + 1) - 0.5
        for (let v = 0; v < vCount; v++) if ((o[v] ?? 0) - (lenAcross[v] ?? 0) / 2 >= threshold) o[v] = (o[v] ?? 0) + push
        for (let edge = lane + 1; edge <= laneCount + 1; edge++) laneEdges[edge] = (laneEdges[edge] ?? 0) + push
      }
      if (!isShared) {
        const ll = laneLow(lane), halfSpare = (laneHigh(lane) - ll - (high - low)) / 2
        for (const v of inside) o[v] = (o[v] ?? 0) + ll + halfSpare - low
      }
    }
    for (let r = 0; r < layerCount; r++) {
      const ls = layerStart[r] ?? 0, le = layerStart[r + 1] ?? ls
      for (let i = ls; i < le; i++) {
        const v = buf[i] ?? 0
        if (vKind[v] !== VK_NODE || spanLo[v] === spanHi[v]) continue
        let low = laneLow(spanLo[v] ?? 0) + LANE.inset, high = laneHigh(spanHi[v] ?? 0) - LANE.inset
        if (i > ls) { const p = buf[i - 1] ?? 0; low = Math.max(low, (o[p] ?? 0) + (lenAcross[p] ?? 0) / 2 + gap) }
        if (i + 1 < le) { const nx = buf[i + 1] ?? 0; high = Math.min(high, (o[nx] ?? 0) - (lenAcross[nx] ?? 0) / 2 - gap) }
        if (high - low < (lenAcross[v] ?? 0)) continue
        lenAcross[v] = high - low; o[v] = (low + high) / 2
      }
    }
  }
  return { position, bands, rows, rowOf, above, o, laneEdges }
}

type Across = ReturnType<typeof acrossOf>

const assignPortEnds = (
  input: Input, ranked: Ranked, placed: Across, upperEnds: Float64Array, lowerEnds: Float64Array
): void => {
  const { gap, isSquare, vCount, vKind, vRef, rank, lenAcross, offsetAt, fraction, segUpper, segLower, segEdge, between, down, up, hasLanes, spanLo, spanHi, hasShares, solvedList } = ranked
  const { position, above, o, laneEdges } = placed
  const sharedLane = (seg: number): number | undefined => {
    const u = segUpper[seg] ?? 0, l = segLower[seg] ?? 0
    if (spanLo[u] === spanHi[u] || spanLo[l] === spanHi[l]) return undefined
    const first = Math.max(spanLo[u] ?? 0, spanLo[l] ?? 0), last = Math.min(spanHi[u] ?? 0, spanHi[l] ?? 0)
    if (last < first) return undefined
    let idx = 0
    for (let k = between.start[rank[u] ?? 0] ?? 0, be = between.start[(rank[u] ?? 0) + 1] ?? 0; k < be; k++) {
      const other = between.list[k] ?? 0
      if (other === seg) break
      if (segUpper[other] === u && segLower[other] === l) idx++
    }
    return first + (idx % (last - first + 1))
  }
  const sideOf = (v: number, s: number, e: number, list: Int32Array, target: Float64Array, isUpper: boolean): void => {
    const n = e - s, ov = o[v] ?? 0, kind = vKind[v] ?? 0, isNode = kind === VK_NODE, width = lenAcross[v] ?? 0
    const segs = Array.from(list.subarray(s, e))
    const key = (seg: number): number => {
      const other = isUpper ? (segLower[seg] ?? 0) : (segUpper[seg] ?? 0)
      return (position[other] ?? 0) + (hasShares ? fraction(other, segEdge[seg] ?? 0) : 0)
    }
    if (n > 1) segs.sort((a, b) => key(a) - key(b) || (segEdge[a] ?? 0) - (segEdge[b] ?? 0))
    const straight = segs.findIndex((seg) => above[segLower[seg] ?? 0] === seg)
    const ported = kind === VK_GROUP ? solvedList[(vRef[v] ?? 0) + 1]?.ports : undefined
    const meetingCount = ported === undefined ? 0 : segs.filter((seg) => !ported.has(segEdge[seg] ?? 0)).length
    const isSpanNode = isNode && hasLanes && spanLo[v] !== spanHi[v], reach = width / 2 - input.port.inset
    let meetIdx = 0
    segs.forEach((seg, i) => {
      const edge = segEdge[seg] ?? 0
      let offset: number
      if (ported !== undefined && !ported.has(edge)) offset = spread(input.port, width, meetingCount, meetIdx++)
      else if (!isNode) offset = offsetAt(v, edge)
      else if (isSpanNode) {
        const other = isUpper ? (segLower[seg] ?? 0) : (segUpper[seg] ?? 0), lane = sharedLane(seg)
        const aimed = lane === undefined ? (o[other] ?? 0) + offsetAt(other, edge) : ((laneEdges[lane] ?? 0) + (laneEdges[lane + 1] ?? 0) - gap) / 2
        offset = Math.max(-reach, Math.min(reach, aimed - ov))
      } else offset = isSquare && isUpper ? 0 : straight < 0 ? spread(input.port, width, n, i) : beside(input.port, width, n, i, straight)
      target[seg] = ov + offset
    })
  }
  for (let v = 0; v < vCount; v++) {
    const ds = down.start[v] ?? 0, de = down.start[v + 1] ?? ds, us = up.start[v] ?? 0, ue = up.start[v + 1] ?? us
    if ((vKind[v] ?? 0) >= VK_LEAD) {
      const ov = o[v] ?? 0
      for (let k = ds; k < de; k++) upperEnds[down.list[k] ?? 0] = ov
      for (let k = us; k < ue; k++) lowerEnds[up.list[k] ?? 0] = ov
    } else {
      if (de > ds) sideOf(v, ds, de, down.list, upperEnds, true)
      if (ue > us) sideOf(v, us, ue, up.list, lowerEnds, false)
    }
  }
}

const endsOf = (input: Input, graph: Graph, ranked: Ranked, placed: Across, routeLines: boolean) => {
  const { vCount, rank, lenAcross, segCount, segLink, segUpper, segLower, between } = ranked
  const { position, rows, rowOf, o } = placed
  const rowCount = rows.length, reachLow = takeF64(rowCount), reachHigh = takeF64(rowCount), tops = takeF64(rowCount)
  const turning: Array<Array<number>> = [], trackOf = takeI32(rowCount > 1 ? segCount : 0).fill(-1), tracksAt = takeI32(Math.max(0, rowCount - 1))
  const roomFor = (c: number): number => (c === 0 ? 0 : TRACK.end * 2 + (c - 1) * TRACK.gap)
  if (rowCount > 1) {
    reachLow.fill(Infinity); reachHigh.fill(-Infinity)
    for (let v = 0; v < vCount; v++) {
      const row = rowOf[rank[v] ?? 0] ?? 0, half = (lenAcross[v] ?? 0) / 2, ov = o[v] ?? 0
      reachLow[row] = Math.min(reachLow[row] ?? Infinity, ov - half); reachHigh[row] = Math.max(reachHigh[row] ?? -Infinity, ov + half)
    }
    for (let r = 0; r < rowCount; r++) if (!Number.isFinite(reachLow[r])) reachLow[r] = reachHigh[r] = 0
    for (let r = 0; r < rowCount - 1; r++) {
      const last = rows[r]?.last ?? 0
      const lines = Array.from(between.list.subarray(between.start[last] ?? 0, between.start[last + 1] ?? 0))
        .sort((a, b) => (o[segUpper[a] ?? 0] ?? 0) - (o[segUpper[b] ?? 0] ?? 0) || (position[segLower[a] ?? 0] ?? 0) - (position[segLower[b] ?? 0] ?? 0) || (segLink[a] ?? 0) - (segLink[b] ?? 0))
      turning.push(lines)
      const tracks = new Map<number, number>()
      for (const s of lines) {
        const key = (segUpper[s] ?? 0) * 2 + (graph.links[segLink[s] ?? 0]?.isReversed === true ? 1 : 0)
        const t = tracks.get(key) ?? tracks.size
        tracks.set(key, t); trackOf[s] = t
      }
      tracksAt[r] = tracks.size
    }
    for (let r = 1; r < rowCount; r++) tops[r] = (tops[r - 1] ?? 0) + (reachHigh[r - 1] ?? 0) - (reachLow[r - 1] ?? 0) + Math.max(input.rankGap, roomFor(tracksAt[r - 1] ?? 0))
    for (let v = 0; v < vCount; v++) { const row = rowOf[rank[v] ?? 0] ?? 0; o[v] = (o[v] ?? 0) + (tops[row] ?? 0) - (reachLow[row] ?? 0) }
  }
  const upperEnds = takeF64(routeLines ? segCount : 0), lowerEnds = takeF64(routeLines ? segCount : 0)
  if (routeLines) {
    assignPortEnds(input, ranked, placed, upperEnds, lowerEnds)
    for (const lines of turning) {
      const shared = new Map<number, Array<number>>()
      for (const seg of lines) { const tr = trackOf[seg] ?? 0; const list = shared.get(tr) ?? []; list.push(seg); shared.set(tr, list) }
      shared.forEach((segs) => { const mid = segs.reduce((s, seg) => s + (upperEnds[seg] ?? 0), 0) / segs.length; for (const seg of segs) upperEnds[seg] = mid })
    }
  }
  return { reachLow, reachHigh, turning, trackOf, tracksAt, roomFor, tops, upperEnds, lowerEnds }
}

type Ends = ReturnType<typeof endsOf>

const buildRoutes = (
  graph: Graph, ranked: Ranked, placed: Across, ends: Ends,
  bentBuses: Array<Array<Array<number>>> | undefined, channels: Float64Array, starts: Float64Array,
  lowest: number, middleOf: (v: number) => number, exitAt: (v: number) => number, entryAt: (v: number) => number
): Readonly<{ routes: Array<Readonly<{ edge: number; isMain: boolean; curves: ReadonlyArray<Curve> }>>; labels: Map<number, Point> }> => {
  const { isSquare, vCount, vKind, vRef, rank, segUpper, segLower, linkSegStart } = ranked
  const { bands, rows, o } = placed
  const { reachLow, reachHigh, turning, trackOf, tracksAt, roomFor, tops, upperEnds, lowerEnds } = ends
  const pt = (al: number, ac: number): Point => ({ x: al, y: ac - lowest })
  const tracks = new Map<number, number>()
  bentBuses?.forEach((buses, r) => {
    if (buses.length === 0) return
    const low = (starts[r] ?? 0) + (bands[r] ?? 0), cw = channels[r] ?? 0
    const fromOf = (bus: ReadonlyArray<number>): number => (bus[0] === undefined ? 0 : (upperEnds[bus[0]] ?? 0))
    const reachOf = (bus: ReadonlyArray<number>): number => bus.reduce((sum, s) => sum + (lowerEnds[s] ?? 0) - (upperEnds[s] ?? 0), 0) / Math.max(1, bus.length)
    const all = [...buses.filter((b) => reachOf(b) > 0).sort((a, b) => fromOf(b) - fromOf(a)), ...buses.filter((b) => reachOf(b) <= 0).sort((a, b) => fromOf(a) - fromOf(b))]
    all.forEach((bus, i) => {
      const t = all.length === 1 ? low + cw / 2 : low + TRACK.end + (i * (cw - TRACK.end * 2)) / (all.length - 1)
      for (const s of bus) tracks.set(s, t)
    })
  })
  const turns = new Map<number, readonly [number, number, number]>()
  turning.forEach((lines, row) => {
    const last = rows[row]?.last ?? 0, floor = (tops[row] ?? 0) + (reachHigh[row] ?? 0) - (reachLow[row] ?? 0)
    const trackCount = tracksAt[row] ?? 0, spare = ((tops[row + 1] ?? floor) - floor - roomFor(trackCount)) / 2
    for (const seg of lines) {
      const tr = trackOf[seg] ?? 0, outer = (trackCount - 1 - tr) * TRACK.gap
      turns.set(seg, [(starts[last] ?? 0) + (bands[last] ?? 0) + TRACK.end + outer, floor + spare + TRACK.end + outer, (starts[last + 1] ?? 0) - TRACK.end - tr * TRACK.gap])
    }
  })
  const routes = graph.links.map((link, li) => {
    const s0 = linkSegStart[li] ?? 0, s1 = linkSegStart[li + 1] ?? s0
    if (s0 >= s1) return { edge: link.edge, isMain: link.isMain, curves: [] }
    if (isSquare) {
      const points: Array<Point> = [pt(exitAt(segUpper[s0] ?? 0), upperEnds[s0] ?? 0)]
      for (let seg = s0; seg < s1; seg++) {
        const u = segUpper[seg] ?? 0, l = segLower[seg] ?? 0, r = rank[u] ?? 0, from = upperEnds[seg] ?? 0, to = lowerEnds[seg] ?? 0
        points.push(pt((starts[r] ?? 0) + (bands[r] ?? 0), from))
        const tr = tracks.get(seg); if (tr !== undefined) points.push(pt(tr, from), pt(tr, to))
        const tn = turns.get(seg); if (tn !== undefined) points.push(pt(tn[0], from), pt(tn[0], tn[1]), pt(tn[2], tn[1]), pt(tn[2], to))
        points.push(pt(starts[r + 1] ?? 0, to), pt(vKind[l] === VK_DUMMY || vKind[l] === VK_DUMMY_LABEL ? exitAt(l) : entryAt(l), to))
      }
      const corners = turnsOf(points)
      return { edge: link.edge, isMain: link.isMain, curves: corners.slice(1).map((b, i) => Geometry.straight(corners[i] ?? b, b)) }
    }
    const curves: Array<Curve> = [], firstU = segUpper[s0] ?? 0, r0 = rank[firstU] ?? 0
    const x0 = exitAt(firstU), x1 = (starts[r0] ?? 0) + (bands[r0] ?? 0), y0 = upperEnds[s0] ?? 0
    if (Math.abs(x1 - x0) > 0.01) curves.push(Geometry.straight(pt(x0, y0), pt(x1, y0)))
    for (let seg = s0; seg < s1; seg++) {
      const u = segUpper[seg] ?? 0, l = segLower[seg] ?? 0, r = rank[u] ?? 0
      const uEnd = upperEnds[seg] ?? 0, lEnd = lowerEnds[seg] ?? 0, fx = (starts[r] ?? 0) + (bands[r] ?? 0), tx = starts[r + 1] ?? 0
      const tn = turns.get(seg)
      if (tn !== undefined) curves.push(...rounded([pt(fx, uEnd), pt(tn[0], uEnd), pt(tn[0], tn[1]), pt(tn[2], tn[1]), pt(tn[2], lEnd), pt(tx, lEnd)], WRAP.radius))
      else if ((tx - fx) ** 2 + (lEnd - uEnd) ** 2 > 0.0001) curves.push(Geometry.across(pt(fx, uEnd), pt(tx, lEnd)))
      const ex = vKind[l] === VK_DUMMY || vKind[l] === VK_DUMMY_LABEL ? exitAt(l) : entryAt(l)
      if (Math.abs(ex - tx) > 0.01) curves.push(Geometry.straight(pt(tx, lEnd), pt(ex, lEnd)))
    }
    return { edge: link.edge, isMain: link.isMain, curves }
  })
  const labels = new Map<number, Point>()
  for (let v = 0; v < vCount; v++) if (vKind[v] === VK_DUMMY_LABEL) labels.set(vRef[v] ?? 0, pt(middleOf(v), o[v] ?? 0))
  return { routes, labels }
}

const drawnOf = (input: Input, graph: Graph, ranked: Ranked, best: FlatOrder, placed: Across, ends: Ends, routeLines: boolean): Solved => {
  const { gap, direction, isGroup, isSquare, header, vCount, vKind, vRef, rank, lenAlong, lenAcross, segLink, segUpper, segLower, top, between, laneCount, hasLanes } = ranked
  const { layerCount } = best
  const { bands, rows, rowOf, o, laneEdges } = placed
  const { tracksAt, upperEnds, lowerEnds } = ends
  const bentBuses: Array<Array<Array<number>>> | undefined = isSquare && routeLines
    ? Array.from({ length: layerCount }, (_, r) => {
      const buses = new Map<string, Array<number>>()
      for (let k = between.start[r] ?? 0, be = between.start[r + 1] ?? 0; k < be; k++) {
        const seg = between.list[k] ?? 0, u = segUpper[seg] ?? 0, l = segLower[seg] ?? 0
        if (rowOf[rank[u] ?? 0] !== rowOf[rank[l] ?? 0] || Math.abs((upperEnds[seg] ?? 0) - (lowerEnds[seg] ?? 0)) < 0.5) continue
        const key = vKind[u] === VK_NODE ? `b:${u}` : `l:${segLink[seg] ?? 0}:${u}`
        const list = buses.get(key) ?? []; list.push(seg); buses.set(key, list)
      }
      return [...buses.values()]
    })
    : undefined
  const hasItems = vKind.some((k) => k === VK_NODE || k === VK_GROUP)
  const channels = takeF64(Math.max(0, layerCount - 1))
  for (let r = 0; r < layerCount - 1; r++) {
    const base = isGroup && (r === 0 || r === top - 1) ? (hasItems ? input.padding : input.padding * 2) : input.rankGap
    const count = bentBuses?.[r]?.length ?? 0
    channels[r] = isSquare && count > 0 ? Math.max(base, TRACK.end * 2 + (count - 1) * TRACK.gap) : base
  }
  const lead = hasLanes && !isGroup && input.lanes !== undefined ? Math.max(0, ...input.lanes.map((l) => (l.header === undefined ? 0 : along(direction, l.header)))) : 0
  const side = rows.length > 1 ? Math.max(0, ...Array.from(tracksAt, (c) => TRACK.end + (c - 1) * TRACK.gap)) : 0
  const starts = takeF64(layerCount), rowStartVal = side + (lead === 0 ? 0 : lead + LANE.inset)
  for (let r = 0; r < layerCount; r++) starts[r] = rows.some((row) => row.first === r) ? rowStartVal : (starts[r - 1] ?? 0) + (bands[r - 1] ?? 0) + (channels[r - 1] ?? 0)
  const half = Math.max(0, (header !== undefined && direction === "right" ? header.width + input.padding * 2 : 0) - (starts[top] ?? 0) - (bands[top] ?? 0)) / 2
  if (half !== 0) { for (let r = 0; r < layerCount; r++) starts[r] = (starts[r] ?? 0) + half; bands[top] = (bands[top] ?? 0) + half }
  const extent = Math.max(...rows.map((row) => (starts[row.last] ?? 0) + (bands[row.last] ?? 0))) + side + (lead === 0 ? 0 : LANE.inset)
  const laneLow = (lane: number): number => laneEdges[lane] ?? 0, laneHigh = (lane: number): number => (laneEdges[lane + 1] ?? 0) - gap
  const padded = isGroup ? input.padding : 0, ceiling = header !== undefined && direction === "right" ? header.height : 0
  let minLeft = hasLanes && !isGroup ? laneLow(0) : Infinity, maxRight = hasLanes && !isGroup ? laneHigh(laneCount - 1) : -Infinity
  let headerIdx = -1, heldNear = Infinity, heldFar = -Infinity, hasHeld = false
  for (let v = 0; v < vCount; v++) {
    const ov = o[v] ?? 0, hw = (lenAcross[v] ?? 0) / 2, l = ov - hw, r = ov + hw, k = vKind[v] ?? 0
    if (l < minLeft) minLeft = l
    if (r > maxRight) maxRight = r
    if (!hasLanes && headerIdx < 0 && k === VK_HEADER) headerIdx = v
    if (k === VK_NODE || k === VK_GROUP) { hasHeld = true; if (l < heldNear) heldNear = l; if (r > heldFar) heldFar = r }
  }
  const lowest = vCount === 0 ? 0 : minLeft - padded - ceiling
  const high = vCount === 0 ? padded * 2 + ceiling : maxRight + padded
  const highest = headerIdx < 0 || !hasHeld ? high : Math.max(high, heldFar + padded + (heldNear - ((o[headerIdx] ?? 0) - (lenAcross[headerIdx] ?? 0) / 2)))
  const width = highest - lowest
  const middleOf = (v: number): number => vKind[v] === VK_LEAD ? 0 : vKind[v] === VK_TRAIL ? extent : (starts[rank[v] ?? 0] ?? 0) + (bands[rank[v] ?? 0] ?? 0) / 2
  const exitAt = (v: number): number => vKind[v] === VK_NODE || vKind[v] === VK_GROUP ? middleOf(v) + (lenAlong[v] ?? 0) / 2 : vKind[v] === VK_LEAD ? 0 : (starts[rank[v] ?? 0] ?? 0) + (bands[rank[v] ?? 0] ?? 0)
  const entryAt = (v: number): number => vKind[v] === VK_NODE || vKind[v] === VK_GROUP ? middleOf(v) - (lenAlong[v] ?? 0) / 2 : vKind[v] === VK_TRAIL ? extent : (starts[rank[v] ?? 0] ?? 0)
  const routed = routeLines ? buildRoutes(graph, ranked, placed, ends, bentBuses, channels, starts, lowest, middleOf, exitAt, entryAt) : { routes: [], labels: new Map<number, Point>() }
  const nodeItems: Array<readonly [number, Box]> = [], groupItems: Array<readonly [number, Box]> = [], ports = new Map<number, number>()
  for (let v = 0; v < vCount; v++) {
    const k = vKind[v] ?? 0
    if (k === VK_NODE || k === VK_GROUP) {
      const al = lenAlong[v] ?? 0, ac = lenAcross[v] ?? 0
      ;(k === VK_NODE ? nodeItems : groupItems).push([vRef[v] ?? 0, { x: middleOf(v) - al / 2, y: (o[v] ?? 0) - ac / 2 - lowest, width: al, height: ac }])
    } else if (k === VK_LEAD || k === VK_TRAIL) ports.set(vRef[v] ?? 0, (o[v] ?? 0) - lowest - width / 2)
  }
  const heads = Array.from({ length: laneCount }, (_, lane): Box => ({ x: side, y: laneLow(lane) - lowest, width: lead, height: laneHigh(lane) - laneLow(lane) }))
  return { along: extent, across: width, ports, laneLine: isGroup && hasLanes ? laneLow(1) - lowest - width / 2 : undefined, nodeItems, groupItems, routes: routed.routes, labels: routed.labels, heads, rows: rows.length }
}

const solve = (
  input: Input, graph: Graph, solvedList: ReadonlyArray<Solved | undefined>,
  directions: ReadonlyArray<Direction>, hierarchy: Hierarchy, routeLines: boolean
): Solved => {
  const ranked = rankedOf(input, graph, solvedList, directions, hierarchy)
  const best = orderOf(ranked, counterOf(ranked), input.effort ?? ITERATIONS.work)
  const placed = acrossOf(input, ranked, best)
  const ends = endsOf(input, graph, ranked, placed, routeLines)
  return drawnOf(input, graph, ranked, best, placed, ends, routeLines)
}
