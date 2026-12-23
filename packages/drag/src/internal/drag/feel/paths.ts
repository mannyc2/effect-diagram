/**
 * The laws' pointer paths, in screen px: slow walks, flicks with sharp reversals, tremor, sweeps. Seeded by the law
 * run's generator, so a seed names every path (T1). Plain.
 */
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import { hyp, lerp, type Point, toward } from "./space.ts"

/** Points from `a` to `b` (not `a`, ending on `b`), `step` px apart or less. */
export const line = (a: Point, b: Point, step: number): ReadonlyArray<Point> => {
  const n = Math.max(1, Math.ceil(hyp(a, b) / step))
  return Array.makeBy(n, (i) => lerp(a, b, (i + 1) / n))
}

/** How far `p` lies from the segment from `a` to `b`, a step of a path. */
export const toSegment = (p: Point, a: Point, b: Point): number => {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const l2 = dx * dx + dy * dy
  const t = l2 === 0 ? 0 : Number.clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / l2, { minimum: 0, maximum: 1 })
  return hyp(p, { x: a.x + t * dx, y: a.y + t * dy })
}

/** A walk from `from` through each stop in turn, `step` px a sample. */
export const through = (from: Point, stops: ReadonlyArray<Point>, step: number): ReadonlyArray<Point> =>
  Array.flatMap(stops, (stop, i) => line(stops[i - 1] ?? from, stop, step))

/** The points in a seeded order. */
export const shuffle = <A>(random: () => number, xs: ReadonlyArray<A>): ReadonlyArray<A> => {
  const out = [...xs]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    const a = out[i]
    const b = out[j]
    if (a !== undefined && b !== undefined) {
      out[i] = b
      out[j] = a
    }
  }
  return out
}

/** A box, in screen px. */
export interface Area {
  readonly x0: number
  readonly y0: number
  readonly x1: number
  readonly y1: number
}

/** The box around some points, `pad` px wider each way. */
export const around = (points: ReadonlyArray<Point>, pad: number): Area => {
  const xs = Array.map(points, (p) => p.x)
  const ys = Array.map(points, (p) => p.y)
  return {
    x0: Number.ReducerMin.combineAll(xs) - pad,
    y0: Number.ReducerMin.combineAll(ys) - pad,
    x1: Number.ReducerMax.combineAll(xs) + pad,
    y1: Number.ReducerMax.combineAll(ys) + pad
  }
}

const inside = (a: Area, p: Point): boolean =>
  Number.between(p.x, { minimum: a.x0, maximum: a.x1 }) && Number.between(p.y, { minimum: a.y0, maximum: a.y1 })

/**
 * A flick: runs of 3 to 5 frames of 20 to 120 px each, every run turned 120° to 240° from the last (a reversal), kept
 * inside `area` (a frame that would leave it turns back toward the middle).
 */
export const flick = (random: () => number, from: Point, area: Area, frames: number): ReadonlyArray<Point> => {
  const out: Array<Point> = []
  const middle = { x: (area.x0 + area.x1) / 2, y: (area.y0 + area.y1) / 2 }
  let at = from
  let angle = random() * 2 * Math.PI
  let left = 0
  while (out.length < frames) {
    if (left === 0) {
      angle += ((2 + random() * 2) * Math.PI) / 3
      left = 3 + Math.floor(random() * 3)
    }
    const d = 20 + random() * 100
    let next = toward(at, angle, d)
    if (!inside(area, next)) {
      angle = Math.atan2(middle.y - at.y, middle.x - at.x)
      next = toward(at, angle, d)
    }
    out.push(next)
    at = next
    left--
  }
  return out
}

/**
 * From the press `from` to `at`, the last sample a move of more than `jitter` px, so a match is made at `at` and the
 * drag's tremor is measured from there (drag-semantics §1: within `jitter` px of the press no sample matches): where
 * `at` lies within `jitter` px of the press, out `jitter + 1` px past it, away from the press (rightwards, at the press
 * itself), and back; else straight there, 6 px a sample.
 */
export const movedTo = (from: Point, at: Point, jitter: number): ReadonlyArray<Point> => {
  const d = hyp(from, at)
  if (d > jitter) return line(from, at, 6)
  return [toward(at, d === 0 ? 0 : Math.atan2(at.y - from.y, at.x - from.x), jitter + 1), at]
}

/** `n` points uniform in the disk of radius `r` around `c` (each strictly less than `r` from it). */
export const tremor = (random: () => number, c: Point, r: number, n: number): ReadonlyArray<Point> =>
  Array.makeBy(n, () => toward(c, random() * 2 * Math.PI, r * Math.sqrt(random())))

/** The middle of a set of points. */
export const middleOf = (points: ReadonlyArray<Point>): Point => {
  const n = Math.max(1, points.length)
  return { x: Number.sumAll(Array.map(points, (p) => p.x)) / n, y: Number.sumAll(Array.map(points, (p) => p.y)) / n }
}
