/**
 * Cross-group rerouting, obstacle-avoiding bracket detours, lane labels, group boxing, and end snapping. Plain.
 *
 * A bracket detour leaves one box from a side, runs along a lane across the flow clear of the parts in its way, and
 * enters the other box from the same side: three straight legs, corners rounded. It is found as its flow sees the page
 * (`turned`): a place is how far across the flow, then how far along it, so its lane is one number across, and its legs
 * leave and enter at a place along. Only what goes in (boxes) and what comes out (points, labels, rays) is turned.
 */
import * as Observe from "@effect-diagram/doc/Observe"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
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

/**
 * Two pairs of the page's numbers (a box's corners, its middle and its size, a line's end) as a flow sees them, each
 * pair across it then along it: turned for a flow across the page (`tb` false). Turned again, they are the page's.
 */
const turned = (q: G.Box4, tb: boolean): G.Box4 => (tb ? q : [q[1], q[0], q[3], q[2]])

/** A bracket detour as its flow sees it: which side it goes round, its lane, and where its legs leave and enter. */
interface Detour {
  /** What it keeps clear of. */
  readonly seen: Seen
  /** Its lane is vertical (a flow top to bottom or bottom to top): it sees the page as it is. */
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
type Leg = { readonly detour: Detour; readonly atStart: boolean; readonly middle: number; readonly length: number }
/** A line laid as a detour: from where to where its lane was found, and the room its label takes across it, either way. */
type Laid = { readonly i: number; readonly d: Detour; readonly span: G.Span; readonly half: number }

/** From where to where along the flow a detour's lane runs. */
const laneSpan = (d: Detour): G.Span => [Math.min(d.leaveAt, d.enterAt), Math.max(d.leaveAt, d.enterAt)]

/** A place in a detour's frame as a point of the page. */
const onPage = (d: Detour, across: number, along: number): G.Pt => (d.tb ? [across, along] : [along, across])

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

/**
 * A line's detour search, said to a sink that takes `SOLVER` (`DetourStep`): its tries, whether they ran out with no
 * clear detour (the line then keeps its route through the parts), the parts it weighed, and its rays under `PASS`.
 */
const told = (
  sink: Observe.Sink | undefined,
  edge: string,
  search: (tally?: Tally) => Detour | undefined
): Detour | undefined => {
  const out = Observe.taking(sink, Observe.SOLVER)
  if (out === undefined) return search()
  const rays: Array<number> | undefined = Observe.taking(sink, Observe.PASS) === undefined ? undefined : []
  const tally: Tally = { tries: 0, weighed: new Set(), rays }
  const found = search(tally)
  const step = { edge, tries: tally.tries, exhausted: found === undefined, obstacles: tally.weighed.size }
  out.emit(rays === undefined ? { _tag: "DetourStep", ...step } : { _tag: "DetourStep", ...step, rays })
  return found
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
  const ids: Array<string> = []
  const kinds: Array<number> = []
  const add = (b: G.Box4, id: string, kind: number) => (boxes.push(b), ids.push(id), kinds.push(kind))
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
  return { boxes, ids, kinds, grid: G.spatialGrid(boxes) }
}
type Boxes = ReturnType<typeof indexBoxes>

const obstaclesFor = (k: DetourCtx, ix: Boxes, a: string, b: string, groups: boolean) => {
  const ca = k.chainOf(a)
  const cb = k.chainOf(b)
  const holds = (id: string) => id === a || id === b || ca.includes(id) || cb.includes(id)
  const boxIf = (i: number): G.Box4 | undefined => {
    const id = ix.ids[i] ?? ""
    const kind = ix.kinds[i]
    const skip = kind === 0 ? id === a || id === b : kind === 1 ? !groups || holds(id) : !holds(id)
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

/** The parts in a line's way as its flow sees them: those between two places across it and two along it, each weighed. */
const seenBy =
  (query: Obstacles, tb: boolean, tally?: Tally) =>
  (across0: number, across1: number, along0: number, along1: number): ReadonlyArray<G.Box4> => {
    const left = Math.min(across0, across1)
    const right = Math.max(across0, across1)
    const near = Math.min(along0, along1)
    const far = Math.max(along0, along1)
    const found = tb ? query.rect(left, near, right, far) : query.rect(near, left, far, right)
    if (tally !== undefined) { for (const box of found) tally.weighed.add(box) }
    return tb ? found : Array.map(found, (box) => turned(box, tb))
  }
type Seen = ReturnType<typeof seenBy>

/** Where along the flow each part runs, but for the 2 px a line may touch it by; one no longer than that not at all. */
const spansOf = (parts: ReadonlyArray<G.Box4>): ReadonlyArray<G.Span> => {
  const out: Array<G.Span> = []
  for (const o of parts) if (o[1] + 2 < o[3] - 2) out.push([o[1] + 2, o[3] - 2])
  return out
}

/**
 * Where along a box's side a leg from it (at `from` across the flow) to the lane at `lane` runs clear: its middle, or
 * the nearest place within 35% of the side's length either way; none when every one is blocked.
 */
const clearLeg = (box: P.Box, seen: Seen, from: number, lane: number): number | undefined => {
  const middle = box[1]
  const most = box[3] * 0.35
  return G.nearestClear(middle, most, spansOf(seen(from, lane, middle - most - 1, middle + most + 1)), 4)
}

/** A search for one line's detour in one frame: what it sees, and what keeps its lane where it is. */
interface Search {
  readonly tb: boolean
  readonly seen: Seen
  /** How far past the boxes, and each part it runs into, the lane is. */
  readonly gap: number
  /** The least place across the flow a lane may have. */
  readonly min: number
  /** The lanes laid before it, how far from one it runs, and half the room its own label takes across the lane. */
  readonly laid: ReadonlyArray<Laid>
  readonly apart: number
  readonly half: number
  readonly tally: Tally | undefined
}

/** The lane moved out past each part it ran into, `gap` beyond it on the detour's side. */
const pastParts = (parts: ReadonlyArray<G.Box4>, side: number, lane: number, gap: number): number => {
  let at = lane
  for (const box of parts) at = side < 0 ? Math.min(at, box[0] - gap) : Math.max(at, box[2] + gap)
  return at
}

/**
 * A lane from `lo` to `hi` along the flow, moved out past each lane laid before it that it would run beside, half a
 * label's height apart. It only ever moves outward, to one of finitely many places, so it stops; where a lane lies so
 * far out that a step past it rounds back to it (past 2^53 times the step), it stays.
 */
const pastLanes = ({ apart, half, laid, tb }: Search, side: number, lane: number, lo: number, hi: number): number => {
  const beside = Array.filter(
    laid,
    ({ d, span: [p, q] }) => d.tb === tb && lo < q + apart && hi > p - apart
  )
  let at = lane
  for (let step = 0; step < laid.length * 2 + 4; step++) {
    const from = at
    for (const { d, half: other } of beside) {
      const room = Math.max(apart, Math.max(other, half) + 4)
      const next = d.lane + side * room
      if (Math.abs(at - d.lane) < room - 0.5 && side * (next - at) > 0) {
        if (!globalThis.Number.isFinite(next)) return at
        at = next
      }
    }
    if (at === from) break
  }
  return at
}

/** A detour round one side of two boxes, and its length across the flow, to choose the cheaper side by. */
type Sided = Detour & { readonly cost: number }

/**
 * The bracket detour round `side` (-1 or 1) of boxes `a` and `b`: its lane starts a `gap` past the outer of their
 * sides and moves out past each part on it and each lane it would run beside, until both legs and the lane run clear,
 * at most 24 tries; none when a leg finds no clear place, or the lane ends below `min`.
 */
const bracketSide = (a: P.Box, b: P.Box, side: number, search: Search): Sided | undefined => {
  const { gap, min, seen, tally, tb } = search
  const start = a[0] + (side * a[2]) / 2
  const end = b[0] + (side * b[2]) / 2
  let lane = side < 0 ? Math.min(start, end) - gap : Math.max(start, end) + gap
  for (let tries = 0; tries < 24; tries++) {
    if (tally !== undefined) tally.tries++
    const leaveAt = clearLeg(a, seen, start, lane)
    const enterAt = clearLeg(b, seen, end, lane)
    if (leaveAt === undefined || enterAt === undefined) return undefined
    const lo = Math.min(leaveAt, enterAt)
    const hi = Math.max(leaveAt, enterAt)
    const hit = seen(lane, lane, lo, hi)
    tally?.rays?.push(...turned([lane, lo, lane, hi], tb))
    const next = hit.length > 0 ? pastParts(hit, side, lane, gap) : pastLanes(search, side, lane, lo, hi)
    if (hit.length === 0 && next === lane) {
      const cost = Math.abs(lane - start) + Math.abs(lane - end)
      return lane >= min ? { seen, tb, side, lane, start, end, leaveAt, enterAt, cost } : undefined
    }
    lane = next
  }
  return undefined
}

/** The cheaper of the bracket detours round either side of two boxes of the page (the near side on a tie), or none. */
const bracket = (a: P.Box, b: P.Box, search: Search): Detour | undefined => {
  const near = bracketSide(turned(a, search.tb), turned(b, search.tb), -1, search)
  const far = bracketSide(turned(a, search.tb), turned(b, search.tb), 1, search)
  return near === undefined || (far !== undefined && far.cost < near.cost) ? far : near
}

/** Whether a detour's three legs all run clear. */
const clearDetour = (d: Detour): boolean =>
  d.seen(d.start, d.lane, d.leaveAt, d.leaveAt).length === 0 &&
  d.seen(d.lane, d.lane, d.leaveAt, d.enterAt).length === 0 &&
  d.seen(d.lane, d.end, d.enterAt, d.enterAt).length === 0

/** Forbidden shift intervals from a detour's lane when one end moves (`b + shift`) and `otherAt` stays fixed. */
const fixedEndLaneSpans = (
  d: Detour,
  otherEnd: number,
  otherAt: number,
  b: number,
  maxShift: number,
  out: Array<G.Span>
): boolean => {
  if (d.seen(d.lane, otherEnd, otherAt, otherAt).length > 0) return false
  const spanLo = Math.min(otherAt, b - maxShift) - 1
  const spanHi = Math.max(otherAt, b + maxShift) + 1
  for (const [lo, hi] of spansOf(d.seen(d.lane, d.lane, spanLo, spanHi))) {
    if (otherAt > lo && otherAt < hi) return false
    out.push(otherAt <= lo ? [lo - b, Infinity] : [-Infinity, hi - b])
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
  for (const [lo, hi] of spansOf(d.seen(d.lane, d.lane, loB - maxShift - 1, hiB + maxShift + 1))) {
    out.push([lo - hiB, hi - loB])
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
    for (const [lo, hi] of spansOf(d.seen(from, d.lane, b - maxShift - 1, b + maxShift + 1))) {
      forbidden.push([lo - b, hi - b])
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
 * Spreads the legs that share a box's side apart about its middle, up to 16 px each, in the order their lanes nest
 * (outer lanes outward): shifted together to the nearest place on the side where every detour stays clear, or left as
 * they were when it has none.
 */
const spreadLegs = (legs: ReadonlyArray<Leg>): void => {
  const at = (l: Leg) => (l.atStart ? l.detour.leaveAt : l.detour.enterAt)
  const runs = (l: Leg) => Number.sign((l.atStart ? l.detour.enterAt : l.detour.leaveAt) - at(l)) || 1
  const depth = (l: Leg) => Math.abs(l.detour.lane - (l.atStart ? l.detour.start : l.detour.end))
  const order = [...legs].sort((p, q) => runs(p) - runs(q) || (runs(p) < 0 ? depth(p) - depth(q) : depth(q) - depth(p)))
  const n = order.length
  const { length, middle } = legs[0] ?? { length: 0, middle: 0 }
  const step = Math.min(16, (length * 0.6) / Math.max(1, n - 1))
  const set = (l: Leg, value: number) => {
    if (l.atStart) l.detour.leaveAt = value
    else l.detour.enterAt = value
  }
  const before = Array.map(order, at)
  const bases = Array.map(order, (_, i) => middle + (i - (n - 1) / 2) * step)
  const apply = (shift: number): boolean => {
    Array.forEach(order, (l, i) => set(l, (bases[i] ?? 0) + shift))
    return Array.every(order, (l) => clearDetour(l.detour))
  }
  if (apply(0)) return
  Array.forEach(order, (l, i) => set(l, before[i] ?? 0))
  const maxShift = Math.max(0, length / 2 - ((n - 1) / 2) * step)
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
const setLabel = (out: DetourOut, i: number, [x, y]: G.Pt): void => {
  out.labels[i * 2] = x
  out.labels[i * 2 + 1] = y
}

/** Whether a line's label has a centre. */
const hasLabel = (out: DetourOut, i: number): boolean => !globalThis.Number.isNaN(out.labels[i * 2] ?? NaN)

/** Each detour laid as its rounded route, its legs spread first, and a label it has at the middle of its lane. */
const lay = (out: DetourOut, laid: ReadonlyArray<Laid>, legsAt: ReadonlyMap<string, Array<Leg>>): void => {
  for (const legs of legsAt.values()) if (legs.length > 1) spreadLegs(legs)
  for (const { d, i } of laid) {
    const legs = [[d.start, d.leaveAt], [d.lane, d.leaveAt], [d.lane, d.enterAt], [d.end, d.enterAt]] as const
    out.routes[i] = G.rounded(Array.map(legs, ([across, along]) => onPage(d, across, along)), 12)
    if (hasLabel(out, i)) setLabel(out, i, onPage(d, d.lane, (d.leaveAt + d.enterAt) / 2))
  }
}

/** A detour's two ends, each with the others at its box's side. */
const addLegs = (
  legsAt: Map<string, Array<Leg>>,
  { from, to }: Layout.Graph["edges"][number],
  detour: Detour,
  a: P.Box,
  b: P.Box
): void => {
  const add = (id: string, box: P.Box, atStart: boolean) => {
    const [, middle, , length] = turned(box, detour.tb)
    P.pushMap(legsAt, `${id}\u0000${detour.tb}\u0000${detour.side}`, { detour, atStart, middle, length })
  }
  add(from, a, true)
  add(to, b, false)
}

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
 * Each line between groups that runs through a part in its way laid round it as a bracket detour, its groups among the
 * obstacles, else drawn straight between its ends; each search said to `sink` (`DetourStep`, `SOLVER`).
 */
export const reroute = (k: DetourCtx, out: DetourOut, sink?: Observe.Sink): void => {
  let ix: Boxes | undefined
  const laid: Array<Laid> = []
  const legsAt = new Map<string, Array<Leg>>()
  Array.forEach(k.graph.edges, (e, i) => {
    const lv = k.levelOfEdge[i]
    if (lv === undefined || (out.routes[i]?.length ?? 0) < 8) return
    if (k.repAt(e.from, lv) === e.from && k.repAt(e.to, lv) === e.to) return
    const a = boxOf(k, out, e.from)
    const b = boxOf(k, out, e.to)
    if (a === undefined || b === undefined) return
    const { sign, tb } = P.dirTransform(k.directionOf(lv))
    const from = turned(a, tb)
    const to = turned(b, tb)
    const down = to[1] * sign - to[3] / 2 >= from[1] * sign + from[3] / 2
    const r = P.link(
      down ? turned([from[0], from[1] + (sign * from[3]) / 2, 0, sign], tb) : P.facing(a, b[0], b[1]),
      down ? turned([to[0], to[1] + (-sign * to[3]) / 2, 0, -sign], tb) : P.facing(b, a[0], a[1])
    )
    const boxes = ix ??= indexBoxes(k, out)
    const d = throughBoxes(r, obstaclesFor(k, boxes, e.from, e.to, false))
      ? told(sink, e.id, (tally) => {
        const seen = seenBy(obstaclesFor(k, boxes, e.from, e.to, true), tb, tally)
        return bracket(a, b, { tb, seen, gap: k.edgeGap, min: -Infinity, laid: [], apart: 0, half: 0, tally })
      })
      : undefined
    if (d === undefined) {
      out.routes[i] = r
      if (hasLabel(out, i)) setLabel(out, i, [G.cubicMid(r, 0), G.cubicMid(r, 1)])
      return
    }
    laid.push({ i, d, span: laneSpan(d), half: 0 })
    addLegs(legsAt, e, d, a, b)
  })
  lay(out, laid, legsAt)
}

/** Where along a lane each part of the frame keeps a label's middle from, the label reaching so far either way. */
const labelSpans = (parts: ReadonlyArray<G.Box4>, lane: number, [across, along]: G.Pt): ReadonlyArray<G.Span> => {
  const out: Array<G.Span> = []
  for (const o of parts) {
    if (lane - across < o[2] && lane + across > o[0] && o[1] - along < o[3] + along) {
      out.push([o[1] - along, o[3] + along])
    }
  }
  return out
}

/** Each detour's label put on its lane, clear of the parts and the other labels, and of the other lanes if it can be. */
const placeDetourLabels = (k: DetourCtx, out: DetourOut, ix: Boxes, laid: ReadonlyArray<Laid>): void => {
  const moved = new Set(Array.map(laid, (t) => t.i))
  const blocked: Array<G.Box4> = Array.filter(ix.boxes, (_, i) => ix.kinds[i] !== 1)
  Array.forEach(k.graph.edges, ({ label }, i) => {
    const r = out.routes[i] ?? P.NONE
    if (moved.has(i) || label === undefined) return
    if (hasLabel(out, i)) {
      blocked.push(boxAt(label.width, label.height, P.v(out.labels, i * 2), P.v(out.labels, i * 2 + 1)))
    } else if (r.length === 8) blocked.push(boxAt(label.width, label.height, G.cubicMid(r, 0), G.cubicMid(r, 1)))
  })
  for (const { d, i } of laid) {
    const label = k.graph.edges[i]?.label
    if (label === undefined) continue
    const here = (page: G.Box4) => turned(page, d.tb)
    const half = onPage(d, label.width / 2, label.height / 2)
    const lines = Array.flatMap(laid, ({ d: o }): Array<G.Box4> => {
      const [lo, hi] = laneSpan(o)
      return o === d ? [] : [here(turned([o.lane - 1, lo, o.lane + 1, hi], o.tb))]
    })
    const [lo, hi] = laneSpan(d)
    const mid = (lo + hi) / 2
    const most = (hi - lo) / 2
    const parts = labelSpans(Array.map(blocked, here), d.lane, half)
    const along = G.nearestClear(mid, most, [...parts, ...labelSpans(lines, d.lane, half)], 4) ??
      G.nearestClear(mid, most, parts, 4) ??
      mid
    const [x, y] = onPage(d, d.lane, along)
    setLabel(out, i, [x, y])
    blocked.push(boxAt(label.width, label.height, x, y))
  }
}

/**
 * Each line whose route runs through a part laid round the parts in its way as a bracket detour, across or along
 * the flow, whichever costs less, clear of the lanes laid before it; each search said to `sink` (`DetourStep`).
 */
export const around = (k: DetourCtx, out: DetourOut, sink?: Observe.Sink): void => {
  let ix: Boxes | undefined
  const apart = k.edgeGap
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
  const cost = (d: Detour) => Math.abs(d.lane - d.start) + Math.abs(d.lane - d.end) + Math.abs(d.enterAt - d.leaveAt)
  const laid: Array<Laid> = []
  const legsAt = new Map<string, Array<Leg>>()
  for (const { a, b, blocks, e, i } of wanted) {
    const w = (e.label?.width ?? 0) / 2
    const h = (e.label?.height ?? 0) / 2
    const d = told(sink, e.id, (tally) => {
      const search = (tb: boolean, gap: number, min: number, half: number) =>
        bracket(a, b, { tb, seen: seenBy(blocks, tb, tally), gap, min, laid, apart, half, tally })
      const down = search(true, apart, w, 0)
      const over = search(false, Math.max(apart, h + 4), h, h)
      return down === undefined || (over !== undefined && cost(over) < cost(down)) ? over : down
    })
    if (d === undefined) continue
    laid.push({ i, d, span: laneSpan(d), half: d.tb ? 0 : h })
    addLegs(legsAt, e, d, a, b)
  }
  lay(out, laid, legsAt)
  placeDetourLabels(k, out, ix, laid)
}

/**
 * The four straight ways from a box to the border of one round it, the shortest first: each its route, from the border
 * in unless it `leaves` the box, and the strip it runs in.
 */
export const waysOut = ([x, y, w, h]: P.Box, wall: P.Box, leaves: boolean) =>
  Array.map([[0, 1], [0, -1], [1, 0], [-1, 0]] as const, ([dx, dy]) => {
    const x0 = x + (dx * w) / 2
    const y0 = y + (dy * h) / 2
    const x1 = dx === 0 ? x : wall[0] + (dx * wall[2]) / 2
    const y1 = dy === 0 ? y : wall[1] + (dy * wall[3]) / 2
    return {
      strip: [x0, x1, y0, y1] as const,
      length: Math.abs(x1 - x0) + Math.abs(y1 - y0),
      route: leaves ? G.straight(x0, y0, x1, y1) : G.straight(x1, y1, x0, y0)
    }
  }).sort((p, q) => p.length - q.length)

/**
 * Each line between a part and a group around it, which no level lays out: straight from the part to the group's
 * border, by the shortest of the four ways that meets no other part, else the shortest.
 */
export const outward = (k: DetourCtx, out: DetourOut): void => {
  let ix: Boxes | undefined
  Array.forEach(k.graph.edges, ({ from, to }, i) => {
    if (k.levelOfEdge[i] !== undefined) return
    const leaves = k.chainOf(from).includes(to)
    const [part, group] = leaves ? [from, to] : [to, from]
    if (!k.chainOf(part).includes(group)) return
    const box = boxOf(k, out, part)
    const wall = boxOf(k, out, group)
    if (box === undefined || wall === undefined) return
    ix ??= indexBoxes(k, out)
    const seen = seenBy(obstaclesFor(k, ix, part, group, true), true)
    const ways = waysOut(box, wall, leaves)
    const best = Array.findFirst(ways, ({ strip }) => seen(...strip).length === 0)
    out.routes[i] = Option.getOrElse(best, () => ways[0])?.route ?? P.NONE
  })
}

/**
 * A route's end inside its box, moved to the box's border: its first (or last) segment made a straight line from the
 * next point to where it meets the border facing that point.
 */
const snapInside = (route: Float64Array, box: P.Box, atEnd: boolean): Float64Array => {
  const n = route.length
  const next = atEnd ? n - 8 : 6
  const nx = P.v(route, next)
  const ny = P.v(route, next + 1)
  const border = P.facing(box, nx, ny)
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
  const border = P.facing(box, px, py)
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
