/**
 * The tree engine for one flat level: trees and mind maps. A node's parent is the first line into it that closes no
 * loop; nodes without one are roots, set one after another in node order with `Order` rules applied, which order
 * children too. LR and RL grow each tree along the flow as a tidy tree, each parent centred on its first and last
 * child; a tree line whose `from` end a `Port` rule puts on the `before` side grows its child and the child's subtree
 * against the flow (`after` grows it along), so a mind map grows on both sides of its root. TB and BT set each tree
 * out as an indented outline, one node a row, each depth `spacing.rank` further in. Tree lines run side to side, or
 * down a trunk and round an elbow in an outline; a line with a `Port` rule, and every other line, joins its sides.
 * Honours Order, Port and Size; the composer adds Group, the drawing Nudge.
 */
import {
  empty,
  type End,
  indexOf,
  link,
  once,
  ordered,
  portSides,
  routeAll,
  sideVector,
  sizes
} from "../internal/place.ts"
import type * as Layout from "../Layout.ts"

const v = (a: ArrayLike<number>, i: number): number => a[i] ?? 0

const place = (graph: Layout.Graph, spacing: Layout.Spacing): Layout.Placed => {
  const n = graph.nodes.length
  if (n === 0) return empty(graph)
  const { direction: dir, edges } = graph
  const index = indexOf(graph)
  const { h, w } = sizes(graph, index)
  const ports = portSides(graph)
  const [fx, fy] = sideVector("after", dir)
  const outline = fy !== 0
  // Parents: the first line into a node that closes no loop.
  const parent = new Int32Array(n).fill(-1)
  const via = new Int32Array(n).fill(-1)
  edges.forEach((e, k) => {
    const [a = -1, b = -1] = [index.get(e.from), index.get(e.to)]
    if (a < 0 || b < 0 || a === b || v(parent, b) !== -1) return
    for (let q = a; q !== -1; q = v(parent, q)) if (q === b) return
    parent[b] = a
    via[b] = k
  })
  const kids: Array<Array<number>> = Array.from({ length: n }, () => [])
  const roots: Array<number> = []
  for (const i of ordered(graph, index)) (v(parent, i) < 0 ? roots : kids[v(parent, i)] ?? []).push(i)
  // Preorder, root by root; along the flow (1) or against it (-1), a child following its parent unless a port says.
  const pre: Array<number> = []
  const side = new Int8Array(n).fill(1)
  const depth = new Int32Array(n)
  for (const stack = [...roots].reverse(); stack.length > 0;) {
    const i = stack.pop() ?? 0
    pre.push(i)
    const p = v(parent, i)
    const port = ports.get(`${edges[v(via, i)]?.id}\u0000from`)
    const [px, py] = port === undefined ? [0, 0] : sideVector(port, dir)
    const along = px * fx + py * fy
    side[i] = along !== 0 ? Math.sign(along) : p < 0 ? 1 : v(side, p)
    depth[i] = p < 0 ? 0 : v(depth, p) + 1
    stack.push(...[...(kids[i] ?? [])].reverse())
  }
  const x = new Float64Array(n)
  const y = new Float64Array(n)
  const { node: gap, rank } = spacing
  if (outline) {
    let row = 0
    for (const i of pre) {
      if (v(depth, i) <= 1 && row > 0) row += gap
      x[i] = v(depth, i) * rank + v(w, i) / 2
      y[i] = row + v(h, i) / 2
      row += v(h, i) + gap
    }
  } else {
    // Each node's band across the flow: its extent, and its centre's offset from the band's top.
    const ext = new Float64Array(n)
    const mid = new Float64Array(n)
    const rel = new Float64Array(n)
    for (let k = pre.length - 1; k >= 0; k--) {
      const i = pre[k] ?? 0
      let [top, bottom] = [-v(h, i) / 2, v(h, i) / 2]
      for (const s of [1, -1]) {
        const list = (kids[i] ?? []).filter((c) => side[c] === s)
        let [at, last] = [0, 0]
        list.forEach((c, j) => {
          const next = list[j + 1]
          rel[c] = at
          last = next === undefined ? 0 : (kids[c]?.length ?? 0) + (kids[next]?.length ?? 0) > 0 ? 2 * gap : gap
          at += v(ext, c) + last
        })
        const [a = -1, b = -1] = [list[0], list.at(-1)]
        if (a < 0) continue
        const centre = (v(rel, a) + v(mid, a) + v(rel, b) + v(mid, b)) / 2
        for (const c of list) rel[c] = v(rel, c) - centre
        top = Math.min(top, -centre)
        bottom = Math.max(bottom, at - last - centre)
      }
      ext[i] = bottom - top
      mid[i] = -top
    }
    let band = 0
    for (const r of roots) {
      y[r] = band + v(mid, r)
      band += v(ext, r) + 2 * gap
    }
    for (const i of pre) {
      for (const c of kids[i] ?? []) {
        y[c] = v(y, i) + v(rel, c) + v(mid, c)
        x[c] = v(x, i) + v(side, c) * (v(w, i) / 2 + (v(parent, i) < 0 ? rank * 1.5 : rank) + v(w, c) / 2)
      }
    }
  }
  // Flow-relative to fixed: LR keeps x, RL mirrors it; TB keeps y, BT mirrors it. Then from the origin.
  let [minX, minY, width, height] = [Infinity, Infinity, 0, 0]
  for (let i = 0; i < n; i++) {
    if (fx < 0) x[i] = -v(x, i)
    if (fy < 0) y[i] = -v(y, i)
    minX = Math.min(minX, v(x, i) - v(w, i) / 2)
    minY = Math.min(minY, v(y, i) - v(h, i) / 2)
  }
  for (let i = 0; i < n; i++) {
    x[i] = v(x, i) - minX
    y[i] = v(y, i) - minY
    width = Math.max(width, v(x, i) + v(w, i) / 2)
    height = Math.max(height, v(y, i) + v(h, i) / 2)
  }
  // A node's line from its parent with no port is the tree's own, routed below; `routeAll` routes the rest.
  const own = (c: number, id = edges[v(via, c)]?.id) =>
    v(parent, c) >= 0 && !ports.has(`${id}\u0000from`) && !ports.has(`${id}\u0000to`)
  const mine = new Set(Array.from({ length: n }, (_, c) => c).filter((c) => own(c)).map((c) => v(via, c)))
  const routes = routeAll(graph, index, x, y, w, h, (k) => !mine.has(k))
  const at = (i: number, [vx, vy]: readonly [number, number]): End => [
    v(x, i) + (vx * v(w, i)) / 2,
    v(y, i) + (vy * v(h, i)) / 2,
    vx,
    vy
  ]
  for (let c = 0; c < n; c++) {
    const [p, k] = [v(parent, c), v(via, c)]
    if (!own(c)) continue
    if (!outline) {
      const s = v(side, c) * fx
      routes[k] = link(at(p, [s, 0]), at(c, [-s, 0]))
      continue
    }
    // Down the parent's trunk, round an elbow, and across to the child's start. The trunk starts with a 1 px stub, so
    // a drawing that trims the start to a round outline keeps the trunk straight.
    const [sx, sy] = [v(x, p) - v(w, p) / 2 + Math.min(rank / 2, v(w, p) / 2), v(y, p) + (fy * v(h, p)) / 2]
    const [ex, ey] = [v(x, c) - v(w, c) / 2, v(y, c)]
    const bend = Math.min(8, (ex - sx) / 2, Math.abs(ey - sy) / 2)
    const [ty, k1, mx, s1] = [ey - fy * bend, bend * 0.45, sx + bend, sy + fy]
    // The stub and the trunk keep their handles on their ends; the run to the child keeps thirds, for a head.
    const out = [sx, sy, sx, sy, sx, s1, sx, s1, sx, s1, sx, ty, sx, ty, sx, ty + fy * k1, mx - k1, ey, mx, ey]
    out.push(mx + (ex - mx) / 3, ey, mx + (2 * (ex - mx)) / 3, ey, ex, ey)
    routes[k] = Float64Array.from(out)
  }
  return { width, height, x, y, routes, groups: new Float64Array(0), unmet: [] }
}

/** The flat tree engine; `Layout.tree` is this one run through the composer. */
export const tree: Layout.Engine = {
  name: "tree",
  honors: ["Order", "Port", "Group", "Size", "Nudge"],
  run: (graph, spacing) => once(graph, () => place(graph, spacing))
}
