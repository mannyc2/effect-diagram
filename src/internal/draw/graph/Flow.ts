/**
 * The flow, a graph's algorithm: each node placed from its edges in steps that read one way, by Flow.ts's engine,
 * and its lines bent as the diagram says. The only module that imports the engine, so a page that draws with no
 * flow ships none of it.
 */
import { Option } from "effect"
import type * as Algorithm from "../../../draw/Algorithm.ts"
import type { Edge, Flow as FlowLayout, Layout as LayoutSpec } from "../../../model/Diagram.ts"
import * as Label from "../../../text/Label.ts"
import { placementOf } from "../Arrange.ts"
import * as Geometry from "../../model/Geometry.ts"
import type { Box, Curve, Point } from "../../model/Geometry.ts"
import { labelPoint, routeOf, runsOf, withArrows } from "../../layout/Edges.ts"
import * as Engine from "../../layout/Flow.ts"
import type { Indexed } from "../../layout/Indexed.ts"
import { commonOf, headerOf, isSquare, trimOf } from "../../layout/Layout.ts"
import { lanesIn, lanesOf } from "../../layout/Columns.ts"
import { FLOW, FRAME, LANE, NOWHERE, PORT, TEXT, labelBox, labelSize, sizeOf, withSizes, wrappedSize, type Placed } from "../../layout/Placed.ts"
import * as Rail from "../../layout/Rail.ts"

/** The point a part of the way from one point to another. */
const between = (from: Point, to: Point, part: number): Point => ({ x: from.x + (to.x - from.x) * part, y: from.y + (to.y - from.y) * part })

const moved = (curve: Curve, by: number): Curve => {
  const move = (point: Point): Point => ({ x: point.x + by, y: point.y + by })
  return { start: move(curve.start), c1: move(curve.c1), c2: move(curve.c2), end: move(curve.end) }
}

/** The points a route of straight pieces at right angles turns at, from its start to its end: the corners it rounds. */
const cornersOf = (curves: ReadonlyArray<Curve>): ReadonlyArray<Point> => Engine.turnsOf([...curves.slice(0, 1).map((curve) => curve.start), ...curves.map((curve) => curve.end)])

/**
 * A route through points at right angles, turned in wide curves as Pele turns a curved line on a stepped flow's
 * tracks: a corner takes all of a leg that ends at a box and half of one it shares with the next corner, and a
 * leg into a marked end runs straight for the marker first, so the marker doesn't sit on the bend.
 */
const widely = (points: ReadonlyArray<Point>, trims: readonly [number, number]): ReadonlyArray<Curve> =>
  points.slice(1, -1).flatMap((corner, index) => {
    const before = points[index] ?? corner
    const after = points[index + 2] ?? corner
    const isFirst = index === 0
    const isLast = index === points.length - 3
    const legIn = Math.hypot(corner.x - before.x, corner.y - before.y) || 1
    const legOut = Math.hypot(after.x - corner.x, after.y - corner.y) || 1
    const start = isFirst ? between(before, corner, Engine.leadInto(trims[0], legIn) / legIn) : between(before, corner, 0.5)
    const end = isLast ? between(after, corner, Engine.leadInto(trims[1], legOut) / legOut) : between(corner, after, 0.5)
    const curve = { start, c1: between(start, corner, 0.62), c2: between(end, corner, 0.62), end }
    return [
      ...(isFirst && trims[0] > 0 ? [Geometry.straight(before, start)] : []),
      curve,
      ...(isLast && trims[1] > 0 ? [Geometry.straight(end, after)] : [])
    ]
  })

const placedCore = (checked: Indexed, layout: FlowLayout, placing: Omit<Algorithm.Placing, "sizes"> = {}, needArrows = true): Placed => {
  const isSquareFlow = layout.lines !== undefined && isSquare(layout.lines)
  const routeLines = placing.lines !== false
  const { diagram } = checked
  const groups = diagram.groups ?? []
  const lanes = lanesIn(diagram)
  const groupOf = (id: string | undefined): number | undefined => (id === undefined ? undefined : checked.groupOf.get(id))
  const margin = layout.margin ?? FLOW.margin
  const direction = layout.direction ?? "right"
  const size = sizeOf(layout, FLOW.node, direction === "right" || direction === "left")
  const out = Engine.place({
    direction,
    lines: isSquareFlow ? "square" : "curved",
    gap: layout.gap ?? FLOW.gap,
    rankGap: layout.rankGap ?? FLOW.rankGap,
    padding: FRAME.padding,
    port: PORT,
    nodes: diagram.nodes.map((node) => ({
      size: size(node),
      group: groupOf(node.group),
      lane: node.lane === undefined ? undefined : lanesOf(checked, node)
    })),
    lanes: lanes.map((lane) => ({
      header: lane.label === undefined ? undefined : { width: Label.layout(lane.label, { size: TEXT.size }).width + LANE.padding, height: LANE.header }
    })),
    wrap: layout.wrap === undefined ? undefined : layout.wrap - margin * 2,
    wrapAtLeast: layout.wrapAtLeast,
    groups: groups.map((group) => ({ group: groupOf(group.group), header: headerOf(group), direction: group.direction })),
    edges: diagram.edges.map((edge, index) => ({
      from: checked.nodeOf.get(edge.from) ?? 0,
      to: checked.nodeOf.get(edge.to) ?? 0,
      label: edge.label === undefined || edge.label.trim() === "" ? undefined : labelBox(edge.label, { x: 0, y: 0 }, labelSize(layout, index) ?? wrappedSize(edge.label, layout.words ?? TEXT.wrap)),
      length: edge.length,
      fromGroup: groupOf(placing.meets?.[index]?.from),
      toGroup: groupOf(placing.meets?.[index]?.to)
    })),
    near: placing.near,
    effort: placing.effort,
    routeLines
  })
  const shift = (box: Box): Box => ({ x: box.x + margin, y: box.y + margin, width: box.width, height: box.height })
  const boxes = out.nodes.map(shift)
  const bent = (edge: Edge, curves: ReadonlyArray<Curve>): ReadonlyArray<Curve> => {
    const lines = edge.lines ?? layout.lines ?? "curved"
    if (!isSquareFlow && lines === "curved") return curves
    if (!isSquareFlow && lines === "straight") return curves.map((curve) => Geometry.straight(curve.start, curve.end))
    const turnAt = (from: number, to: number): number => (lines === "square-start" ? from : lines === "square-end" ? to : (from + to) / 2)
    const points = isSquareFlow
      ? cornersOf(curves)
      : curves.flatMap(({ start, c1, end }) => {
        if (Math.abs(start.x - end.x) < 0.5 || Math.abs(start.y - end.y) < 0.5) return [start, end]
        const isAcross = Math.abs(c1.x - start.x) >= Math.abs(c1.y - start.y)
        const at = isAcross ? turnAt(start.x, end.x) : turnAt(start.y, end.y)
        return [start, isAcross ? { x: at, y: start.y } : { x: start.x, y: at }, isAcross ? { x: at, y: end.y } : { x: end.x, y: at }, end]
      })
    if (lines === "straight") return points.slice(1).map((point, at) => Geometry.straight(points[at] ?? point, point))
    const trims = [trimOf(edge, "start"), trimOf(edge, "end")] as const
    return lines === "curved" && points.length > 2 ? widely(points, trims) : Engine.rounded(points, Engine.TRACK.radius, trims)
  }
  const edges = !routeLines ? [] : diagram.edges.map((edge, index) => {
    const placed = out.edges[index]
    const raw = bent(edge, placed?.curves ?? [])
    const route = margin === 0 ? raw : raw.map((curve) => moved(curve, margin))
    const label = placed?.label
    const arrows = needArrows ? withArrows(edge, route) : { curves: route, arrows: [] }
    return {
      edge,
      index,
      from: checked.nodeOf.get(edge.from) ?? 0,
      to: checked.nodeOf.get(edge.to) ?? 0,
      route,
      ...arrows,
      label: label === undefined ? labelPoint(edge, route) : Option.some({ x: label.x + margin, y: label.y + margin })
    }
  })
  let cachedRail: Rail.Rail | undefined, cachedOrder: Placed["order"] | undefined
  const railOf = (): Rail.Rail => (cachedRail ??= Rail.of(diagram))
  return {
    diagram,
    arrangement: layout.type,
    width: out.width + margin * 2,
    height: out.height + margin * 2,
    nodes: diagram.nodes.map((node, index) => ({ node, index, box: boxes[index] ?? NOWHERE })),
    edges,
    headers: lanes.flatMap((lane, index) => (lane.label === undefined ? [] : [{ lane, box: shift(out.heads[index] ?? NOWHERE) }])),
    bands: [],
    dividers: [],
    groups: groups.map((group, index) => ({ group, index, box: shift(out.groups[index] ?? NOWHERE) })),
    route: routeLines ? routeOf(runsOf(checked, boxes, Option.none()), boxes, []) : Option.none(),
    rows: out.rows,
    get rail() { return railOf() },
    get order() { return (cachedOrder ??= routeLines ? [{ label: undefined, nodes: Rail.order(railOf()).flatMap((id) => Option.toArray(Option.fromUndefinedOr(checked.nodeOf.get(id)))) }] : []) }
  }
}

/** Every box, line, frame and mark of the diagram, placed as a flow. */
export const placed = (checked: Indexed, layout: FlowLayout, placing: Omit<Algorithm.Placing, "sizes"> = {}): Placed =>
  placedCore(checked, layout, placing, true)

/** The flow's layout as the diagram's data says it: its own where it names a flow, else a flow with the options every layout shares. */
export const specOf = (layout: LayoutSpec | undefined): FlowLayout => (layout?.type === "flow" ? layout : { type: "flow", ...commonOf(layout) })

/**
 * The flow as an algorithm: the diagram's flow layout, or the options it shares, each node at its size or the
 * least the drawing gives.
 */
export const algorithm: Algorithm.Graph = {
  family: "graph",
  name: "flow",
  place: (checked, placing) => placementOf(placedCore(checked, withSizes(specOf(checked.diagram.layout), placing.sizes), placing, false))
}
