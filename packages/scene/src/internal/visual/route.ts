/**
 * Connector routes. Stage 1 routes each connector at rest: straight, a curve leaving and entering along its spots'
 * faces, or orthogonal elbows chosen to cross the fewest other nodes. Stage 2 rubber-bands a route when its ends
 * move: a curve's control points through the similarity that takes the old ends to the new, an orthogonal route's
 * bends through the axis-wise map that does, its end segments repaired to stay horizontal or vertical (O(bends)).
 */
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import type * as Scene from "../scene/sceneTypes.ts"
import * as Anchors from "./anchors.ts"
import type { Route } from "./laid.ts"
import type { AnchorExpr, ConnectOptions, Ref } from "./visualTypes.ts"

type Point = Scene.Point

const dist = (a: Point, b: Point): number => Math.hypot(b.x - a.x, b.y - a.y)

const toward = (a: Point, b: Point): Point => {
  const d = dist(a, b)
  return d === 0 ? { x: 1, y: 0 } : { x: (b.x - a.x) / d, y: (b.y - a.y) / d }
}

const curve = (from: AnchorExpr, to: AnchorExpr, a0: Point, a1: Point): ReadonlyArray<Point> => {
  const f0 = Anchors.facing(from) ?? toward(a0, a1)
  const f1 = Anchors.facing(to) ?? toward(a1, a0)
  const l = dist(a0, a1) / 3
  return [a0, { x: a0.x + f0.x * l, y: a0.y + f0.y * l }, { x: a1.x + f1.x * l, y: a1.y + f1.y * l }, a1]
}

const crosses = (a: Point, b: Point, box: Scene.Box): boolean => {
  const x0 = Number.min(a.x, b.x)
  const x1 = Number.max(a.x, b.x)
  const y0 = Number.min(a.y, b.y)
  const y1 = Number.max(a.y, b.y)
  return x1 > box.x + 1 && x0 < box.x + box.width - 1 && y1 > box.y + 1 && y0 < box.y + box.height - 1
}

const horizontal = (
  f: Point | undefined
): boolean | undefined => (f === undefined ? undefined : Math.abs(f.x) >= Math.abs(f.y))

const score = (
  pts: ReadonlyArray<Point>,
  obstacles: ReadonlyArray<Scene.Box>,
  h0: boolean | undefined,
  h1: boolean | undefined
) => {
  const segments = Array.makeBy(Number.max(0, pts.length - 1), (i) => [pts[i] ?? pts[0], pts[i + 1] ?? pts[0]] as const)
  const hits = Array.reduce(
    obstacles,
    0,
    (n, b) => n + (Array.some(segments, ([a, c]) => a !== undefined && c !== undefined && crosses(a, c, b)) ? 1 : 0)
  )
  const first = segments[0]
  const last = segments[segments.length - 1]
  const along = (s: readonly [Point | undefined, Point | undefined] | undefined) =>
    s === undefined || s[0] === undefined || s[1] === undefined ? undefined : s[0].y === s[1].y
  const miss = (
    want: boolean | undefined,
    got: boolean | undefined
  ) => (want === undefined || got === undefined || want === got ? 0 : 1)
  const length = Array.reduce(segments, 0, (n, [a, c]) => n + (a === undefined || c === undefined ? 0 : dist(a, c)))
  return hits * 1000 + (miss(h0, along(first)) + miss(h1, along(last))) * 100 + segments.length * 10 + length * 0.01
}

/** Orthogonal elbows from `a0` to `a1`: the one crossing the fewest obstacles, leaving and entering along the spots. */
const elbows = (
  from: AnchorExpr,
  to: AnchorExpr,
  a0: Point,
  a1: Point,
  obstacles: ReadonlyArray<Scene.Box>
): ReadonlyArray<Point> => {
  const mx = (a0.x + a1.x) / 2
  const my = (a0.y + a1.y) / 2
  const candidates: ReadonlyArray<ReadonlyArray<Point>> = [
    ...(a0.x === a1.x || a0.y === a1.y ? [[a0, a1]] : []),
    [a0, { x: mx, y: a0.y }, { x: mx, y: a1.y }, a1],
    [a0, { x: a0.x, y: my }, { x: a1.x, y: my }, a1],
    [a0, { x: a1.x, y: a0.y }, a1],
    [a0, { x: a0.x, y: a1.y }, a1]
  ]
  const h0 = horizontal(Anchors.facing(from))
  const h1 = horizontal(Anchors.facing(to))
  const scored = Array.map(candidates, (pts, i) => [score(pts, obstacles, h0, h1), i] as const)
  const best = Array.reduce(scored, scored[0] ?? [Infinity, 0], (m, s) => (s[0] < m[0] ? s : m))
  return candidates[best[1]] ?? [a0, a1]
}

/** A connector's ends cut where they leave their nodes, when they are the nodes' centres. */
export const cutEnds = (
  pts: ReadonlyArray<Point>,
  from: AnchorExpr,
  to: AnchorExpr,
  options: ConnectOptions,
  lookup: (ref: Ref) => Anchors.Target
): ReadonlyArray<Point> => {
  const snap = options.snapTo ?? "outline"
  if (snap === "exact" || pts.length < 2) return pts
  const r0 = Anchors.centred(from)
  const r1 = Anchors.centred(to)
  const out = [...pts]
  const n = out.length
  const second = out[1]
  const before = out[n - 2]
  if (r0 !== undefined && second !== undefined) out[0] = Anchors.cut(lookup(r0), second, snap === "box")
  if (r1 !== undefined && before !== undefined) out[n - 1] = Anchors.cut(lookup(r1), before, snap === "box")
  return out
}

/** A connector routed at rest. */
export const route = (
  from: AnchorExpr,
  to: AnchorExpr,
  options: ConnectOptions,
  lookup: (ref: Ref) => Anchors.Target,
  obstacles: ReadonlyArray<Scene.Box>
): Route => {
  const snap = options.snapTo ?? "outline"
  const a0 = Anchors.point(from, lookup, snap)
  const a1 = Anchors.point(to, lookup, snap)
  const kind = options.route ?? "curved"
  const pts = kind === "straight"
    ? [a0, a1]
    : kind === "curved"
    ? curve(from, to, a0, a1)
    : elbows(from, to, a0, a1, obstacles)
  return { kind, ends: [a0, a1], points: cutEnds(pts, from, to, options, lookup) }
}

const similar = (a0: Point, a1: Point, b0: Point, b1: Point) => {
  const ux = a1.x - a0.x
  const uy = a1.y - a0.y
  const vx = b1.x - b0.x
  const vy = b1.y - b0.y
  const den = ux * ux + uy * uy
  if (den === 0) return (p: Point): Point => ({ x: p.x + b0.x - a0.x, y: p.y + b0.y - a0.y })
  const re = (vx * ux + vy * uy) / den
  const im = (vy * ux - vx * uy) / den
  return (p: Point): Point => {
    const dx = p.x - a0.x
    const dy = p.y - a0.y
    return { x: b0.x + dx * re - dy * im, y: b0.y + dx * im + dy * re }
  }
}

const axisMap = (a0: number, a1: number, b0: number, b1: number) => (v: number): number =>
  a0 === a1 ? v + (b0 - a0 + b1 - a1) / 2 : b0 + ((v - a0) * (b1 - b0)) / (a1 - a0)

/** An orthogonal route's bends carried to new ends, the end segments kept horizontal or vertical. */
const orthogonal = (r: Route, b0: Point, b1: Point): ReadonlyArray<Point> => {
  const [a0, a1] = r.ends
  const pts = r.points
  if (pts.length <= 2) {
    if (b0.x === b1.x || b0.y === b1.y) return [b0, b1]
    const across = a0.y === a1.y
    const mx = (b0.x + b1.x) / 2
    const my = (b0.y + b1.y) / 2
    return across ? [b0, { x: mx, y: b0.y }, { x: mx, y: b1.y }, b1] : [b0, { x: b0.x, y: my }, { x: b1.x, y: my }, b1]
  }
  const X = axisMap(a0.x, a1.x, b0.x, b1.x)
  const Y = axisMap(a0.y, a1.y, b0.y, b1.y)
  const out = Array.map(pts, (p, i) => (i === 0 ? b0 : i === pts.length - 1 ? b1 : { x: X(p.x), y: Y(p.y) }))
  const fix = (end: number, next: number) => {
    const e = out[end]
    const q = out[next]
    const was = pts[end]
    const wasNext = pts[next]
    if (e === undefined || q === undefined || was === undefined || wasNext === undefined) return
    out[next] = was.x === wasNext.x ? { x: e.x, y: q.y } : { x: q.x, y: e.y }
  }
  fix(0, 1)
  fix(out.length - 1, out.length - 2)
  return out
}

/** A route carried to new uncut ends (Stage 2's rubber band); the same route when they have not moved. */
export const band = (r: Route, b0: Point, b1: Point): ReadonlyArray<Point> => {
  const [a0, a1] = r.ends
  if (a0.x === b0.x && a0.y === b0.y && a1.x === b1.x && a1.y === b1.y) return r.points
  if (r.kind === "straight") return [b0, b1]
  if (r.kind === "curved") {
    const map = similar(a0, a1, b0, b1)
    return [b0, map(r.points[1] ?? a0), map(r.points[2] ?? a1), b1]
  }
  return orthogonal(r, b0, b1)
}
