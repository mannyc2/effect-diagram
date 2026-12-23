/**
 * Cross-group rerouting, obstacle-avoiding bracket detours, lane labels, group boxing, and end snapping. Plain.
 *
 * A bracket detour leaves one box from a side, runs along a lane across the flow clear of the parts in its way, and
 * enters the other box from the same side: three straight legs, corners rounded. `tb` (from `P.dirTransform`) says
 * the lane is vertical: its place is an x, and the legs leave and enter at a y.
 */
import * as Observe from "@effect-diagram/doc/Observe"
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
/** A bracket detour: which side it goes round, its lane, and where its legs leave and enter. */
interface Detour {
  /** What it keeps clear of. */
  readonly blocks: Obstacles
  /** Its lane is vertical (a flow top to bottom or bottom to top). */
  readonly tb: boolean
  /** The side of the two boxes it goes round: -1 the near side (left or top), 1 the far side. */
  readonly side: number
  /** The lane: where it runs across the flow, past both boxes on its side. */
  readonly lane: number
  /** The first box's side it leaves, and the second box's side it enters, across the flow. */
  readonly start: number
  readonly end: number
  /**
   * Where along the boxes' sides it leaves the first and enters the second: mutable, as `spreadLegs` moves the legs
   * of detours that share a box's side apart.
   */
  leaveAt: number
  enterAt: number
}
/** One end of a detour at a box's side, and how long that side is. */
type Leg = { readonly detour: Detour; readonly atStart: boolean; readonly length: number }

/**
 * What one line's detour search did, kept only while a sink takes `SOLVER`: its tries over every side it tried, the
 * parts it weighed (in its legs' reach or on its lanes), and while the sink takes `PASS` too, each lane it cast as a
 * ray (`x1, y1, x2, y2`).
 */
interface Tally {
  tries: number
  readonly weighed: Set<G.Box4>
  readonly rays: Array<number> | undefined
}

/** A line's detour search to count under `sink`, which takes `SOLVER`: its rays kept when it takes `PASS` too. */
const tallyOf = (sink: Observe.Sink): Tally => ({
  tries: 0,
  weighed: new Set(),
  rays: (sink.mask & Observe.PASS) !== 0 ? [] : undefined
})

/** Parts a search weighed, counted once each. */
const weigh = (tally: Tally, boxes: ReadonlyArray<G.Box4>): void => {
  for (const box of boxes) tally.weighed.add(box)
}

/** A lane cast from `lo` to `hi` along the flow, and the parts on it: weighed, and kept as a ray when rays are. */
const cast = (tally: Tally, tb: boolean, lane: number, lo: number, hi: number, hit: ReadonlyArray<G.Box4>): void => {
  weigh(tally, hit)
  if (tally.rays === undefined) return
  if (tb) tally.rays.push(lane, lo, lane, hi)
  else tally.rays.push(lo, lane, hi, lane)
}

/**
 * A line's detour search said to the sink (`DetourStep`): its tries, whether they ran out with no clear detour (the
 * line then keeps its route through the parts), the parts it weighed, and its rays when it kept them.
 */
const tell = (sink: Observe.Sink, edge: string, tally: Tally, found: boolean): void => {
  const { rays, tries } = tally
  const obstacles = tally.weighed.size
  sink.emit(
    rays === undefined
      ? { _tag: "DetourStep", edge, tries, exhausted: !found, obstacles }
      : { _tag: "DetourStep", edge, tries, exhausted: !found, obstacles, rays }
  )
}

/** The lane moved out past each part it ran into, `gap` beyond it on the detour's side. */
const pastHits = (hit: ReadonlyArray<G.Box4>, lane: number, tb: boolean, side: number, gap: number): number => {
  let at = lane
  for (const box of hit) {
    at = side < 0 ? Math.min(at, (tb ? box[0] : box[1]) - gap) : Math.max(at, (tb ? box[2] : box[3]) + gap)
  }
  return at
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
  if (ni !== undefined && node !== undefined) {
    return [P.v(out.X, ni), P.v(out.Y, ni), P.clampSize(node.width), P.clampSize(node.height)]
  }
  const gi = k.groupIx.get(id) ?? -1
  const w = P.v(out.G, gi * 4 + 2)
  const h = P.v(out.G, gi * 4 + 3)
  return gi < 0 || w === 0 ? undefined : [P.v(out.G, gi * 4) + w / 2, P.v(out.G, gi * 4 + 1) + h / 2, w, h]
}

const boxAt = (w: number, h: number, x: number, y: number): G.Box4 => [x - w / 2, y - h / 2, x + w / 2, y + h / 2]

const indexBoxes = (k: DetourCtx, out: DetourOut) => {
  const boxes: Array<G.Box4> = []
  const meta: Array<readonly [id: string, kind: number]> = []
  const add = (b: G.Box4, id: string, kind: number) => (boxes.push(b), meta.push([id, kind]))
  Array.forEach(
    k.graph.nodes,
    (nd, i) => add(boxAt(P.clampSize(nd.width), P.clampSize(nd.height), P.v(out.X, i), P.v(out.Y, i)), nd.id, 0)
  )
  Array.forEach(k.graph.groups, (g, i) => {
    const w = P.v(out.G, i * 4 + 2)
    if (w <= 0) return
    const x = P.v(out.G, i * 4)
    const y = P.v(out.G, i * 4 + 1)
    const p = g.padding
    add([x, y, x + w, y + P.v(out.G, i * 4 + 3)], g.id, 1)
    if (g.label) add([x + p - 4, y + p - 2, x + p + g.label.width + 6, y + p + g.label.height + 2], g.id, 2)
  })
  return { boxes, meta, grid: G.spatialGrid(boxes) }
}
type Boxes = ReturnType<typeof indexBoxes>

const obstaclesFor = (k: DetourCtx, ix: Boxes, a: string, b: string, groups: boolean) => {
  const ca = k.chainOf(a)
  const cb = k.chainOf(b)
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
  const blocked = (x: number, y: number): boolean =>
    near === undefined ? query.point(x, y) : Array.some(near, (o) => G.overlaps(o, x, y, x, y))
  for (let i = 2; i + 5 < route.length; i += 6) {
    for (let step = 1; step < 24; step++) {
      if (blocked(G.bezier(route, i, step / 24, 0), G.bezier(route, i, step / 24, 1))) return true
    }
  }
  return false
}

/** Obstacles in the rectangle from `across0` to `across1` across the flow and `along0` to `along1` along it. */
const uvRect = (
  query: Obstacles,
  tb: boolean,
  across0: number,
  across1: number,
  along0: number,
  along1: number
): Array<G.Box4> => {
  const acrossLo = Math.min(across0, across1)
  const acrossHi = Math.max(across0, across1)
  const alongLo = Math.min(along0, along1)
  const alongHi = Math.max(along0, along1)
  return tb ? query.rect(acrossLo, alongLo, acrossHi, alongHi) : query.rect(alongLo, acrossLo, alongHi, acrossHi)
}

/**
 * Where along a box's side a leg from it (at `from` across the flow) to the lane at `lane` runs clear: its middle, or
 * the nearest place within 35% of the side's length either way; none when every one is blocked. A search being counted
 * (`tally`) weighs the parts in the leg's reach.
 */
const clearLeg = (
  box: P.Box,
  tb: boolean,
  query: Obstacles,
  from: number,
  lane: number,
  tally: Tally | undefined
): number | undefined => {
  const length = tb ? box[3] : box[2]
  const middle = tb ? box[1] : box[0]
  const maxDist = length * 0.35
  const lo = Math.min(from, lane)
  const hi = Math.max(from, lane)
  const near = uvRect(query, tb, lo, hi, middle - maxDist - 1, middle + maxDist + 1)
  if (tally !== undefined) weigh(tally, near)
  const forbidden: Array<G.Span> = []
  for (const o of near) {
    const oLo = (tb ? o[1] : o[0]) + 2
    const oHi = (tb ? o[3] : o[2]) - 2
    if (oLo < oHi) forbidden.push([oLo, oHi])
  }
  return G.nearestClear(middle, maxDist, forbidden, 4)
}

/** A detour round one side of two boxes, and its length across the flow, to choose the cheaper side by. */
type Sided = Detour & { readonly cost: number }

/**
 * The bracket detour round `side` (-1 or 1) of boxes `a` and `b`: its lane starts a `gap` past the outer of their
 * sides and moves out past each obstacle on it, until both legs and the lane run clear (and `past`, when given, keeps
 * it where it is), at most 24 tries; none when a leg finds no clear place, or the lane ends below `min`. A search
 * being counted (`tally`) is told its tries, the parts it weighs and the lanes it casts.
 */
const bracketSide = (
  a: P.Box,
  b: P.Box,
  tb: boolean,
  side: number,
  query: Obstacles,
  gap: number,
  min: number,
  past: ((tb: boolean, side: number, lane: number, lo: number, hi: number) => number) | undefined,
  tally: Tally | undefined
): Sided | undefined => {
  const start = tb ? a[0] + (side * a[2]) / 2 : a[1] + (side * a[3]) / 2
  const end = tb ? b[0] + (side * b[2]) / 2 : b[1] + (side * b[3]) / 2
  let lane = side < 0 ? Math.min(start, end) - gap : Math.max(start, end) + gap
  let leaveAt = tb ? a[1] : a[0]
  let enterAt = tb ? b[1] : b[0]
  let clear = false
  let tries = 0
  for (; tries < 24 && !clear; tries++) {
    const leave = clearLeg(a, tb, query, start, lane, tally)
    const enter = clearLeg(b, tb, query, end, lane, tally)
    if (leave === undefined || enter === undefined) {
      if (tally !== undefined) tally.tries += tries + 1
      return undefined
    }
    leaveAt = leave
    enterAt = enter
    const lo = Math.min(leaveAt, enterAt)
    const hi = Math.max(leaveAt, enterAt)
    const hit = uvRect(query, tb, lane, lane, lo, hi)
    if (tally !== undefined) cast(tally, tb, lane, lo, hi, hit)
    clear = hit.length === 0
    lane = pastHits(hit, lane, tb, side, gap)
    const free = clear && past !== undefined ? past(tb, side, lane, lo, hi) : lane
    if (free !== lane) {
      lane = free
      clear = false
    }
  }
  if (tally !== undefined) tally.tries += tries
  return clear && lane >= min
    ? {
      blocks: query,
      tb,
      side,
      lane,
      start,
      end,
      leaveAt,
      enterAt,
      cost: Math.abs(lane - start) + Math.abs(lane - end)
    }
    : undefined
}

/**
 * The cheaper of the bracket detours round either side of two boxes (the near side on a tie), or none; both sides'
 * searches counted in `tally` when it is given.
 */
const bracket = (
  a: P.Box,
  b: P.Box,
  dir: Layout.Direction,
  query: Obstacles,
  gap: number,
  min = -Infinity,
  past?: (tb: boolean, side: number, lane: number, lo: number, hi: number) => number,
  tally?: Tally
): Detour | undefined => {
  const { tb } = P.dirTransform(dir)
  const near = bracketSide(a, b, tb, -1, query, gap, min, past, tally)
  const far = bracketSide(a, b, tb, 1, query, gap, min, past, tally)
  return near === undefined || (far !== undefined && far.cost < near.cost) ? far : near
}

/** Whether a detour's three legs all run clear. */
const clearDetour = (d: Detour): boolean =>
  uvRect(d.blocks, d.tb, d.start, d.lane, d.leaveAt, d.leaveAt).length === 0 &&
  uvRect(d.blocks, d.tb, d.lane, d.lane, d.leaveAt, d.enterAt).length === 0 &&
  uvRect(d.blocks, d.tb, d.lane, d.end, d.enterAt, d.enterAt).length === 0

const alongSpan = (tb: boolean, o: G.Box4): G.Span => [(tb ? o[1] : o[0]) + 2, (tb ? o[3] : o[2]) - 2]

/** Forbidden shift intervals from a detour's lane when one end moves (`b + shift`) and `otherAt` stays fixed. */
const fixedEndLaneSpans = (
  d: Detour,
  otherEnd: number,
  otherAt: number,
  b: number,
  maxShift: number,
  out: Array<G.Span>
): boolean => {
  if (uvRect(d.blocks, d.tb, d.lane, otherEnd, otherAt, otherAt).length > 0) return false
  const spanLo = Math.min(otherAt, b - maxShift) - 1
  const spanHi = Math.max(otherAt, b + maxShift) + 1
  for (const o of uvRect(d.blocks, d.tb, d.lane, d.lane, spanLo, spanHi)) {
    const [oLo, oHi] = alongSpan(d.tb, o)
    if (!(oLo < oHi)) continue
    if (otherAt > oLo && otherAt < oHi) return false
    out.push(otherAt <= oLo ? [oLo - b, Infinity] : [-Infinity, oHi - b])
  }
  return true
}

/** Forbidden shift intervals from a detour's lane when both ends move together by `shift`. */
const bothEndsLaneSpans = (
  d: Detour,
  b0: number,
  b1: number,
  maxShift: number,
  out: Array<G.Span>
): void => {
  const loB = Math.min(b0, b1)
  const hiB = Math.max(b0, b1)
  for (const o of uvRect(d.blocks, d.tb, d.lane, d.lane, loB - maxShift - 1, hiB + maxShift + 1)) {
    const [oLo, oHi] = alongSpan(d.tb, o)
    if (oLo < oHi) out.push([oLo - hiB, oHi - loB])
  }
}

/** Forbidden shift intervals for spreading `order` around `bases` within `[-maxShift, maxShift]`. */
const shiftSpans = (
  order: ReadonlyArray<Leg>,
  bases: ReadonlyArray<number>,
  maxShift: number
): Array<G.Span> | undefined => {
  const forbidden: Array<G.Span> = []
  const byDetour = new Map<Detour, Array<number>>()
  Array.forEach(order, (l, i) => P.pushMap(byDetour, l.detour, i))
  const handledLane = new Set<Detour>()
  for (let i = 0; i < order.length; i++) {
    const l = order[i]
    const b = bases[i]
    if (l === undefined || b === undefined) continue
    const d = l.detour
    const from = l.atStart ? d.start : d.end
    for (const o of uvRect(d.blocks, d.tb, from, d.lane, b - maxShift - 1, b + maxShift + 1)) {
      const [oLo, oHi] = alongSpan(d.tb, o)
      if (oLo < oHi) forbidden.push([oLo - b, oHi - b])
    }
    const ends = byDetour.get(d) ?? []
    if (ends.length === 1) {
      const otherEnd = l.atStart ? d.end : d.start
      const otherAt = l.atStart ? d.enterAt : d.leaveAt
      if (!fixedEndLaneSpans(d, otherEnd, otherAt, b, maxShift, forbidden)) return undefined
    } else if (!handledLane.has(d)) {
      handledLane.add(d)
      bothEndsLaneSpans(d, bases[ends[0] ?? 0] ?? b, bases[ends[1] ?? 0] ?? b, maxShift, forbidden)
    }
  }
  return forbidden
}

/**
 * Spreads the legs that share a box's side apart, up to 16 px each, in the order their lanes nest (outer lanes
 * outward): shifted together to the nearest place where every detour stays clear, or left as they were.
 */
const spreadLegs = (legs: ReadonlyArray<Leg>): void => {
  const at = (l: Leg) => (l.atStart ? l.detour.leaveAt : l.detour.enterAt)
  const runs = (l: Leg) => Number.sign((l.atStart ? l.detour.enterAt : l.detour.leaveAt) - at(l)) || 1
  const depth = (l: Leg) => Math.abs(l.detour.lane - (l.atStart ? l.detour.start : l.detour.end))
  const order = [...legs].sort((p, q) => runs(p) - runs(q) || (runs(p) < 0 ? depth(p) - depth(q) : depth(q) - depth(p)))
  const n = order.length
  const length = legs[0]?.length ?? 0
  const step = Math.min(16, (length * 0.6) / Math.max(1, n - 1))
  const centre = legs[0] ? at(legs[0]) : 0
  const set = (l: Leg, value: number) => {
    if (l.atStart) l.detour.leaveAt = value
    else l.detour.enterAt = value
  }
  const before = Array.map(order, at)
  const bases = Array.map(order, (_, i) => centre + (i - (n - 1) / 2) * step)
  const apply = (shift: number): boolean => {
    Array.forEach(order, (l, i) => set(l, (bases[i] ?? 0) + shift))
    return Array.every(order, (l) => clearDetour(l.detour))
  }
  if (apply(0)) return
  Array.forEach(order, (l, i) => set(l, before[i] ?? 0))
  const maxShift = Math.max(0, length * 0.35 - ((n - 1) / 2) * step)
  const forbidden = shiftSpans(order, bases, maxShift)
  const found = forbidden === undefined ? undefined : G.nearestClear(0, maxShift, forbidden, 4)
  if (found !== undefined && apply(found)) return
  if (found !== undefined) {
    const eps = Math.max(1e-9, Math.abs(found) * 1e-12)
    const nudged = found >= 0 ? found + eps : found - eps
    if (Math.abs(nudged) <= maxShift && apply(nudged)) return
  }
  Array.forEach(order, (l, i) => set(l, before[i] ?? 0))
}

/** A line's label centre, written into the labels. */
const setLabel = (out: DetourOut, i: number, x: number, y: number): void => {
  out.labels[i * 2] = x
  out.labels[i * 2 + 1] = y
}

/** Each detour laid as its rounded route, its legs spread first, and a label it has at the middle of its lane. */
const lay = (
  out: DetourOut,
  detours: ReadonlyArray<{ readonly i: number; readonly d: Detour }>,
  legsAt: ReadonlyMap<string, Array<Leg>>
): void => {
  for (const legs of legsAt.values()) if (legs.length > 1) spreadLegs(legs)
  for (const { d, i } of detours) {
    const pt = (across: number, along: number): G.Pt => (d.tb ? [across, along] : [along, across])
    out.routes[i] = G.rounded(
      [pt(d.start, d.leaveAt), pt(d.lane, d.leaveAt), pt(d.lane, d.enterAt), pt(d.end, d.enterAt)],
      12
    )
    if (globalThis.Number.isNaN(out.labels[i * 2] ?? NaN)) continue
    const mid = (d.leaveAt + d.enterAt) / 2
    if (d.tb) setLabel(out, i, d.lane, mid)
    else setLabel(out, i, mid, d.lane)
  }
}

const sideEnd = (bx: P.Box, s: number, tb: boolean): P.End =>
  tb ? [bx[0], bx[1] + (s * bx[3]) / 2, 0, s] : [bx[0] + (s * bx[2]) / 2, bx[1], s, 0]

const addLeg = (legsAt: Map<string, Array<Leg>>, key: string, detour: Detour, atStart: boolean, box: P.Box): void =>
  P.pushMap(legsAt, key, { detour, atStart, length: detour.tb ? box[3] : box[2] })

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
    const lh = g.label === undefined ? 0 : g.label.height + 4
    const p = g.padding
    const w = Math.max(ext[2] - ext[0], g.label?.width ?? 0) + 2 * p
    out.G.set([ext[0] - p, ext[1] - p - lh, w, ext[3] - ext[1] + 2 * p + lh], gi * 4)
  }
}

/**
 * The bracket detour round boxes `a` and `b` of a line between groups that runs through a part in its way, its groups
 * among the obstacles; its search said to a sink that takes `SOLVER` (`DetourStep`).
 */
const crossing = (
  k: DetourCtx,
  ix: Boxes,
  e: Layout.Graph["edges"][number],
  a: P.Box,
  b: P.Box,
  dir: Layout.Direction,
  sink: Observe.Sink | undefined
): Detour | undefined => {
  const tally = sink !== undefined && (sink.mask & Observe.SOLVER) !== 0 ? tallyOf(sink) : undefined
  const d = bracket(a, b, dir, obstaclesFor(k, ix, e.from, e.to, true), k.edgeGap, undefined, undefined, tally)
  if (sink !== undefined && tally !== undefined) tell(sink, e.id, tally, d !== undefined)
  return d
}

/**
 * Each line between groups that runs through a part in its way laid round it as a bracket detour, else drawn
 * straight between its ends; each search said to `sink` (`DetourStep`, `SOLVER`).
 */
export const reroute = (k: DetourCtx, out: DetourOut, sink?: Observe.Sink): void => {
  let ix: Boxes | undefined
  const detours: Array<{ readonly i: number; readonly d: Detour }> = []
  const legsAt = new Map<string, Array<Leg>>()
  Array.forEach(k.graph.edges, (e, i) => {
    const lv = k.levelOfEdge[i]
    if (lv === undefined || (out.routes[i]?.length ?? 0) < 8) return
    if (k.repAt(e.from, lv) === e.from && k.repAt(e.to, lv) === e.to) return
    const a = boxOf(k, out, e.from)
    const b = boxOf(k, out, e.to)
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
      ? crossing(k, ix, e, a, b, dir, sink)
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
    addLeg(legsAt, `${e.from}\u0000${d.side}`, d, true, a)
    addLeg(legsAt, `${e.to}\u0000${d.side}`, d, false, b)
  })
  lay(out, detours, legsAt)
}

const labelSpans = (
  list: ReadonlyArray<G.Box4>,
  tb: boolean,
  lane: number,
  halfAcross: number,
  halfAlong: number
): Array<G.Span> => {
  const out: Array<G.Span> = []
  for (const o of list) {
    const acrossHit = tb
      ? lane - halfAcross < o[2] && lane + halfAcross > o[0]
      : lane - halfAcross < o[3] && lane + halfAcross > o[1]
    if (!acrossHit) continue
    const a = (tb ? o[1] : o[0]) - halfAlong
    const b = (tb ? o[3] : o[2]) + halfAlong
    if (a < b) out.push([a, b])
  }
  return out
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
  for (const { d, i } of detours) {
    const lb = k.graph.edges[i]?.label
    if (lb === undefined) continue
    const lo = Math.min(d.leaveAt, d.enterAt)
    const hi = Math.max(d.leaveAt, d.enterAt)
    const lines = Array.flatMap(lanes, ({ d: o }): Array<G.Box4> => {
      if (o === d) return []
      const p = Math.min(o.leaveAt, o.enterAt)
      const q = Math.max(o.leaveAt, o.enterAt)
      return [o.tb ? [o.lane - 1, p, o.lane + 1, q] : [p, o.lane - 1, q, o.lane + 1]]
    })
    const halfAcross = (d.tb ? lb.width : lb.height) / 2
    const halfAlong = (d.tb ? lb.height : lb.width) / 2
    const mid = (lo + hi) / 2
    const maxDist = (hi - lo) / 2
    const blockedSpans = labelSpans(blocked, d.tb, d.lane, halfAcross, halfAlong)
    const lineSpans = labelSpans(lines, d.tb, d.lane, halfAcross, halfAlong)
    const pos = G.nearestClear(mid, maxDist, [...blockedSpans, ...lineSpans], 4) ??
      G.nearestClear(mid, maxDist, blockedSpans, 4) ??
      mid
    if (d.tb) setLabel(out, i, d.lane, pos)
    else setLabel(out, i, pos, d.lane)
    blocked.push(d.tb ? boxAt(lb.width, lb.height, d.lane, pos) : boxAt(lb.width, lb.height, pos, d.lane))
  }
}

/**
 * Each line whose route runs through a part laid round the parts in its way as a bracket detour, across or along
 * the flow, whichever costs less, clear of the lanes laid before it; each search said to `sink` (`DetourStep`).
 */
export const around = (k: DetourCtx, out: DetourOut, sink?: Observe.Sink): void => {
  let ix: Boxes | undefined
  const gap = k.edgeGap
  const wanted = Array.flatMap(k.graph.edges, (e, i) => {
    const r = out.routes[i]
    const a = boxOf(k, out, e.from)
    const b = boxOf(k, out, e.to)
    if (r === undefined || r.length < 8 || e.from === e.to || a === undefined || b === undefined) return []
    ix ??= indexBoxes(k, out)
    const blocks = obstaclesFor(k, ix, e.from, e.to, false)
    return throughBoxes(r, blocks) ? [{ i, e, a, b, blocks, far: Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) }] : []
  }).sort((p, q) => p.far - q.far)
  if (ix === undefined || wanted.length === 0) return
  const lanes: Array<{ readonly d: Detour; readonly half: number }> = []
  // A lane moved out past each lane laid before it that it would run beside, half a label's height apart. It only
  // ever moves outward, to one of finitely many places, so it stops; where a lane lies so far out that a step past it
  // rounds back to it (past 2^53 times the step), it stays.
  const past = (h: number) => (tb: boolean, side: number, lane: number, lo: number, hi: number): number => {
    let at = lane
    const limit = lanes.length * 2 + 4
    for (let step = 0; step < limit; step++) {
      let moved = false
      for (const l of lanes) {
        const sep = Math.max(gap, Math.max(l.half, tb ? 0 : h) + 4)
        const p = Math.min(l.d.leaveAt, l.d.enterAt)
        const q = Math.max(l.d.leaveAt, l.d.enterAt)
        const next = l.d.lane + side * sep
        if (
          l.d.tb === tb && Math.abs(at - l.d.lane) < sep - 0.5 && lo < q + gap && hi > p - gap && side * (next - at) > 0
        ) {
          if (!globalThis.Number.isFinite(next)) return at
          at = next
          moved = true
        }
      }
      if (!moved) break
    }
    return at
  }
  const cost = (d: Detour) => Math.abs(d.lane - d.start) + Math.abs(d.lane - d.end) + Math.abs(d.enterAt - d.leaveAt)
  const detours: Array<{ readonly i: number; readonly d: Detour }> = []
  const legsAt = new Map<string, Array<Leg>>()
  for (const { a, b, blocks, e, i } of wanted) {
    const sz = e.label ?? { width: 0, height: 0 }
    const h = sz.height / 2
    const tally = sink !== undefined && (sink.mask & Observe.SOLVER) !== 0 ? tallyOf(sink) : undefined
    const tb = bracket(a, b, "TB", blocks, gap, sz.width / 2, past(h), tally)
    const lr = bracket(a, b, "LR", blocks, Math.max(gap, h + 4), h, past(h), tally)
    const d = tb === undefined || (lr !== undefined && cost(lr) < cost(tb)) ? lr : tb
    if (sink !== undefined && tally !== undefined) tell(sink, e.id, tally, d !== undefined)
    if (d === undefined) continue
    lanes.push({ d, half: d.tb ? 0 : h })
    detours.push({ i, d })
    addLeg(legsAt, `${e.from}\u0000${d.tb}\u0000${d.side}`, d, true, a)
    addLeg(legsAt, `${e.to}\u0000${d.tb}\u0000${d.side}`, d, false, b)
  }
  lay(out, detours, legsAt)
  placeDetourLabels(k, out, ix, lanes, detours)
}

/**
 * Each line between a part and a group around it, which no level lays out: straight from the part to the group's
 * border, by the shortest of the four ways that meets no other part, else the shortest.
 */
export const outward = (k: DetourCtx, out: DetourOut): void =>
  Array.forEach(k.graph.edges, ({ from, to }, i) => {
    const leaves = k.chainOf(from).includes(to)
    const [part, group] = leaves ? [from, to] : [to, from]
    if (k.levelOfEdge[i] !== undefined || !k.chainOf(part).includes(group)) return
    const box = boxOf(k, out, part)
    const wall = boxOf(k, out, group)
    if (box === undefined || wall === undefined) return
    const [x, y, w, h] = box
    const clear = obstaclesFor(k, indexBoxes(k, out), part, group, true)
    const ways = Array.map([[0, 1], [0, -1], [1, 0], [-1, 0]] as const, ([dx, dy]) => {
      const x0 = x + (dx * w) / 2
      const y0 = y + (dy * h) / 2
      const x1 = dx === 0 ? x : wall[0] + (dx * wall[2]) / 2
      const y1 = dy === 0 ? y : wall[1] + (dy * wall[3]) / 2
      return {
        met: globalThis.Number(uvRect(clear, true, x0, x1, y0, y1).length > 0),
        length: Math.abs(x1 - x0) + Math.abs(y1 - y0),
        route: leaves ? G.straight(x0, y0, x1, y1) : G.straight(x1, y1, x0, y0)
      }
    })
    const [best] = ways.sort((p, q) => p.met - q.met || p.length - q.length)
    if (best !== undefined) out.routes[i] = best.route
  })

/**
 * A route's end inside its box, moved to the box's border: its first (or last) segment made a straight line from the
 * next point to where it meets the border facing that point.
 */
const snapInside = (route: Float64Array, box: P.Box, atEnd: boolean): Float64Array => {
  const n = route.length
  const next = atEnd ? n - 8 : 6
  const nx = P.v(route, next)
  const ny = P.v(route, next + 1)
  const border = P.facing(box[0], box[1], box[2], box[3], nx, ny)
  const segment = atEnd
    ? G.straight(nx, ny, border[0], border[1]).subarray(2)
    : G.straight(border[0], border[1], nx, ny)
  const out = new Float64Array(n)
  out.set(atEnd ? route.subarray(0, n - 6) : segment)
  out.set(atEnd ? segment : route.subarray(8), atEnd ? n - 6 : 8)
  return out
}

/**
 * A route's end short of its box, carried on to the border: a curve leaving the end along the route's own tangent and
 * meeting the border square to the side facing the end, its handles half the gap long (at least 10 px).
 */
const extendToBorder = (route: Float64Array, box: P.Box, atEnd: boolean, px: number, py: number): Float64Array => {
  const n = route.length
  const border = P.facing(box[0], box[1], box[2], box[3], px, py)
  const reach = Math.max(10, Math.hypot(border[0] - px, border[1] - py) / 2)
  const handle = atEnd ? n - 4 : 2
  const tx = px - P.v(route, handle)
  const ty = py - P.v(route, handle + 1)
  const tl = Math.hypot(tx, ty) || 1
  const curve = [
    px + (tx / tl) * reach,
    py + (ty / tl) * reach,
    border[0] + border[2] * reach,
    border[1] + border[3] * reach,
    border[0],
    border[1]
  ]
  const out = new Float64Array(n + 6)
  if (atEnd) {
    out.set(route)
    out.set(curve, n)
  } else {
    // At the start the curve runs the other way: its points reversed, pair by pair.
    for (let j = 0; j < 6; j += 2) {
      out[j] = P.v(curve, 4 - j)
      out[j + 1] = P.v(curve, 5 - j)
    }
    out.set(route, 6)
  }
  return out
}

/**
 * A line's end at a part that stands in for another, put on that part's border: snapped out when it lies inside,
 * carried on when it stops short, and left as it is when it is on the border already (within 0.75 px).
 */
export const fixEnd = (k: DetourCtx, out: DetourOut, i: number, id: string, atEnd: boolean): void => {
  const box = boxOf(k, out, id)
  const route = out.routes[i]
  if (box === undefined || route === undefined) return
  const n = route.length
  const px = P.v(route, atEnd ? n - 2 : 0)
  const py = P.v(route, atEnd ? n - 1 : 1)
  const dx = Math.abs(px - box[0])
  const dy = Math.abs(py - box[1])
  const within = dx < box[2] / 2 - 0.5 && dy < box[3] / 2 - 0.5
  const onBorder = Math.abs(dx - box[2] / 2) < 0.75 || Math.abs(dy - box[3] / 2) < 0.75
  if (within) out.routes[i] = snapInside(route, box, atEnd)
  else if (!onBorder) out.routes[i] = extendToBorder(route, box, atEnd, px, py)
}
