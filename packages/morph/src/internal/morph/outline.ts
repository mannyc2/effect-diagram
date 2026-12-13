/**
 * Outlines matched for a morph. Two contours are cut to as many cubic segments, each segment split exactly (de
 * Casteljau) in proportion to its length, so every corner of both shapes stays a corner; a closed contour is closed
 * explicitly, turned to the same winding as the one it meets (reversed when its signed area has the other sign, both
 * ways tried when one has none) and then cycled to the start that fits best; an open one is tried both ways round.
 * Outlines of different numbers of contours pair in order, a missing contour (a hole one shape lacks) a point at the
 * centroid of the one it meets, so it grows from nothing. Plain.
 */
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Order from "effect/Order"

/** A contour of one shape against one of another: the points to move from and to, and whether the end closes. */
export interface Paired {
  readonly from: ReadonlyArray<number>
  readonly to: ReadonlyArray<number>
  readonly closed: boolean
}

/** How many segments a closed morph is cut to at least, when the two shapes have different counts. */
export const SEGMENTS = 24

const pt = (points: ReadonlyArray<number>, i: number) => points[i] ?? 0

/** How many cubic segments a flat point list holds (a start, then six numbers a segment). */
export const segmentsOf = (points: ReadonlyArray<number>): number => Math.max(0, Math.floor((points.length - 2) / 6))

/** A closed contour's points with its closing segment written out: a straight one back to its start when it ends apart. */
export const closedExplicitly = (points: ReadonlyArray<number>): ReadonlyArray<number> => {
  const n = points.length
  if (n < 2) return points
  const [x0, y0, x1, y1] = [pt(points, 0), pt(points, 1), pt(points, n - 2), pt(points, n - 1)]
  if (x0 === x1 && y0 === y1) return points
  return [...points, x1 + (x0 - x1) / 3, y1 + (y0 - y1) / 3, x1 + ((x0 - x1) * 2) / 3, y1 + ((y0 - y1) * 2) / 3, x0, y0]
}

/** Twice the signed area of a contour's control polygon: its winding's sign (0 when it encloses nothing). */
export const signedArea = (points: ReadonlyArray<number>): number => {
  const n = Math.floor(points.length / 2)
  let a = 0
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n
    a += pt(points, 2 * i) * pt(points, 2 * j + 1) - pt(points, 2 * j) * pt(points, 2 * i + 1)
  }
  return a
}

/** A cubic chain run backwards: the same curve from its end to its start. */
export const reversed = (points: ReadonlyArray<number>): ReadonlyArray<number> => {
  const n = Math.floor(points.length / 2)
  const out: Array<number> = []
  for (let i = n - 1; i >= 0; i--) out.push(pt(points, 2 * i), pt(points, 2 * i + 1))
  return out
}

/** A closed chain started `k` segments on. */
export const rotated = (points: ReadonlyArray<number>, k: number): ReadonlyArray<number> => {
  const n = segmentsOf(points)
  if (n === 0 || k % n === 0) return points
  const out = [pt(points, 6 * k), pt(points, 6 * k + 1)]
  for (let s = 0; s < n; s++) for (let c = 0; c < 6; c++) out.push(pt(points, 2 + 6 * ((s + k) % n) + c))
  return out
}

/** The mean of a closed chain's `n` corners (its closing point, the start again, left out). */
const centroid = (p: ReadonlyArray<number>, n: number): readonly [number, number] => {
  let [x, y] = [0, 0]
  for (let s = 0; s < n; s++) [x, y] = [x + pt(p, 6 * s) / n, y + pt(p, 6 * s + 1) / n]
  return [x, y]
}

/**
 * The squared distance of two closed chains of as many corners, each about its own centroid, `b` started `k`
 * segments on: where the shapes stand does not sway which corner meets which, and the closing point (the start again)
 * counts once.
 */
const distance = (
  a: ReadonlyArray<number>,
  b: ReadonlyArray<number>,
  k: number,
  most: number,
  [ax, ay]: readonly [number, number],
  [bx, by]: readonly [number, number]
): number => {
  const n = Math.max(1, segmentsOf(a))
  let d = 0
  for (let s = 0; s < n && d < most; s++) {
    const [i, j] = [6 * s, 6 * ((s + k) % n)]
    d += (pt(a, i) - ax - pt(b, j) + bx) ** 2 + (pt(a, i + 1) - ay - pt(b, j + 1) + by) ** 2
  }
  return d
}

/** The start of closed `b` that fits closed `a` best, and how far off it is. */
const bestTurn = (a: ReadonlyArray<number>, b: ReadonlyArray<number>): { readonly k: number; readonly d: number } => {
  const n = Math.max(1, segmentsOf(a))
  const [ca, cb] = [centroid(a, n), centroid(b, n)]
  let [best, bestD] = [0, Infinity]
  for (let k = 0; k < n; k++) {
    const d = distance(a, b, k, bestD, ca, cb)
    if (d < bestD) [best, bestD] = [k, d]
  }
  return { k: best, d: bestD }
}

/** A segment's length, roughly: the mean of its chord and its control polygon. */
const segmentLength = (p: ReadonlyArray<number>, s: number): number => {
  const i = 6 * s
  const h = (a: number, b: number) => Math.hypot(pt(p, b) - pt(p, a), pt(p, b + 1) - pt(p, a + 1))
  return (h(i, i + 6) + h(i, i + 2) + h(i + 2, i + 4) + h(i + 4, i + 6)) / 2
}

/** Remainders largest first, the earlier segment first of two alike. */
const BY_REMAINDER: Order.Order<readonly [number, number]> = /*#__PURE__*/ Order.combine(
  /*#__PURE__*/ Order.flip(/*#__PURE__*/ Order.mapInput(Order.Number, (e: readonly [number, number]) => e[0])),
  /*#__PURE__*/ Order.mapInput(Order.Number, (e: readonly [number, number]) => e[1])
)

/** How many pieces each segment is cut into, `total` in all, by length (largest remainder), each at least one. */
const shares = (p: ReadonlyArray<number>, total: number): ReadonlyArray<number> => {
  const n = segmentsOf(p)
  const lengths = globalThis.Array.from({ length: n }, (_, s) => segmentLength(p, s))
  const sum = Number.sumAll(lengths)
  const extra = total - n
  const raw = Array.map(lengths, (l) => (sum > 0 ? (l / sum) * extra : extra / n))
  const out = Array.map(raw, (r) => 1 + Math.floor(r))
  let left = total - Number.sumAll(out)
  const order = Array.sort(Array.map(raw, (r, s) => [r - Math.floor(r), s] as const), BY_REMAINDER)
  for (const [, s] of order) {
    if (left <= 0) break
    out[s] = (out[s] ?? 1) + 1
    left--
  }
  return out
}

/** One cubic split at `t`: the six numbers of its first piece after the start, and its second piece's eight. */
const split = (c: ReadonlyArray<number>, t: number): readonly [ReadonlyArray<number>, ReadonlyArray<number>] => {
  const l = (a: number, b: number) => pt(c, a) + (pt(c, b) - pt(c, a)) * t
  const [ax, ay, bx, by, cx, cy] = [l(0, 2), l(1, 3), l(2, 4), l(3, 5), l(4, 6), l(5, 7)]
  const [dx, dy, ex, ey] = [ax + (bx - ax) * t, ay + (by - ay) * t, bx + (cx - bx) * t, by + (cy - by) * t]
  const [fx, fy] = [dx + (ex - dx) * t, dy + (ey - dy) * t]
  return [[ax, ay, dx, dy, fx, fy], [fx, fy, ex, ey, cx, cy, pt(c, 6), pt(c, 7)]]
}

/** A chain cut into `total` segments, each segment split exactly into pieces by its length: no corner moves. */
export const subdivide = (p: ReadonlyArray<number>, total: number): ReadonlyArray<number> => {
  const n = segmentsOf(p)
  if (n === 0 || total <= n) return p
  const counts = shares(p, total)
  const out = [pt(p, 0), pt(p, 1)]
  for (let s = 0; s < n; s++) {
    let rest: ReadonlyArray<number> = p.slice(6 * s, 6 * s + 8)
    for (let k = counts[s] ?? 1; k > 1; k--) {
      const [first, second] = split(rest, 1 / k)
      out.push(...first)
      rest = second
    }
    out.push(...rest.slice(2))
  }
  return out
}

/** The length of a chain, roughly. */
const lengthOf = (p: ReadonlyArray<number>): number => {
  let sum = 0
  for (let s = 0; s < segmentsOf(p); s++) sum += segmentLength(p, s)
  return sum
}

/** `b` closed and turned to fit closed `a` of as many segments: same winding, best start. */
const fitClosed = (a: ReadonlyArray<number>, b: ReadonlyArray<number>): ReadonlyArray<number> => {
  const [sa, sb] = [signedArea(a), signedArea(b)]
  if (sa !== 0 && sb !== 0) {
    const turned = Math.sign(sa) === Math.sign(sb) ? b : reversed(b)
    return rotated(turned, bestTurn(a, turned).k)
  }
  const [fwd, back] = [bestTurn(a, b), bestTurn(a, reversed(b))]
  return back.d < fwd.d ? rotated(reversed(b), back.k) : rotated(b, fwd.k)
}

/**
 * Whether closed contours of as many points already fit as written: `cb` winds as `ca` does and fits it best from
 * its own start, so blending them point by point turns nothing inside out. Open contours always do.
 */
export const fitsAsWritten = (ca: Scene.Contour, cb: Scene.Contour): boolean => {
  if (!ca.closed || !cb.closed) return true
  const [pa, pb] = [closedExplicitly(ca.points), closedExplicitly(cb.points)]
  if (pa.length !== pb.length) return true
  const fitted = fitClosed(pa, pb)
  return fitted === pb
}

/** The squared distance of two open chains of as many points, on-curve points only, end to end. */
const openDistance = (a: ReadonlyArray<number>, b: ReadonlyArray<number>): number => {
  let d = 0
  for (let s = 0; s <= segmentsOf(a); s++) {
    d += (pt(a, 6 * s) - pt(b, 6 * s)) ** 2 + (pt(a, 6 * s + 1) - pt(b, 6 * s + 1)) ** 2
  }
  return d
}

/** `b` run whichever way round fits open `a` of as many segments: forwards unless backwards is strictly nearer. */
const fitOpen = (a: ReadonlyArray<number>, b: ReadonlyArray<number>): ReadonlyArray<number> =>
  openDistance(a, reversed(b)) < openDistance(a, b) ? reversed(b) : b

/**
 * Two contours as chains of as many segments, `to` fitted to `from`. Contours of one count that both close or both
 * stay open keep their points; otherwise both are cut to the larger count, and to at least `SEGMENTS` (held to one a
 * `resample` px of the longer) when either closes. None when either has no segment.
 */
export const align = (ca: Scene.Contour, cb: Scene.Contour, resample = 2): Paired | undefined => {
  const closed = ca.closed && cb.closed
  const [pa, pb] = closed ? [closedExplicitly(ca.points), closedExplicitly(cb.points)] : [ca.points, cb.points]
  const [sa, sb] = [segmentsOf(pa), segmentsOf(pb)]
  if (sa === 0 || sb === 0) return undefined
  const floor = ca.closed || cb.closed
    ? Number.clamp(Math.floor(Math.max(lengthOf(pa), lengthOf(pb)) / Math.max(1e-9, resample)), {
      minimum: 1,
      maximum: SEGMENTS
    })
    : 0
  const n = sa === sb && ca.closed === cb.closed ? sa : Math.max(floor, sa, sb)
  const [fa, fb] = [subdivide(pa, n), subdivide(pb, n)]
  if (fa.length !== fb.length) return undefined
  return { from: fa, to: closed ? fitClosed(fa, fb) : fitOpen(fa, fb), closed: cb.closed }
}

/** A contour of `segments` segments all at the centroid of `c`'s points: a hole that grows from nothing. */
const collapsed = (c: Scene.Contour): Scene.Contour => {
  const n = Math.floor(c.points.length / 2)
  let [x, y] = [0, 0]
  for (let i = 0; i < n; i++) [x, y] = [x + pt(c.points, 2 * i) / n, y + pt(c.points, 2 * i + 1) / n]
  return {
    points: globalThis.Array.from({ length: c.points.length }, (_, i) => (i % 2 === 0 ? x : y)),
    closed: c.closed
  }
}

/**
 * Any number of outlines brought to one shape of points, each fitted to the anchor's (index `anchor`): contour by
 * contour, a missing one a point at the anchor's (or the first present) contour's centroid. None when one fails.
 */
export const alignMany = (
  outlines: ReadonlyArray<Scene.Outline>,
  anchor: number,
  resample?: number
): ReadonlyArray<Scene.Outline> | undefined => {
  const base = outlines[anchor]
  if (base === undefined) return undefined
  const most = Array.reduce(outlines, 0, (n, o) => Math.max(n, o.contours.length))
  const out = Array.map(outlines, (): Array<Scene.Contour> => [])
  for (let k = 0; k < most; k++) {
    const present = Array.map(outlines, (o) => o.contours[k])
    const lead = present[anchor] ??
      Option.getOrUndefined(Array.findFirst(present, (c): c is Scene.Contour => c !== undefined))
    if (lead === undefined) return undefined
    const own = Array.map(present, (c) => c ?? collapsed(lead))
    const head = own[anchor] ?? lead
    const pairs = Array.map(own, (c) => align(head, c, resample))
    // Each pair may cut the anchor to its own count: cut every pair's to the most, then fit again.
    const n = Array.reduce(pairs, 0, (most, q) => Math.max(most, q === undefined ? 0 : segmentsOf(q.from)))
    const from = subdivide(head.closed ? closedExplicitly(head.points) : head.points, n)
    for (const [i, c] of own.entries()) {
      const shaped = subdivide(c.closed && head.closed ? closedExplicitly(c.points) : c.points, n)
      if (shaped.length !== from.length) return undefined
      const to = i === anchor ? from : head.closed && c.closed ? fitClosed(from, shaped) : fitOpen(from, shaped)
      out[i]?.push({ points: to, closed: c.closed })
    }
  }
  return Array.map(outlines, (o, i) => ({ contours: out[i] ?? [], fillRule: o.fillRule }))
}

/** Two outlines' contours paired in order, a missing one a point at its partner's centroid; none when one fails. */
export const pairOutlines = (
  oa: Scene.Outline,
  ob: Scene.Outline,
  resample?: number
): ReadonlyArray<Paired> | undefined => {
  const out: Array<Paired> = []
  for (let k = 0; k < Math.max(oa.contours.length, ob.contours.length); k++) {
    const [ca, cb] = [oa.contours[k], ob.contours[k]]
    const q = ca !== undefined && cb !== undefined
      ? align(ca, cb, resample)
      : ca !== undefined
      ? align(ca, collapsed(ca), resample)
      : cb !== undefined
      ? align(collapsed(cb), cb, resample)
      : undefined
    if (q === undefined) return undefined
    out.push(q)
  }
  return out
}
