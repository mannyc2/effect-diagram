/**
 * Between measuring and painting: what a type settles once its parts are measured (`Arranged`), applied before
 * layout, and the engine's places after it: from the margin and below the title, nudged, with repeated pairs bowed
 * apart and line ends clipped to outlines that are not boxes.
 */
import * as Layout from "@effect-diagram/layout/Layout"
import * as Geometry from "@effect-diagram/scene/Geometry"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Record from "effect/Record"
import type { Box } from "./dodge.ts"
import { across, along, type Pt, restyle, v } from "./graphGeometry.ts"
import { edgeOf } from "./graphNode.ts"
import type { Prepared } from "./graphPrepare.ts"

/** What a type settles once its parts are measured, before layout: sizes to grow nodes to, and rules by part key. */
export interface Arranged {
  /** Sizes to grow nodes to, by part key; a node never shrinks. */
  readonly sizes?: ReadonlyMap<string, readonly [number, number]> | undefined
  /** Layout rules by part key, ahead of the author's; of one with the pointer `Layout.OWN` nothing is ever said. */
  readonly rules?: ReadonlyArray<Layout.Asked> | undefined
}

/** Each node grown to at least the size `a` gives it, and `a`'s rules ahead of the author's. */
export const arranged = (p: Prepared, a: Arranged): Prepared => {
  const nodes = Array.map(p.nodes, (n) => {
    const [w, h] = a.sizes?.get(n.key) ?? [0, 0]
    return w > n.w || h > n.h ? { ...n, w: Math.max(n.w, w), h: Math.max(n.h, h) } : n
  })
  const sized = Array.map(
    p.graph.nodes,
    (g, i) => ({ ...g, width: nodes[i]?.w ?? g.width, height: nodes[i]?.h ?? g.height })
  )
  const own = Array.map(a.rules ?? [], (r) => ({ ...r, pointer: r.pointer ?? Layout.RULES }))
  return { ...p, nodes, graph: { ...p.graph, nodes: sized, rules: [...own, ...p.graph.rules] } }
}

/**
 * The engine's places from the margin and below the title, nudged, with repeated pairs bowed apart and line ends
 * clipped to non-rectangular outlines.
 */
export const place = (p: Prepared, placed: Layout.Placed) => {
  const { nodes, edges, margin: ox, top: oy } = p
  const shift = (q: number, i: number) => q + (i % 2 === 0 ? ox : oy)
  const x = Float64Array.from(placed.x, (q) => q + ox)
  const y = Float64Array.from(placed.y, (q) => q + oy)
  const labels = Float64Array.from(placed.labels ?? [], shift)
  const index = new Map(Array.map(nodes, (n, i) => [n.key, i] as const))
  const moveEnd = (r: Array<number>, js: ReadonlyArray<number>, dx: number, dy: number) => {
    for (const j of js) {
      r[j] = v(r, j) + dx
      r[j + 1] = v(r, j + 1) + dy
    }
  }
  // A square line that meets a figure from the side meets the figure, not the box its words widen: at its middle.
  // (A curve that did would cut across the words under it.)
  const square = (p.settings.routes ?? p.m.curve) === "orthogonal"
  const meet = (r: Array<number>, end: boolean, key: string): Array<number> => {
    const i = index.get(key) ?? -1
    const n = nodes[i]
    const [j, k] = end ? [r.length - 2, r.length - 4] : [0, 2]
    const side = !square || n?.figure === undefined || n.label === "" || r.length < 8 ? undefined : n.figure
    if (side === undefined || !across(v(r, k), v(r, k + 1), v(r, j), v(r, j + 1))) return r
    const at = v(x, i) + (Number.sign(v(r, j) - v(x, i)) * side[0]) / 2
    moveEnd(r, [j, k], at - v(r, j), v(y, i) - (n?.h ?? 0) / 2 + side[1] / 2 - v(r, j + 1))
    return r
  }
  const routes = Array.map(placed.routes, (r, k) =>
    restyle(
      meet(meet(globalThis.Array.from(r, shift), false, edges[k]?.from ?? ""), true, edges[k]?.to ?? ""),
      p.settings.routes ?? p.m.curve,
      edges[k]?.from === edges[k]?.to || p.tb
    ))
  // Nudge, in em, after layout (no engine applies it): nodes move with their lines' ends, labels move alone.
  for (const { dx, dy, keys } of p.nudges) {
    for (const key of keys) {
      const i = index.get(key)
      if (i !== undefined) {
        x[i] = v(x, i) + dx
        y[i] = v(y, i) + dy
      }
      Array.forEach(edges, (e, k) => {
        const r = routes[k] ?? []
        if (e.key === key) {
          labels[k * 2] = v(labels, k * 2) + dx
          labels[k * 2 + 1] = v(labels, k * 2 + 1) + dy
        }
        if (r.length < 4) return
        if (e.from === key) moveEnd(r, [0, 2], dx, dy)
        if (e.to === key) moveEnd(r, [r.length - 4, r.length - 2], dx, dy)
      })
    }
  }
  /** The box of the group `i`. */
  const groupBox = (i: number): Box => {
    const [left, top, w, h] = Array.map([0, 1, 2, 3], (j) => v(placed.groups, i * 4 + j))
    return [(left ?? 0) + ox, (top ?? 0) + oy, w ?? 0, h ?? 0]
  }
  // A repeated pair bows aside so each line shows, and gets its own label place.
  // Only a line the engine laid over an earlier one of its pair (straight-line engines) moves.
  const lines = Array.flatMap(edges, ({ from, to }, k) => {
    const r = routes[k] ?? []
    return r.length < 8 || from === to ? [] : [{ r, k, pair: Array.join([from, to].sort(), " ") }]
  })
  for (const same of Record.values(Array.groupBy(lines, (l) => l.pair))) {
    if (same.length === 1) continue
    const middles: Array<Pt> = []
    for (const { k, r } of same) {
      const [mx, my] = along(r, 0.5)
      const n = Array.countBy(middles, ([qx, qy]) => Math.hypot(qx - mx, qy - my) < 6)
      middles.push([mx, my])
      if (n === 0) continue
      const dx = v(r, r.length - 2) - v(r, 0)
      const dy = v(r, r.length - 1) - v(r, 1)
      const off = (Math.ceil(n / 2) * 14 * (n % 2 === 1 ? 1 : -1)) / (Math.hypot(dx, dy) || 1)
      for (let j = 2; j < r.length - 2; j += 2) moveEnd(r, [j], -dy * off, dx * off)
      labels[k * 2] = NaN
    }
  }
  /** A line's end at a node moved to the node's outline, met on the way to its middle; its box holds a box's lines. */
  const clip = (r: Array<number>, end: boolean, key: string) => {
    const i = index.get(key) ?? -1
    const n = nodes[i]
    const outline = n && edgeOf(n, p.unit)
    if (n === undefined || outline === undefined || r.length < 4) return
    const [j, k] = end ? [r.length - 2, r.length - 4] : [0, 2]
    const dx = v(r, j) - v(x, i)
    const dy = v(r, j + 1) - v(y, i)
    // In the outline's own unit box, where the ray is as far along.
    const t = Geometry.rayRings(0.5, 0.5, dx / n.w, dy / n.h, [outline])
    if (t < 1) moveEnd(r, [j, k], dx * (t - 1), dy * (t - 1))
  }
  return { placed, x, y, labels, routes, groupBox, clip }
}

export type Placed = ReturnType<typeof place>
