/**
 * Outlines matched for a morph. Two contours are cut to as many cubic segments, each segment split exactly (de
 * Casteljau) in proportion to its length, so every corner of both shapes stays a corner; a closed contour is closed
 * explicitly, turned to the same winding as the one it meets (reversed when its signed area has the other sign, both
 * ways tried when one has none) and then cycled to the start that fits best; an open one is tried both ways round.
 * A line (an open contour whose ends are apart) met by a closed one is retraced, out to its end and back, a loop that
 * encloses nothing, its ends on the closed one's two corners nearest them and each way cut alike, so the line keeps
 * its extent and the outline grows from it; both then close, so a fade begun over that fade meets loops. Outlines of
 * different numbers of contours pair in order, a missing contour (a hole one shape lacks) a point at the centroid of
 * the one it meets, so it grows from nothing. Plain.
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
  const x0 = pt(points, 0)
  const y0 = pt(points, 1)
  const x1 = pt(points, n - 2)
  const y1 = pt(points, n - 1)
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
  let x = 0
  let y = 0
  for (let s = 0; s < n; s++) {
    x = x + pt(p, 6 * s) / n
    y = y + pt(p, 6 * s + 1) / n
  }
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
    const i = 6 * s
    const j = 6 * ((s + k) % n)
    d += (pt(a, i) - ax - pt(b, j) + bx) ** 2 + (pt(a, i + 1) - ay - pt(b, j + 1) + by) ** 2
  }
  return d
}

/** The start of closed `b` that fits closed `a` best, and how far off it is. */
const bestTurn = (a: ReadonlyArray<number>, b: ReadonlyArray<number>): { readonly k: number; readonly d: number } => {
  const n = Math.max(1, segmentsOf(a))
  const ca = centroid(a, n)
  const cb = centroid(b, n)
  let best = 0
  let bestD = Infinity
  for (let k = 0; k < n; k++) {
    const d = distance(a, b, k, bestD, ca, cb)
    if (d < bestD) {
      best = k
      bestD = d
    }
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
  const ax = l(0, 2)
  const ay = l(1, 3)
  const bx = l(2, 4)
  const by = l(3, 5)
  const cx = l(4, 6)
  const cy = l(5, 7)
  const dx = ax + (bx - ax) * t
  const dy = ay + (by - ay) * t
  const ex = bx + (cx - bx) * t
  const ey = by + (cy - by) * t
  const fx = dx + (ex - dx) * t
  const fy = dy + (ey - dy) * t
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
  const sa = signedArea(a)
  const sb = signedArea(b)
  if (sa !== 0 && sb !== 0) {
    const turned = Math.sign(sa) === Math.sign(sb) ? b : reversed(b)
    return rotated(turned, bestTurn(a, turned).k)
  }
  const fwd = bestTurn(a, b)
  const back = bestTurn(a, reversed(b))
  return back.d < fwd.d ? rotated(reversed(b), back.k) : rotated(b, fwd.k)
}

/**
 * Whether closed contours of as many points already fit as written: `cb` winds as `ca` does and fits it best from
 * its own start, so blending them point by point turns nothing inside out. Open contours always do, but a line met by
 * a closed contour, which is retraced to fit it.
 */
export const fitsAsWritten = (ca: Scene.Contour, cb: Scene.Contour): boolean => {
  if (linesMeetLoops([ca, cb])) return false
  if (!ca.closed || !cb.closed) return true
  const pa = closedExplicitly(ca.points)
  const pb = closedExplicitly(cb.points)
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

/** A point. */
type Point = readonly [x: number, y: number]

/** The on-curve point `s` of a chain (its start, then each segment's end), about `c`. */
const about = (
  p: ReadonlyArray<number>,
  s: number,
  [cx, cy]: Point
): Point => [pt(p, 6 * s) - cx, pt(p, 6 * s + 1) - cy]

/** The squared distance of two points. */
const apart = ([ax, ay]: Point, [bx, by]: Point): number => (ax - bx) ** 2 + (ay - by) ** 2

/** Whether a chain ends where it starts. */
const comesBack = (p: ReadonlyArray<number>): boolean =>
  p.length >= 2 && pt(p, 0) === pt(p, p.length - 2) && pt(p, 1) === pt(p, p.length - 1)

/** A line: an open contour whose ends are apart. A closed contour, or an open one that comes back, is a loop. */
const isLine = (c: Scene.Contour): boolean => !c.closed && !comesBack(c.points)

/** Whether a line meets a closed contour among `cs`: then each line is retraced (`retraced`), not run open. */
const linesMeetLoops = (cs: ReadonlyArray<Scene.Contour>): boolean =>
  Array.some(cs, (c) => c.closed) && Array.some(cs, isLine)

/** A loop as a chain: closed explicitly, of two segments at least (a loop of one is cut at its middle). */
const loopOf = (c: Scene.Contour): ReadonlyArray<number> => {
  const p = c.closed ? closedExplicitly(c.points) : c.points
  return segmentsOf(p) === 1 ? subdivide(p, 2) : p
}

/** A line's ends, about the mean of its on-curve points. */
const endsOf = (p: ReadonlyArray<number>): readonly [Point, Point] => {
  const n = segmentsOf(p)
  const c = centroid(p, n + 1)
  return [about(p, 0, c), about(p, n, c)]
}

/**
 * The two corners of loop `p` that a line's ends meet: of every two, the pair nearest `ends`, each about its own
 * shape's centroid, so where the shapes stand does not sway it; the earlier of two pairs alike. When the loop has
 * room, only pairs that leave each way `least` segments (the line's) count, so a fade begun over a fade cuts the
 * loop to no more segments than it has.
 */
const marksOf = (
  p: ReadonlyArray<number>,
  [start, end]: readonly [Point, Point],
  least: number
): readonly [number, number] => {
  const n = segmentsOf(p)
  const c = centroid(p, n)
  const room = n >= 2 * least
  let best: readonly [number, number] = [0, 1]
  let most: number = Infinity
  for (let i = 0; i < n; i++) {
    const a = apart(about(p, i, c), start)
    for (let j = 0; j < n && a < most; j++) {
      const k = (j - i + n) % n
      const d = a + apart(about(p, j, c), end)
      if (j !== i && (!room || (k >= least && n - k >= least)) && d < most) {
        best = [i, j]
        most = d
      }
    }
  }
  return best
}

/** A line run whichever way round puts its ends nearer `ends`: forwards unless backwards is strictly nearer. */
const facing = (p: ReadonlyArray<number>, [start, end]: readonly [Point, Point]): ReadonlyArray<number> => {
  const [a, b] = endsOf(p)
  return apart(b, start) + apart(a, end) < apart(a, start) + apart(b, end) ? reversed(p) : p
}

/** A chain's way out and way back: a line's out to its end and back the same way, a loop's from corner to corner. */
type Runs = readonly [out: ReadonlyArray<number>, back: ReadonlyArray<number>]

/** Loop `p` from its corner `i` to its corner `j`, and on round to `i` again. */
const loopRuns = (p: ReadonlyArray<number>, [i, j]: readonly [number, number]): Runs => {
  const n = segmentsOf(p)
  const turned = rotated(p, i)
  const k = (j - i + n) % n
  return [turned.slice(0, 2 + 6 * k), turned.slice(6 * k)]
}

/** The winding the loops among `chains` take: the lead's, or the first that encloses something; 0 when none does. */
const windingOf = (chains: ReadonlyArray<ReadonlyArray<number>>, lines: ReadonlyArray<boolean>, lead: number) => {
  const own = lines[lead] ? 0 : Math.sign(signedArea(chains[lead] ?? []))
  if (own !== 0) return own
  const first = Array.findFirst(chains, (p, i) => !lines[i] && signedArea(p) !== 0)
  return Option.match(first, { onNone: () => 0, onSome: (p) => Math.sign(signedArea(p)) })
}

/**
 * Where the lines' ends go, about the lead's centroid: a line lead's own ends; a loop lead's two corners nearest the
 * ends of the first line (`marksOf`, each way left `least` segments).
 */
const endsFor = (
  chains: ReadonlyArray<ReadonlyArray<number>>,
  lines: ReadonlyArray<boolean>,
  lead: number,
  least: number
): readonly [Point, Point] => {
  const head = chains[lead] ?? []
  if (lines[lead]) return endsOf(head)
  const line = Option.getOrElse(Array.findFirst(chains, (_, i) => lines[i] === true), () => head)
  const [i, j] = marksOf(head, endsOf(line), least)
  const c = centroid(head, segmentsOf(head))
  return [about(head, i, c), about(head, j, c)]
}

/**
 * Contours of which some close and some are lines, as closed chains of as many segments: each line run out and back
 * the same way (retraced: a loop that encloses nothing), each loop turned to one winding and cut at the two corners
 * the lines' ends meet (`endsFor`), and every chain's way out cut to as many segments as every other's, its way back
 * too, so the lines' ends stay on those corners all through. At least `SEGMENTS` in all (held to one a `resample` px
 * of the longest), shared out by the lead's two ways' lengths. None when a contour has no segment.
 */
const retraced = (
  contours: ReadonlyArray<Scene.Contour>,
  lead: number,
  resample: number
): ReadonlyArray<ReadonlyArray<number>> | undefined => {
  const lines = Array.map(contours, isLine)
  const chains = Array.map(contours, (c, i) => (lines[i] ? c.points : loopOf(c)))
  if (Array.some(chains, (p) => segmentsOf(p) === 0)) return undefined
  const least = Array.reduce(chains, 0, (most, p, i) => (lines[i] ? Math.max(most, segmentsOf(p)) : most))
  const ends = endsFor(chains, lines, lead, least)
  const sign = windingOf(chains, lines, lead)
  const runs = Array.map(chains, (p, i): Runs => {
    if (lines[i]) {
      const line = facing(p, ends)
      return [line, reversed(line)]
    }
    const turned = sign !== 0 && Math.sign(signedArea(p)) === -sign ? reversed(p) : p
    return loopRuns(turned, marksOf(turned, ends, least))
  })
  const [outMin, backMin] = Array.reduce(runs, [1, 1], ([o, b], [out, back]) => [
    Math.max(o, segmentsOf(out)),
    Math.max(b, segmentsOf(back))
  ])
  const longest = Array.reduce(runs, 0, (l, [out, back]) => Math.max(l, lengthOf(out) + lengthOf(back)))
  const floor = Number.clamp(Math.floor(longest / Math.max(1e-9, resample)), { minimum: 1, maximum: SEGMENTS })
  const total = Math.max(outMin + backMin, floor)
  const [l1 = 0, l2 = 0] = Array.map(runs[lead] ?? [], lengthOf)
  const share = l1 + l2 > 0 ? (total * l1) / (l1 + l2) : total / 2
  const m = Number.clamp(Math.round(share), { minimum: outMin, maximum: total - backMin })
  return Array.map(runs, ([out, back]) => [...subdivide(out, m), ...subdivide(back, total - m).slice(2)])
}

/**
 * Two contours as chains of as many segments, `to` fitted to `from`. Contours of one count that both close or both
 * stay open keep their points; a line met by a closed contour is retraced (`retraced`), and the pair closes; otherwise
 * both are cut to the larger count, and to at least `SEGMENTS` (held to one a `resample` px of the longer) when either
 * closes. None when either has no segment.
 */
export const align = (ca: Scene.Contour, cb: Scene.Contour, resample = 2): Paired | undefined => {
  if (linesMeetLoops([ca, cb])) {
    const [from, to] = retraced([ca, cb], 0, resample) ?? []
    return from === undefined || to === undefined ? undefined : { from, to, closed: true }
  }
  const closed = ca.closed && cb.closed
  const [pa, pb] = closed ? [closedExplicitly(ca.points), closedExplicitly(cb.points)] : [ca.points, cb.points]
  const sa = segmentsOf(pa)
  const sb = segmentsOf(pb)
  if (sa === 0 || sb === 0) return undefined
  const floor = ca.closed || cb.closed
    ? Number.clamp(Math.floor(Math.max(lengthOf(pa), lengthOf(pb)) / Math.max(1e-9, resample)), {
      minimum: 1,
      maximum: SEGMENTS
    })
    : 0
  const n = sa === sb && ca.closed === cb.closed ? sa : Math.max(floor, sa, sb)
  const fa = subdivide(pa, n)
  const fb = subdivide(pb, n)
  if (fa.length !== fb.length) return undefined
  return { from: fa, to: closed ? fitClosed(fa, fb) : fitOpen(fa, fb), closed: cb.closed }
}

/** A contour of `segments` segments all at the centroid of `c`'s points: a hole that grows from nothing. */
const collapsed = (c: Scene.Contour): Scene.Contour => {
  const n = Math.floor(c.points.length / 2)
  let x = 0
  let y = 0
  for (let i = 0; i < n; i++) {
    x = x + pt(c.points, 2 * i) / n
    y = y + pt(c.points, 2 * i + 1) / n
  }
  return {
    points: globalThis.Array.from({ length: c.points.length }, (_, i) => (i % 2 === 0 ? x : y)),
    closed: c.closed
  }
}

/**
 * One contour of each outline brought to one count of points, each fitted to the anchor's (`own[anchor]`); lines met
 * by a closed contour retraced (`retraced`), led by `own[lead]`, and every one of them closed. None when one fails.
 */
const fitted = (
  own: ReadonlyArray<Scene.Contour>,
  anchor: number,
  lead: number,
  resample: number | undefined
): ReadonlyArray<Scene.Contour> | undefined => {
  if (linesMeetLoops(own)) {
    const loops = retraced(own, lead, resample ?? 2)
    return loops === undefined ? undefined : Array.map(loops, (points) => ({ points, closed: true }))
  }
  const head = own[anchor] ?? own[lead]
  if (head === undefined) return undefined
  const pairs = Array.map(own, (c) => align(head, c, resample))
  // Each pair may cut the anchor to its own count: cut every pair's to the most, then fit again.
  const n = Array.reduce(pairs, 0, (most, q) => Math.max(most, q === undefined ? 0 : segmentsOf(q.from)))
  const from = subdivide(head.closed ? closedExplicitly(head.points) : head.points, n)
  const out: Array<Scene.Contour> = []
  for (const [i, c] of own.entries()) {
    const shaped = subdivide(c.closed && head.closed ? closedExplicitly(c.points) : c.points, n)
    if (shaped.length !== from.length) return undefined
    const points = i === anchor ? from : head.closed && c.closed ? fitClosed(from, shaped) : fitOpen(from, shaped)
    out.push({ points, closed: c.closed })
  }
  return out
}

/**
 * Any number of outlines brought to one shape of points, each fitted to the anchor's (index `anchor`): contour by
 * contour (`fitted`), a missing one a point at the anchor's (or the first present) contour's centroid. None when one
 * fails.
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
    const lead = present[anchor] === undefined
      ? Option.getOrElse(Array.findFirstIndex(present, (c) => c !== undefined), () => anchor)
      : anchor
    const first = present[lead]
    if (first === undefined) return undefined
    const own = Array.map(present, (c) => c ?? collapsed(first))
    const contours = fitted(own, anchor, lead, resample)
    if (contours === undefined) return undefined
    for (const [i, c] of own.entries()) out[i]?.push(contours[i] ?? c)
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
    const ca = oa.contours[k]
    const cb = ob.contours[k]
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

/**
 * Point lists of as many numbers averaged by weight, number by number; the first of them when the weights sum to
 * nothing.
 */
export const meanPoints = (
  lists: Array.NonEmptyReadonlyArray<ReadonlyArray<number>>,
  weights: ReadonlyArray<number>
): ReadonlyArray<number> => {
  // Plain loops: per point of every path of every blended frame (bench: the 20-node flowchart's frame 0.285 ms through
  // `mixMarks`'s mean a point, 0.170 ms here).
  const first = lists[0]
  let total = 0
  for (let j = 0; j < lists.length; j++) total += weights[j] ?? 0
  if (total === 0) return first
  const out: Array<number> = []
  for (let i = 0; i < first.length; i++) {
    let sum = 0
    for (let j = 0; j < lists.length; j++) sum += (lists[j]?.[i] ?? 0) * (weights[j] ?? 0)
    out.push(sum / total)
  }
  return out
}
