/**
 * The manual engine: pinned parts where they are pinned (one axis or both), the rest in a grid to the right of
 * them. Honours Pin and Size.
 */
import { finishPlaced, indexOf, once, pinsOf, sizes } from "../internal/place.ts"
import type * as Layout from "../Layout.ts"

const place = (graph: Layout.Graph, spacing: Layout.Spacing): Layout.Placed => {
  const n = graph.nodes.length
  const index = indexOf(graph)
  const size = sizes(graph, index)
  const { h, w } = size
  const x = new Float64Array(n).fill(NaN)
  const y = new Float64Array(n).fill(NaN)
  const pins = pinsOf(graph)
  graph.nodes.forEach((node, i) => {
    const pin = pins.get(node.id)
    if (pin?.x !== undefined) x[i] = pin.x
    if (pin?.y !== undefined) y[i] = pin.y
  })
  let right = 0
  for (let i = 0; i < n; i++) if (!Number.isNaN(x[i] ?? NaN)) right = Math.max(right, (x[i] ?? 0) + (w[i] ?? 0) / 2)
  const loose = graph.nodes.map((_, i) => i).filter((i) => Number.isNaN(x[i] ?? NaN) || Number.isNaN(y[i] ?? NaN))
  const cols = Math.max(1, Math.ceil(Math.sqrt(loose.length)))
  const cw = Math.max(0, ...loose.map((i) => w[i] ?? 0)) + spacing.node
  const ch = Math.max(0, ...loose.map((i) => h[i] ?? 0)) + spacing.rank
  const left = right > 0 ? right + spacing.node : 0
  loose.forEach((i, k) => {
    if (Number.isNaN(x[i] ?? NaN)) x[i] = left + (k % cols) * cw + (w[i] ?? 0) / 2
    if (Number.isNaN(y[i] ?? NaN)) y[i] = Math.floor(k / cols) * ch + (h[i] ?? 0) / 2
  })
  return finishPlaced(graph, index, x, y, size, [])
}

/** The flat manual engine; `Layout.manual` is this one run through the composer. */
export const manual: Layout.Engine = {
  name: "manual",
  honors: ["Pin", "Size", "Nudge"],
  run: (graph, spacing) => once(graph, () => place(graph, spacing))
}
