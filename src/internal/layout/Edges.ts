/**
 * The lines between placed boxes: a way through the gaps between columns that no box's inside meets, each end
 * spread along its side and moved onto the outline drawn in its box, straight and curved lines with their arrows
 * and the point their label goes, and the route, run by run through its steps' nodes and lanes, with its markers.
 */
import { Option } from "effect"
import type { Indexed } from "./Indexed.ts"
import type { Edge, Node } from "../../model/Diagram.ts"
import * as Geometry from "../model/Geometry.ts"
import * as Shapes from "../picture/Shapes.ts"
import type { Box, Curve, Point, Side } from "../model/Geometry.ts"
import { MARKER, NOWHERE, PORT, markerBox, type Marker, type PlacedEdge, type Route } from "./Placed.ts"
import { lanesOf, type Gap, type Grid } from "./Columns.ts"

const curvedRouteCache = new WeakMap<ReadonlyArray<Box>, Readonly<{ gaps: ReadonlyArray<Gap>; obs: ReadonlyArray<Box>; byKey: Map<string, ReadonlyArray<Curve>> }>>()

const isHorizClear = (xA: number, xB: number, y: number, obs: ReadonlyArray<Box>): boolean => {
  const minX = Math.min(xA, xB), maxX = Math.max(xA, xB)
  return !obs.some((b) => b.width > 0 && y > b.y && y < b.y + b.height && maxX > b.x && minX < b.x + b.width)
}

const throughGap = (start: Point, end: Point, gap: Gap, mid = Geometry.across({ x: gap.left, y: start.y }, { x: gap.right, y: end.y })): ReadonlyArray<Curve> => [
  ...(gap.left - start.x > 0.5 ? [Geometry.straight(start, { x: gap.left, y: start.y })] : []),
  mid,
  ...(end.x - gap.right > 0.5 ? [Geometry.straight({ x: gap.right, y: end.y }, end)] : [])
]

const across = (start: Point, end: Point, gaps: ReadonlyArray<Gap>, obs: ReadonlyArray<Box>): ReadonlyArray<Curve> => {
  if (Math.abs(end.y - start.y) < 0.5) return [Geometry.straight(start, end)]
  if (end.x <= start.x) return [Geometry.across(start, end)]
  let lastGap: Gap | undefined
  for (const gap of gaps) {
    if (gap.left < start.x - 0.5 || gap.right > end.x + 0.5) continue
    lastGap = gap
    if (gap.left - start.x > 0.5 && !isHorizClear(start.x, gap.left, start.y, obs)) continue
    if (end.x - gap.right > 0.5 && !isHorizClear(gap.right, end.x, end.y, obs)) continue
    const mid = Geometry.across({ x: gap.left, y: start.y }, { x: gap.right, y: end.y })
    if (!obs.some((b) => Geometry.crosses(mid, b))) return throughGap(start, end, gap, mid)
  }
  return lastGap === undefined ? [Geometry.across(start, end)] : throughGap(start, end, lastGap)
}

type End = Readonly<{ edge: number; isStart: boolean; node: number; side: Side; toward: Point }>

const spread = (box: Box, side: Side, count: number, position: number): number => {
  if (count < 2) return 0
  const room = Geometry.sideLength(box, side) - PORT.inset * 2
  const step = Math.max(0, Math.min(PORT.gap, room / (count - 1)))
  return (position - (count - 1) / 2) * step
}

const portOffsets = (ends: ReadonlyArray<End>, boxes: ReadonlyArray<Box>): ReadonlyMap<number, number> => {
  const groups = new Map<string, Array<End>>()
  for (const end of ends) {
    const key = `${end.node}:${end.side}`, list = groups.get(key) ?? []
    list.push(end); groups.set(key, list)
  }
  const offsets = new Map<number, number>()
  groups.forEach((group) => {
    if (group.length < 2) return
    group.sort((a, b) => (Geometry.isAcross(a.side) ? a.toward.y - b.toward.y : a.toward.x - b.toward.x) || a.edge - b.edge)
    group.forEach((end, position) => offsets.set(end.edge * 2 + (end.isStart ? 1 : 0), spread(boxes[end.node] ?? NOWHERE, end.side, group.length, position)))
  })
  return offsets
}

/** Which side of the box a point is on, within half a pixel, if it's on one. */
const sideOf = (box: Box, point: Point): Shapes.Side | undefined => {
  if (Math.abs(point.y - box.y) < 0.5 && point.x >= box.x - 0.5 && point.x <= box.x + box.width + 0.5) return 0
  if (Math.abs(point.y - (box.y + box.height)) < 0.5 && point.x >= box.x - 0.5 && point.x <= box.x + box.width + 0.5) return 2
  if (Math.abs(point.x - box.x) < 0.5 && point.y >= box.y - 0.5 && point.y <= box.y + box.height + 0.5) return 3
  if (Math.abs(point.x - (box.x + box.width)) < 0.5 && point.y >= box.y - 0.5 && point.y <= box.y + box.height + 0.5) return 1
  return undefined
}

/** The point moved into its box by the shape's inset at that side, with how far it moved. */
const insetPoint = (shape: Shapes.Outline, box: Box, point: Point): Readonly<{ x: number; y: number }> => {
  const side = sideOf(box, point)
  if (side === undefined) return { x: 0, y: 0 }
  const t = side % 2 === 0 ? point.x - (box.x + box.width / 2) : point.y - (box.y + box.height / 2)
  const by = Shapes.insetAt(shape, box, side, t)
  return side === 0 ? { x: 0, y: by } : side === 2 ? { x: 0, y: -by } : side === 3 ? { x: by, y: 0 } : { x: -by, y: 0 }
}

const shift = (point: Point, by: Readonly<{ x: number; y: number }>): Point => ({ x: point.x + by.x, y: point.y + by.y })

/**
 * A line's route with each end moved from its node's box onto the outline drawn in it, so a line to a
 * diamond or a circle touches it. The control point beside each end moves with it, so the line leaves at the
 * same angle. A node in the plain box keeps its ends.
 */
export const toOutlines = (
  route: ReadonlyArray<Curve>,
  start: Readonly<{ node: Node; box: Box }> | undefined,
  end: Readonly<{ node: Node; box: Box }> | undefined
): ReadonlyArray<Curve> => {
  const first = route[0]
  const last = route[route.length - 1]
  if (first === undefined || last === undefined) return route
  const atStart = start === undefined || start.node.shape === undefined ? { x: 0, y: 0 } : insetPoint(Shapes.of(start.node.shape), start.box, first.start)
  const atEnd = end === undefined || end.node.shape === undefined ? { x: 0, y: 0 } : insetPoint(Shapes.of(end.node.shape), end.box, last.end)
  if (atStart.x === 0 && atStart.y === 0 && atEnd.x === 0 && atEnd.y === 0) return route
  return route.map((curve, index) => {
    const head = index === 0 ? { ...curve, start: shift(curve.start, atStart), c1: shift(curve.c1, atStart) } : curve
    return index === route.length - 1 ? { ...head, end: shift(head.end, atEnd), c2: shift(head.c2, atEnd) } : head
  })
}

export const withArrows = (
  edge: Edge,
  route: ReadonlyArray<Curve>
): Readonly<{ curves: ReadonlyArray<Curve>; arrows: ReadonlyArray<ReadonlyArray<Point>> }> => {
  const arrow = edge.arrow ?? "end"
  const atEnd = arrow === "end" || arrow === "both"
  const atStart = arrow === "both"
  const first = route[0]
  const last = route[route.length - 1]
  if (first === undefined || last === undefined) return { curves: route, arrows: [] }
  const ended = atEnd ? Geometry.cutEnd(route, Geometry.ARROW.length) : route
  return {
    curves: atStart ? Geometry.cutStart(ended, Geometry.ARROW.length) : ended,
    arrows: [
      ...(atEnd ? [Geometry.arrowAt(last)] : []),
      ...(atStart ? [Geometry.arrowAt(Geometry.reverse(first))] : [])
    ]
  }
}

export const labelPoint = (edge: Edge, route: ReadonlyArray<Curve>): Option.Option<Point> =>
  edge.label === undefined || edge.label.trim() === "" ? Option.none() : Option.some(Geometry.midpoint(route))

const resolve = (checked: Indexed, boxes: ReadonlyArray<Box>, edge: Edge) => {
  const from = checked.nodeOf.get(edge.from) ?? 0
  const to = checked.nodeOf.get(edge.to) ?? 0
  return { from, to, a: boxes[from] ?? NOWHERE, b: boxes[to] ?? NOWHERE }
}

export const straightRoutes = (checked: Indexed, boxes: ReadonlyArray<Box>): ReadonlyArray<ReadonlyArray<Curve>> =>
  checked.diagram.edges.map((edge) => {
    const { a, b } = resolve(checked, boxes, edge)
    return [Geometry.straight(Geometry.clip(a, Geometry.center(b)), Geometry.clip(b, Geometry.center(a)))]
  })

export const straightEdges = (checked: Indexed, boxes: ReadonlyArray<Box>): ReadonlyArray<PlacedEdge> => {
  const routes = straightRoutes(checked, boxes)
  return checked.diagram.edges.map((edge, index) => {
    const { from, to } = resolve(checked, boxes, edge)
    const route = routes[index] ?? []
    return { edge, index, from, to, route, ...withArrows(edge, route), label: labelPoint(edge, route) }
  })
}

export const curvedEdges = (checked: Indexed, boxes: ReadonlyArray<Box>, gaps: ReadonlyArray<Gap>, needArrows = true): ReadonlyArray<PlacedEdge> => {
  const edges = checked.diagram.edges
  if (edges.length === 0) return []
  let cacheEntry = curvedRouteCache.get(boxes)
  if (cacheEntry === undefined || cacheEntry.gaps !== gaps) {
    curvedRouteCache.set(boxes, (cacheEntry = { gaps, obs: boxes.map((b) => Geometry.shrink(b, 2)), byKey: new Map() }))
  }
  const { obs, byKey } = cacheEntry
  const items = edges.map((edge, i) => {
    const { from, to, a, b } = resolve(checked, boxes, edge)
    return { edge, i, from, to, a, b, startSide: Geometry.sideToward(a, b), endSide: Geometry.sideToward(b, a) }
  })
  const ends = items.flatMap((it): ReadonlyArray<End> => [
    { edge: it.i, isStart: true, node: it.from, side: it.startSide, toward: Geometry.center(it.b) },
    { edge: it.i, isStart: false, node: it.to, side: it.endSide, toward: Geometry.center(it.a) }
  ])
  const offsets = portOffsets(ends, boxes)
  return items.map(({ edge, i, from, to, a, b, startSide, endSide }): PlacedEdge => {
    const start = Geometry.onSide(a, startSide, offsets.get(i * 2 + 1) ?? 0)
    const end = Geometry.onSide(b, endSide, offsets.get(i * 2) ?? 0)
    const key = `${startSide}:${start.x},${start.y}>${end.x},${end.y}`
    let route = byKey.get(key)
    if (route === undefined) {
      route = Geometry.isAcross(startSide)
        ? startSide === "right" ? across(start, end, gaps, obs) : [...across(end, start, gaps, obs)].reverse().map(Geometry.reverse)
        : [Geometry.upDown(start, end)]
      byKey.set(key, route)
    }
    return { edge, index: i, from, to, route, ...(needArrows ? withArrows(edge, route) : { curves: route, arrows: [] }), label: labelPoint(edge, route) }
  })
}

type Run = Readonly<{ key: string; node: string; index: number; box: Box; isLane: boolean; first: number; last: number }>

export const runsOf = (checked: Indexed, boxes: ReadonlyArray<Box>, grid: Option.Option<Grid>): ReadonlyArray<Run> => {
  const runs: Array<Run> = []
  ;(checked.diagram.route === true ? checked.diagram.steps ?? [] : []).forEach((step, index) => {
    const id = step.nodes[0] ?? ""
    const nodeIndex = checked.nodeOf.get(id) ?? 0
    const node = checked.diagram.nodes[nodeIndex]
    const box = boxes[nodeIndex] ?? NOWHERE
    const column = step.lane === undefined ? undefined : checked.laneOf.get(step.lane)
    const [first, last] = node === undefined ? [0, 0] : lanesOf(checked, node)
    const lane = Option.isSome(grid) && column !== undefined && last > first && column >= first && column <= last
      ? Option.some({ x: grid.value.lefts[column] ?? 0, y: box.y, width: grid.value.widths[column] ?? 0, height: box.height })
      : Option.none<Box>()
    const key = Option.isSome(lane) ? `${id}@${step.lane}` : id
    const previous = runs[runs.length - 1]
    if (previous !== undefined && previous.key === key) {
      runs[runs.length - 1] = { ...previous, last: index + 1 }
      return
    }
    runs.push({
      key,
      node: id,
      index: nodeIndex,
      box: Option.getOrElse(lane, () => box),
      isLane: Option.isSome(lane),
      first: index + 1,
      last: index + 1
    })
  })
  return runs
}

const laneSpot = (box: Box): Point => ({ x: box.x + box.width / 2, y: box.y + Math.min(box.height / 2, MARKER.height) })

const entry = (run: Run): Point => (run.isLane ? laneSpot(run.box) : Geometry.onSide(run.box, "left", 0))

const exit = (run: Run): Point => (run.isLane ? laneSpot(run.box) : Geometry.onSide(run.box, "right", 0))

const CLEAR = 2

const inward = (run: Run, at: Point, marker: Box, others: ReadonlyArray<Box>): Point => {
  const box = run.box
  const deepest = (depth: (other: Box) => number): number => Math.min(marker.width, Math.max(0, ...others.map(depth)))
  if (Math.abs(at.x - box.x) < 0.5) return { x: at.x + deepest((other) => Geometry.right(other) + CLEAR - marker.x), y: at.y }
  if (Math.abs(at.x - Geometry.right(box)) < 0.5) return { x: at.x - deepest((other) => Geometry.right(marker) + CLEAR - other.x), y: at.y }
  if (Math.abs(at.y - box.y) < 0.5) return { x: at.x, y: at.y + deepest((other) => Geometry.bottom(other) + CLEAR - marker.y) }
  if (Math.abs(at.y - Geometry.bottom(box)) < 0.5) return { x: at.x, y: at.y - deepest((other) => Geometry.bottom(marker) + CLEAR - other.y) }
  return at
}

const settle = (run: Run, label: string, at: Point, boxes: ReadonlyArray<Box>): Point => {
  const marker = markerBox(label, at)
  const others = boxes.filter((other, index) => index !== run.index && Geometry.overlaps(marker, other))
  return others.length === 0 || run.isLane ? at : inward(run, at, marker, others)
}

export const routeOf = (runs: ReadonlyArray<Run>, boxes: ReadonlyArray<Box>, gaps: ReadonlyArray<Gap>): Option.Option<Route> => {
  if (runs.length === 0) return Option.none()
  const obs = boxes.map((b) => Geometry.shrink(b, 2))
  const legs: Array<ReadonlyArray<Curve>> = []
  const markers: Array<Marker> = []
  runs.forEach((run, index) => {
    const previous = runs[index - 1]
    const label = run.first === run.last ? `${run.first}` : `${run.first}–${run.last}`
    const mark = (at: Point): void => {
      markers.push({ label, first: run.first, last: run.last, node: run.node, at: settle(run, label, at, boxes) })
    }
    if (previous === undefined) return mark(entry(run))
    const from = exit(previous)
    const to = entry(run)
    if (to.x > from.x + 1) {
      legs.push(across(from, to, gaps, obs))
      return mark(to)
    }
    const isBelow = Geometry.center(run.box).y >= Geometry.center(previous.box).y
    const start = previous.isLane ? from : Geometry.onSide(previous.box, isBelow ? "bottom" : "top", 0)
    const end = run.isLane ? to : Geometry.onSide(run.box, isBelow ? "top" : "bottom", 0)
    legs.push([Geometry.upDown(start, end)])
    return mark(end)
  })
  return Option.some({ legs, markers, lit: new Set(runs.map((run) => run.node)) })
}

export const readingOrder = (boxes: ReadonlyArray<Box>, indices: ReadonlyArray<number>): ReadonlyArray<number> =>
  [...indices].sort((a, b) => {
    const boxA = boxes[a] ?? NOWHERE
    const boxB = boxes[b] ?? NOWHERE
    return boxA.y - boxB.y || boxA.x - boxB.x || a - b
  })
