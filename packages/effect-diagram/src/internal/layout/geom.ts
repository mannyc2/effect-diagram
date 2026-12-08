/**
 * Layout's plain 2D geometry: cubic Bezier evaluation and sampling, box overlap and growth, a corner rounder and a
 * spatial grid.
 */

/** How far a quarter circle's cubic reaches toward its corner, as a share of the radius: 4(√2 − 1)/3, rounded. */
export const K = 0.5523
export type Pt = readonly [number, number]
export type Box4 = readonly [number, number, number, number]
export type Extent = [number, number, number, number]
const NO_BOX: Box4 = [0, 0, 0, 0]

const at = (a: ArrayLike<number>, i: number): number => a[i] ?? 0
const cellKey = (cx: number, cy: number): number => (cx + 32_768) * 65_536 + cy + 32_768

export const bezier = (r: ArrayLike<number>, i: number, t: number, axis: number): number => {
  const u = 1 - t
  const a = i + axis
  return u * u * u * at(r, a - 2) + 3 * u * u * t * at(r, a) + 3 * u * t * t * at(r, a + 2) + t * t * t * at(r, a + 4)
}

export const cubicMid = (r: ArrayLike<number>, axis: number): number =>
  (at(r, axis) + 3 * at(r, axis + 2) + 3 * at(r, axis + 4) + at(r, axis + 6)) / 8

export const sample = (r: ArrayLike<number>, per = 6): Array<number> => {
  if (r.length < 2) return []
  const out = [at(r, 0), at(r, 1)]
  for (let i = 2; i + 5 < r.length; i += 6) {
    for (let s = 1; s <= per; s++) out.push(bezier(r, i, s / per, 0), bezier(r, i, s / per, 1))
  }
  return out
}
export const flatten = sample

export const overlaps = (b: Box4, x0: number, y0: number, x1: number, y1: number, pad = 2): boolean =>
  x0 < b[2] - pad && x1 > b[0] + pad && y0 < b[3] - pad && y1 > b[1] + pad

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
  const [dx, dy] = [(x1 - x0) / 3, (y1 - y0) / 3]
  return Float64Array.of(x0, y0, x0 + dx, y0 + dy, x0 + 2 * dx, y0 + 2 * dy, x1, y1)
}

/** A polyline as a chain of cubics: straight runs, corners rounded with `radius` using quarter-circle `K`. */
export const rounded = (pts: ReadonlyArray<Pt>, radius: number): Float64Array => {
  let [cx, cy] = pts[0] ?? [0, 0]
  const out: Array<number> = [cx, cy]
  const line = (x: number, y: number) => {
    const [dx, dy] = [(x - cx) / 3, (y - cy) / 3]
    out.push(cx + dx, cy + dy, cx + 2 * dx, cy + 2 * dy, x, y)
    ;[cx, cy] = [x, y]
  }
  for (let i = 1; i < pts.length; i++) {
    const [[px, py], next] = [pts[i] ?? [0, 0], pts[i + 1]]
    if (next === undefined) {
      line(px, py)
      break
    }
    const [l0, l1] = [Math.hypot(px - cx, py - cy), Math.hypot(next[0] - px, next[1] - py)]
    if (l0 < 1e-9 || l1 < 1e-9) continue
    const [d0x, d0y, d1x, d1y] = [(px - cx) / l0, (py - cy) / l0, (next[0] - px) / l1, (next[1] - py) / l1]
    const r = Math.min(radius, l0 / 2, l1 / 2)
    line(px - d0x * r, py - d0y * r)
    const [qx, qy] = [px + d1x * r, py + d1y * r]
    out.push(cx + d0x * r * K, cy + d0y * r * K, qx - d1x * r * K, qy - d1y * r * K, qx, qy)
    ;[cx, cy] = [qx, qy]
  }
  return Float64Array.from(out)
}

interface SpatialGrid {
  readonly cell: number
  readonly some: (x0: number, y0: number, x1: number, y1: number, test: (i: number) => boolean) => boolean
}

/** 2D spatial hash grid; scans linearly below `minCount` or on wide queries (never drops normal boxes). */
export const spatialGrid = (boxes: ReadonlyArray<Box4>, cell = 128, minCount = 48, maxCells = 64): SpatialGrid => {
  const count = boxes.length, cells = new Map<number, Array<number>>(), wide = new Array<number>()
  const indexed = count > minCount
  for (let i = 0; indexed && i < count; i++) {
    const b = boxes[i] ?? NO_BOX
    const cx0 = Math.floor(b[0] / cell), cx1 = Math.floor(b[2] / cell)
    const cy0 = Math.floor(b[1] / cell), cy1 = Math.floor(b[3] / cell)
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
      const cx0 = Math.floor(x0 / cell), cx1 = Math.floor(x1 / cell)
      const cy0 = Math.floor(y0 / cell), cy1 = Math.floor(y1 / cell)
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
