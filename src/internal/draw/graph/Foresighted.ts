/**
 * Laid out once, a graph's way for a run of states, as a video builds a diagram up part by part (Diehl, Görg and
 * Kerren's foresighted layout): the union of the states, each part as the latest state that holds it has it, placed
 * once; each state's cards, frames and heads where the union put them; and its lines run again for it alone, so none
 * goes round a part it doesn't show. Flowchart.foresighted places the union by the flowchart's own algorithms.
 */
import { Option } from "effect"
import type { Diagram, Edge } from "../../../model/Diagram.ts"
import type { Box } from "../../model/Geometry.ts"
import type { Placement, Router } from "../Arrange.ts"
import type { Gap } from "../../layout/Columns.ts"
import { curvedEdges } from "../../layout/Edges.ts"
import type { Indexed } from "../../layout/Indexed.ts"
import { routeFor } from "../../layout/Layout.ts"
import { edgeIds } from "../../scene/GraphMarks.ts"

/** The items of the lists by their ids, each as the first list that holds it has it, in the order they're met. */
const byId = <A extends Readonly<{ id: string }>>(lists: ReadonlyArray<ReadonlyArray<A> | undefined>): ReadonlyArray<A> => {
  const found = new Map<string, A>()
  for (const list of lists) for (const item of list ?? []) if (!found.has(item.id)) found.set(item.id, item)
  return [...found.values()]
}

/**
 * Every part of the states in one diagram: the last state, with each node, line, group, lane, band and kind an
 * earlier one holds and no later one does after its own, a line by the id its mark takes in its state. None where
 * there are no states.
 */
export const unionOf = (states: ReadonlyArray<Diagram>): Diagram | undefined => {
  const last = states[states.length - 1]
  if (last === undefined) return undefined
  const later = [...states].reverse()
  const edges = new Map<string, Edge>()
  for (const state of later) {
    const ids = edgeIds(state.edges)
    state.edges.forEach((edge, index) => {
      const id = ids[index] ?? `${index}`
      if (!edges.has(id)) edges.set(id, edge)
    })
  }
  const [groups, lanes, bands, kinds] = [
    byId(later.map((state) => state.groups)),
    byId(later.map((state) => state.lanes)),
    byId(later.map((state) => state.bands)),
    byId(later.map((state) => state.kinds))
  ]
  return {
    ...last,
    nodes: byId(later.map((state) => state.nodes)),
    edges: [...edges.values()],
    ...(groups.length === 0 ? {} : { groups }),
    ...(lanes.length === 0 ? {} : { lanes }),
    ...(bands.length === 0 ? {} : { bands }),
    ...(kinds.length === 0 ? {} : { kinds })
  }
}

/**
 * A state placed where the union's placement puts its parts: each of its nodes at the union's box for it, the frames
 * of its groups, the heads of its lanes and bands, the union's dividers, its nodes in the union's reading order, at
 * the union's size, with its lines left for `route` to run and its steps' route through its boxes. None where the
 * union has no box for one of its nodes.
 */
export const within = (union: Placement, checked: Indexed): Placement | undefined => {
  const boxes = new Map(union.nodes.map((node) => [node.id, node.box]))
  const nodes: Array<Placement["nodes"][number]> = []
  for (const node of checked.diagram.nodes) {
    const box = boxes.get(node.id)
    if (box === undefined) return undefined
    nodes.push({ id: node.id, box })
  }
  const idsOf = (list: ReadonlyArray<Readonly<{ id: string }>> | undefined): ReadonlySet<string> => new Set((list ?? []).map((item) => item.id))
  const [groups, lanes, bands, shown] = [idsOf(checked.diagram.groups), idsOf(checked.diagram.lanes), idsOf(checked.diagram.bands), idsOf(nodes)]
  const none = checked.diagram.edges.map(() => Option.none())
  return {
    width: union.width,
    height: union.height,
    nodes,
    frames: union.frames.filter((frame) => groups.has(frame.id)),
    headers: union.headers.filter((header) => lanes.has(header.id)),
    bands: union.bands.filter((band) => bands.has(band.id)),
    dividers: union.dividers,
    order: union.order.flatMap((section) => {
      const kept = section.nodes.filter((id) => shown.has(id))
      return kept.length === 0 ? [] : [{ ...section, nodes: kept }]
    }),
    ...(union.rows === undefined ? {} : { rows: union.rows }),
    routes: none,
    spots: none,
    route: routeFor(checked, nodes.map((node) => node.box))
  }
}

/** The runs across the drawing that no box takes, left to right: the gaps a line between two columns crosses in. */
const gapsOf = (boxes: ReadonlyArray<Box>): ReadonlyArray<Gap> => {
  const gaps: Array<Gap> = []
  let right = Number.NEGATIVE_INFINITY
  for (const box of [...boxes].sort((a, b) => a.x - b.x)) {
    if (box.x > right && right > Number.NEGATIVE_INFINITY) gaps.push({ left: right, right: box.x })
    right = Math.max(right, box.x + box.width)
  }
  return gaps
}

/**
 * Each line a placement runs as it ran it, and each it leaves, as `within` leaves a state's, run again between its
 * boxes' facing sides, crossing in the first gap between them that no box of the state's is in the way of.
 */
export const route: Router = (placement, checked) => {
  const boxes = placement.nodes.map((node) => node.box)
  let runs: ReturnType<typeof curvedEdges> | undefined
  return placement.routes.map((own, index) => Option.getOrElse(own, () => (runs ??= curvedEdges(checked, boxes, gapsOf(boxes)))[index]?.route ?? []))
}
