/**
 * Drop zones as convex hulls: the ground a part covers, the least convex shape round every mark that draws it, so a
 * turned, slanted or L-shaped part takes the pointer over what it draws and not over the empty corners of its box. A
 * zone is made once a part a scene (memory.ts `zoneOf`), or as a step of a glide (`zoneToward`); a pointer sample only
 * measures it: its box first, then its edges. Plain.
 */
import * as Geometry from "@effect-diagram/scene/Geometry"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Order from "effect/Order"
import { onSegment } from "./between.ts"

type Point = Scene.Point
type Mark = Scene.Mark

/** The ground a part covers: its hull, counter-clockwise (one point, or the two ends of a line, where flat), in its box. */
export interface Zone {
  readonly box: Scene.Box
  readonly hull: ReadonlyArray<Point>
  readonly area: number
}

/** How far off a hull's edge rounding may put a point drawn on it. */
const EPS = 1e-9
/** How far a curve may bulge past the chords its hull is read off, in the scene's px, and the most chords a cubic. */
const BULGE = 0.1
const CHORDS = 32

const cross = (a: Point, b: Point, p: Point): number => (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)

const BY_PLACE: Order.Order<Point> = /*#__PURE__*/ Order.combine(
  /*#__PURE__*/ Order.mapInput(Order.Number, (p: Point) => p.x),
  /*#__PURE__*/ Order.mapInput(Order.Number, (p: Point) => p.y)
)

/** One side of a hull: the points in order, each that does not turn left dropped, the last left to the other side. */
const side = (points: ReadonlyArray<Point>): Array<Point> => {
  const out: Array<Point> = []
  for (const p of points) {
    while (out.length >= 2) {
      const a = out[out.length - 2]
      const b = out[out.length - 1]
      if (a === undefined || b === undefined || cross(a, b, p) > EPS) break
      out.pop()
    }
    out.push(p)
  }
  out.pop()
  return out
}

/** The convex hull of some points, counter-clockwise, each corner once (Andrew's monotone chain). */
export const hullOf = (points: ReadonlyArray<Point>): ReadonlyArray<Point> => {
  const sorted = Array.dedupeAdjacentWith(Array.sort(points, BY_PLACE), (a, b) => a.x === b.x && a.y === b.y)
  return sorted.length < 3 ? sorted : [...side(sorted), ...side(Array.reverse(sorted))]
}

const areaOf = (hull: ReadonlyArray<Point>): number => {
  let twice = 0
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i]
    const b = hull[(i + 1) % hull.length]
    if (a !== undefined && b !== undefined) twice += a.x * b.y - b.x * a.y
  }
  return Math.max(0, twice / 2)
}

/** A hull's zone: none for no points, which no pointer reaches. */
const zoneIn = (hull: ReadonlyArray<Point>): Zone | undefined => {
  const box = Geometry.boxOfFlat(Array.flatMap(hull, (p) => [p.x, p.y]))
  return box === undefined ? undefined : { box, hull, area: areaOf(hull) }
}

/** A contour's points, its curves cut into chords that miss them by no more than `BULGE`. */
const chordsOf = (p: ReadonlyArray<number>, t: Scene.Matrix | undefined): ReadonlyArray<Point> => {
  const at = (i: number): Point => {
    const x = p[i] ?? Number.NaN
    const y = p[i + 1] ?? Number.NaN
    return t === undefined ? { x, y } : Geometry.apply(t, { x, y })
  }
  const out = p.length >= 2 ? [at(0)] : []
  for (let i = 0; i + 7 < p.length; i += 6) {
    const a = at(i)
    const b = at(i + 2)
    const c = at(i + 4)
    const d = at(i + 6)
    const bend = Math.max(
      Math.hypot(a.x - 2 * b.x + c.x, a.y - 2 * b.y + c.y),
      Math.hypot(b.x - 2 * c.x + d.x, b.y - 2 * c.y + d.y)
    )
    // Wang's bound: `n` chords of a cubic miss it by at most 3/4 of its bend over n².
    const n = Math.ceil(Math.sqrt((0.75 * bend) / BULGE))
    for (let k = 1; k < Math.min(CHORDS, n); k++) {
      const u = k / Math.min(CHORDS, n)
      out.push({ x: Geometry.bernstein(a.x, b.x, c.x, d.x, u), y: Geometry.bernstein(a.y, b.y, c.y, d.y, u) })
    }
    out.push(d)
  }
  return out
}

const outlineHull = (outline: Scene.Outline, t: Scene.Matrix | undefined): ReadonlyArray<Point> =>
  hullOf(Array.filter(
    Array.flatMap(outline.contours, (c) => chordsOf(c.points, t)),
    (p) => Number.isFinite(p.x) && Number.isFinite(p.y)
  ))

/** What of a hull lies within another, both convex: cut by each of its edges in turn. */
const cut = (hull: ReadonlyArray<Point>, by: ReadonlyArray<Point>): ReadonlyArray<Point> => {
  if (by.length < 3) return []
  let left = hull
  for (let i = 0; i < by.length; i++) {
    const a = by[i]
    const b = by[(i + 1) % by.length]
    if (a === undefined || b === undefined) continue
    const ring = left
    left = Array.flatMap(ring, (p, j) => {
      const q = ring[(j + 1) % ring.length] ?? p
      const dp = cross(a, b, p)
      const dq = cross(a, b, q)
      const kept = dp >= 0 ? [p] : []
      if (dp * dq >= 0) return kept
      const u = dp / (dp - dq)
      return [...kept, { x: p.x + (q.x - p.x) * u, y: p.y + (q.y - p.y) * u }]
    })
  }
  return hullOf(left)
}

/** A clip's shapes, told apart by tag. */
const { $is: isClip } = /*#__PURE__*/ Data.taggedEnum<Scene.ClipShape>()

/** A clip drawn by an outline of its own. */
const isOutlineClip = /*#__PURE__*/ isClip("Outline")

/** A clip as an outline: a box's and an ellipse's as a mark's of that shape. */
const clipOutline = (c: Scene.ClipShape): Scene.Outline =>
  isOutlineClip(c) ? c.outline : Scene.outline({ ...c, id: "clip", role: "decoration" })

/** The hull of what a mark draws, through its transform: what its clip leaves of it, read as that clip's own hull. */
const markHull = (m: Mark): ReadonlyArray<Point> => {
  const hull = outlineHull(Scene.outline(m), m.transform)
  return m.clip === undefined ? hull : cut(hull, outlineHull(clipOutline(m.clip), m.transform))
}

/** The ground some marks cover, each where it is drawn: none where they draw nothing. */
export const zoneRound = (marks: ReadonlyArray<Mark>): Zone | undefined => {
  const [only, ...others] = Array.map(marks, markHull)
  return only === undefined
    ? undefined
    : zoneIn(others.length === 0 ? only : hullOf([...only, ...Array.flatten(others)]))
}

/** The least zone over both. */
export const zoneOver = (a: Zone, b: Zone | undefined): Zone =>
  b === undefined || a === b ? a : zoneIn(hullOf([...a.hull, ...b.hull])) ?? a

/**
 * How far a point is from a zone, where that is no more than `reach`: 0 within it or on its edge, else the distance to
 * its nearest edge; past `reach`, endless. Its box, grown by `reach`, is read first, so most samples cost four
 * comparisons.
 */
export const zoneGap = (z: Zone, p: Point, reach = Infinity): number => {
  const { box, hull } = z
  const slack = reach + EPS
  if (p.x < box.x - slack || p.y < box.y - slack) return Infinity
  if (p.x > box.x + box.width + slack || p.y > box.y + box.height + slack) return Infinity
  // Of a hull of three corners or more only the edges the point is outside of can be nearest: outside none, it is in.
  let outside = hull.length < 3
  let least = Infinity
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i]
    const b = hull[(i + 1) % hull.length]
    if (a === undefined || b === undefined || (hull.length >= 3 && cross(a, b, p) >= 0)) continue
    const gap = onSegment(a, b, p).d
    outside = true
    if (gap < least) least = gap
  }
  if (!outside || least <= EPS) return 0
  return least <= slack ? least : Infinity
}

/** The most any point of either hull is from the other: as far as an edge goes from one to the other. */
const apart = (a: Zone, b: Zone): number => {
  let most = 0
  for (const p of a.hull) most = Math.max(most, zoneGap(b, p))
  for (const p of b.hull) most = Math.max(most, zoneGap(a, p))
  return most
}

/** A hull's corners from its lowest on, each with its edge to the next: none round a single point. */
const edgesFrom = (hull: ReadonlyArray<Point>, scale: number) => {
  let first = 0
  for (let i = 1; i < hull.length; i++) {
    const p = hull[i]
    const low = hull[first]
    if (p !== undefined && low !== undefined && (p.y < low.y || (p.y === low.y && p.x < low.x))) first = i
  }
  const at = (i: number): Point => hull[(first + i) % hull.length] ?? { x: 0, y: 0 }
  const edges = hull.length < 2 ? [] : Array.map(hull, (_, i): Point => {
    const a = at(i)
    const b = at(i + 1)
    return { x: (b.x - a.x) * scale, y: (b.y - a.y) * scale }
  })
  return { edges, start: at(0) }
}

/** Whether an edge points the second half of the way round from due right: where a run from the lowest corner comes down. */
const down = (e: Point): boolean => e.y < 0 || (e.y === 0 && e.x < 0)

/** How far on from one edge's way another points, above 0 where it comes later round: 0 where they point alike. */
const turnTo = (e: Point, f: Point): number => {
  if (down(e) !== down(f)) return down(f) ? 1 : -1
  const turn = e.x * f.y - e.y * f.x
  return Math.abs(turn) <= EPS * Math.hypot(e.x, e.y) * Math.hypot(f.x, f.y) ? 0 : turn
}

/** A zone `share` of the way from one to the other: every side as far along as any (their Minkowski mix). */
const mixed = (a: Zone, b: Zone, share: number): Zone => {
  const from = edgesFrom(a.hull, 1 - share)
  const to = edgesFrom(b.hull, share)
  let x = from.start.x * (1 - share) + to.start.x * share
  let y = from.start.y * (1 - share) + to.start.y * share
  const hull: Array<Point> = [{ x, y }]
  let i = 0
  let j = 0
  // Both run round from their lowest corners, so their edges are met in order of the way they point.
  while (i < from.edges.length || j < to.edges.length) {
    const e = from.edges[i]
    const f = to.edges[j]
    const turn = e === undefined ? -1 : f === undefined ? 1 : turnTo(e, f)
    if (turn >= 0) {
      x += e?.x ?? 0
      y += e?.y ?? 0
      i++
    }
    if (turn <= 0) {
      x += f?.x ?? 0
      y += f?.y ?? 0
      j++
    }
    hull.push({ x, y })
  }
  // The last edge comes back to the first corner.
  if (hull.length > 1) hull.pop()
  return zoneIn(hull) ?? b
}

/** A zone gone `d` px toward another: no side of it further, and the other itself once it is there. */
export const zoneToward = (a: Zone, b: Zone, d: number): Zone => {
  const left = apart(a, b)
  return left <= d ? b : mixed(a, b, d / left)
}
