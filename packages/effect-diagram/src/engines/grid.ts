/**
 * The grid engine for one flat level: rows and columns in input order (`Order` rules first), about as many columns
 * as rows, each column as wide as its widest part and each row as tall as its tallest (so a large part, a nested
 * group often, widens its own column only). Honours Pin (to the nearest cell; a taken cell leaves the pin unmet), Order, Align (checked), Port and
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
  // A pin picks its cell as if every cell were the largest part's size.
  let cw = 0
  let ch = 0
  for (let i = 0; i < n; i++) {
    cw = Math.max(cw, (size.w[i] ?? 0) + spacing.node)
    ch = Math.max(ch, (size.h[i] ?? 0) + spacing.rank)
  }
  const owner = new Int32Array(rows * cols).fill(-1)
  const taken = new Uint8Array(n)
  const unmet: Array<Layout.Rule> = []
  for (const [id, pin] of pinsOf(graph)) {
    const i = index.get(id)
    if (i === undefined) continue
    const c = clamp(Math.floor((pin.x ?? cw / 2) / cw), cols)
    const r = clamp(Math.floor((pin.y ?? ch / 2) / ch), rows)
    const cell = tb ? r * cols + c : c * rows + r
    if (owner[cell] !== -1) {
      unmet.push(pin)
      continue
    }
    owner[cell] = i
    taken[i] = 1
  }
  let next = 0
  for (const i of ordered(graph, index)) {
    if (taken[i] === 1) continue
    while (next < owner.length && owner[next] !== -1) next++
    owner[next] = i
  }
  const rowOf = (cell: number) => (tb ? Math.floor(cell / cols) : cell % rows)
  const colOf = (cell: number) => (tb ? cell % cols : Math.floor(cell / rows))
  // Each column's width and each row's height from its parts (an empty one keeps the largest part's size).
  const colW = new Float64Array(cols)
  const rowH = new Float64Array(rows)
  for (let cell = 0; cell < owner.length; cell++) {
    const i = owner[cell] ?? -1
    if (i < 0) continue
    colW[colOf(cell)] = Math.max(colW[colOf(cell)] ?? 0, (size.w[i] ?? 0) + spacing.node)
    rowH[rowOf(cell)] = Math.max(rowH[rowOf(cell)] ?? 0, (size.h[i] ?? 0) + spacing.rank)
  }
  const colX = new Float64Array(cols)
  const rowY = new Float64Array(rows)
  for (let j = 0, at = 0; j < cols; j++) {
    const c = graph.direction === "RL" ? cols - 1 - j : j
    colX[c] = at
    at += colW[c] || cw
  }
  for (let j = 0, at = 0; j < rows; j++) {
    const r = graph.direction === "BT" ? rows - 1 - j : j
    rowY[r] = at
    at += rowH[r] || ch
  }
  const x = new Float64Array(n)
  const y = new Float64Array(n)
  for (let cell = 0; cell < owner.length; cell++) {
    const i = owner[cell] ?? -1
    if (i < 0) continue
    const c = colOf(cell)
    const r = rowOf(cell)
    x[i] = (colX[c] ?? 0) + ((colW[c] || cw) - spacing.node) / 2
    y[i] = (rowY[r] ?? 0) + ((rowH[r] || ch) - spacing.rank) / 2
  }
  unmet.push(...misaligned(graph, index, x, y))
  return finishPlaced(graph, index, x, y, size, unmet)
}

/** The flat grid engine; `Layout.grid` is this one run through the composer. */
export const grid: Layout.Engine = {
  name: "grid",
  honors: ["Pin", "Order", "Align", "Port", "Group", "Size", "Nudge"],
  run: (graph, spacing) => once(graph, () => place(graph, spacing))
}
