/**
 * A `between`'s weights by where its targets sit. Outside their hull the pointer is projected onto the hull's nearest
 * edge, so at most two states weigh; inside, by the `interpolation` asked for: `"delaunay"`, the pointer's barycentric
 * weights in the Delaunay triangle it falls in, or `"natural-neighbor"`, Sibson's. Either way the blend is each state
 * exactly at its target and the weights sum to 1. Two targets, or targets on a line: the nearest segment. Plain.
 *
 * Sibson's weights are how much of each target's Voronoi cell the pointer would take, were it a target too. They turn
 * smoothly wherever the pointer is but at a target, where barycentric ones break at every triangle's edge; and four
 * targets on a square weigh a quarter each at its middle, where two triangles leave two of them out.
 *
 * Two targets under a screen px apart (`near`; twins) share what both weigh as Sibson's weights do, within the hull: the
 * thin triangles they make farther off would hand it from one to the other in less than a px. Outside it the projection
 * is exact, so a target under a px inside an edge of the hull still takes the blend within that px.
 *
 * `outside: "project"` and `"nearest-edge"` read the same here: the hull is convex, so the nearest point on it lies on
 * its nearest edge.
 *
 * The triangles, their circles and neighbours, and the hull's edges are the targets' alone, so they are made once and
 * kept while the targets stay where they are (`meshOf`): a pointer sample finds its triangle and weighs.
 */
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Order from "effect/Order"

type Point = Scene.Point
type Tri = readonly [number, number, number]
type Edge = readonly [number, number]

const EPS = 1e-9
const ORIGIN: Point = { x: 0, y: 0 }
const nth = (pts: ReadonlyArray<Point>, i: number): Point => pts[i] ?? ORIGIN

const orient = (a: Point, b: Point, c: Point): number => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)

/** Whether `p` lies inside the circle through the triangle's corners, whichever way round they go. */
const inCircle = (a: Point, b: Point, c: Point, p: Point): boolean => {
  const ax = a.x - p.x
  const ay = a.y - p.y
  const bx = b.x - p.x
  const by = b.y - p.y
  const cx = c.x - p.x
  const cy = c.y - p.y
  const det = (ax * ax + ay * ay) * (bx * cy - cx * by) - (bx * bx + by * by) * (ax * cy - cx * ay) +
    (cx * cx + cy * cy) * (ax * by - bx * ay)
  return orient(a, b, c) > 0 ? det > EPS : det < -EPS
}

/** The Delaunay triangles of distinct points, by Bowyer-Watson: a handful of states, so plain and quadratic. */
export const delaunay = (pts: ReadonlyArray<Point>): ReadonlyArray<Tri> => {
  const n = pts.length
  if (n < 3) return []
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const p of pts) {
    minX = Math.min(minX, p.x)
    minY = Math.min(minY, p.y)
    maxX = Math.max(maxX, p.x)
    maxY = Math.max(maxY, p.y)
  }
  // The triangle round them all is far enough off that every flat triangle of theirs, whose circle is wide, is found.
  const d = Math.max(maxX - minX, maxY - minY, 1) * 1e6
  const mx = (minX + maxX) / 2
  const my = (minY + maxY) / 2
  const all: Array<Point> = [...pts, { x: mx - d, y: my - d }, { x: mx + d, y: my - d }, { x: mx, y: my + d }]
  let tris: Array<Tri> = [[n, n + 1, n + 2]]
  for (let i = 0; i < n; i++) {
    const p = nth(all, i)
    const bad = Array.filter(tris, ([a, b, c]) => inCircle(nth(all, a), nth(all, b), nth(all, c), p))
    if (bad.length === 0) continue
    const count = new Map<string, readonly [number, number]>()
    const seen = new Map<string, number>()
    for (const [a, b, c] of bad) {
      for (const [u, v] of [[a, b], [b, c], [c, a]] as const) {
        const k = u < v ? `${u},${v}` : `${v},${u}`
        seen.set(k, (seen.get(k) ?? 0) + 1)
        count.set(k, [u, v])
      }
    }
    tris = Array.filter(tris, (t) => !bad.includes(t))
    for (const [k, [u, v]] of count) if (seen.get(k) === 1) tris.push([u, v, i])
  }
  return Array.filter(
    tris,
    ([a, b, c]) => a < n && b < n && c < n && Math.abs(orient(nth(all, a), nth(all, b), nth(all, c))) > EPS
  )
}

/**
 * `p` projected onto the segment `ab`: how far along it (0 to 1) and how far from it. `p` is the pointer, or where a
 * blend's member puts the grabbed point (view.ts `twinsPassed`).
 */
export const onSegment = (a: Point, b: Point, p: Point): { readonly t: number; readonly d: number } => {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const len2 = dx * dx + dy * dy
  const t = len2 < EPS ? 0 : Number.clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / len2, { minimum: 0, maximum: 1 })
  return { t, d: Math.hypot(a.x + t * dx - p.x, a.y + t * dy - p.y) }
}

/** Weights on the nearest of some segments, by index pairs: `1 - t` and `t` on its ends. */
const nearestEdge = (
  pts: ReadonlyArray<Point>,
  edges: ReadonlyArray<Edge>,
  p: Point
): Array<number> => {
  const w = Array.map(pts, () => 0)
  let best: { readonly u: number; readonly v: number; readonly t: number; readonly d: number } | undefined
  for (const [u, v] of edges) {
    const s = onSegment(nth(pts, u), nth(pts, v), p)
    if (best === undefined || s.d < best.d) best = { u, v, ...s }
  }
  if (best === undefined) return w
  w[best.u] = 1 - best.t
  w[best.v] = (w[best.v] ?? 0) + best.t
  return w
}

/** The edges around triangles: those of one of them only. */
const hullOf = (tris: ReadonlyArray<Tri>): ReadonlyArray<Edge> => {
  const seen = new Map<string, Edge>()
  const twice = new Set<string>()
  for (const [a, b, c] of tris) {
    for (const [u, v] of [[a, b], [b, c], [c, a]] as const) {
      const k = u < v ? `${u},${v}` : `${v},${u}`
      if (seen.has(k)) twice.add(k)
      else seen.set(k, [u, v])
    }
  }
  return Array.flatMap(Array.fromIterable(seen), ([k, e]) => (twice.has(k) ? [] : [e]))
}

/** The segments between neighbours, of points on a line. */
const chainOf = (pts: ReadonlyArray<Point>): ReadonlyArray<Edge> => {
  const order = Array.sort(
    Array.map(pts, (_, i) => i),
    Order.combine(
      Order.mapInput(Order.Number, (i: number) => nth(pts, i).x),
      Order.mapInput(Order.Number, (i: number) => nth(pts, i).y)
    )
  )
  return Array.zip(order, Array.drop(order, 1))
}

/** A Delaunay triangle, counter-clockwise, with its circle and, across each edge (from corner `i` to the next), what is. */
interface Cell {
  readonly corners: Tri
  readonly x: number
  readonly y: number
  readonly r2: number
  /** The triangle across each edge, by its place in the mesh: -1 where the edge is the hull's. */
  readonly across: readonly [number, number, number]
}

/** The circumcentre of a triangle of two points and the origin: no numbers where the three are on a line. */
const centreOf = (ax: number, ay: number, bx: number, by: number): Point => {
  const d = 2 * (ax * by - ay * bx)
  const a2 = ax * ax + ay * ay
  const b2 = bx * bx + by * by
  return { x: (a2 * by - b2 * ay) / d, y: (b2 * ax - a2 * bx) / d }
}

const cellsOf = (pts: ReadonlyArray<Point>, tris: ReadonlyArray<Tri>): ReadonlyArray<Cell> => {
  const turned = Array.map(
    tris,
    ([a, b, c]): Tri => (orient(nth(pts, a), nth(pts, b), nth(pts, c)) > 0 ? [a, b, c] : [a, c, b])
  )
  const owner = new Map<string, number>()
  for (const [i, [a, b, c]] of turned.entries()) {
    owner.set(`${a},${b}`, i)
    owner.set(`${b},${c}`, i)
    owner.set(`${c},${a}`, i)
  }
  return Array.map(turned, (corners): Cell => {
    const [a, b, c] = corners
    const o = nth(pts, a)
    const p = nth(pts, b)
    const q = nth(pts, c)
    const { x, y } = centreOf(p.x - o.x, p.y - o.y, q.x - o.x, q.y - o.y)
    const back = (u: number, v: number) => owner.get(`${v},${u}`) ?? -1
    return { corners, x: x + o.x, y: y + o.y, r2: x * x + y * y, across: [back(a, b), back(b, c), back(c, a)] }
  })
}

/** What targets are to any pointer: where each is, their triangles, the edges that weigh outside them, and twins. */
interface Mesh {
  readonly at: ReadonlyArray<Point>
  readonly near: number
  readonly cells: ReadonlyArray<Cell>
  readonly edges: ReadonlyArray<Edge>
  /** The targets that lie within `near` of each other, two or more together. */
  readonly twins: ReadonlyArray<ReadonlyArray<number>>
}

/** Targets all within `near` of each other, taken in the order listed, each in one set at most. */
const twinsOf = (pts: ReadonlyArray<Point>, near: number): ReadonlyArray<ReadonlyArray<number>> => {
  const sets: Array<Array<number>> = []
  for (const [i, p] of pts.entries()) {
    const own = Array.findFirst(
      sets,
      Array.every((j) => Math.hypot(nth(pts, j).x - p.x, nth(pts, j).y - p.y) < near)
    )
    if (Option.isSome(own)) own.value.push(i)
    else sets.push([i])
  }
  return Array.filter(sets, (set) => set.length > 1)
}

/**
 * Each between's mesh, by its first target: a match gathers its targets into a new list every sample, but a target is
 * the same point till a render lands somewhere else, and one that is gone takes its mesh with it.
 */
const meshes = /*#__PURE__*/ new WeakMap<Point, Mesh>()

/** The mesh of some targets, made again once any of them has moved. */
export const meshOf = (pts: ReadonlyArray<Point>, near = 0): Mesh => {
  const first = nth(pts, 0)
  const known = meshes.get(first)
  if (
    known !== undefined && known.near === near && known.at.length === pts.length &&
    Array.every(known.at, (q, i) => q.x === pts[i]?.x && q.y === pts[i]?.y)
  ) return known
  const tris = delaunay(pts)
  const mesh: Mesh = {
    at: Array.map(pts, ({ x, y }) => ({ x, y })),
    near,
    cells: cellsOf(pts, tris),
    edges: tris.length > 0 ? hullOf(tris) : chainOf(pts),
    twins: twinsOf(pts, near)
  }
  meshes.set(first, mesh)
  return mesh
}

/** The triangle a point falls in, by its place in the mesh, and its barycentric weights on the corners. */
interface Found {
  readonly cell: number
  readonly shares: readonly [number, number, number]
}

const find = (mesh: Mesh, p: Point): Found | undefined => {
  for (const [cell, { corners: [a, b, c] }] of mesh.cells.entries()) {
    const A = nth(mesh.at, a)
    const B = nth(mesh.at, b)
    const C = nth(mesh.at, c)
    const det = orient(A, B, C)
    const u = orient(p, B, C) / det
    const v = orient(A, p, C) / det
    const w = 1 - u - v
    if (u >= -EPS && v >= -EPS && w >= -EPS) return { cell, shares: [Math.max(0, u), Math.max(0, v), Math.max(0, w)] }
  }
  return undefined
}

const barycentric = (mesh: Mesh, { cell, shares }: Found): Array<number> => {
  const w = Array.map(mesh.at, () => 0)
  const corners = mesh.cells[cell]?.corners ?? [0, 0, 0]
  for (const k of [0, 1, 2] as const) w[corners[k]] = shares[k]
  return w
}

/** An edge round the triangles whose circles hold a point: the corner it goes to, and the triangle it is of. */
interface Rim {
  readonly to: number
  readonly cell: number
}

/** Whether a triangle's circle holds a point: not where it is on it but for rounding, as a fourth target on it is. */
const holds = (cell: Cell, p: Point): boolean => (p.x - cell.x) ** 2 + (p.y - cell.y) ** 2 < cell.r2 * (1 - 1e-12)

/** The triangles whose circles hold `p`, from the one it falls in across their edges, by the edges round them all. */
const cavity = (mesh: Mesh, p: Point, from: number): ReadonlyMap<number, Rim> => {
  const within = new Map<number, boolean>([[from, true]])
  const taken = (i: number): boolean => {
    const known = within.get(i)
    if (known !== undefined) return known
    const cell = mesh.cells[i]
    const held = cell !== undefined && holds(cell, p)
    within.set(i, held)
    if (held) open.push(i)
    return held
  }
  const open = [from]
  const rim = new Map<number, Rim>()
  for (let i = open.pop(); i !== undefined; i = open.pop()) {
    const cell = mesh.cells[i]
    if (cell === undefined) continue
    for (const k of [0, 1, 2] as const) {
      const other = cell.across[k]
      if (other < 0 || !taken(other)) rim.set(cell.corners[k], { to: cell.corners[(k + 1) % 3] ?? 0, cell: i })
    }
  }
  return rim
}

/** The triangle after one, counter-clockwise round its corner `k`: -1 past the hull. */
const after = (cell: Cell, k: number): number => cell.across[(cell.corners.indexOf(k) + 2) % 3] ?? -1

/**
 * Sibson's weights at a point within the hull: of each target round it, the ground the point's Voronoi cell would take
 * of the target's, between the two corners the new cell has beside the target and the old cell's corners it covers (the
 * middles of the circles that hold the point, round the target). On the hull's edge the cell has no end, and the
 * weights are the edge's own, which they come to as the point does.
 */
const natural = (mesh: Mesh, p: Point, found: Found): Array<number> => {
  const home = mesh.cells[found.cell]
  const plain = barycentric(mesh, found)
  // Off its circle, the point is rounding away from a corner, all of it the corner's.
  if (home === undefined || !holds(home, p)) return plain
  // Each edge with the corner across from it, whose share is none on the edge.
  for (const [edge, corner] of [[0, 2], [1, 0], [2, 1]] as const) {
    if (home.across[edge] < 0 && found.shares[corner] < EPS) return plain
  }
  const rim = cavity(mesh, p, found.cell)
  /** The new cell's corner beside the edge from target `u` to `v`, from the point. */
  const corner = (u: number, v: number): Point => {
    const a = nth(mesh.at, u)
    const b = nth(mesh.at, v)
    return centreOf(a.x - p.x, a.y - p.y, b.x - p.x, b.y - p.y)
  }
  const corners = new Map<number, Point>()
  const before = new Map<number, number>()
  for (const [u, { to }] of rim) {
    corners.set(u, corner(u, to))
    before.set(to, u)
  }
  const w = Array.map(mesh.at, () => 0)
  let sum = 0
  for (const [k, out] of rim) {
    const first = corners.get(k) ?? ORIGIN
    const last = corners.get(before.get(k) ?? -1) ?? ORIGIN
    const end = rim.get(before.get(k) ?? -1)?.cell ?? -1
    let twice = last.x * first.y - last.y * first.x
    let at = first
    let cell = out.cell
    // Round the target, from the triangle of the edge that leaves it to that of the edge that comes to it.
    for (let turn = 0; turn < mesh.cells.length; turn++) {
      const c = mesh.cells[cell]
      if (c === undefined) break
      const next = { x: c.x - p.x, y: c.y - p.y }
      twice += at.x * next.y - at.y * next.x
      at = next
      if (cell === end) break
      cell = after(c, k)
    }
    twice += at.x * last.y - at.y * last.x
    w[k] = Math.max(0, twice)
    sum += w[k] ?? 0
  }
  return sum > 0 && globalThis.Number.isFinite(sum) ? Array.map(w, (x) => x / sum) : plain
}

/** Barycentric weights with what twins weigh together shared among them as Sibson's weights share it. */
const shared = (mesh: Mesh, p: Point, found: Found): Array<number> => {
  const w = barycentric(mesh, found)
  if (mesh.twins.length === 0) return w
  const smooth = natural(mesh, p, found)
  for (const set of mesh.twins) {
    const both = Array.reduce(set, 0, (t, i) => t + (w[i] ?? 0))
    const of = Array.reduce(set, 0, (t, i) => t + (smooth[i] ?? 0))
    if (of > EPS) { for (const i of set) w[i] = (both * (smooth[i] ?? 0)) / of }
  }
  return w
}

/** How a between weighs within its targets' hull, and how near, in their px, targets are twins. */
export interface Reading {
  readonly natural?: boolean | undefined
  readonly near?: number | undefined
}

/**
 * The weights of distinct targets at `p`, summing to 1: all of it on a target `p` is at; within the hull barycentric in
 * the Delaunay triangle `p` falls in, or Sibson's (`natural`); else on the hull's nearest edge (on the nearest segment
 * between neighbours, where the targets lie on a line).
 */
export const weightsAt = (pts: ReadonlyArray<Point>, p: Point, reading?: Reading): ReadonlyArray<number> => {
  if (pts.length === 1) return [1]
  const on = Array.findFirstIndex(pts, (q) => Math.abs(q.x - p.x) < EPS && Math.abs(q.y - p.y) < EPS)
  if (Option.isSome(on)) return Array.map(pts, (_, i) => (i === on.value ? 1 : 0))
  const mesh = meshOf(pts, reading?.near)
  const found = find(mesh, p)
  if (found === undefined) return nearestEdge(pts, mesh.edges, p)
  return reading?.natural === true ? natural(mesh, p, found) : shared(mesh, p, found)
}
