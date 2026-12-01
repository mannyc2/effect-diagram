// The layered algorithm, at its own entry point, effect-diagram/layered: a checked diagram and the sizes a page
// measured, placed by the layered layout in ../internal/layout/layered, and returned as the Placement every graph
// algorithm gives, so Check.scene reads its drawings as it reads the flow's. MAP.md's decision 3 holds the two to the same
// checks. It has an entry point of its own so that a page that draws flows loads none of it (rule 1).
//
// The curves from a route are made by the rules of Pele's routePath (src/svg/edges.ts), with its straight run into
// a marker, but no trim at either end, since Layout.withArrows trims a line for its arrowhead. Portions Copyright
// (c) 2026 kepano, MIT License; the licence's text is in test/corpus/LICENSE-pele.
import { Option } from "effect"
import type * as Algorithm from "./Algorithm.ts"
import type { Placement, Sizes } from "../internal/draw/Arrange.ts"
import * as Check from "../internal/check/Check.ts"
import type { Indexed } from "../internal/layout/Indexed.ts"
import type { Diagram, Flow, Lines, Size } from "../model/Diagram.ts"
import * as Geometry from "../internal/model/Geometry.ts"
import type { Box, Curve, Point } from "../internal/model/Geometry.ts"
import * as Groups from "../internal/layout/layered/Groups.ts"
import * as Layout from "../internal/layout/Layout.ts"
import * as Problem from "../model/Problem.ts"
import * as Rail from "../internal/layout/Rail.ts"

/**
 * What the layered algorithm takes: the flow's spec, but for wrapping, which it doesn't do.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Spec = Omit<Flow, "type" | "wrap" | "wrapAtLeast">

/** The room between two lines that meet one side of a box, and between lines run side by side, as Pele's flowchart sets them. */
const SEPARATION = { port: 20, edge: 16 } as const

/**
 * Pele's: how far a stepped corner is rounded, how far the handles of a wide turn reach along its legs, and how
 * far a line runs straight into a marker, where it has the room.
 */
const CORNER = 12
const HANDLE = 0.62
const LEAD = 6

/**
 * What a line's ends need of its route: how far its start and its end are trimmed for their markers, and how far
 * from its node each starts to turn, as far as the largest marker on that side of the node needs, so that lines
 * beside each other turn together. A reach is the trim and LEAD where it isn't given.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Ends = readonly [start: number, end: number, startReach?: number, endReach?: number]

/** The side of its box a point is on, as a key of the box and the side, or -1 where it is on none. */
const sideOf = (point: Point | undefined, box: Box | undefined, index: number): number => {
  if (point === undefined || box === undefined) return -1
  const side = Math.abs(point.y - box.y) < 0.5 ? 0
    : Math.abs(point.y - Geometry.bottom(box)) < 0.5 ? 2
    : Math.abs(point.x - box.x) < 0.5 ? 3
    : Math.abs(point.x - Geometry.right(box)) < 0.5 ? 1
    : -1
  return side < 0 ? -1 : index * 4 + side
}

/**
 * How far along the flow the handles of a plain S reach, as a share of the way it travels along it: half for an
 * even S, and from eight times as far across as along, less, down to a quarter at sixteen times, so a wide S turns
 * sooner and crosses in a straighter line.
 */
const ease = (across: number, along: number): number => Math.max(0.25, Math.min(0.5, (4 * Math.abs(along)) / (Math.abs(across) || 1)))

const NOWHERE: Box = { x: 0, y: 0, width: 0, height: 0 }

const near = (a: Point, b: Point): boolean => Math.abs(a.x - b.x) < 0.01 && Math.abs(a.y - b.y) < 0.01

/** A cubic with the same path as the quadratic from start through control to end. */
const quadratic = (start: Point, control: Point, end: Point): Curve => ({
  start,
  c1: { x: start.x + ((control.x - start.x) * 2) / 3, y: start.y + ((control.y - start.y) * 2) / 3 },
  c2: { x: end.x + ((control.x - end.x) * 2) / 3, y: end.y + ((control.y - end.y) * 2) / 3 },
  end
})

/**
 * A route of Pele's, x, y and axis in threes (axis 0 where it runs into the point up or down, 1 across), as
 * curves bent as `lines` says, as Pele's routePath bends them by a line's curve: curved, an S between two points
 * out of line, a straight run between two in line, and a wide turn where a straight run turns; square, the S a
 * turn at right angles halfway, or at the start or the end for square-start and square-end, and each corner
 * rounded 12 at most; straight, every piece straight and every corner sharp.
 * A line that curves or turns into a marker runs straight for a little way first, as `ends` gives room for, so
 * the marker doesn't sit on the bend.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const curvesOf = (route: ReadonlyArray<number>, kind: Lines, ends: Ends = [0, 0]): ReadonlyArray<Curve> => {
  const isStepped = Layout.isSquare(kind)
  const isLinear = kind === "straight"
  const xs: Array<number> = []
  const ys: Array<number> = []
  const axes: Array<number> = []
  for (let i = 0; i + 2 < route.length; i += 3) {
    const x = route[i] ?? 0
    const y = route[i + 1] ?? 0
    const axis = route[i + 2] ?? 0
    const last = xs.length - 1
    const px = xs[last] ?? 0
    const py = ys[last] ?? 0
    // A stepped route turns at right angles where a smooth one would curve: halfway, or as it leaves or arrives.
    if (isStepped && last >= 0 && Math.abs(x - px) >= 0.01 && Math.abs(y - py) >= 0.01) {
      const turnAt = (from: number, to: number): number => (kind === "square-start" ? from : kind === "square-end" ? to : (from + to) / 2)
      const turns: ReadonlyArray<Point> = axis === 0 ? [{ x: px, y: turnAt(py, y) }, { x, y: turnAt(py, y) }] : [{ x: turnAt(px, x), y: py }, { x: turnAt(px, x), y }]
      for (const turn of turns) {
        if (near(turn, { x: px, y: py }) || near(turn, { x, y })) continue
        xs.push(turn.x)
        ys.push(turn.y)
        axes.push(axis)
      }
    }
    xs.push(x)
    ys.push(y)
    axes.push(axis)
  }
  let last = xs.length - 1
  if (last < 1) return []
  const X = (i: number): number => xs[i] ?? 0
  const Y = (i: number): number => ys[i] ?? 0
  const isAligned = (i: number): boolean => Math.abs(X(i) - X(i - 1)) < 0.01 || Math.abs(Y(i) - Y(i - 1)) < 0.01
  const isStraight = (i: number): boolean => isLinear || isAligned(i)
  const unit = (i: number, j: number, axis: number): Point => {
    if (!isStraight(Math.max(i, j))) return axis === 0 ? { x: 0, y: Math.sign(Y(j) - Y(i)) || 1 } : { x: Math.sign(X(j) - X(i)) || 1, y: 0 }
    const length = Math.hypot(X(j) - X(i), Y(j) - Y(i)) || 1
    return { x: (X(j) - X(i)) / length, y: (Y(j) - Y(i)) / length }
  }
  const lengthOf = (i: number): number => Math.abs(X(i) - X(i - 1)) + Math.abs(Y(i) - Y(i - 1))
  const isTurn = (i: number): boolean =>
    !isLinear && i > 0 && i < last && isAligned(i) && isAligned(i + 1) && lengthOf(i) >= 0.01 && lengthOf(i + 1) >= 0.01 &&
    Math.abs(X(i) - X(i - 1)) < 0.01 !== Math.abs(X(i + 1) - X(i)) < 0.01
  // Pele's lead: of the way from a trimmed end to where its line turns, the part that makes up for a larger marker
  // beside this one, where it can be kept, and at most a quarter of the rest. Each end that curves or turns into
  // its marker gets a point that far past its trim, and a point at its trim where there's no room for more, so the
  // turn ends where the marker starts, as Pele's does on the trimmed route.
  const leadAt = (isEnd: boolean): ReadonlyArray<number> => {
    const piece = isEnd ? last : 1
    const from = isEnd ? last : 0
    const u = unit(piece - 1, piece, axes[piece] ?? 0)
    const trim = ends[+isEnd] ?? 0
    const reach = ends[2 + +isEnd] ?? (trim > 0 ? trim + LEAD : 0)
    const run = Math.abs(X(piece) - X(piece - 1)) * Math.abs(u.x) + Math.abs(Y(piece) - Y(piece - 1)) * Math.abs(u.y) - (piece === 1 ? ends[0] : 0) - (piece === last ? ends[1] : 0)
    if (run <= 0.01 || !(reach > trim) || (isStraight(piece) && !isTurn(isEnd ? last - 1 : 1))) return []
    const room = Math.min(Math.max(0, reach - LEAD - trim), run / 4)
    const more = room + Math.min(reach - trim - room, (run - room) / 4)
    const by = (trim + (more >= 1 ? more : 0)) * (isEnd ? -1 : 1)
    return by === 0 ? [] : [isEnd ? last : 1, X(from) + u.x * by, Y(from) + u.y * by, axes[piece] ?? 0]
  }
  for (const [at = 0, x = 0, y = 0, axis = 0] of [leadAt(true), leadAt(false)].filter((put) => put.length > 0)) {
    xs.splice(at, 0, x)
    ys.splice(at, 0, y)
    axes.splice(at, 0, axis)
    last++
  }
  const curves: Array<Curve> = []
  let at: Point = { x: X(0), y: Y(0) }
  const lineTo = (point: Point): void => {
    if (near(point, at)) return
    curves.push(Geometry.straight(at, point))
    at = point
  }
  for (let i = 1; i <= last; i++) {
    const point = { x: X(i), y: Y(i) }
    if (!isAligned(i) && !isLinear) {
      const isDown = axes[i] === 0
      const along = isDown ? point.y - at.y : point.x - at.x
      const reach = Math.abs(along) * ease(isDown ? point.x - at.x : point.y - at.y, along)
      const handle = { x: isDown ? 0 : Math.sign(along) * reach, y: isDown ? Math.sign(along) * reach : 0 }
      curves.push({ start: at, c1: { x: at.x + handle.x, y: at.y + handle.y }, c2: { x: point.x - handle.x, y: point.y - handle.y }, end: point })
      at = point
      continue
    }
    if (!isTurn(i)) {
      // A point part of the way along one straight run adds nothing to the path.
      if (i < last && isAligned(i) && isAligned(i + 1) && (point.x - X(i - 1)) * (X(i + 1) - point.x) + (point.y - Y(i - 1)) * (Y(i + 1) - point.y) > 0) continue
      lineTo(point)
      continue
    }
    let before = isTurn(i - 1) ? lengthOf(i) / 2 : lengthOf(i)
    let after = isTurn(i + 1) ? lengthOf(i + 1) / 2 : lengthOf(i + 1)
    if (isStepped) before = after = Math.min(CORNER, before, after)
    const into = unit(i - 1, i, axes[i] ?? 0)
    const out = unit(i, i + 1, axes[i + 1] ?? 0)
    lineTo({ x: point.x - into.x * before, y: point.y - into.y * before })
    const end = { x: point.x + out.x * after, y: point.y + out.y * after }
    curves.push(
      isStepped
        ? quadratic(at, point, end)
        : {
          start: at,
          c1: { x: point.x - into.x * before * (1 - HANDLE), y: point.y - into.y * before * (1 - HANDLE) },
          c2: { x: point.x + out.x * after * (1 - HANDLE), y: point.y + out.y * after * (1 - HANDLE) },
          end
        }
    )
    at = end
  }
  return curves
}

const sizesOf = (spec: Spec, sizes: Sizes) => {
  const merged = Layout.withSizes({ type: "flow", ...spec }, sizes).sizes
  return (id: string): Readonly<{ width: number; height: number }> => {
    const own: Size | undefined = merged?.[id]
    return {
      width: own?.width ?? spec.node?.width ?? Layout.FLOW.node.width,
      height: own?.height ?? spec.node?.height ?? Layout.FLOW.node.height
    }
  }
}

const hasText = (text: string | undefined): text is string => text !== undefined && text.trim() !== ""

/**
 * The diagram placed by the layered layout, with its groups as frames and its lines as the layout routes them.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const place = (checked: Indexed, spec: Spec, sizes: Sizes): Placement => {
  const { diagram } = checked
  const groups = diagram.groups ?? []
  const isAcross = (spec.direction ?? "right") === "right"
  const margin = spec.margin ?? Layout.FLOW.margin
  const sizeOf = sizesOf(spec, sizes)
  const groupAt = (id: string | undefined): number => (id === undefined ? -1 : (checked.groupOf.get(id) ?? -1))
  // Down the page a label takes 8 more along the line, so a line bent where its label sits is still longer than the
  // label with room for its arrowhead, and a straight line 16 more, since it runs into and out of the label's rank
  // on a slant, which spends more of its length across the label: with 8, 5 of 1,000 small graphs drew a short line.
  const placed = Groups.place(
    diagram.nodes.map((node) => ({ ...sizeOf(node.id), group: groupAt(node.group) })),
    groups.map((group) => ({ group: groupAt(group.group), title: Layout.headerOf(group)?.width })),
    diagram.edges.map((edge, index) => {
      const label = hasText(edge.label) ? Layout.labelRoom(diagram, index, edge.label) : undefined
      return {
        from: checked.nodeOf.get(edge.from) ?? 0,
        to: checked.nodeOf.get(edge.to) ?? 0,
        label: label === undefined ? undefined : { width: label.width + 8, height: label.height + 8 + (isAcross ? 0 : (edge.lines ?? spec.lines) === "straight" ? 16 : 8) }
      }
    }),
    {
      nodeGap: spec.gap ?? Layout.FLOW.gap,
      lineGap: SEPARATION.edge,
      rankGap: spec.rankGap ?? Layout.FLOW.rankGap,
      portGap: SEPARATION.port,
      lines: spec.lines === undefined ? "curved" : Layout.isSquare(spec.lines) ? "square" : spec.lines === "straight" ? "straight" : "curved",
      isAcross,
      padding: Layout.FRAME.padding,
      header: Layout.FRAME.header,
      inset: Layout.PORT.inset
    }
  )
  const axis = isAcross ? 1 : 0
  const routes = placed.routes.map((route) => route.flatMap((point) => [point.x, point.y, axis]))
  // Pele's sideReach: how far from each side of each box its lines start to turn, as far as the largest marker there needs.
  const reach = new Map<number, number>()
  const sides = diagram.edges.map((edge, index) => {
    const route = placed.routes[index] ?? []
    return (["start", "end"] as const).map((end) => {
      const node = checked.nodeOf.get(end === "start" ? edge.from : edge.to) ?? 0
      const key = sideOf(end === "start" ? route[0] : route.at(-1), placed.nodes[node], node)
      const trim = Layout.trimOf(edge, end)
      if (route.length >= 2 && key >= 0 && trim > 0) reach.set(key, Math.max(reach.get(key) ?? 0, trim + LEAD))
      return { key, trim }
    })
  })
  const shifted = (point: Point): Point => ({ x: point.x + margin, y: point.y + margin })
  const boxOf = (box: Box | undefined): Box => (box === undefined ? NOWHERE : { ...box, x: box.x + margin, y: box.y + margin })
  const boxes = placed.nodes.map(boxOf)
  const rail = Rail.of(diagram)
  return {
    width: placed.width + margin * 2,
    height: placed.height + margin * 2,
    nodes: diagram.nodes.map((node, index) => ({ id: node.id, box: boxes[index] ?? NOWHERE })),
    frames: groups.map((group, index) => ({ id: group.id, box: boxOf(placed.groups[index]) })),
    headers: [],
    bands: [],
    dividers: [],
    order: [{ nodes: Rail.order(rail) }],
    rail,
    // A line's own curve bends its route, where the flow's puts every line on tracks or runs it straight.
    routes: diagram.edges.map((edge, index) => {
      const [start, end] = sides[index] ?? []
      const ends: Ends = [start?.trim ?? 0, end?.trim ?? 0, reach.get(start?.key ?? -1) ?? 0, reach.get(end?.key ?? -1) ?? 0]
      const curves = curvesOf(routes[index] ?? [], edge.lines ?? spec.lines ?? "curved", ends).map((curve) => ({
        start: shifted(curve.start),
        c1: shifted(curve.c1),
        c2: shifted(curve.c2),
        end: shifted(curve.end)
      }))
      return curves.length === 0 ? Option.none() : Option.some(curves)
    }),
    spots: diagram.edges.map((edge, index) => {
      const label = placed.labels[index]
      return !hasText(edge.label) || label === undefined ? Option.none() : Option.some(shifted(label))
    }),
    route: Layout.routeFor(checked, boxes)
  }
}

/**
 * What keeps the layered algorithm from drawing the diagram as written: the flow's own problems, and lanes, which it leaves out.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const problems = (diagram: Diagram, spec: Spec): ReadonlyArray<Problem.Problem> => {
  const lanes = diagram.lanes ?? []
  return [
    ...Check.layout(diagram, { type: "flow", ...spec }),
    ...(lanes.length === 0 ? [] : [Problem.make({
      code: "layered-lanes",
      severity: "warning" as const,
      path: "lanes",
      what: "The layered algorithm leaves the diagram's lanes out",
      why: "Its nodes are placed from their edges alone, so a lane's nodes may not sit together",
      fix: "Draw it by its own flow layout, with no `algorithm`, which keeps each node to its lane"
    })])
  ]
}

/**
 * The spec the layered algorithm draws a diagram by: the options every graph algorithm reads that the diagram's
 * layout gives (`Algorithm.Common`), read across or down, and the spec given over them.
 */
const specOf = (diagram: Diagram, spec: Spec): Spec => {
  const { direction, ...common } = Layout.commonOf(diagram.layout)
  const across = direction === undefined ? {} : { direction: direction === "left" ? "right" : direction === "up" ? "down" : direction }
  return { ...common, ...across, ...spec }
}

/**
 * Each node placed by the layered layout, with its groups as frames: the second graph algorithm of MAP.md's decision
 * 3. It reads the way, the lines, the gaps and the margin the diagram's layout gives, as every graph algorithm does,
 * with the spec given over them, and reads a flow that reads left or up as one across or down.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const algorithm = (spec: Spec = {}): Algorithm.Graph => ({
  family: "graph",
  name: "layered",
  check: (diagram) => problems(diagram, specOf(diagram, spec)),
  place: (checked, placing) => place(checked, specOf(checked.diagram, spec), placing.sizes)
})
