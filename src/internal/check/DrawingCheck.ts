/**
 * What's wrong in a drawing, read from its scene alone, as `Check.scene` finds it: boxes that overlap or stick
 * out, lines and the route under boxes, labels and marks that cover something, frames, and boxes too small to
 * press. Each fix is in the terms of what placed the boxes, with a move to a clean spot where the diagram's own
 * pins drew it.
 */
import { Option, Predicate, Result } from "effect"
import type { Diagram, Edge, Group, Node, Pinned, Size } from "../../model/Diagram.ts"
import * as Indexed from "../layout/Indexed.ts"
import * as Geometry from "../model/Geometry.ts"
import type { Box } from "../model/Geometry.ts"
import * as Layout from "../layout/Layout.ts"
import * as PinnedLayout from "../layout/Pinned.ts"
import * as Mark from "../../model/Mark.ts"
import * as Picture from "../../picture/Picture.ts"
import * as Problem from "../../model/Problem.ts"
import type { Drawing } from "../scene/Scene.ts"
import * as Scene from "../scene/Scene.ts"
import { diagram } from "./ModelCheck.ts"

type Found = Readonly<{ problem: Problem.Problem; nodes: ReadonlyArray<number> }>

const found = (problem: Problem.Problem, nodes: ReadonlyArray<number>): Found => ({ problem, nodes })

/** What placed the boxes, as far as a fix goes: a pin for each, rows in lanes, steps from the lines, a track, or a page's own function. */
type Arranged = "pinned" | "columns" | "flow" | "along" | "own"

const arrangedOf = (name: string): Arranged =>
  name === "pinned" || name === "columns" || name === "flow" || name === "along" ? name : "own"

/**
 * What the checks read: the scene's boxes, lines, labels, frames and marks, each with the node, edge or group
 * of the diagram it was drawn for, so a problem can say which one and where in the diagram to fix it.
 */
type Seen = Readonly<{
  diagram: Diagram
  scene: Scene.Scene
  arranged: Arranged
  nodes: ReadonlyArray<Readonly<{ node: Node; index: number; box: Box }>>
  edges: ReadonlyArray<Readonly<{ edge: Edge; index: number; from: number; to: number; drawn: Scene.Edge }>>
  frames: ReadonlyArray<Readonly<{ group: Group; index: number; frame: Scene.Frame }>>
}>

const NOWHERE: Box = { x: 0, y: 0, width: 0, height: 0 }

const seenOf = (drawing: Drawing): Seen => {
  const { diagram, scene } = drawing
  const boxOf = new Map(scene.nodes.map((node) => [node.id, node.box]))
  const nodeOf = new Map(diagram.nodes.map((node, index) => [node.id, index]))
  const groups = diagram.groups ?? []
  return {
    diagram,
    scene,
    arranged: arrangedOf(scene.arrangement),
    nodes: diagram.nodes.map((node, index) => ({ node, index, box: boxOf.get(node.id) ?? NOWHERE })),
    edges: diagram.edges.flatMap((edge, index) => {
      const drawn = scene.edges[index]
      return drawn === undefined ? [] : [{ edge, index, from: nodeOf.get(edge.from) ?? -1, to: nodeOf.get(edge.to) ?? -1, drawn }]
    }),
    frames: scene.frames.flatMap((frame) => {
      const index = groups.findIndex((group) => group.id === frame.id)
      const group = groups[index]
      return group === undefined ? [] : [{ group, index, frame }]
    })
  }
}

/** Where the layout says where a node goes: its pin, its row, or, for a layout that places it from its edges, the node itself. */
const placeOf = (seen: Seen, node: Node, index: number): string =>
  seen.arranged === "pinned" ? `layout.at.${node.id}` : seen.arranged === "columns" ? `layout.rows.${node.id}` : `nodes[${index}]`

type Wording = Readonly<{
  apart: string
  offLine: (node: string) => string
  offFrame: (group: string) => string
  clearLabel: string
  larger: string
}>

/**
 * Where a layout that sizes every box alike, or each by its id, is given a box's size. The 24 is `Picture.TARGET`,
 * written out here and in the table: built from it, the words kept the whole table in each bundle that reads
 * this module and runs no scene check, about 500 bytes more in `./layered` and `./drag`.
 */
const IN_SIZES = "Give it 24 pixels or more across and down in `layout.sizes`, or every box in `layout.node`"

/** How to fix a drawing, in the terms of what placed it. */
const WORDING: Readonly<Record<Arranged, Wording>> = {
  pinned: {
    apart: "Move one of them so the two boxes are apart",
    offLine: (node) => `Move "${node}" off the line between them, or move one end`,
    offFrame: (group) => `Move it out of the frame, or put it in the group with \`"group": "${group}"\``,
    clearLabel: "Move the line's ends so it passes clear of the top of the frame",
    larger: IN_SIZES
  },
  own: {
    apart: "Move one of them in the page's layout so the two boxes are apart",
    offLine: (node) => `Move "${node}" in the page's layout off the line between them, or move one end`,
    offFrame: (group) => `Move it out of the frame in the page's layout, or put it in the group with \`"group": "${group}"\``,
    clearLabel: "Move the line's ends in the page's layout so it passes clear of the top of the frame",
    larger: "Give it 24 pixels or more across and down in the page's layout"
  },
  columns: {
    apart: "Give one of them another row in `layout.rows`, or a smaller height in `layout.sizes`",
    offLine: (node) => `Put "${node}" in another row, or put the two ends in rows that line up`,
    offFrame: (group) => `Put it in another row or column, or in the group with \`"group": "${group}"\``,
    clearLabel: "Put one of its ends in another row or column",
    larger: "Give it 24 pixels or more: its column in `layout.widths`, its row in `layout.row`, or its own size in `layout.sizes`"
  },
  flow: {
    apart: "Give the layout more `gap`, or one of them a smaller size in `layout.sizes`",
    offLine: () => "Give the layout more `gap` and `rankGap`, so the line has room to pass",
    offFrame: (group) => `Put it in the group with \`"group": "${group}"\`, or give the layout more \`gap\``,
    clearLabel: "Give the layout more `rankGap`, so the line passes above the frame",
    larger: IN_SIZES
  },
  along: {
    apart: "Give the layout more `gap`, or one of them a smaller size in `layout.sizes`",
    offLine: (node) => `Move "${node}" to another place in \`nodes\`, which moves it along the track`,
    offFrame: (group) => `Put it in the group with \`"group": "${group}"\`, or move it to another place in \`nodes\``,
    clearLabel: "Move one of its ends to another place in `nodes`",
    larger: IN_SIZES
  }
}

const isOnPlane = (box: Box): boolean => box.x >= 0 && box.y >= 0

const overlapping = (seen: Seen): ReadonlyArray<Found> =>
  seen.nodes.flatMap((b, j) =>
    seen.nodes.slice(0, j).flatMap((a, i) =>
      !Geometry.overlaps(a.box, b.box) ? [] : [
        found(
          Problem.make({
            code: "overlap",
            path: placeOf(seen, b.node, j),
            what: `"${b.node.id}" overlaps "${a.node.id}"`,
            why: "One box covers the other's words",
            fix: WORDING[seen.arranged].apart
          }),
          [i, j]
        )
      ]
    )
  )

const offPlane = (seen: Seen): ReadonlyArray<Found> =>
  seen.nodes.flatMap(({ node, index, box }) =>
    isOnPlane(box) ? [] : [
      found(
        Problem.make({
          code: "off-plane",
          path: placeOf(seen, node, index),
          what: `"${node.id}" sticks out past the drawing's ${box.x < 0 ? "left" : "top"} edge`,
          why: "The page cuts off what sticks out",
          fix: "Move it right or down"
        }),
        [index]
      )
    ]
  )

const isUnder = (curves: ReadonlyArray<Geometry.Curve>, box: Box): boolean => {
  const shrunk = Geometry.shrink(box, 2)
  return curves.some((c) => Geometry.crosses(c, shrunk))
}

const under = (seen: Seen): ReadonlyArray<Found> => {
  const shrunk = seen.nodes.map((n) => Geometry.shrink(n.box, 2)), out: Array<Found> = []
  for (const { edge, index, from, to, drawn: { curves } } of seen.edges) {
    if (curves.length === 0) continue
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity
    for (const { start, c1, c2, end } of curves) {
      x0 = Math.min(x0, start.x, c1.x, c2.x, end.x); x1 = Math.max(x1, start.x, c1.x, c2.x, end.x)
      y0 = Math.min(y0, start.y, c1.y, c2.y, end.y); y1 = Math.max(y1, start.y, c1.y, c2.y, end.y)
    }
    const bounds: Box = { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }
    for (const { node, index: other } of seen.nodes) {
      const sb = shrunk[other]
      if (other === from || other === to || sb === undefined || !Geometry.overlaps(bounds, sb) || !curves.some((c) => Geometry.crosses(c, sb))) continue
      out.push(found(
        Problem.make({
          code: "crosses-node",
          severity: "warning",
          path: `edges[${index}]`,
          what: `The line from "${edge.from}" to "${edge.to}" runs under "${node.id}"`,
          why: "A reader can't tell whether it ends there, and it hides that box's edge",
          fix: WORDING[seen.arranged].offLine(node.id)
        }),
        [from, to, other]
      ))
    }
  }
  return out
}

const indexOf = (seen: Seen, id: string | undefined): ReadonlyArray<number> =>
  seen.nodes.flatMap(({ node, index }) => (node.id === id ? [index] : []))

const routeUnder = (seen: Seen): ReadonlyArray<Found> => {
  const route = seen.scene.route
  if (route === undefined) return []
  return route.legs.flatMap((leg, index) => {
    const from = route.marks[index]
    const to = route.marks[index + 1]
    const ends = [from?.node, to?.node]
    return seen.nodes.flatMap(({ node, index: other, box }) =>
      ends.includes(node.id) || !isUnder(leg, box) ? [] : [
        found(
          Problem.make({
            code: "route-crosses-node",
            severity: "warning",
            path: `steps[${(to?.first ?? 1) - 1}]`,
            what: `The route from step ${from?.label ?? ""} to step ${to?.label ?? ""} runs under "${node.id}"`,
            why: "It reads as though the route stops there too",
            fix: seen.arranged === "columns"
              ? `Put "${node.id}" in another row, or the steps' nodes in rows that line up`
              : WORDING[seen.arranged].offLine(node.id)
          }),
          [other, ...ends.flatMap((end) => indexOf(seen, end))]
        )
      ]
    )
  })
}

const markersOn = (seen: Seen): ReadonlyArray<Found> =>
  (seen.scene.route?.marks ?? []).flatMap((mark) =>
    seen.nodes.flatMap(({ node, index, box }) =>
      node.id === mark.node || !Geometry.overlaps(mark.box, box) ? [] : [
        found(
          Problem.make({
            code: "marker-covers-node",
            severity: "warning",
            path: `steps[${mark.first - 1}]`,
            what: `The marker ${mark.label} sits on "${node.id}"`,
            why: "It hides part of that box",
            fix: `Leave more room between "${mark.node}" and "${node.id}", or put one of them in another row`
          }),
          [index, ...indexOf(seen, mark.node)]
        )
      ]
    )
  )

const ROOM = 2 * Geometry.ARROW.length + 8

const extentAlong = (curves: ReadonlyArray<Geometry.Curve>, box: Box): number => {
  const start = curves[0]?.start
  const end = curves[curves.length - 1]?.end
  if (start === undefined || end === undefined) return box.width
  const span = Math.hypot(end.x - start.x, end.y - start.y)
  return span === 0 ? box.width : (Math.abs(end.x - start.x) / span) * box.width + (Math.abs(end.y - start.y) / span) * box.height
}

const labels = (seen: Seen): ReadonlyArray<Found> => {
  const pills = seen.edges.flatMap(({ edge, index, from, to, drawn }) =>
    drawn.label !== undefined && edge.label !== undefined ? [{ index, edge, curves: drawn.curves, ends: [from, to], box: drawn.label }] : []
  )
  return [
    // A loop's words sit beside it, not on it, so they cover none of it however short it is.
    ...pills.flatMap(({ index, edge, curves, ends, box }) =>
      edge.from === edge.to || Geometry.length(curves) >= extentAlong(curves, box) + ROOM ? [] : [
        found(
          Problem.make({
            code: "short-line",
            severity: "warning",
            path: `edges[${index}].label`,
            what: `The line from "${edge.from}" to "${edge.to}" is too short for its label "${edge.label ?? ""}"`,
            why: "The label covers the line and its arrow",
            fix: "Move the two boxes further apart, or shorten the label"
          }),
          ends
        )
      ]
    ),
    ...pills.flatMap(({ index, edge, ends, box }) =>
      seen.nodes.flatMap(({ node, index: other, box: nodeBox }) =>
        !Geometry.overlaps(box, nodeBox) ? [] : [
          found(
            Problem.make({
              code: "label-covers-node",
              severity: "warning",
              path: `edges[${index}].label`,
              what: `The label "${edge.label ?? ""}" sits on "${node.id}"`,
              why: "It hides part of that box",
              fix: "Move the line's ends apart so its middle is clear, or shorten the label"
            }),
            [...ends, other]
          )
        ]
      )
    ),
    ...pills.flatMap((b, j) =>
      pills.slice(0, j).flatMap((a) =>
        !Geometry.overlaps(a.box, b.box) ? [] : [
          found(
            Problem.make({
              code: "labels-overlap",
              severity: "warning",
              path: `edges[${b.index}].label`,
              what: `The labels "${a.edge.label ?? ""}" and "${b.edge.label ?? ""}" overlap`,
              why: "Neither can be read",
              fix: "Move one line's ends so the two middles are apart, or shorten one label"
            }),
            [...a.ends, ...b.ends]
          )
        ]
      )
    )
  ]
}

const frames = (seen: Seen): ReadonlyArray<Found> => {
  const groups = seen.diagram.groups ?? []
  const parentOf = new Map(groups.map((group) => [group.id, group.group]))
  const ancestors = (id: string | undefined): ReadonlyArray<string> => {
    const chain: Array<string> = []
    let next = id
    while (next !== undefined && chain.length <= groups.length) {
      chain.push(next)
      next = parentOf.get(next)
    }
    return chain
  }
  const members = (id: string): ReadonlyArray<number> =>
    seen.nodes.flatMap(({ node, index }) => (ancestors(node.group).includes(id) ? [index] : []))
  const nests = (a: string, b: string): boolean => ancestors(a).includes(b) || ancestors(b).includes(a)
  const wording = WORDING[seen.arranged]
  return [
    ...seen.frames.flatMap(({ group, frame }) =>
      seen.nodes.flatMap(({ node, index, box }) =>
        ancestors(node.group).includes(group.id) || !Geometry.overlaps(frame.box, box) ? [] : [
          found(
            Problem.make({
              code: "frame-covers-node",
              severity: "warning",
              path: placeOf(seen, node, index),
              what: `"${node.id}" sits on the frame of the group "${group.id}"`,
              why: "A reader takes it for one of the group's",
              fix: wording.offFrame(group.id)
            }),
            [index, ...members(group.id)]
          )
        ]
      )
    ),
    ...seen.frames.flatMap((b, j) =>
      seen.frames.slice(0, j).flatMap((a) =>
        nests(a.group.id, b.group.id) || !Geometry.overlaps(a.frame.box, b.frame.box) ? [] : [
          found(
            Problem.make({
              code: "frames-overlap",
              severity: "warning",
              path: `groups[${b.index}]`,
              what: `The frames of "${a.group.id}" and "${b.group.id}" overlap`,
              why: "A reader can't tell which group the boxes where they meet belong to",
              fix: "Move their nodes apart, or put one group inside the other with `group`"
            }),
            [...members(a.group.id), ...members(b.group.id)]
          )
        ]
      )
    ),
    ...seen.frames.flatMap(({ group, frame }) => {
      const label = frame.label
      return label === undefined ? [] : seen.edges.flatMap(({ edge, index, from, to, drawn }) =>
        !drawn.curves.some((curve) => Geometry.crosses(curve, label)) ? [] : [
          found(
            Problem.make({
              code: "line-crosses-frame-label",
              severity: "warning",
              path: `edges[${index}]`,
              what: `The line from "${edge.from}" to "${edge.to}" runs through the label of the group "${group.id}"`,
              why: "A reader can't read the label",
              fix: wording.clearLabel
            }),
            [from, to, ...members(group.id)]
          )
        ]
      )
    }),
    ...seen.frames.flatMap(({ group, index, frame }) =>
      isOnPlane(frame.box) ? [] : [
        found(
          Problem.make({
            code: "frame-off-plane",
            severity: "warning",
            path: `groups[${index}]`,
            what: `The frame of "${group.id}" sticks out past the drawing's ${frame.box.x < 0 ? "left" : "top"} edge`,
            why: "The page cuts off what sticks out",
            fix: `Move its nodes right or down by ${Math.ceil(Math.max(-frame.box.x, -frame.box.y))} pixels`
          }),
          members(group.id)
        )
      ]
    )
  ]
}

const foundIn = (drawing: Drawing, seen = seenOf(drawing)): ReadonlyArray<Found> => [
  ...overlapping(seen),
  ...offPlane(seen),
  ...under(seen),
  ...routeUnder(seen),
  ...markersOn(seen),
  ...labels(seen),
  ...frames(seen)
]

/**
 * Each box a reader presses that the diagram sizes and that is under the least size a finger needs: a node's,
 * and the label's of a line that is drawn, whose room `layout.labels` gives in every layout. A line itself is
 * pressed by an outline that size across. No move mends a size, so `scene` adds these after the moves are found.
 * Each is a warning: a box too small to press is still drawn as it was given, so `Type.render` draws it.
 */
const targets = (seen: Seen): ReadonlyArray<Problem.Problem> => {
  const small = (path: string, name: string, box: Box, fix: string): ReadonlyArray<Problem.Problem> =>
    Picture.fits(box) ? [] : [
      Problem.make({
        code: "target-size",
        severity: "warning",
        path,
        what: `${name} is ${Mark.r(box.width)} by ${Mark.r(box.height)} pixels`,
        why: `A finger needs ${Picture.TARGET} by ${Picture.TARGET} pixels to press it and not its neighbour`,
        fix
      })
    ]
  return [
    ...seen.nodes.flatMap(({ node, index, box }) => small(`nodes[${index}]`, `"${node.id}"`, box, WORDING[seen.arranged].larger)),
    ...seen.edges.flatMap(({ edge, index, drawn }) =>
      drawn.label === undefined || edge.label === undefined || edge.line === "invisible"
        ? []
        : small(`edges[${index}].label`, `The label "${edge.label}"`, drawn.label, "Give it 24 pixels or more across and down in `layout.labels`")
    )
  ]
}

const keyOf = (problem: Problem.Problem): string => `${problem.code} ${problem.path} ${problem.what}`

const CLEARANCES = [16, 40, 64] as const

const EDGE = 8

const spotsFor = (own: Box, others: ReadonlyArray<Box>): ReadonlyArray<Geometry.Point> => {
  const pin = Geometry.center(own)
  const half = { x: own.width / 2, y: own.height / 2 }
  const onPlane = (point: Geometry.Point): Geometry.Point => ({
    x: Math.round(Math.max(point.x, half.x + EDGE)),
    y: Math.round(Math.max(point.y, half.y + EDGE))
  })
  const lowest = Math.max(0, ...others.map(Geometry.bottom))
  const spots = [
    pin,
    ...CLEARANCES.flatMap((clearance) => [
      { x: pin.x, y: lowest + clearance + half.y },
      ...others.flatMap((other) => {
        const middle = Geometry.center(other)
        return [pin, middle].flatMap((line) => [
          { x: line.x, y: Geometry.bottom(other) + clearance + half.y },
          { x: line.x, y: other.y - clearance - half.y },
          { x: Geometry.right(other) + clearance + half.x, y: line.y },
          { x: other.x - clearance - half.x, y: line.y }
        ])
      })
    ])
  ].map(onPlane)
  const distance = (point: Geometry.Point): number => Math.hypot(point.x - pin.x, point.y - pin.y)
  const unique = new Map(spots.map((spot) => [`${spot.x} ${spot.y}`, spot]))
  return [...unique.values()].sort((a, b) => distance(a) - distance(b))
}

const pinnedAt = (layout: Pinned, id: string, at: Geometry.Point): Pinned => ({ ...layout, at: { ...layout.at, [id]: at } })

const isClean = (index: number, before: ReadonlySet<string>) => (after: Found): boolean =>
  !after.nodes.includes(index) && before.has(keyOf(after.problem))

/** The diagram drawn by a pinned layout, as a scene without its marks, which no check reads. */
const drawnBy = (checked: Indexed.Indexed, layout: Pinned): Drawing =>
  ({ diagram: { ...checked.diagram, layout }, scene: { ...Scene.unmarked(PinnedLayout.placed(checked, layout)), marks: [] } })

/** Each box's size as the scene draws it, so a drawing made again at other pins keeps the sizes a page measured. */
const sizesOf = (scene: Scene.Scene): Readonly<Record<string, Size>> =>
  Object.fromEntries(scene.nodes.map((node) => [node.id, { width: node.box.width, height: node.box.height }]))

const isAt = (box: Box, pin: Geometry.Point): boolean => {
  const middle = Geometry.center(box)
  return Math.abs(middle.x - pin.x) < 0.5 && Math.abs(middle.y - pin.y) < 0.5
}

/** The pins that drew the scene: the diagram's own pinned layout, when every box is centered on its pin. */
const pinsOf = (drawing: Drawing): Option.Option<Pinned> => {
  const layout = drawing.diagram.layout
  return drawing.scene.arrangement === "pinned" && layout?.type === "pinned" &&
      drawing.scene.nodes.every((node) => {
        const pin = layout.at[node.id]
        return pin !== undefined && isAt(node.box, pin)
      })
    ? Option.some(layout)
    : Option.none()
}

type Moving = Readonly<{ current: Pinned; drawn: Drawing; found: ReadonlyArray<Found>; moves: ReadonlyMap<string, Problem.Edit> }>

const MOVABLE: ReadonlySet<string> = new Set(["overlap", "off-plane", "frame-covers-node"])

/**
 * Moves a node with a problem a move can fix to the nearest spot where drawing it again adds no problem and
 * leaves none on it, trying each spot by drawing the diagram there.
 */
const moveFrom = (checked: Indexed.Indexed, sizes: Readonly<Record<string, Size>>) => (state: Moving, node: Node, index: number): Moving => {
  const path = `layout.at.${node.id}`
  if (!state.found.some(({ problem }) => MOVABLE.has(problem.code) && problem.path === path)) return state
  const boxes = state.drawn.scene.nodes.map((drawn) => drawn.box)
  const box = boxes[index]
  if (box === undefined) return state
  const before = new Set(state.found.map(({ problem }) => keyOf(problem)))
  const others = [...boxes.filter((_, other) => other !== index), ...state.drawn.scene.frames.map((frame) => frame.box)]
  for (const at of spotsFor(box, others)) {
    // A box is drawn centered on its pin, and the others stay where they are, so a spot where it would cover
    // another box gives it an overlap: not clean, and known without drawing the diagram there.
    const there = { x: at.x - box.width / 2, y: at.y - box.height / 2, width: box.width, height: box.height }
    if (boxes.some((other, place) => place !== index && Geometry.overlaps(there, other))) continue
    const layout = pinnedAt(state.current, node.id, at)
    const drawn = drawnBy(checked, Layout.withSizes(layout, sizes))
    const after = foundIn(drawn)
    if (after.every(isClean(index, before))) {
      return { current: layout, drawn, found: after, moves: new Map([...state.moves, [path, Problem.set(["layout", "at", node.id], at)]]) }
    }
  }
  return state
}

const movesOf = (drawing: Drawing, now: ReadonlyArray<Found>): ReadonlyMap<string, Problem.Edit> =>
  Option.match(pinsOf(drawing), {
    onNone: () => new Map(),
    onSome: (layout) =>
      Result.match(diagram(drawing.diagram), {
        onFailure: () => new Map(),
        onSuccess: (checked) =>
          checked.nodes.reduce<Moving>(moveFrom(Indexed.of(checked), sizesOf(drawing.scene)), {
            current: layout,
            drawn: drawing,
            found: now,
            moves: new Map()
          }).moves
      })
  })

const moved = (problem: Problem.Problem, moves: ReadonlyMap<string, Problem.Edit>): Problem.Problem => {
  const change = moves.get(problem.path)
  const value = change?.op === "remove" ? undefined : change?.value
  return MOVABLE.has(problem.code) && change !== undefined && Predicate.hasProperty(value, "x") && Predicate.hasProperty(value, "y")
    ? { ...problem, fix: `Move it to \`{ "x": ${String(value.x)}, "y": ${String(value.y)} }\`, where it, its lines and their labels are clear`, change }
    : problem
}

/**
 * What's wrong in a drawing, read from its scene alone: boxes that overlap or stick out, lines and the route
 * under boxes, labels and marks that cover something, frames that cover a box or each other, and a box or a
 * flow's label too small to press. Each fix is in the terms of what placed the boxes. When the diagram's own pins drew
 * it, a box a move can fix gets one, to the nearest spot where drawing it again, at the sizes the scene has,
 * adds no problem.
 */
export const scene = (drawing: Drawing): ReadonlyArray<Problem.Problem> => {
  const seen = seenOf(drawing)
  const now = foundIn(drawing, seen)
  const moves = movesOf(drawing, now)
  return [...now.map(({ problem }) => moved(problem, moves)), ...targets(seen)]
}

