/**
 * The grid engine for one flat level: rows and columns in input order (`Order` rules first), about as many columns
 * as rows. Honours Pin (to the nearest cell; a taken cell leaves the pin unmet), Order, Align (checked), Port and
 * Size; the composer adds groups.
 */
import { empty, finishPlaced, indexOf, misaligned, once, ordered, pinsOf, sizes } from "../internal/place.ts"
import type * as Layout from "../Layout.ts"

const clamp = (v: number, count: number): number => Math.min(count - 1, Math.max(0, v))

const place = (graph: Layout.Graph, spacing: Layout.Spacing): Layout.Placed => {
  const n = graph.nodes.length
  if (n === 0) return empty(graph)
  const index = indexOf(graph)
  const size = sizes(graph, index)
  const tb = graph.direction === "TB" || graph.direction === "BT"
  const cols = Math.max(1, Math.ceil(Math.sqrt(n)))
  const rows = Math.ceil(n / cols)
  const cw = Math.max(...size.w) + spacing.node
  const ch = Math.max(...size.h) + spacing.rank
  const owner = new Int32Array(rows * cols).fill(-1)
  const unmet: Array<Layout.Rule> = []
  for (const [id, pin] of pinsOf(graph)) {
    const i = index.get(id)
    if (i === undefined) continue
    const c = clamp(Math.floor((pin.x ?? cw / 2) / cw), cols)
    const r = clamp(Math.floor((pin.y ?? ch / 2) / ch), rows)
    const cell = tb ? r * cols + c : c * rows + r
    if (owner[cell] === -1) owner[cell] = i
    else unmet.push(pin)
  }
  let next = 0
  for (const i of ordered(graph, index)) {
    if (owner.includes(i)) continue
    while (next < owner.length && owner[next] !== -1) next++
    owner[next] = i
  }
  const x = new Float64Array(n)
  const y = new Float64Array(n)
  owner.forEach((i, cell) => {
    if (i < 0) return
    const [r, c] = tb ? [Math.floor(cell / cols), cell % cols] : [cell % rows, Math.floor(cell / rows)]
    x[i] = (graph.direction === "RL" ? cols - 1 - c : c) * cw + cw / 2 - spacing.node / 2
    y[i] = (graph.direction === "BT" ? rows - 1 - r : r) * ch + ch / 2 - spacing.rank / 2
  })
  unmet.push(...misaligned(graph, index, x, y))
  return finishPlaced(graph, index, x, y, size, unmet)
}

/** The flat grid engine; `Layout.grid` is this one run through the composer. */
export const grid: Layout.Engine = {
  name: "grid",
  honors: ["Pin", "Order", "Align", "Port", "Group", "Size", "Nudge"],
  run: (graph, spacing) => once(graph, () => place(graph, spacing))
}
