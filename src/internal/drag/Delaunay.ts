import type { Point } from "../../model/Mark.ts"

// The triangulation a `between` blends through. Each state the drag can reach puts the grabbed point somewhere;
// those points are triangulated (Bowyer and Watson's way, which is plenty for the tens of states a drag has), and a
// pointer is located in its triangle, where its three weights are its barycentric coordinates. A pointer outside
// every triangle is moved to the nearest point of the hull, and weighs the two ends of the edge it lands on. One
// point, two, or points in a line have no triangle: the hull is then the line through them, in order.

/** Three points by their indices, from the lowest, turning the way the hull does. */
export type Triangle = readonly [number, number, number]

export type Triangulation = Readonly<{
  points: ReadonlyArray<Point>
  /** The triangles that fill the hull, in the order of their indices. Points in a line have none. */
  triangles: ReadonlyArray<Triangle>
  /** The hull's points, each an index into `points`, in order around it. Collinear points stay on it. */
  hull: ReadonlyArray<number>
}>

export type Located = Readonly<{
  /** How far the pointer is from the hull: zero inside it. */
  distance: number
  /** Each weighted point's index and weight, the weights summing to 1. */
  weights: ReadonlyArray<readonly [number, number]>
}>

/** A weight, or a share of an edge's length or of a distance, this near zero is zero. */
const EPSILON = 1e-9

/** A sum this small beside the size of its terms is rounding, and stands for zero. */
const ROUNDING = 1e-12

/** Twice the area of the triangle o, a, b: over zero where the three turn the way the hull does. */
const cross = (o: Point, a: Point, b: Point): number => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x)

/**
 * Which way o, a and b turn: over zero the way the hull does, under zero against it, and zero where they are in a
 * line. The area is weighed against the two products it is the difference of, and not against a fixed size, so
 * points a millionth of a pixel apart turn as surely as points a hundred pixels apart.
 */
const turn = (o: Point, a: Point, b: Point): number => {
  const left = (a.x - o.x) * (b.y - o.y)
  const right = (a.y - o.y) * (b.x - o.x)
  return Math.abs(left - right) <= ROUNDING * (Math.abs(left) + Math.abs(right)) ? 0 : left - right
}

const isSame = (a: Point, b: Point): boolean => Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) < 1e-6

/** A point with its index among the points given. */
type Site = Readonly<{ index: number; point: Point }>

/** Three sites that turn the way the hull does. */
type Corners = readonly [Site, Site, Site]

/**
 * The sites on the hull, counter-clockwise, keeping those that lie on its edges: Andrew's monotone chain. Sites in
 * one line are the line, in order along it, since the chain would run out and back.
 */
const hullOf = (sites: ReadonlyArray<Site>): ReadonlyArray<Site> => {
  const sorted = [...sites].sort((a, b) => a.point.x - b.point.x || a.point.y - b.point.y)
  const first = sorted[0]
  const last = sorted.at(-1)
  if (first === undefined || last === undefined || sorted.every((site) => turn(first.point, last.point, site.point) === 0)) return sorted
  // Whether the chain's last site is inside the turn from the one before it to the next.
  const isInside = (chain: ReadonlyArray<Site>, next: Site): boolean => {
    const end = chain.at(-1)
    const before = chain.at(-2)
    return end !== undefined && before !== undefined && turn(before.point, end.point, next.point) < 0
  }
  const chain = (order: ReadonlyArray<Site>): ReadonlyArray<Site> => {
    const out: Array<Site> = []
    for (const site of order) {
      while (isInside(out, site)) out.pop()
      out.push(site)
    }
    return out
  }
  return [...chain(sorted).slice(0, -1), ...chain([...sorted].reverse()).slice(0, -1)]
}

/**
 * A triangle while the sites are added. One with no apex is the outside of an outer edge: all the plane past that
 * edge. It names the edge's ends the other way round from the triangle the edge belongs to, as the triangle across
 * an edge does.
 */
type Live = Readonly<{ from: Site; to: Site; apex: Site | undefined }>

/** A first triangle, with the outside of each of its edges. */
const firstOf = ([a, b, c]: Corners): ReadonlyArray<Live> => [
  { from: a, to: b, apex: c },
  { from: b, to: a, apex: undefined },
  { from: c, to: b, apex: undefined },
  { from: a, to: c, apex: undefined }
]

/**
 * Whether d is inside the circle through a, b and c, which turn the way the hull does. It's the sign of a
 * determinant, with no centre found on the way, so a triangle nearly flat, whose circle is vast, is judged as well
 * as any. A point on the circle is not inside it.
 */
const isInCircle = (a: Point, b: Point, c: Point, d: Point): boolean => {
  const ax = a.x - d.x
  const ay = a.y - d.y
  const bx = b.x - d.x
  const by = b.y - d.y
  const cx = c.x - d.x
  const cy = c.y - d.y
  const a2 = ax * ax + ay * ay
  const b2 = bx * bx + by * by
  const c2 = cx * cx + cy * cy
  const determinant = a2 * (bx * cy - by * cx) + b2 * (cx * ay - cy * ax) + c2 * (ax * by - ay * bx)
  const size = a2 * (Math.abs(bx * cy) + Math.abs(by * cx)) + b2 * (Math.abs(cx * ay) + Math.abs(cy * ax)) + c2 * (Math.abs(ax * by) + Math.abs(ay * bx))
  return determinant > ROUNDING * size
}

/** Whether a triangle goes when a site is added: the site is inside its circle, or past an outer edge or on it. */
const goesFor = ({ from, to, apex }: Live, site: Point): boolean => {
  if (apex !== undefined) return isInCircle(from.point, to.point, apex.point, site)
  const side = turn(from.point, to.point, site)
  const along = (site.x - from.point.x) * (to.point.x - from.point.x) + (site.y - from.point.y) * (to.point.y - from.point.y)
  const back = (site.x - to.point.x) * (from.point.x - to.point.x) + (site.y - to.point.y) * (from.point.y - to.point.y)
  return side > 0 || (side === 0 && along > 0 && back > 0)
}

/**
 * The triangles with one more site, Bowyer and Watson's way: the triangles the site is in the circle of go, and the
 * site is joined to each edge around the hole they leave. The method is often run inside one vast triangle, whose
 * corners are taken out at the end. That loses a triangle nearly flat at the hull, since its circle reaches past
 * any triangle drawn around the points. Here the outside of each outer edge is a triangle too, so a site past the
 * hull opens a hole like any other.
 */
const added = (triangles: ReadonlyArray<Live>, site: Site, count: number): ReadonlyArray<Live> => {
  // An edge by its two ends' indices. The outside counts as one more site, after the last.
  const key = (from: Site | undefined, to: Site | undefined): number => (from?.index ?? count) * (count + 1) + (to?.index ?? count)
  const edgesOf = ({ from, to, apex }: Live): ReadonlyArray<readonly [Site | undefined, Site | undefined]> => [[from, to], [to, apex], [apex, from]]
  const gone = new Set(triangles.filter((triangle) => goesFor(triangle, site.point)))
  const inHole = new Set([...gone].flatMap((triangle) => edgesOf(triangle).map(([from, to]) => key(from, to))))
  const made = [...gone].flatMap((triangle) =>
    edgesOf(triangle).flatMap(([from, to]): ReadonlyArray<Live> => {
      // An edge whose triangle across goes too is inside the hole, and not around it.
      if (inHole.has(key(to, from))) return []
      if (from === undefined) return to === undefined ? [] : [{ from: to, to: site, apex: undefined }]
      if (to === undefined) return [{ from: site, to: from, apex: undefined }]
      return [{ from, to, apex: site }]
    })
  )
  return [...triangles.filter((triangle) => !gone.has(triangle)), ...made]
}

/**
 * The sites' triangles, each site added in the order given, so that four sites on one circle keep the triangle the
 * first three made. Sites in one line have no triangle. The first site off the line makes one with the line's first
 * and last, and the line's other sites are added to it.
 */
const triangulated = (sites: ReadonlyArray<Site>, count: number): ReadonlyArray<Corners> => {
  let triangles: ReadonlyArray<Live> = []
  let line: ReadonlyArray<Site> = []
  for (const site of sites) {
    const first = line[0]
    const last = line.at(-1)
    if (triangles.length > 0) triangles = added(triangles, site, count)
    else if (first === undefined || last === undefined) line = [site]
    else {
      const side = turn(first.point, last.point, site.point)
      if (side === 0) line = [...line, site]
      else triangles = line.slice(1, -1).reduce((made, other) => added(made, other, count), firstOf(side > 0 ? [first, last, site] : [last, first, site]))
    }
  }
  return triangles.flatMap(({ from, to, apex }): ReadonlyArray<Corners> => (apex === undefined ? [] : [[from, to, apex]]))
}

const fromLowest = ([a, b, c]: Corners): Triangle =>
  a.index < b.index && a.index < c.index ? [a.index, b.index, c.index] : b.index < c.index ? [b.index, c.index, a.index] : [c.index, a.index, b.index]

/** The points triangulated. */
export const make = (points: ReadonlyArray<Point>): Triangulation => {
  // A point where an earlier one sits stands for nothing the earlier one doesn't, so it isn't triangulated.
  const sites: Array<Site> = []
  points.forEach((point, index) => {
    if (!sites.some((site) => isSame(site.point, point))) sites.push({ index, point })
  })
  const triangles = triangulated(sites, points.length).map(fromLowest).sort((s, t) => s[0] - t[0] || s[1] - t[1] || s[2] - t[2])
  return { points, triangles, hull: hullOf(sites).map((site) => site.index) }
}

const nearestOnSegment = (p: Point, a: Point, b: Point): Readonly<{ point: Point; t: number }> => {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const length2 = dx * dx + dy * dy
  const t = length2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / length2))
  return { point: { x: a.x + dx * t, y: a.y + dy * t }, t }
}

/** Where the pointer falls among the points: in a triangle with its three weights, or on the hull's nearest edge. */
export const locate = (triangulation: Triangulation, pointer: Point): Located => {
  const { points, triangles, hull } = triangulation
  for (const [a, b, c] of triangles) {
    const pa = points[a]
    const pb = points[b]
    const pc = points[c]
    if (pa === undefined || pb === undefined || pc === undefined) continue
    const area = cross(pa, pb, pc)
    const wa = cross(pointer, pb, pc) / area
    const wb = cross(pa, pointer, pc) / area
    const wc = 1 - wa - wb
    if (wa >= -EPSILON && wb >= -EPSILON && wc >= -EPSILON) {
      const weights: Array<readonly [number, number]> = []
      for (const [index, weight] of [[a, wa], [b, wb], [c, wc]] as const) {
        if (weight > EPSILON) weights.push([index, weight])
      }
      const total = weights.reduce((sum, [, weight]) => sum + weight, 0)
      return { distance: 0, weights: weights.map(([index, weight]) => [index, weight / total] as const) }
    }
  }
  const [first, ...rest] = hull
  if (first === undefined) return { distance: Infinity, weights: [] }
  if (rest.length === 0) {
    const only = points[first]
    if (only === undefined) return { distance: Infinity, weights: [] }
    return { distance: Math.hypot(pointer.x - only.x, pointer.y - only.y), weights: [[first, 1]] }
  }
  // The hull's edges, each point with the one after it: around the hull where it has triangles, so that the last
  // point's edge is back to the first, and along it where its points are a line, whose last point has none.
  const next = triangles.length > 0 ? [...rest, first] : rest
  const edges = hull.flatMap((a, at) => {
    const b = next[at]
    return b === undefined ? [] : [[a, b] as const]
  })
  let best: Located | undefined
  for (const [a, b] of edges) {
    const pa = points[a]
    const pb = points[b]
    if (pa === undefined || pb === undefined) continue
    const { point, t } = nearestOnSegment(pointer, pa, pb)
    const distance = Math.hypot(pointer.x - point.x, pointer.y - point.y)
    // Nearer by a share of the distance, and not by a fixed length, so that a drawing a hundred-thousandth the size
    // picks the edge it picks at full size: there, a billionth is a ten-thousandth at full size.
    if (best === undefined || distance < best.distance * (1 - EPSILON)) {
      const weights: Array<readonly [number, number]> = t <= EPSILON ? [[a, 1]] : t >= 1 - EPSILON ? [[b, 1]] : [[a, 1 - t], [b, t]]
      best = { distance, weights }
    }
  }
  return best ?? { distance: Infinity, weights: [] }
}
