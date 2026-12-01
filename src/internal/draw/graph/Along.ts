/**
 * Along, a graph's algorithm: the nodes along a row, a column or a ring, lane by lane, their lines straight.
 */
import { Option } from "effect"
import type * as Algorithm from "../../../draw/Algorithm.ts"
import type { Along as AlongLayout, Layout as LayoutSpec } from "../../../model/Diagram.ts"
import { placementOf } from "../Arrange.ts"
import * as Geometry from "../../model/Geometry.ts"
import type { Box } from "../../model/Geometry.ts"
import * as Track from "../../layout/Along.ts"
import { lanesIn } from "../../layout/Columns.ts"
import { straightEdges } from "../../layout/Edges.ts"
import type { Indexed } from "../../layout/Indexed.ts"
import { commonOf, framesAround, routeFor } from "../../layout/Layout.ts"
import { ALONG, NOWHERE, labelBox, labelSize, sizeOf, withSizes, wrappedSize, type Placed, type Section } from "../../layout/Placed.ts"

/** The order an along layout puts the nodes in: lane by lane when the diagram has lanes, a node without one after them, and as written within each. */
const trackOrder = (checked: Indexed): ReadonlyArray<Section> => {
  const { diagram } = checked
  const indices = diagram.nodes.map((_, index) => index)
  const lanes = lanesIn(diagram)
  if (lanes.length === 0) return [{ label: undefined, nodes: indices }]
  const laneAt = (index: number): number => {
    const lane = diagram.nodes[index]?.lane
    return lane === undefined ? lanes.length : (checked.laneOf.get(lane) ?? lanes.length)
  }
  const sections = lanes.map((lane, at) => ({ label: lane.label, nodes: indices.filter((index) => laneAt(index) === at) }))
  const loose = indices.filter((index) => laneAt(index) === lanes.length)
  return loose.length === 0 ? sections : [...sections, { label: undefined, nodes: loose }]
}

/** Every box, line and frame of the diagram, the nodes along its track. false for `lines` runs no line. */
export const placed = (checked: Indexed, layout: AlongLayout, lines?: boolean): Placed => {
  const { diagram } = checked
  const margin = layout.margin ?? ALONG.margin
  const size = sizeOf(layout, ALONG.node)
  const sections = trackOrder(checked)
  const hub = layout.track === "circle" && layout.hub !== undefined ? checked.nodeOf.get(layout.hub) : undefined
  const hubId = hub === undefined ? undefined : diagram.nodes[hub]?.id
  const widest = Math.max(
    0,
    ...diagram.edges.flatMap((edge, index) =>
      edge.label === undefined || (edge.from !== hubId && edge.to !== hubId) ? [] : [labelBox(edge.label, { x: 0, y: 0 }, labelSize(layout, index) ?? wrappedSize(edge.label, undefined)).width]
    )
  )
  const loose = Track.place({
    track: layout.track,
    sizes: diagram.nodes.map(size),
    order: sections.flatMap((section) => section.nodes),
    hub,
    start: layout.start ?? 0,
    gap: layout.gap ?? ALONG.gap,
    spoke: Math.max(ALONG.spoke, widest === 0 ? 0 : widest + 2 * Geometry.ARROW.length + 16)
  })
  const looseFrames = framesAround(checked, loose)
  const bounds = Geometry.union([...loose, ...looseFrames.map(({ box }) => box)])
  const shift = (box: Box): Box => ({ ...box, x: box.x - bounds.x + margin, y: box.y - bounds.y + margin })
  const boxes = loose.map(shift)
  return {
    diagram,
    arrangement: layout.type,
    width: bounds.width + margin * 2,
    height: bounds.height + margin * 2,
    nodes: diagram.nodes.map((node, index) => ({ node, index, box: boxes[index] ?? NOWHERE })),
    edges: lines === false ? [] : straightEdges(checked, boxes),
    headers: [],
    bands: [],
    dividers: [],
    groups: looseFrames.map((frame) => ({ ...frame, box: shift(frame.box) })),
    route: lines === false ? Option.none() : routeFor(checked, boxes),
    order: sections
  }
}

/** The along layout as the diagram's data says it: its own where it names one, else a row with the options every layout shares. */
const specOf = (layout: LayoutSpec | undefined): AlongLayout => (layout?.type === "along" ? layout : { type: "along", track: "right", ...commonOf(layout) })

/** Along as an algorithm: the nodes along the diagram's track, each at its size or the least the drawing gives. */
export const algorithm: Algorithm.Graph = {
  family: "graph",
  name: "along",
  place: (checked, placing) => placementOf(placed(checked, withSizes(specOf(checked.diagram.layout), placing.sizes), placing.lines))
}
