/**
 * Plain cubic Bézier chains in the flat form every outline keeps: a start point, then six numbers a segment (two
 * handles and an end). Points and derivatives along them, a segment split, straight runs written as the cubics they
 * are, a chain closed, reversed, sampled, measured for its winding, and its ends' tangents and an end drawn back. No
 * Effect and no Schema: these run in hot loops.
 */
import type { Vec } from "./vec.ts"

/** How far a quarter circle's cubic reaches toward its corner, as a share of the radius: 4(√2 − 1)/3, rounded. */
export const KAPPA = 0.5523

const at = (p: ArrayLike<number>, i: number): number => p[i] ?? 0

/** How many whole cubic segments a flat chain holds. */
export const segmentsOf = (p: ArrayLike<number>): number => Math.max(0, Math.floor((p.length - 2) / 6))

/** One coordinate of a cubic at `t` from its four control values (Bernstein form). */
export const bernstein = (b0: number, b1: number, b2: number, b3: number, t: number): number => {
  const u = 1 - t
  return u * u * u * b0 + 3 * u * u * t * b1 + 3 * u * t * t * b2 + t * t * t * b3
}

/** One coordinate of a cubic's derivative at `t` from its four control values. */
export const slope = (b0: number, b1: number, b2: number, b3: number, t: number): number => {
  const u = 1 - t
  return 3 * u * u * (b1 - b0) + 6 * u * t * (b2 - b1) + 3 * t * t * (b3 - b2)
}

/** The point and the derivative on segment `seg` of a flat chain at `t`. */
export const evalAt = (
  p: ArrayLike<number>,
  seg: number,
  t: number
): { readonly x: number; readonly y: number; readonly dx: number; readonly dy: number } => {
  const o = seg * 6
  return {
    x: bernstein(at(p, o), at(p, o + 2), at(p, o + 4), at(p, o + 6), t),
    y: bernstein(at(p, o + 1), at(p, o + 3), at(p, o + 5), at(p, o + 7), t),
    dx: slope(at(p, o), at(p, o + 2), at(p, o + 4), at(p, o + 6), t),
    dy: slope(at(p, o + 1), at(p, o + 3), at(p, o + 5), at(p, o + 7), t)
  }
}

/** One cubic (eight numbers) split at `t` (de Casteljau): the part before and the part after. */
export const split = (c: ArrayLike<number>, t: number): readonly [Array<number>, Array<number>] => {
  const mid = (a: number, b: number) => a + (b - a) * t
  const ax = mid(at(c, 0), at(c, 2))
  const ay = mid(at(c, 1), at(c, 3))
  const bx = mid(at(c, 2), at(c, 4))
  const by = mid(at(c, 3), at(c, 5))
  const cx = mid(at(c, 4), at(c, 6))
  const cy = mid(at(c, 5), at(c, 7))
  const dx = mid(ax, bx)
  const dy = mid(ay, by)
  const ex = mid(bx, cx)
  const ey = mid(by, cy)
  const mx = mid(dx, ex)
  const my = mid(dy, ey)
  return [[at(c, 0), at(c, 1), ax, ay, dx, dy, mx, my], [mx, my, ex, ey, cx, cy, at(c, 6), at(c, 7)]]
}

/** Appends a straight segment to a flat chain, written as the cubic it is, its handles at the thirds. */
export const lineTo = (out: Array<number>, x: number, y: number): void => {
  const px = out[out.length - 2] ?? x
  const py = out[out.length - 1] ?? y
  out.push(px + (x - px) / 3, py + (y - py) / 3, px + ((x - px) * 2) / 3, py + ((y - py) * 2) / 3, x, y)
}

/**
 * Appends an arc round `(cx, cy)`, as cubics of at most a quarter turn, to a chain that ends at the arc's start, or that
 * is empty and starts there. Angles in radians from twelve o'clock, clockwise.
 */
export const arc = (out: Array<number>, cx: number, cy: number, r: number, a0: number, a1: number): Array<number> => {
  const n = Math.max(1, Math.ceil(Math.abs(a1 - a0) / (Math.PI / 2) - 1e-9))
  if (out.length === 0) out.push(cx + Math.sin(a0) * r, cy - Math.cos(a0) * r)
  for (let i = 0; i < n; i++) {
    const s = a0 + ((a1 - a0) * i) / n
    const e = a0 + ((a1 - a0) * (i + 1)) / n
    const k = (4 / 3) * Math.tan((e - s) / 4) * r
    const x0 = cx + Math.sin(s) * r
    const y0 = cy - Math.cos(s) * r
    const x3 = cx + Math.sin(e) * r
    const y3 = cy - Math.cos(e) * r
    out.push(x0 + k * Math.cos(s), y0 + k * Math.sin(s), x3 - k * Math.cos(e), y3 - k * Math.sin(e), x3, y3)
  }
  return out
}

/** A radius for each corner of a box, clockwise from the top left. */
export type Corners = readonly [topLeft: number, topRight: number, bottomRight: number, bottomLeft: number]

/** A box's outline, clockwise from the top left, its corners rounded as quarter ellipses: by one radius, or one each. */
export const boxOutline = (x: number, y: number, w: number, h: number, radius: number | Corners): Array<number> => {
  const [a, b, c, d] = typeof radius === "number" ? [radius, radius, radius, radius] : radius
  const held = (r: number) => Math.max(0, Math.min(r, w / 2, h / 2))
  const o = [x + held(a), y]
  /** The corner at `(cx, cy)`, come to along `(dx, dy)` and left a quarter turn clockwise of that. */
  const corner = (cx: number, cy: number, dx: number, dy: number, radius: number) => {
    const r = held(radius)
    const k = r - r * KAPPA
    lineTo(o, cx - dx * r, cy - dy * r)
    if (r > 0) o.push(cx - dx * k, cy - dy * k, cx - dy * k, cy + dx * k, cx - dy * r, cy + dx * r)
  }
  corner(x + w, y, 1, 0, b)
  corner(x + w, y + h, 0, 1, c)
  corner(x, y + h, -1, 0, d)
  corner(x, y, 0, -1, a)
  return o
}

/** A closed chain with its closing segment written out: a straight one back to its start when it ends apart. */
export const closeExplicitly = (p: ReadonlyArray<number>): ReadonlyArray<number> => {
  const n = p.length
  if (n < 2) return p
  const x0 = at(p, 0)
  const y0 = at(p, 1)
  if (x0 === at(p, n - 2) && y0 === at(p, n - 1)) return p
  const out = [...p]
  lineTo(out, x0, y0)
  return out
}

/** A chain run backwards: the same curve from its end to its start. */
export const reversed = (p: ReadonlyArray<number>): ReadonlyArray<number> => {
  const out: Array<number> = []
  for (let i = Math.floor(p.length / 2) - 1; i >= 0; i--) out.push(at(p, 2 * i), at(p, 2 * i + 1))
  return out
}

/** Twice the signed area of a chain's control polygon: its winding's sign (0 when it encloses nothing). */
export const signedArea = (p: ArrayLike<number>): number => {
  const n = Math.floor(p.length / 2)
  let a = 0
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n
    a += at(p, 2 * i) * at(p, 2 * j + 1) - at(p, 2 * j) * at(p, 2 * i + 1)
  }
  return a
}

/** A chain sampled as a polyline: `steps` points along each segment after its start (8 unless given). */
export const flatten = (p: ArrayLike<number>, steps = 8): Array<number> => {
  const out = [at(p, 0), at(p, 1)]
  for (let i = 0; i + 7 < p.length; i += 6) {
    for (let k = 1; k <= steps; k++) {
      const t = k / steps
      out.push(
        bernstein(at(p, i), at(p, i + 2), at(p, i + 4), at(p, i + 6), t),
        bernstein(at(p, i + 1), at(p, i + 3), at(p, i + 5), at(p, i + 7), t)
      )
    }
  }
  return out
}

/**
 * A chain's tangent at its end (`end`) or start, as a unit vector pointing out of the line: from the first control
 * point at least `minLength` from the end, walking back, so a handle on its endpoint still gives a direction; along x
 * when every point is closer.
 */
export const endTangent = (p: ArrayLike<number>, end: boolean, minLength = 0.5): Vec => {
  const n = p.length
  for (let k = 2; k < n; k += 2) {
    const ax = end ? at(p, n - 2) : at(p, 0)
    const ay = end ? at(p, n - 1) : at(p, 1)
    const bx = end ? at(p, n - 2 - k) : at(p, k)
    const by = end ? at(p, n - 1 - k) : at(p, k + 1)
    const len = Math.hypot(ax - bx, ay - by)
    if (len > minLength) return [(ax - bx) / len, (ay - by) / len]
  }
  return [1, 0]
}

/**
 * Moves a chain's end (`end`) or start by `d` back along its tangent, its handle with it, so a short curve drawn back
 * keeps its shape instead of kinking where the end passes its handle. In place.
 */
export const shortenEnd = (p: Array<number>, end: boolean, d: number): void => {
  if (p.length < 4) return
  const [tx, ty] = endTangent(p, end)
  const tip = end ? p.length - 2 : 0
  const handle = end ? p.length - 4 : 2
  const targets = p.length >= 6 ? [tip, handle] : [tip]
  for (const k of targets) {
    p[k] = at(p, k) - tx * d
    p[k + 1] = at(p, k + 1) - ty * d
  }
}
