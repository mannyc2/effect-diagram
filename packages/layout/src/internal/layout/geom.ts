/**
 * Layout's plain 2D geometry on its own tuple boxes and flat routes: cubic evaluation and sampling (on
 * `@effect-diagram/scene/Geometry`), box overlap and growth, a corner rounder and a spatial grid.
 */
import * as Geometry from "@effect-diagram/scene/Geometry"

/** How far a quarter circle's cubic reaches toward its corner, as a share of the radius (`Geometry.KAPPA`). */
export const K = Geometry.KAPPA
export type Pt = readonly [number, number]
export type Span = readonly [number, number]
export type Box4 = readonly [number, number, number, number]
export type Extent = [number, number, number, number]
const NO_BOX: Box4 = [0, 0, 0, 0]

const at = (a: ArrayLike<number>, i: number): number => a[i] ?? 0
const cellKey = (cx: number, cy: number): number => (cx + 32_768) * 65_536 + cy + 32_768

/** One coordinate (`axis` 0 for x, 1 for y) at `t` of the cubic whose first handle is at index `i` of a route. */
export const bezier = (r: ArrayLike<number>, i: number, t: number, axis: number): number => {
  const a = i + axis
  return Geometry.bernstein(at(r, a - 2), at(r, a), at(r, a + 2), at(r, a + 4), t)
}

export const cubicMid = (r: ArrayLike<number>, axis: number): number =>
  (at(r, axis) + 3 * at(r, axis + 2) + 3 * at(r, axis + 4) + at(r, axis + 6)) / 8

/** A route sampled as a polyline: `per` points along each cubic after its start; none for no route. */
export const sample = (r: ArrayLike<number>, per = 6): Array<number> => (r.length < 2 ? [] : Geometry.flatten(r, per))

export const overlaps = (b: Box4, x0: number, y0: number, x1: number, y1: number, pad = 2): boolean =>
  x0 < b[2] - pad && x1 > b[0] + pad && y0 < b[3] - pad && y1 > b[1] + pad

const mergeSpans = (spans: ReadonlyArray<Span>): Array<Span> => {
  const out: Array<Span> = []
  for (const s of spans) {
    const prev = out[out.length - 1]
    if (prev !== undefined && s[0] < prev[1]) {
      if (s[1] > prev[1]) out[out.length - 1] = [prev[0], s[1]]
    } else {
      out.push(s)
    }
  }
  return out
}

const searchStepped = (
  center: number,
  maxDist: number,
  merged: ReadonlyArray<Span>,
  start: number,
  step: number,
  dir: 1 | -1
): number | undefined => {
  let j = start
  let k = 0
  let p = center
  while (j >= 0 && j < merged.length) {
    const span = merged[j]
    if (span === undefined) break
    const near = dir > 0 ? span[0] : span[1]
    const far = dir > 0 ? span[1] : span[0]
    if (dir > 0 ? far <= p : far >= p) {
      j += dir
      continue
    }
    if (dir > 0 ? near >= p : near <= p) return k
    if (!Number.isFinite(far)) return undefined
    let nextK = Math.max(k + 1, Math.ceil((dir * (far - center)) / step))
    if (!Number.isFinite(nextK)) return undefined
    while (nextK > k + 1 && (dir > 0 ? center + (nextK - 1) * step >= far : center - (nextK - 1) * step <= far)) {
      nextK--
    }
    const d = nextK * step
    const nextP = center + dir * d
    if (!(d <= maxDist) || (dir > 0 ? nextP <= p : nextP >= p)) return undefined
    k = nextK
    p = nextP
  }
  return k
}

const steppedClear = (
  center: number,
  maxDist: number,
  merged: ReadonlyArray<Span>,
  coverIdx: number,
  step: number
): number | undefined => {
  const rk = searchStepped(center, maxDist, merged, coverIdx, step, 1)
  const lk = searchStepped(center, maxDist, merged, coverIdx, step, -1)
  if (rk !== undefined && lk !== undefined) return rk <= lk ? center + rk * step : center - lk * step
  if (rk !== undefined) return center + rk * step
  if (lk !== undefined) return center - lk * step
  return undefined
}

const coveringIndex = (merged: ReadonlyArray<Span>, center: number): number => {
  for (let i = 0; i < merged.length; i++) {
    const s = merged[i]
    if (s !== undefined && s[0] < center && center < s[1]) return i
  }
  return -1
}

const continuousClear = (
  center: number,
  min: number,
  max: number,
  cover: Span
): number | undefined => {
  const [lo, hi] = cover
  const rightOk = hi <= max && Number.isFinite(hi)
  const leftOk = lo >= min && Number.isFinite(lo)
  if (rightOk && leftOk) return hi - center <= center - lo ? hi : lo
  return rightOk ? hi : leftOk ? lo : undefined
}

/**
 * Nearest value to `center` within `maxDist` outside every open forbidden interval `(lo, hi)`, preferring `>= center`
 * on a tie; `undefined` when `[center - maxDist, center + maxDist]` is completely covered. When `step` is given, only
 * grid points `center ± k * step` are considered: the answer is that of a scan by steps of `step`, worked out without
 * the scan. `O(k log k)` in the number of intervals, independent of coordinate magnitude.
 */
export const nearestClear = (
  center: number,
  maxDist: number,
  forbidden: ReadonlyArray<Span>,
  step?: number
): number | undefined => {
  if (!Number.isFinite(center) || !Number.isFinite(maxDist) || maxDist < 0) return undefined
  if (step !== undefined && !(step > 0 && Number.isFinite(step))) return undefined
  const min = center - maxDist
  const max = center + maxDist
  const spans: Array<Span> = []
  for (const s of forbidden) {
    if (s[0] < s[1] && s[1] > min && s[0] < max) spans.push(s)
  }
  if (spans.length === 0) return center
  // pattern-exception: PAT-04 — in-place 1D interval sort inside detour routing (bench: avoids Array.sort copy on every detour leg/label)
  // oxlint-disable-next-line effecttsgo/prefer-effect-array
  spans.sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const merged = mergeSpans(spans)
  const coverIdx = coveringIndex(merged, center)
  if (coverIdx < 0) return center
  if (step !== undefined) return steppedClear(center, maxDist, merged, coverIdx, step)
  const cover = merged[coverIdx]
  return cover === undefined ? center : continuousClear(center, min, max, cover)
}

export const grow = (b: Extent, x0: number, y0: number, x1: number, y1: number): void => {
  if (x0 < b[0]) b[0] = x0
  if (y0 < b[1]) b[1] = y0
  if (x1 > b[2]) b[2] = x1
  if (y1 > b[3]) b[3] = y1
}

export const growBox = (b: Extent, cx: number, cy: number, w: number, h: number): void =>
  grow(b, cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2)

export const growPts = (b: Extent, p: ArrayLike<number>): void => {
  for (let i = 0; i + 1 < p.length; i += 2) grow(b, at(p, i), at(p, i + 1), at(p, i), at(p, i + 1))
}

export const straight = (x0: number, y0: number, x1: number, y1: number): Float64Array => {
  const dx = (x1 - x0) / 3
  const dy = (y1 - y0) / 3
  return Float64Array.of(x0, y0, x0 + dx, y0 + dy, x0 + 2 * dx, y0 + 2 * dy, x1, y1)
}

/** A polyline as a chain of cubics: straight runs, corners rounded with `radius` using quarter-circle `K`. */
export const rounded = (pts: ReadonlyArray<Pt>, radius: number): Float64Array => {
  let [cx, cy] = pts[0] ?? [0, 0]
  const out: Array<number> = [cx, cy]
  const line = (x: number, y: number) => {
    const dx = (x - cx) / 3
    const dy = (y - cy) / 3
    out.push(cx + dx, cy + dy, cx + 2 * dx, cy + 2 * dy, x, y)
    cx = x
    cy = y
  }
  for (let i = 1; i < pts.length; i++) {
    const [px, py] = pts[i] ?? [0, 0]
    const next = pts[i + 1]
    if (next === undefined) {
      line(px, py)
      break
    }
    const l0 = Math.hypot(px - cx, py - cy)
    const l1 = Math.hypot(next[0] - px, next[1] - py)
    if (l0 < 1e-9 || l1 < 1e-9) continue
    const d0x = (px - cx) / l0
    const d0y = (py - cy) / l0
    const d1x = (next[0] - px) / l1
    const d1y = (next[1] - py) / l1
    const r = Math.min(radius, l0 / 2, l1 / 2)
    line(px - d0x * r, py - d0y * r)
    const qx = px + d1x * r
    const qy = py + d1y * r
    out.push(cx + d0x * r * K, cy + d0y * r * K, qx - d1x * r * K, qy - d1y * r * K, qx, qy)
    cx = qx
    cy = qy
  }
  return Float64Array.from(out)
}

interface SpatialGrid {
  readonly cell: number
  readonly some: (x0: number, y0: number, x1: number, y1: number, test: (i: number) => boolean) => boolean
}

/** 2D spatial hash grid; scans linearly below `minCount` or on wide queries (never drops normal boxes). */
export const spatialGrid = (boxes: ReadonlyArray<Box4>, cell = 128, minCount = 48, maxCells = 64): SpatialGrid => {
  const count = boxes.length
  const cells = new Map<number, Array<number>>()
  const wide = new Array<number>()
  const indexed = count > minCount
  for (let i = 0; indexed && i < count; i++) {
    const b = boxes[i] ?? NO_BOX
    const cx0 = Math.floor(b[0] / cell)
    const cx1 = Math.floor(b[2] / cell)
    const cy0 = Math.floor(b[1] / cell)
    const cy1 = Math.floor(b[3] / cell)
    if (!((cx1 - cx0 + 1) * (cy1 - cy0 + 1) <= maxCells)) {
      wide.push(i)
      continue
    }
    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cy = cy0; cy <= cy1; cy++) {
        const k = cellKey(cx, cy)
        const list = cells.get(k)
        if (list === undefined) cells.set(k, [i])
        else list.push(i)
      }
    }
  }
  const stamp = new Int32Array(indexed ? count : 0)
  let tick = 0
  return {
    cell,
    some(x0, y0, x1, y1, test) {
      const cx0 = Math.floor(x0 / cell)
      const cx1 = Math.floor(x1 / cell)
      const cy0 = Math.floor(y0 / cell)
      const cy1 = Math.floor(y1 / cell)
      if (!indexed || !((cx1 - cx0 + 1) * (cy1 - cy0 + 1) <= maxCells * 16)) {
        for (let i = 0; i < count; i++) if (test(i)) return true
        return false
      }
      const t = ++tick
      for (let cx = cx0; cx <= cx1; cx++) {
        for (let cy = cy0; cy <= cy1; cy++) {
          const list = cells.get(cellKey(cx, cy))
          for (let j = 0; list !== undefined && j < list.length; j++) {
            const i = at(list, j)
            if (stamp[i] !== t && ((stamp[i] = t), test(i))) return true
          }
        }
      }
      for (let j = 0; j < wide.length; j++) if (test(at(wide, j))) return true
      return false
    }
  }
}
