/** Cross-group rerouting, obstacle-avoiding bracket detours, lane labels, group boxing, and end snapping. Plain. */
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as G from "./geom.ts"
import type * as Layout from "./layoutTypes.ts"
import * as P from "./place.ts"

export interface DetourCtx {
  readonly graph: Layout.Graph
  readonly edgeGap: number
  readonly nodeIx: ReadonlyMap<string, number>
  readonly groupIx: ReadonlyMap<string, number>
  readonly levelOfEdge: ReadonlyArray<string | undefined>
  readonly chainOf: (id: string) => ReadonlyArray<string>
  readonly repAt: (id: string, level: string) => string | undefined
  readonly directionOf: (g: string) => Layout.Direction
}
export interface DetourOut {
  readonly X: Float64Array
  readonly Y: Float64Array
  readonly G: Float64Array
  readonly routes: Array<Float64Array>
  readonly labels: Float64Array
}
interface Detour {
  readonly blocks: Obstacles
  readonly tb: boolean
  readonly s: number
  readonly u: number
  readonly start: number
  readonly end: number
  v0: number
  v1: number
}
type Leg = { readonly d: Detour; readonly atStart: boolean; readonly length: number }

const scanOut = (center: number, maxDist: number, ok: (at: number) => boolean): number | undefined => {
  if (ok(center)) return center
  for (let d = 4; d <= maxDist; d += 4) {
    if (ok(center + d)) return center + d
    if (ok(center - d)) return center - d
  }
  return undefined
}

export const growGraph = (
  b: G.Extent,
  nodes: Layout.Graph["nodes"],
  x: Float64Array,
  y: Float64Array,
  routes: ReadonlyArray<Float64Array>
): void => {
  for (let i = 0; i < nodes.length; i++) {
    const nd = nodes[i]
    if (nd !== undefined) G.growBox(b, P.v(x, i), P.v(y, i), nd.width, nd.height)
  }
  for (const r of routes) G.growPts(b, r)
}

export const boxOf = (k: DetourCtx, out: DetourOut, id: string): P.Box | undefined => {
  const ni = k.nodeIx.get(id)
  const node = k.graph.nodes[ni ?? -1]
  if (ni !== undefined && node !== undefined) return [P.v(out.X, ni), P.v(out.Y, ni), node.width, node.height]
  const gi = k.groupIx.get(id) ?? -1
  const [w, h] = [P.v(out.G, gi * 4 + 2), P.v(out.G, gi * 4 + 3)]
  return gi < 0 || w === 0 ? undefined : [P.v(out.G, gi * 4) + w / 2, P.v(out.G, gi * 4 + 1) + h / 2, w, h]
}

const boxAt = (w: number, h: number, x: number, y: number): G.Box4 => [x - w / 2, y - h / 2, x + w / 2, y + h / 2]

const indexBoxes = (k: DetourCtx, out: DetourOut) => {
  const boxes: Array<G.Box4> = []
  const meta: Array<readonly [id: string, kind: number]> = []
  const add = (b: G.Box4, id: string, kind: number) => (boxes.push(b), meta.push([id, kind]))
  Array.forEach(k.graph.nodes, (nd, i) => add(boxAt(nd.width, nd.height, P.v(out.X, i), P.v(out.Y, i)), nd.id, 0))
  Array.forEach(k.graph.groups, (g, i) => {
    const w = P.v(out.G, i * 4 + 2)
    if (w <= 0) return
    const [x, y, p] = [P.v(out.G, i * 4), P.v(out.G, i * 4 + 1), g.padding]
    add([x, y, x + w, y + P.v(out.G, i * 4 + 3)], g.id, 1)
    if (g.label) add([x + p - 4, y + p - 2, x + p + g.label.width + 6, y + p + g.label.height + 2], g.id, 2)
  })
  return { boxes, meta, grid: G.spatialGrid(boxes) }
}
type Boxes = ReturnType<typeof indexBoxes>

const obstaclesFor = (k: DetourCtx, ix: Boxes, a: string, b: string, groups: boolean) => {
  const [ca, cb] = [k.chainOf(a), k.chainOf(b)]
  const holds = (id: string) => id === a || id === b || ca.includes(id) || cb.includes(id)
  const boxIf = (i: number): G.Box4 | undefined => {
    const m = ix.meta[i]
    if (m === undefined) return undefined
    const skip = m[1] === 0 ? m[0] === a || m[0] === b : m[1] === 1 ? !groups || holds(m[0]) : !holds(m[0])
    return skip ? undefined : ix.boxes[i]
  }
  return {
    small: ix.boxes.length <= 48 ? Infinity : 9 * ix.grid.cell * ix.grid.cell,
    rect: (x0: number, y0: number, x1: number, y1: number): Array<G.Box4> => {
      const found: Array<G.Box4> = []
      ix.grid.some(x0, y0, x1, y1, (i) => {
        const bx = boxIf(i)
        if (bx !== undefined && G.overlaps(bx, x0, y0, x1, y1)) found.push(bx)
        return false
      })
      return found
    },
    point: (x: number, y: number): boolean =>
      ix.grid.some(x, y, x, y, (i) => {
        const bx = boxIf(i)
        return bx !== undefined && G.overlaps(bx, x, y, x, y)
      })
  }
}
type Obstacles = ReturnType<typeof obstaclesFor>

const throughBoxes = (route: Float64Array, query: Obstacles): boolean => {
  const b: G.Extent = [Infinity, Infinity, -Infinity, -Infinity]
  G.growPts(b, route)
  const near = (b[2] - b[0]) * (b[3] - b[1]) <= query.small ? query.rect(b[0], b[1], b[2], b[3]) : undefined
  if (near !== undefined && near.length === 0) return false
  for (let i = 2; i + 5 < route.length; i += 6) {
    for (let s = 1; s < 24; s++) {
      const x = G.bezier(route, i, s / 24, 0), y = G.bezier(route, i, s / 24, 1)
      if (near === undefined) {
        if (query.point(x, y)) return true
      } else {
        for (let j = 0; j < near.length; j++) {
          const o = near[j]
          if (o !== undefined && G.overlaps(o, x, y, x, y)) return true
        }
      }
    }
  }
  return false
}

const uvRect = (q: Obstacles, tb: boolean, u0: number, u1: number, v0: number, v1: number): Array<G.Box4> => {
  const lu = Math.min(u0, u1), hu = Math.max(u0, u1), lv = Math.min(v0, v1), hv = Math.max(v0, v1)
  return tb ? q.rect(lu, lv, hu, hv) : q.rect(lv, lu, hv, hu)
}

const clearLeg = (bx: P.Box, tb: boolean, query: Obstacles, from: number, u: number): number | undefined => {
  const len = tb ? bx[3] : bx[2], m = tb ? bx[1] : bx[0], l = Math.min(from, u), h = Math.max(from, u)
  const near = uvRect(query, tb, l, h, m - len * 0.35 - 1, m + len * 0.35 + 1)
  return scanOut(m, len * 0.35, (pos) => {
    for (let i = 0; i < near.length; i++) {
      const o = near[i]
      if (o !== undefined && (tb ? G.overlaps(o, l, pos, h, pos) : G.overlaps(o, pos, l, pos, h))) return false
    }
    return true
  })
}

const bracket = (
  a: P.Box,
  b: P.Box,
  dir: Layout.Direction,
  query: Obstacles,
  gap: number,
  min = -Infinity,
  past?: (tb: boolean, s: number, u: number, lo: number, hi: number) => number
): Detour | undefined => {
  const { tb } = P.dirTransform(dir)
  const side = (s: number): (Detour & { readonly cost: number }) | undefined => {
    const start = tb ? a[0] + (s * a[2]) / 2 : a[1] + (s * a[3]) / 2
    const end = tb ? b[0] + (s * b[2]) / 2 : b[1] + (s * b[3]) / 2
    let u = s < 0 ? Math.min(start, end) - gap : Math.max(start, end) + gap
    let v0 = tb ? a[1] : a[0], v1 = tb ? b[1] : b[0], clear = false
    for (let tries = 0; tries < 24 && !clear; tries++) {
      const legA = clearLeg(a, tb, query, start, u), legB = clearLeg(b, tb, query, end, u)
      if (legA === undefined || legB === undefined) return undefined
      v0 = legA
      v1 = legB
      const lo = Math.min(v0, v1), hi = Math.max(v0, v1)
      const hit = uvRect(query, tb, u, u, lo, hi)
      clear = hit.length === 0
      for (const bx of hit) {
        u = s < 0
          ? Math.min(u, (tb ? bx[0] : bx[1]) - gap)
          : Math.max(u, (tb ? bx[2] : bx[3]) + gap)
      }
      const free = clear && past !== undefined ? past(tb, s, u, lo, hi) : u
      if (free !== u) {
        u = free
        clear = false
      }
    }
    return clear && u >= min
      ? { blocks: query, tb, s, u, start, end, v0, v1, cost: Math.abs(u - start) + Math.abs(u - end) }
      : undefined
  }
  const left = side(-1), right = side(1)
  return left === undefined || (right !== undefined && right.cost < left.cost) ? right : left
}

const clearDetour = (d: Detour): boolean =>
  uvRect(d.blocks, d.tb, d.start, d.u, d.v0, d.v0).length === 0 &&
  uvRect(d.blocks, d.tb, d.u, d.u, d.v0, d.v1).length === 0 &&
  uvRect(d.blocks, d.tb, d.u, d.end, d.v1, d.v1).length === 0

const spreadLegs = (legs: ReadonlyArray<Leg>): void => {
  const pos = (l: Leg) => (l.atStart ? l.d.v0 : l.d.v1)
  const runs = (l: Leg) => Number.sign((l.atStart ? l.d.v1 : l.d.v0) - pos(l)) || 1
  const depth = (l: Leg) => Math.abs(l.d.u - (l.atStart ? l.d.start : l.d.end))
  const order = [...legs].sort((p, q) => runs(p) - runs(q) || (runs(p) < 0 ? depth(p) - depth(q) : depth(q) - depth(p)))
  const [n, length] = [order.length, legs[0]?.length ?? 0]
  const step = Math.min(16, (length * 0.6) / Math.max(1, n - 1))
  const centre = legs[0] ? pos(legs[0]) : 0
  const set = (l: Leg, val: number) => (l.atStart ? (l.d.v0 = val) : (l.d.v1 = val))
  const before = Array.map(order, pos)
  const found = scanOut(0, Math.max(0, length * 0.35 - ((n - 1) / 2) * step), (sh) => {
    Array.forEach(order, (l, i) => set(l, centre + sh + (i - (n - 1) / 2) * step))
    return Array.every(order, (l) => clearDetour(l.d))
  })
  if (found === undefined) Array.forEach(order, (l, i) => set(l, before[i] ?? 0))
}

const lay = (
  out: DetourOut,
  detours: ReadonlyArray<{ readonly i: number; readonly d: Detour }>,
  legsAt: ReadonlyMap<string, Array<Leg>>
): void => {
  for (const legs of legsAt.values()) if (legs.length > 1) spreadLegs(legs)
  for (const { d, i } of detours) {
    const pt = (u: number, pos: number): G.Pt => (d.tb ? [u, pos] : [pos, u])
    out.routes[i] = G.rounded([pt(d.start, d.v0), pt(d.u, d.v0), pt(d.u, d.v1), pt(d.end, d.v1)], 12)
    if (globalThis.Number.isNaN(out.labels[i * 2] ?? NaN)) continue
    const mid = (d.v0 + d.v1) / 2
    ;[out.labels[i * 2], out.labels[i * 2 + 1]] = d.tb ? [d.u, mid] : [mid, d.u]
  }
}

const sideEnd = (bx: P.Box, s: number, tb: boolean): P.End =>
  tb ? [bx[0], bx[1] + (s * bx[3]) / 2, 0, s] : [bx[0] + (s * bx[2]) / 2, bx[1], s, 0]

const addLeg = (legsAt: Map<string, Array<Leg>>, key: string, d: Detour, atStart: boolean, bx: P.Box): void =>
  P.pushMap(legsAt, key, { d, atStart, length: d.tb ? bx[3] : bx[2] })

export const boxesAround = (k: DetourCtx, out: DetourOut): void => {
  const parts = [...Array.map(k.graph.nodes, (n) => n.id), ...Array.map(k.graph.groups, (g) => g.id)]
  for (const g of [...k.graph.groups].sort((a, b) => k.chainOf(b.id).length - k.chainOf(a.id).length)) {
    const gi = k.groupIx.get(g.id) ?? 0
    if (P.v(out.G, gi * 4 + 2) > 0) continue
    const ext: G.Extent = [Infinity, Infinity, -Infinity, -Infinity]
    for (const id of parts) {
      const b = k.chainOf(id).includes(g.id) ? boxOf(k, out, id) : undefined
      if (b !== undefined) G.growBox(ext, b[0], b[1], b[2], b[3])
    }
    if (ext[0] === Infinity) continue
    const [lh, p] = [g.label === undefined ? 0 : g.label.height + 4, g.padding]
    const w = Math.max(ext[2] - ext[0], g.label?.width ?? 0) + 2 * p
    out.G.set([ext[0] - p, ext[1] - p - lh, w, ext[3] - ext[1] + 2 * p + lh], gi * 4)
  }
}

export const reroute = (k: DetourCtx, out: DetourOut): void => {
  let ix: Boxes | undefined
  const detours: Array<{ readonly i: number; readonly d: Detour }> = []
  const legsAt = new Map<string, Array<Leg>>()
  Array.forEach(k.graph.edges, (e, i) => {
    const lv = k.levelOfEdge[i]
    if (lv === undefined || (out.routes[i]?.length ?? 0) < 8) return
    if (k.repAt(e.from, lv) === e.from && k.repAt(e.to, lv) === e.to) return
    const [a, b] = [boxOf(k, out, e.from), boxOf(k, out, e.to)]
    if (a === undefined || b === undefined) return
    const dir = k.directionOf(lv)
    const { sign, tb } = P.dirTransform(dir)
    const down =
      (tb ? b[1] : b[0]) * sign - (tb ? b[3] : b[2]) / 2 >= (tb ? a[1] : a[0]) * sign + (tb ? a[3] : a[2]) / 2
    const r = P.link(
      down ? sideEnd(a, sign, tb) : P.facing(a[0], a[1], a[2], a[3], b[0], b[1]),
      down ? sideEnd(b, -sign, tb) : P.facing(b[0], b[1], b[2], b[3], a[0], a[1])
    )
    ix ??= indexBoxes(k, out)
    const d = throughBoxes(r, obstaclesFor(k, ix, e.from, e.to, false))
      ? bracket(a, b, dir, obstaclesFor(k, ix, e.from, e.to, true), k.edgeGap)
      : undefined
    if (d === undefined) {
      out.routes[i] = r
      if (!globalThis.Number.isNaN(out.labels[i * 2] ?? NaN)) {
        out.labels[i * 2] = G.cubicMid(r, 0)
        out.labels[i * 2 + 1] = G.cubicMid(r, 1)
      }
      return
    }
    detours.push({ i, d })
    addLeg(legsAt, `${e.from}\u0000${d.s}`, d, true, a)
    addLeg(legsAt, `${e.to}\u0000${d.s}`, d, false, b)
  })
  lay(out, detours, legsAt)
}

const placeDetourLabels = (
  k: DetourCtx,
  out: DetourOut,
  ix: Boxes,
  lanes: ReadonlyArray<{ readonly d: Detour }>,
  detours: ReadonlyArray<{ readonly i: number; readonly d: Detour }>
): void => {
  const moved = new Set(Array.map(detours, (t) => t.i))
  const blocked: Array<G.Box4> = Array.filter(ix.boxes, (_, i) => ix.meta[i]?.[1] !== 1)
  Array.forEach(k.graph.edges, (e, i) => {
    const r = out.routes[i] ?? P.NONE
    if (moved.has(i) || e.label === undefined) return
    if (!globalThis.Number.isNaN(out.labels[i * 2] ?? NaN)) {
      blocked.push(boxAt(e.label.width, e.label.height, P.v(out.labels, i * 2), P.v(out.labels, i * 2 + 1)))
    } else if (r.length === 8) blocked.push(boxAt(e.label.width, e.label.height, G.cubicMid(r, 0), G.cubicMid(r, 1)))
  })
  const hit = (list: ReadonlyArray<G.Box4>, b: G.Box4) =>
    Array.some(list, (o) => G.overlaps(o, b[0], b[1], b[2], b[3], 0))
  for (const { d, i } of detours) {
    const lb = k.graph.edges[i]?.label
    if (lb === undefined) continue
    const [lo, hi] = [Math.min(d.v0, d.v1), Math.max(d.v0, d.v1)]
    const lines = Array.flatMap(lanes, ({ d: o }): Array<G.Box4> => {
      if (o === d) return []
      const [p, q] = [Math.min(o.v0, o.v1), Math.max(o.v0, o.v1)]
      return [o.tb ? [o.u - 1, p, o.u + 1, q] : [p, o.u - 1, q, o.u + 1]]
    })
    const at = (pos: number) => (d.tb ? boxAt(lb.width, lb.height, d.u, pos) : boxAt(lb.width, lb.height, pos, d.u))
    const free = (pos: number, apart: boolean) => !hit(blocked, at(pos)) && !(apart && hit(lines, at(pos)))
    const mid = (lo + hi) / 2
    const pos = scanOut(mid, (hi - lo) / 2, (s) => free(s, true)) ?? scanOut(mid, (hi - lo) / 2, (s) =>
      free(s, false)) ??
      mid
    ;[out.labels[i * 2], out.labels[i * 2 + 1]] = d.tb ? [d.u, pos] : [pos, d.u]
    blocked.push(at(pos))
  }
}

export const around = (k: DetourCtx, out: DetourOut): void => {
  let ix: Boxes | undefined
  const gap = k.edgeGap
  const wanted = Array.flatMap(k.graph.edges, (e, i) => {
    const [r, a, b] = [out.routes[i], boxOf(k, out, e.from), boxOf(k, out, e.to)]
    if (r === undefined || r.length < 8 || e.from === e.to || a === undefined || b === undefined) return []
    ix ??= indexBoxes(k, out)
    const blocks = obstaclesFor(k, ix, e.from, e.to, false)
    return throughBoxes(r, blocks) ? [{ i, e, a, b, blocks, far: Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) }] : []
  }).sort((p, q) => p.far - q.far)
  if (ix === undefined || wanted.length === 0) return
  const lanes: Array<{ readonly d: Detour; readonly half: number }> = []
  const past = (h: number) => (tb: boolean, s: number, u: number, lo: number, hi: number): number => {
    let at = u
    for (let moved = true; moved;) {
      moved = false
      for (const l of lanes) {
        const sep = Math.max(gap, Math.max(l.half, tb ? 0 : h) + 4)
        const [p, q] = [Math.min(l.d.v0, l.d.v1), Math.max(l.d.v0, l.d.v1)]
        if (l.d.tb === tb && Math.abs(at - l.d.u) < sep - 0.5 && lo < q + gap && hi > p - gap) {
          ;[at, moved] = [l.d.u + s * sep, true]
        }
      }
    }
    return at
  }
  const cost = (d: Detour) => Math.abs(d.u - d.start) + Math.abs(d.u - d.end) + Math.abs(d.v1 - d.v0)
  const detours: Array<{ readonly i: number; readonly d: Detour }> = []
  const legsAt = new Map<string, Array<Leg>>()
  for (const { a, b, blocks, e, i } of wanted) {
    const sz = e.label ?? { width: 0, height: 0 }
    const h = sz.height / 2
    const tb = bracket(a, b, "TB", blocks, gap, sz.width / 2, past(h))
    const lr = bracket(a, b, "LR", blocks, Math.max(gap, h + 4), h, past(h))
    const d = tb === undefined || (lr !== undefined && cost(lr) < cost(tb)) ? lr : tb
    if (d === undefined) continue
    lanes.push({ d, half: d.tb ? 0 : h })
    detours.push({ i, d })
    addLeg(legsAt, `${e.from}\u0000${d.tb}\u0000${d.s}`, d, true, a)
    addLeg(legsAt, `${e.to}\u0000${d.tb}\u0000${d.s}`, d, false, b)
  }
  lay(out, detours, legsAt)
  placeDetourLabels(k, out, ix, lanes, detours)
}

export const fixEnd = (k: DetourCtx, out: DetourOut, i: number, id: string, atEnd: boolean): void => {
  const [b, cur] = [boxOf(k, out, id), out.routes[i]]
  if (b === undefined || cur === undefined) return
  const [[cx, cy, w, h], n] = [b, cur.length]
  const [px, py] = [P.v(cur, atEnd ? n - 2 : 0), P.v(cur, atEnd ? n - 1 : 1)]
  const within = Math.abs(px - cx) < w / 2 - 0.5 && Math.abs(py - cy) < h / 2 - 0.5
  if (!within && (Math.abs(Math.abs(px - cx) - w / 2) < 0.75 || Math.abs(Math.abs(py - cy) - h / 2) < 0.75)) return
  if (within) {
    const oi = atEnd ? n - 8 : 6
    const [ox, oy] = [P.v(cur, oi), P.v(cur, oi + 1)]
    const q = P.facing(cx, cy, w, h, ox, oy)
    const seg = atEnd ? G.straight(ox, oy, q[0], q[1]).subarray(2) : G.straight(q[0], q[1], ox, oy)
    const r = new Float64Array(n)
    r.set(atEnd ? cur.subarray(0, n - 6) : seg)
    r.set(atEnd ? seg : cur.subarray(8), atEnd ? n - 6 : 8)
    out.routes[i] = r
    return
  }
  const q = P.facing(cx, cy, w, h, px, py)
  const reach = Math.max(10, Math.hypot(q[0] - px, q[1] - py) / 2)
  const ci = atEnd ? n - 4 : 2
  const [tx, ty] = [px - P.v(cur, ci), py - P.v(cur, ci + 1)]
  const tl = Math.hypot(tx, ty) || 1
  const seg = [px + (tx / tl) * reach, py + (ty / tl) * reach, q[0] + q[2] * reach, q[1] + q[3] * reach, q[0], q[1]]
  const r = new Float64Array(n + 6)
  if (atEnd) {
    r.set(cur)
    r.set(seg, n)
  } else {
    for (let j = 0; j < 6; j += 2) [r[j], r[j + 1]] = [P.v(seg, 4 - j), P.v(seg, 5 - j)]
    r.set(cur, 6)
  }
  out.routes[i] = r
}
