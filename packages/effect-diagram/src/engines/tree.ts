/**
 * The tree engine for one flat level: tidy trees along LR/RL (both sides of a root when `Port` says `before`) and
 * indented outlines along TB/BT. Honours Order, Port and Size; the composer adds Group, the drawing Nudge.
 */
import * as P from "../internal/place.ts"
import type * as Layout from "../Layout.ts"

const place = (graph: Layout.Graph, spacing: Layout.Spacing): Layout.Placed => {
  const n = graph.nodes.length
  if (n === 0) return P.empty(graph)
  const index = P.indexOf(graph)
  const [{ h, w }, ports, [fx, fy]] = [
    P.sizes(graph, index),
    P.portSides(graph),
    P.sideVector("after", graph.direction)
  ]
  const [outline, { node: gap, rank }] = [fy !== 0, spacing]
  const [parent, via, side, depth] = [
    new Int32Array(n).fill(-1),
    new Int32Array(n).fill(-1),
    new Int8Array(n).fill(1),
    new Int32Array(n)
  ]
  const [kids, roots, pre] = [
    Array.from({ length: n }, (): Array<number> => []),
    new Array<number>(),
    new Array<number>()
  ]
  const buildForest = () => {
    graph.edges.forEach((e, k) => {
      const [a = -1, b = -1] = [index.get(e.from), index.get(e.to)]
      if (a < 0 || b < 0 || a === b || P.v(parent, b) !== -1) return
      for (let q = a; q !== -1; q = P.v(parent, q)) if (q === b) return
      ;[parent[b], via[b]] = [a, k]
    })
    for (const i of P.ordered(graph, index)) (P.v(parent, i) < 0 ? roots : kids[P.v(parent, i)] ?? []).push(i)
    for (const stack = [...roots].reverse(); stack.length > 0;) {
      const i = stack.pop() ?? 0
      pre.push(i)
      const p = P.v(parent, i)
      const port = ports.get(`${graph.edges[P.v(via, i)]?.id}\u0000from`)
      const [px, py] = port === undefined ? [0, 0] : P.sideVector(port, graph.direction)
      const along = px * fx + py * fy
      side[i] = along !== 0 ? Math.sign(along) : p < 0 ? 1 : P.v(side, p)
      depth[i] = p < 0 ? 0 : P.v(depth, p) + 1
      stack.push(...[...(kids[i] ?? [])].reverse())
    }
  }
  buildForest()
  const [x, y] = [new Float64Array(n), new Float64Array(n)]
  const layoutTidy = () => {
    const [ext, mid, rel] = [new Float64Array(n), new Float64Array(n), new Float64Array(n)]
    for (let k = pre.length - 1; k >= 0; k--) {
      const i = P.v(pre, k)
      let [top, bottom] = [-P.v(h, i) / 2, P.v(h, i) / 2]
      for (const s of [1, -1]) {
        const list = (kids[i] ?? []).filter((c) => side[c] === s)
        let [at, last] = [0, 0]
        list.forEach((c, j) => {
          const next = list[j + 1]
          rel[c] = at
          last = next === undefined ? 0 : (kids[c]?.length ?? 0) + (kids[next]?.length ?? 0) > 0 ? 2 * gap : gap
          at += P.v(ext, c) + last
        })
        const [a = -1, b = -1] = [list[0], list.at(-1)]
        if (a < 0) continue
        const centre = (P.v(rel, a) + P.v(mid, a) + P.v(rel, b) + P.v(mid, b)) / 2
        for (const c of list) rel[c] = P.v(rel, c) - centre
        ;[top, bottom] = [Math.min(top, -centre), Math.max(bottom, at - last - centre)]
      }
      ;[ext[i], mid[i]] = [bottom - top, -top]
    }
    let band = 0
    for (const r of roots) [y[r], band] = [band + P.v(mid, r), band + P.v(ext, r) + 2 * gap]
    for (const i of pre) {
      for (const c of kids[i] ?? []) {
        y[c] = P.v(y, i) + P.v(rel, c) + P.v(mid, c)
        x[c] = P.v(x, i) + P.v(side, c) * (P.v(w, i) / 2 + (P.v(parent, i) < 0 ? rank * 1.5 : rank) + P.v(w, c) / 2)
      }
    }
  }
  if (outline) {
    let row = 0
    for (const i of pre) {
      if (P.v(depth, i) <= 1 && row > 0) row += gap
      ;[x[i], y[i], row] = [P.v(depth, i) * rank + P.v(w, i) / 2, row + P.v(h, i) / 2, row + P.v(h, i) + gap]
    }
  } else layoutTidy()
  for (let i = 0; i < n; i++) {
    if (fx < 0) x[i] = -P.v(x, i)
    if (fy < 0) y[i] = -P.v(y, i)
  }
  const [width, height] = [P.shiftToOrigin(x, w), P.shiftToOrigin(y, h)]
  const routeTree = () => {
    const own = (c: number, id = graph.edges[P.v(via, c)]?.id) =>
      P.v(parent, c) >= 0 && !ports.has(`${id}\u0000from`) && !ports.has(`${id}\u0000to`)
    const mine = new Set(Array.from({ length: n }, (_, c) => c).filter((c) => own(c)).map((c) => P.v(via, c)))
    const routes = P.routeAll(graph, index, x, y, w, h, (k) => !mine.has(k))
    const at = (i: number, vx: number, vy: number): P.End => [
      P.v(x, i) + (vx * P.v(w, i)) / 2,
      P.v(y, i) + (vy * P.v(h, i)) / 2,
      vx,
      vy
    ]
    for (let c = 0; c < n; c++) {
      if (!own(c)) continue
      const [p, k] = [P.v(parent, c), P.v(via, c)]
      if (!outline) {
        const s = P.v(side, c) * fx
        routes[k] = P.link(at(p, s, 0), at(c, -s, 0))
        continue
      }
      const [sx, sy] = [P.v(x, p) - P.v(w, p) / 2 + Math.min(rank / 2, P.v(w, p) / 2), P.v(y, p) + (fy * P.v(h, p)) / 2]
      const [ex, ey] = [P.v(x, c) - P.v(w, c) / 2, P.v(y, c)]
      const bend = Math.min(8, (ex - sx) / 2, Math.abs(ey - sy) / 2)
      const [ty, k1, mx, s1] = [ey - fy * bend, bend * 0.45, sx + bend, sy + fy]
      const out = [sx, sy, sx, sy, sx, s1, sx, s1, sx, s1, sx, ty, sx, ty, sx, ty + fy * k1, mx - k1, ey, mx, ey]
      out.push(mx + (ex - mx) / 3, ey, mx + (2 * (ex - mx)) / 3, ey, ex, ey)
      routes[k] = Float64Array.from(out)
    }
    return routes
  }
  return { width, height, x, y, routes: routeTree(), groups: P.NONE, unmet: [] }
}

/** The flat tree engine; `Layout.tree` is this one run through the composer. */
export const tree: Layout.Engine = {
  name: "tree",
  honors: ["Order", "Port", "Group", "Size", "Nudge"],
  run: (graph, spacing) => P.once(graph, () => place(graph, spacing))
}
