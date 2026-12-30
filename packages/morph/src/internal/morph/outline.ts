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
import { closeExplicitly, reversed, segmentsOf, signedArea, split } from "@effect-diagram/scene/Geometry"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import type { Numbers } from "./mean.ts"

/** How many segments a closed morph is cut to at least, when the two shapes have different counts. */
export const SEGMENTS = 24

const pt = (points: Numbers, i: number) => points[i] ?? 0

/** A closed chain started `k` segments on. */
export const rotated = (points: Numbers, k: number): Numbers =>
  k === 0 ? points : [...points.slice(6 * k), ...points.slice(2, 6 * k + 2)]

/** The mean of a closed chain's `n` corners (its closing point, the start again, left out). */
const centroid = (p: Numbers, n: number): readonly [number, number] => {
  let x = 0
  let y = 0
  for (let s = 0; s < n; s++) {
    x = x + pt(p, 6 * s) / n
    y = y + pt(p, 6 * s + 1) / n
  }
  return [x, y]
}

/**
 * `b` run to fit `a`, of as many segments: whichever way round puts its on-curve points nearest `a`'s, forwards unless
 * backwards is strictly nearer. A loop keeps the way that winds as `a` does, where both enclose something, and starts
 * where it fits best, each loop read about its own centroid: where the shapes stand does not sway which corner meets
 * which, and the closing point (the start again) counts once.
 */
const fit = (a: Numbers, b: Numbers, loops: boolean): Numbers => {
  const n = segmentsOf(a)
  const wind = loops ? Math.sign(signedArea(a)) * Math.sign(signedArea(b)) : 0
  const ways = wind === 0 ? [b, reversed(b)] : [wind > 0 ? b : reversed(b)]
  const [ax, ay] = loops ? centroid(a, n) : [0, 0]
  let best = b
  let least = Infinity
  for (const way of ways) {
    const [bx, by] = loops ? centroid(way, n) : [0, 0]
    for (let k = 0; k < (loops ? n : 1); k++) {
      let d = 0
      for (let s = 0; s < (loops ? n : n + 1) && d < least; s++) {
        const i = 6 * s
        const j = loops ? 6 * ((s + k) % n) : i
        d += (pt(a, i) - ax - pt(way, j) + bx) ** 2 + (pt(a, i + 1) - ay - pt(way, j + 1) + by) ** 2
      }
      if (d < least) {
        best = rotated(way, k)
        least = d
      }
    }
  }
  return best
}

/** A segment's length, roughly: the mean of its chord and its control polygon. */
const segmentLength = (p: Numbers, s: number): number => {
  const i = 6 * s
  const h = (a: number, b: number) => Math.hypot(pt(p, b) - pt(p, a), pt(p, b + 1) - pt(p, a + 1))
  return (h(i, i + 6) + h(i, i + 2) + h(i + 2, i + 4) + h(i + 4, i + 6)) / 2
}

/** Remainders largest first. */
const BY_REMAINDER = /*#__PURE__*/ Order.flip(
  /*#__PURE__*/ Order.mapInput(Order.Number, ([left]: readonly [number, number]) => left)
)

/** Each segment's length. */
const lengthsOf = (p: Numbers): Numbers =>
  globalThis.Array.from({ length: segmentsOf(p) }, (_, s) => segmentLength(p, s))

/** How many pieces each segment is cut into, `total` in all, by length (largest remainder), each at least one. */
const shares = (p: Numbers, total: number): Numbers => {
  const n = segmentsOf(p)
  const lengths = lengthsOf(p)
  const sum = Number.sumAll(lengths)
  const extra = total - n
  const raw = Array.map(lengths, (l) => (sum > 0 ? (l / sum) * extra : extra / n))
  const out = Array.map(raw, (r) => 1 + Math.floor(r))
  // Of two alike, the earlier: the sort is stable.
  const order = Array.sort(Array.map(raw, (r, s) => [r - Math.floor(r), s] as const), BY_REMAINDER)
  for (const [, s] of Array.take(order, total - Number.sumAll(out))) out[s] = (out[s] ?? 1) + 1
  return out
}

/** A chain cut into `total` segments, each segment split exactly into pieces by its length: no corner moves. */
export const subdivide = (p: Numbers, total: number): Numbers => {
  const n = segmentsOf(p)
  if (n === 0 || total <= n) return p
  const counts = shares(p, total)
  const out = [pt(p, 0), pt(p, 1)]
  for (let s = 0; s < n; s++) {
    let rest: Numbers = p.slice(6 * s, 6 * s + 8)
    for (let k = counts[s] ?? 1; k > 1; k--) {
      const [first, second] = split(rest, 1 / k)
      out.push(...first.slice(2))
      rest = second
    }
    out.push(...rest.slice(2))
  }
  return out
}

/** The length of a chain, roughly. */
const lengthOf = (p: Numbers): number => Number.sumAll(lengthsOf(p))

/**
 * Whether closed contours of as many points already fit as written: `cb` winds as `ca` does and fits it best from
 * its own start, so blending them point by point turns nothing inside out. Open contours always do, but a line met by
 * a closed contour, which is retraced to fit it.
 */
export const fitsAsWritten = (ca: Scene.Contour, cb: Scene.Contour): boolean => {
  if (linesMeetLoops([ca, cb])) return false
  if (!ca.closed && !cb.closed) return true
  const pa = closeExplicitly(ca.points)
  const pb = closeExplicitly(cb.points)
  if (pa.length !== pb.length) return true
  return fit(pa, pb, true) === pb
}

/** A point. */
type Point = readonly [x: number, y: number]

/** The on-curve point `s` of a chain (its start, then each segment's end), about `c`. */
const about = (
  p: Numbers,
  s: number,
  [cx, cy]: Point
): Point => [pt(p, 6 * s) - cx, pt(p, 6 * s + 1) - cy]

/** The squared distance of two points. */
const apart = ([ax, ay]: Point, [bx, by]: Point): number => (ax - bx) ** 2 + (ay - by) ** 2

/** Whether a chain ends where it starts. */
const comesBack = (p: Numbers): boolean =>
  p.length >= 2 && pt(p, 0) === pt(p, p.length - 2) && pt(p, 1) === pt(p, p.length - 1)

/** A line: an open contour whose ends are apart. A closed contour, or an open one that comes back, is a loop. */
const isLine = (c: Scene.Contour): boolean => !c.closed && !comesBack(c.points)

/** Whether a line meets a closed contour among `cs`: then each line is retraced (`retraced`), not run open. */
const linesMeetLoops = (cs: ReadonlyArray<Scene.Contour>): boolean =>
  Array.some(cs, (c) => c.closed) && Array.some(cs, isLine)

/** A loop as a chain: closed explicitly, of two segments at least (a loop of one is cut at its middle). */
const loopOf = (c: Scene.Contour): Numbers => {
  const p = c.closed ? closeExplicitly(c.points) : c.points
  return segmentsOf(p) === 1 ? subdivide(p, 2) : p
}

/** A line's ends, about the mean of its on-curve points. */
const endsOf = (p: Numbers): readonly [Point, Point] => {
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
  p: Numbers,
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
const facing = (p: Numbers, [start, end]: readonly [Point, Point]): Numbers => {
  const [a, b] = endsOf(p)
  return apart(b, start) + apart(a, end) < apart(a, start) + apart(b, end) ? reversed(p) : p
}

/** A chain's way out and way back: a line's out to its end and back the same way, a loop's from corner to corner. */
type Runs = readonly [out: Numbers, back: Numbers]

/** Loop `p` from its corner `i` to its corner `j`, and on round to `i` again. */
const loopRuns = (p: Numbers, [i, j]: readonly [number, number]): Runs => {
  const n = segmentsOf(p)
  const turned = rotated(p, i)
  const k = (j - i + n) % n
  return [turned.slice(0, 2 + 6 * k), turned.slice(6 * k)]
}

/** The winding the loops among `chains` take: the lead's, or the first that encloses something; 0 when none does. */
const windingOf = (chains: ReadonlyArray<Numbers>, lines: ReadonlyArray<boolean>, lead: number) => {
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
  chains: ReadonlyArray<Numbers>,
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
): ReadonlyArray<Numbers> | undefined => {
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

/** How many segments two contours, loops where one is closed, are both cut to: 0 when either has none. */
const countFor = (a: Scene.Contour, b: Scene.Contour, resample: number): number => {
  const loops = a.closed || b.closed
  const [pa, pb] = loops ? [closeExplicitly(a.points), closeExplicitly(b.points)] : [a.points, b.points]
  const sa = segmentsOf(pa)
  const sb = segmentsOf(pb)
  if (sa === 0 || sb === 0 || sa === sb) return Math.min(sa, sb)
  const room = Math.floor(Math.max(lengthOf(pa), lengthOf(pb)) / Math.max(1e-9, resample))
  return Math.max(loops ? Number.clamp(room, { minimum: 1, maximum: SEGMENTS }) : 0, sa, sb)
}

/**
 * `b` with each open contour run whichever way round puts its points nearest those of the one it meets in `a`, where
 * they are as many: for a line that becomes another one, whose start answers to nothing of the first's.
 */
export const turnedTo = (a: Scene.Outline, b: Scene.Outline): Scene.Outline => ({
  ...b,
  contours: Array.map(b.contours, (c, k) => {
    const met = a.contours[k]
    return met === undefined || met.closed || c.closed || met.points.length !== c.points.length
      ? c
      : { ...c, points: fit(met.points, c.points, false) }
  })
})

/** A contour of as many points, all in the middle of `c`'s corners: a hole that grows from nothing. */
const collapsed = (c: Scene.Contour): Scene.Contour => {
  const p = c.closed ? closeExplicitly(c.points) : c.points
  // A loop ends where it starts, so that corner counts once.
  const [x, y] = centroid(p, isLine(c) ? segmentsOf(p) + 1 : Math.max(1, segmentsOf(p)))
  return { closed: c.closed, points: Array.map(c.points, (_, i) => (i % 2 === 0 ? x : y)) }
}

/**
 * One contour of each outline brought to one count of points, each fitted to the anchor's (`own[anchor]`), but for a
 * line that `keeps` its direction; lines met by a closed contour retraced (`retraced`), led by `own[lead]`, and every
 * one of them closed. None when one fails.
 */
const fitted = (
  own: ReadonlyArray<Scene.Contour>,
  anchor: number,
  lead: number,
  resample = 2,
  keeps: ReadonlyArray<boolean> = []
): ReadonlyArray<Scene.Contour> | undefined => {
  if (linesMeetLoops(own)) {
    const loops = retraced(own, lead, resample)
    return loops === undefined ? undefined : Array.map(loops, (points) => ({ points, closed: true }))
  }
  const head = own[anchor] ?? own[lead]
  if (head === undefined) return undefined
  // No line meets a closed contour here, so where one is closed all of them are loops.
  const loops = Array.some(own, (c) => c.closed)
  const whole = (c: Scene.Contour) => (loops ? closeExplicitly(c.points) : c.points)
  const n = Array.reduce(own, segmentsOf(whole(head)), (most, c) => Math.max(most, countFor(head, c, resample)))
  const from = subdivide(whole(head), n)
  const cut = Array.map(own, (c) => subdivide(whole(c), n))
  if (Array.some(cut, (p) => p.length !== from.length)) return undefined
  return Array.map(own, ({ closed }, i) => {
    const points = cut[i] ?? from
    if (i === anchor) return { closed, points: from }
    return { closed, points: !loops && keeps[i] === true ? points : fit(from, points, loops) }
  })
}
/**
 * Any number of outlines brought to one shape of points, each fitted to the anchor's (index `anchor`): contour by
 * contour (`fitted`), a missing one a point at the anchor's (or the first present) contour's centroid. A line of an
 * outline that `keeps` its direction is cut to as many points and not turned round. None when one fails.
 */
export const alignMany = (
  outlines: ReadonlyArray<Scene.Outline>,
  anchor: number,
  resample?: number,
  keeps?: ReadonlyArray<boolean>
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
    const contours = fitted(own, anchor, lead, resample, keeps)
    if (contours === undefined) return undefined
    for (const [i, c] of own.entries()) out[i]?.push(contours[i] ?? c)
  }
  return Array.map(outlines, (o, i) => ({ contours: out[i] ?? [], fillRule: o.fillRule }))
}
