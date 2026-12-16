/**
 * Shared 2D collision, candidate-spot label dodging, 1D lane packing, and row-wrapping primitives.
 * Schema-free and side-effect-free.
 */
import * as Array from "effect/Array"

/** A box as a tuple: x, y, width and height. */
export type Box = readonly [x: number, y: number, w: number, h: number]
/** A box as an object: x, y, width and height, as a scene's rectangles hold them. */
export type Rect = { readonly x: number; readonly y: number; readonly width: number; readonly height: number }
/** A line segment from (x0, y0) to (x1, y1). */
export type Seg = readonly [x0: number, y0: number, x1: number, y1: number]

/** Axis-aligned tuple-box overlap test (open intervals, optional horizontal `gap`). */
export const meets = (a: Box, b: Box, gap = 0): boolean =>
  a[0] < b[0] + b[2] + gap && b[0] < a[0] + a[2] + gap && a[1] < b[1] + b[3] && b[1] < a[1] + a[3]

/** Axis-aligned object-rect overlap test (open intervals, optional horizontal `gap`). */
export const hits = (a: Rect, b: Rect, gap = 0): boolean =>
  a.x < b.x + b.width + gap && b.x < a.x + a.width + gap && a.y < b.y + b.height && b.y < a.y + a.height

/** Intersection area of two tuple boxes (0 when disjoint). */
export const overlapArea = (a: Box, b: Box): number =>
  Math.max(0, Math.min(a[0] + a[2], b[0] + b[2]) - Math.max(a[0], b[0])) *
  Math.max(0, Math.min(a[1] + a[3], b[1] + b[3]) - Math.max(a[1], b[1]))

/** Segment-box intersection test (Liang-Barsky). */
export const crosses = ([x0, y0, x1, y1]: Seg, [l, t, w, h]: Box): boolean => {
  const dx = x1 - x0
  const dy = y1 - y0
  let lo = 0
  let hi = 1
  for (const [d, q] of [[-dx, x0 - l], [dx, l + w - x0], [-dy, y0 - t], [dy, t + h - y0]] as const) {
    if (d === 0) {
      if (q < 0) return false
    } else if (d < 0) lo = Math.max(lo, q / d)
    else hi = Math.min(hi, q / d)
    if (lo > hi) return false
  }
  return true
}

/** Picks the first candidate with score 0, else the candidate with minimum score. */
export const cheapest = <T>(spots: ReadonlyArray<T>, score: (s: T) => number, fallback: T): readonly [T, number] => {
  let best = spots[0] ?? fallback
  let least = Infinity
  for (const s of spots) {
    const c = score(s)
    if (c < least) {
      best = s
      least = c
    }
    if (c === 0) break
  }
  return [best, least]
}

/** Places `[start, end]` in the first lane whose previous end clears `start` by `gap`, mutating `ends`. */
export const placeLane = (ends: Array<number>, start: number, end: number, gap = 0): number => {
  let i = 0
  while (i < ends.length && start < (ends[i] ?? -Infinity) + gap) i++
  ends[i] = end
  return i
}

/** Greedy 1D lane packing for `[start, end]` intervals sorted by `start`; returns each item's lane and total count. */
export const packLanes1D = (
  runs: ReadonlyArray<readonly [number, number]>,
  gap = 0
): { readonly of: Array<number>; readonly count: number } => {
  const ends = Array.empty<number>()
  const of = Array.map(runs, () => 0)
  for (const i of Array.map(runs, (_, k) => k).sort((p, q) => (runs[p]?.[0] ?? 0) - (runs[q]?.[0] ?? 0))) {
    const [a = 0, b = 0] = runs[i] ?? []
    of[i] = placeLane(ends, a, b, gap)
  }
  return { of, count: ends.length }
}

/** Left-to-right wrapping cursor starting at `(x0, y0)` inside `maxWidth` with `gapX`/`gapY`. */
export const flowWrap = (x0: number, y0: number, maxWidth: number, gapX: number, gapY: number) => {
  let x = x0
  let y = y0
  let rowH = 0
  return {
    place: (w: number, h: number): readonly [number, number] => {
      if (x > x0 && x + w > x0 + maxWidth) {
        x = x0
        y = y + rowH + gapY
        rowH = 0
      }
      const at: readonly [number, number] = [x, y]
      x += w + gapX
      rowH = Math.max(rowH, h)
      return at
    },
    bottom: () => y + rowH
  }
}
