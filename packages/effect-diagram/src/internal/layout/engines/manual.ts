/**
 * The manual engine: pinned parts where they are pinned (one axis or both), the rest in a grid to the right of
 * them. Honours Pin and Size.
 */
import * as Array from "effect/Array"
import type * as Layout from "../layoutTypes.ts"
import * as P from "../place.ts"

const place = (graph: Layout.Graph, spacing: Layout.Spacing): Layout.Placed => {
  const [n, index] = [graph.nodes.length, P.indexOf(graph)]
  const size = P.sizes(graph, index)
  const [x, y, pins] = [new Float64Array(n).fill(NaN), new Float64Array(n).fill(NaN), P.pinsOf(graph)]
  let right = 0
  Array.forEach(graph.nodes, (node, i) => {
    const pin = pins.get(node.id)
    if (pin?.x !== undefined) [x[i], right] = [pin.x, Math.max(right, pin.x + P.v(size.w, i) / 2)]
    if (pin?.y !== undefined) y[i] = pin.y
  })
  const loose = Array.filter(
    Array.map(graph.nodes, (_, i) => i),
    (i) => Number.isNaN(x[i] ?? NaN) || Number.isNaN(y[i] ?? NaN)
  )
  const cols = Math.max(1, Math.ceil(Math.sqrt(loose.length)))
  const [cw, ch] = [
    Math.max(0, ...Array.map(loose, (i) => P.v(size.w, i))) + spacing.node,
    Math.max(0, ...Array.map(loose, (i) => P.v(size.h, i))) + spacing.rank
  ]
  const left = right > 0 ? right + spacing.node : 0
  Array.forEach(loose, (i, k) => {
    if (Number.isNaN(x[i] ?? NaN)) x[i] = left + (k % cols) * cw + P.v(size.w, i) / 2
    if (Number.isNaN(y[i] ?? NaN)) y[i] = Math.floor(k / cols) * ch + P.v(size.h, i) / 2
  })
  return P.finishPlaced(graph, index, x, y, size, [])
}

/** The flat manual engine; `Layout.manual` is this one run through the composer. */
export const manual: Layout.Engine = {
  name: "manual",
  honors: ["Pin", "Size", "Nudge"],
  run: (graph, spacing) => P.once(graph, () => place(graph, spacing))
}
