/**
 * The manual engine, a free layout's: every node in a grid, in the graph's order, and a pinned part where it is pinned
 * (on one axis or both). The grid is laid over every node, pinned or not, so pinning one moves no other: a node a drag
 * drops on a free chart is pinned there, and the rest keep the places the grid gave them. Honours Pin and Size.
 */
import * as Array from "effect/Array"
import type * as Layout from "../layoutTypes.ts"
import * as P from "../place.ts"

const place = (graph: Layout.Graph, spacing: Layout.Spacing): Layout.Placed => {
  const n = graph.nodes.length
  const index = P.indexOf(graph)
  const size = P.sizes(graph, index)
  const x = new Float64Array(n)
  const y = new Float64Array(n)
  const pins = P.pinsOf(graph)
  const cols = Math.max(1, Math.ceil(Math.sqrt(n)))
  // Each cell holds the largest node, pinned or not, so a pin changes no cell.
  const cw = Array.reduce(size.w, 0, (m, w) => Math.max(m, w)) + spacing.node
  const ch = Array.reduce(size.h, 0, (m, h) => Math.max(m, h)) + spacing.rank
  Array.forEach(graph.nodes, (node, i) => {
    const pin = pins.get(node.id)
    x[i] = pin?.x ?? (i % cols) * cw + P.v(size.w, i) / 2
    y[i] = pin?.y ?? Math.floor(i / cols) * ch + P.v(size.h, i) / 2
  })
  return P.finishPlaced(graph, index, x, y, size, [])
}

/** The flat manual engine; `Layout.manual` is this one run through the composer. */
export const manual: Layout.Engine = {
  name: "manual",
  honors: ["Pin", "Size", "Nudge"],
  run: /*#__PURE__*/ P.once("manual", place),
  resumable: /*#__PURE__*/ P.onceResumable("manual", place)
}
