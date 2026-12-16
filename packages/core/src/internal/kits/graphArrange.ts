/**
 * Between measuring and painting: what a type settles once its parts are measured (`Arranged`), applied before
 * layout, and the engine's places after it: from the margin and below the title, nudged, with repeated pairs bowed
 * apart and line ends clipped to outlines that are not boxes.
 */
import type * as Layout from "@effect-diagram/layout/Layout"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import type { Box } from "./dodge.ts"
import {
  across,
  along,
  CIRCLE,
  DOTS,
  FLAT,
  flatten,
  once,
  parse,
  type Pt,
  restyle,
  SQUARE,
  v
} from "./graphGeometry.ts"
import type { Prep } from "./graphPrepare.ts"
/** What a type settles once its parts are measured, before layout: sizes to grow nodes to, and rules by part key. */
export interface Arranged {
  /** Sizes to grow nodes to, by part key; a node never shrinks. */
  readonly sizes?: ReadonlyMap<string, readonly [number, number]> | undefined
  /** Layout rules by part key, ahead of the author's. */
  readonly rules?: ReadonlyArray<Layout.Rule> | undefined
}

/** Each node grown to at least the size `a` gives it, and `a`'s rules ahead of the author's. */
export const arranged = (p: Prep, a: Arranged): Prep => {
  const nodes = Array.map(p.nodes, (n) => {
    const [w, h] = a.sizes?.get(n.key) ?? [0, 0]
    return w > n.w || h > n.h ? { ...n, w: Math.max(n.w, w), h: Math.max(n.h, h) } : n
  })
  const sized = Array.map(
    p.graph.nodes,
    (g, i) => ({ ...g, width: nodes[i]?.w ?? g.width, height: nodes[i]?.h ?? g.height })
  )
  return { ...p, nodes, graph: { ...p.graph, nodes: sized, rules: [...(a.rules ?? []), ...p.graph.rules] } }
}

/**
 * The engine's places from the margin and below the title, nudged, with repeated pairs bowed apart and line ends
 * clipped to non-rectangular outlines.
 */
export const place = (p: Prep, placed: Layout.Placed) => {
  const { nodes, edges, groups, pathOf, margin: ox, top: oy } = p
  const shift = (q: number, i: number) => q + (i % 2 === 0 ? ox : oy)
  const x = Float64Array.from(placed.x, (q) => q + ox)
  const y = Float64Array.from(placed.y, (q) => q + oy)
  const labels = Float64Array.from(placed.labels ?? [], shift)
  const index = new Map(Array.map(nodes, (n, i) => [n.key, i] as const))
  const gIndex = new Map(Array.map(groups, (g, i) => [g.key, i] as const))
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
  const boxOf = (key: string): Box | undefined => {
    const i = index.get(key)
    const n = i === undefined ? undefined : nodes[i]
    if (i !== undefined && n !== undefined) return [v(x, i) - n.w / 2, v(y, i) - n.h / 2, n.w, n.h]
    const g = gIndex.get(key)
    const G = placed.groups
    return g === undefined ? undefined : [v(G, g * 4) + ox, v(G, g * 4 + 1) + oy, v(G, g * 4 + 2), v(G, g * 4 + 3)]
  }
  // A repeated pair bows aside so each line shows, and gets its own label place.
  // Only a line the engine laid over an earlier one of its pair (straight-line engines) moves.
  const pairs = new Map<string, Array<Pt>>()
  const lone = (k: number, e = edges[k], r = routes[k]) =>
    r === undefined || r.length < 8 || e === undefined || e.from === e.to
      ? undefined
      : Array.join([e.from, e.to].sort(), " ")
  // A pair's middles are found only when it is repeated: seen at an earlier line.
  const seen = new Set<string>()
  const repeated = new Set<string>()
  for (let k = 0; k < edges.length; k++) {
    const pair = lone(k)
    if (pair !== undefined) (seen.has(pair) ? repeated : seen).add(pair)
  }
  Array.forEach(edges, (_, k) => {
    const r = routes[k]
    const pair = lone(k)
    if (r === undefined || pair === undefined || !repeated.has(pair)) return
    const mids = pairs.get(pair) ?? []
    const [mx, my] = along(r, 0.5)
    const n = Array.countBy(mids, ([qx, qy]) => Math.hypot(qx - mx, qy - my) < 6)
    pairs.set(pair, [...mids, [mx, my]])
    if (n === 0) return
    const ax = v(r, 0)
    const ay = v(r, 1)
    const bx = v(r, r.length - 2)
    const by = v(r, r.length - 1)
    const len = Math.hypot(bx - ax, by - ay) || 1
    const off = Math.ceil(n / 2) * 14 * (n % 2 === 1 ? 1 : -1)
    for (let j = 2; j < r.length - 2; j += 2) {
      r[j] = v(r, j) + (-(by - ay) / len) * off
      r[j + 1] = v(r, j + 1) + ((bx - ax) / len) * off
    }
    labels[k * 2] = NaN
  })
  // Ends on the outline: a line meeting a non-rectangular shape stops at its border.
  const outlines = new Map<number, Array<number> | undefined>()
  const outlineOf = (i: number) => {
    if (outlines.has(i)) return outlines.get(i)
    const n = nodes[i]
    let out: Array<number> | undefined
    if (n !== undefined && !SQUARE.includes(n.shape) && !DOTS.includes(n.shape) && !(n.figure && n.label !== "")) {
      const d = n.shape === "circle" || n.shape === "dbl-circ" ? CIRCLE : pathOf(n.shape)
      const pts = once(FLAT, d, () => flatten(parse(d)[0]?.points ?? []))
      const bx = v(x, i) - n.w / 2
      const by = v(y, i) - n.h / 2
      out = Array.map(pts, (q, j) => (j % 2 === 0 ? bx + q * n.w : by + q * n.h))
    }
    return outlines.set(i, out).get(i)
  }
  const clip = (r: Array<number>, end: boolean, key: string) => {
    const i = index.get(key)
    const poly = i === undefined ? undefined : outlineOf(i)
    if (poly === undefined || i === undefined || r.length < 4) return
    const [ex, ey] = end ? [v(r, r.length - 2), v(r, r.length - 1)] : [v(r, 0), v(r, 1)]
    const cx = v(x, i)
    const cy = v(y, i)
    let best = Infinity
    for (let j = 0; j + 3 < poly.length; j += 2) {
      const ax = v(poly, j)
      const ay = v(poly, j + 1)
      const bx = v(poly, j + 2)
      const by = v(poly, j + 3)
      const den = (ex - cx) * (by - ay) - (ey - cy) * (bx - ax)
      if (den === 0) continue
      const t = ((ax - cx) * (by - ay) - (ay - cy) * (bx - ax)) / den
      const u = ((ax - cx) * (ey - cy) - (ay - cy) * (ex - cx)) / den
      // pattern-exception: PAT-04 — for every side of the shape a line ends at, for every line (bench: corpus draw 1.110 with effect/Number on this and the other per-call paths, 0.977 native, A/A 1.004)
      // oxlint-disable-next-line effecttsgo/prefer-effect-number
      if (u >= 0 && u <= 1 && t > 0 && t < best) best = t
    }
    if (best === Infinity || best >= 1) return
    moveEnd(r, end ? [r.length - 2, r.length - 4] : [0, 2], (cx + (ex - cx) * best) - ex, (cy + (ey - cy) * best) - ey)
  }
  return { placed, x, y, labels, routes, boxOf, clip }
}

export type Placed = ReturnType<typeof place>
