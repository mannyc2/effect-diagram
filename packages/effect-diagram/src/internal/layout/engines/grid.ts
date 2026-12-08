/**
 * The grid engine, today's architecture placer ported. Every part takes a cell and every group a solid rectangle of
 * cells laid out innermost first. Lines with `Port` rules and `Align` rules drive relative cell placement; sets are
 * shelf-packed; columns and rows size to their parts plus group insets and captions; lines whose square route would
 * cross a part route along the inter-cell gaps with fewest turns. Honours Pin, Order, Align, Port, Group, Size.
 */
import * as Array from "effect/Array"
import type { Box4 } from "../geom.ts"
import type * as Layout from "../layoutTypes.ts"
import * as P from "../place.ts"
import { cellsOf, layoutTracks, treeOf } from "./grid/cells.ts"
import { byGaps, cornered, square, through } from "./grid/wires.ts"

const place = (graph: Layout.Graph, spacing: Layout.Spacing): Layout.Placed => {
  if (graph.nodes.length === 0) return P.empty(graph)
  const index = P.indexOf(graph)
  const [t, size] = [treeOf(graph, index), P.sizes(graph, index)]
  const { cOf, colW, ins, pad, rOf, rowH, span, turn, unmet, X, Y } = layoutTracks(
    graph,
    index,
    t,
    size,
    spacing,
    cellsOf(t)
  )
  const px = Float64Array.from(graph.nodes, (_, i) => P.v(X, cOf(i)) + P.v(colW, cOf(i)) / 2)
  const py = Float64Array.from(graph.nodes, (_, i) => P.v(Y, rOf(i)) + P.v(size.h, i) / 2)
  const groups = new Float64Array(t.G * 4)
  Array.forEach(graph.groups, (_, g) => {
    const [c0, c1, r0, r1] = span(g)
    const [x0, y0] = [P.v(X, c0) - P.v(ins[0], g), P.v(Y, r0) - P.v(ins[2], g)]
    groups.set([
      x0,
      y0,
      P.v(X, c1) + P.v(colW, c1) + P.v(ins[1], g) - x0,
      P.v(Y, r1) + P.v(rowH, r1) + P.v(ins[3], g) - y0
    ], g * 4)
  })
  const dirOf = (i: number) => t.directionOf(P.v(t.up, i))
  const routes = P.routeAll(graph, index, px, py, size.w, size.h, undefined, dirOf)
  const gapLines = (at: Float64Array, ext: Float64Array, before: Float64Array, after: Float64Array, gap: number) => {
    const out = new Float64Array(at.length + 1)
    out[0] = P.v(at, 0) - P.v(before, 0) - gap / 2
    for (let c = 1; c < at.length; c++) {
      out[c] = (P.v(at, c - 1) + P.v(ext, c - 1) + P.v(after, c - 1) + P.v(at, c) - P.v(before, c)) / 2
    }
    out[at.length] = P.v(at, at.length - 1) + P.v(ext, at.length - 1) + P.v(after, at.length - 1) + gap / 2
    return out
  }
  const [gx, gy] = [gapLines(X, colW, pad[0], pad[1], spacing.node), gapLines(Y, rowH, pad[2], pad[3], spacing.rank)]
  const captions = Array.flatMap(graph.groups, (g, i): Array<Box4> => {
    const [c0, , r0] = span(i)
    const [x0, y0] = [P.v(X, c0) - P.v(ins[0], i), P.v(Y, r0) - P.v(ins[2], i)]
    return g.label === undefined ? [] : [[x0, y0, x0 + g.padding + g.label.width + 8, y0 + g.padding + g.label.height]]
  })
  const boxes = Array.map(graph.nodes, (_, i): Box4 => {
    const [hw, top] = [P.v(size.w, i) / 2, P.v(py, i) - P.v(size.h, i) / 2]
    return [P.v(px, i) - hw, top, P.v(px, i) + hw, top + P.v(size.h, i)]
  })
  const sides = P.portSides(graph)
  Array.forEach(graph.edges, (e, k) => {
    const [a, b] = [index.get(e.from), index.get(e.to)]
    if (a === undefined || b === undefined || a === b) return
    const end = (i: number, o: number, which: string): P.End =>
      P.portEnd(
        P.v(px, i),
        P.v(py, i),
        P.v(size.w, i),
        P.v(size.h, i),
        P.v(px, o),
        P.v(py, o),
        sides.get(`${e.id}\u0000${which}`),
        dirOf(i)
      )
    const [s, tEnd] = [end(a, b, "from"), end(b, a, "to")]
    const simple = square(s, tEnd)
    if (!Array.some(simple, (p, j) => j > 0 && through(simple[j - 1] ?? p, p, boxes))) return
    const way = byGaps(s, tEnd, [[cOf(a), rOf(a)], [cOf(b), rOf(b)]], { captions, gx, gy }, turn)
    if (way !== undefined) routes[k] = cornered(way)
  })
  unmet.push(...P.misaligned(graph, index, px, py, size))
  for (const [id, pin] of P.pinsOf(graph)) {
    const i = index.get(id) ?? -1
    const off = (at: number | undefined, p: Float64Array) =>
      i >= 0 && at !== undefined && Math.abs(P.v(p, i) - at) > 0.5
    if (!unmet.includes(pin) && (off(pin.x, px) || off(pin.y, py))) unmet.push(pin)
  }
  const [C, R] = [colW.length - 1, rowH.length - 1]
  return {
    width: P.v(X, C) + P.v(colW, C) + P.v(pad[1], C),
    height: P.v(Y, R) + P.v(rowH, R) + P.v(pad[3], R),
    x: px,
    y: py,
    routes,
    groups,
    unmet
  }
}

/** The grid engine; `Layout.grid` is this one run through the composer, which hands it the groups whole. */
export const grid: Layout.Engine = {
  name: "grid",
  honors: ["Pin", "Order", "Align", "Port", "Group", "Size", "Nudge"],
  run: (graph, spacing) => P.once(graph, () => place(graph, spacing))
}
