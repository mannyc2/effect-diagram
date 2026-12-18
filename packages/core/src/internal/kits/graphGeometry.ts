/**
 * The geometry the graph kit's stages share: the look's outlines parsed once and kept by path (`parse`), the room a
 * shape holds round a text (`sizeOf`), and lines as flat chains of cubics: points along them, their tangents and
 * crossings, routes restyled, and ends drawn back.
 */
import * as Geometry from "@effect-diagram/scene/Geometry"
import type * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Record from "effect/Record"
import { lines, type SubPath } from "./draw.ts"

export type Pt = readonly [x: number, y: number]

/** Small round marks with their label underneath. */
export const DOTS: ReadonlyArray<string> = ["sm-circ", "f-circ", "fr-circ", "cross-circ", "hourglass", "bolt"]

/** What a path's work is kept in: a value by path. */
export interface Kept<A> {
  readonly get: (key: string) => A | undefined
  readonly set: (key: string, value: A) => void
}

/** How many paths each cache keeps: every look's shapes, with room for an author's own. */
const KEPT = 256

/** A cache of the `KEPT` paths most recently used, the least recently used going first, so authors' paths cannot pile up. */
const kept = <A>(): Kept<A> => {
  const byKey = new Map<string, A>()
  return {
    get: (key) => {
      const hit = byKey.get(key)
      if (hit !== undefined) {
        byKey.delete(key)
        byKey.set(key, hit)
      }
      return hit
    },
    set: (key, value) => {
      byKey.set(key, value)
      if (byKey.size <= KEPT) return
      for (const oldest of byKey.keys()) {
        byKey.delete(oldest)
        break
      }
    }
  }
}

/**
 * Outlines flattened, and the box each holds (it does not depend on the text), by path: drawings reuse them. The
 * parse itself is `Geometry.parsePath`'s, which keeps its own.
 */
export const FLAT: Kept<ReadonlyArray<number>> = /*#__PURE__*/ kept()

export const FITS: Kept<{ bx: number; by: number; cx: number; cy: number }> = /*#__PURE__*/ kept()

export const once = <A>(cache: Kept<A>, key: string, make: (key: string) => A): A => {
  let hit = cache.get(key)
  if (hit === undefined) cache.set(key, hit = make(key))
  return hit
}

/** The room a group's icon takes before its caption: a line of the caption, and 4 px. */
export const icon = (g: { readonly icon?: string | undefined; readonly text?: Text.Box | undefined }): number =>
  g.icon === undefined || g.text === undefined ? 0 : g.text.height + 4

/** Shapes whose lines end at their box, not at an outline. */
export const SQUARE: ReadonlyArray<string> = ["box", "rail", "text", "round", "stadium"]

export const CIRCLE = "M0.5 0C0.78 0 1 0.22 1 0.5C1 0.78 0.78 1 0.5 1C0.22 1 0 0.78 0 0.5C0 0.22 0.22 0 0.5 0Z"

export const v = (a: ArrayLike<number> | undefined, i: number): number => a?.[i] ?? 0

/** A look's own marker or shape: `toString` names none. */
export const own = <T>(r: Readonly<Record<string, T>>, k: string) => (Record.has(r, k) ? r[k] : undefined)

export const parse = Geometry.parsePath

/** The point at `u` on the cubic whose four points start at index `i` of a flat chain. */
export const bezier = (p: ReadonlyArray<number>, i: number, u: number): Pt => {
  const a = (1 - u) ** 3
  const b = 3 * (1 - u) ** 2 * u
  const c = 3 * (1 - u) * u * u
  const d = u ** 3
  const at = (j: number) => a * v(p, i + j) + b * v(p, i + j + 2) + c * v(p, i + j + 4) + d * v(p, i + j + 6)
  return [at(0), at(1)]
}

/** Room for rounding: a point of a cubic, as `bezier` sums it, may fall this far outside its four points' hull. */
const HULL_SLACK = 1e-6

/** Whether four values all lie at or below `lo`, or all at or above `hi`, by more than the slack. */
const beyond = (a: number, b: number, c: number, d: number, lo: number, hi: number): boolean =>
  (a + HULL_SLACK <= lo && b + HULL_SLACK <= lo && c + HULL_SLACK <= lo && d + HULL_SLACK <= lo) ||
  (a - HULL_SLACK >= hi && b - HULL_SLACK >= hi && c - HULL_SLACK >= hi && d - HULL_SLACK >= hi)

/** A chain's points' bounds, `[minX, minY, maxX, maxY]` (a point not a number left out). */
const boundsOf = (p: ReadonlyArray<number>): readonly [number, number, number, number] => {
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (let i = 0; i + 1 < p.length; i += 2) {
    const x = v(p, i)
    const y = v(p, i + 1)
    if (x < x0) x0 = x
    if (x > x1) x1 = x
    if (y < y0) y0 = y
    if (y > y1) y1 = y
  }
  return [x0, y0, x1, y1]
}

/** Whether bounds `[minX, minY, maxX, maxY]` lie to a side of the box from `x0, y0` to `x1, y1`, past the slack. */
const apart = (o: readonly [number, number, number, number], x0: number, y0: number, x1: number, y1: number) =>
  o[2] + HULL_SLACK <= x0 || o[0] - HULL_SLACK >= x1 || o[3] + HULL_SLACK <= y0 || o[1] - HULL_SLACK >= y1

/**
 * The x of each point of a cubic chain sampled nine to a cubic (`bezier`'s points at 0, 1/8, … 1) that lies strictly
 * inside `x0 < x < x1`, `y0 < y < y1`, pushed onto `into`. A cubic lies within its four points' hull, so one whose
 * points all lie to a side of the box is passed over unsampled; the rest are summed as `bezier` sums them, unboxed.
 */
const samplesInside = (
  p: ReadonlyArray<number>,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  into: Array<number>
) => {
  for (let i = 0; i + 7 < p.length; i += 6) {
    const ax = v(p, i)
    const ay = v(p, i + 1)
    const bx = v(p, i + 2)
    const by = v(p, i + 3)
    const cx = v(p, i + 4)
    const cy = v(p, i + 5)
    const dx = v(p, i + 6)
    const dy = v(p, i + 7)
    if (beyond(ax, bx, cx, dx, x0, x1) || beyond(ay, by, cy, dy, y0, y1)) continue
    for (let u = 0; u <= 1; u += 0.125) {
      const a = (1 - u) ** 3
      const b = 3 * (1 - u) ** 2 * u
      const c = 3 * (1 - u) * u * u
      const d = u ** 3
      const qx = a * ax + b * bx + c * cx + d * dx
      const qy = a * ay + b * by + c * cy + d * dy
      if (qx > x0 && qx < x1 && qy > y0 && qy < y1) into.push(qx)
    }
  }
}

/**
 * Where lines pass through boxes: for a box from `x0, y0` to `x1, y1`, the x of each point the lines are sampled at
 * (nine to a cubic) strictly inside it. Each line's bounds are found once, at the first box asked about, and a line
 * whose bounds lie to a side of a box is passed over; the lines must not change while it is asked.
 */
export const passings = (routes: ReadonlyArray<ReadonlyArray<number>>) => {
  let bounds: ReadonlyArray<readonly [number, number, number, number]> | undefined
  return (x0: number, y0: number, x1: number, y1: number): Array<number> => {
    bounds ??= Array.map(routes, boundsOf)
    const xs: Array<number> = []
    for (const [k, r] of routes.entries()) {
      const o = bounds[k]
      if (o !== undefined && !apart(o, x0, y0, x1, y1)) samplesInside(r, x0, y0, x1, y1, xs)
    }
    return xs
  }
}

/** A cubic chain's points sampled as a polyline. */
export const flatten = (p: ReadonlyArray<number>, steps = 8): Array<number> => {
  const out = [v(p, 0), v(p, 1)]
  for (let i = 0; i + 7 < p.length; i += 6) for (let k = 1; k <= steps; k++) out.push(...bezier(p, i, k / steps))
  return out
}

/** Where a closed polyline crosses the horizontal line at `at`. */
const crossings = (poly: ReadonlyArray<number>, at: number): Array<number> => {
  const out: Array<number> = []
  for (let i = 0; i + 3 < poly.length; i += 2) {
    const p = v(poly, i + 1)
    const q = v(poly, i + 3)
    if ((p <= at && q > at) || (q <= at && p > at)) {
      out.push(v(poly, i) + ((at - p) / (q - p)) * (v(poly, i + 2) - v(poly, i)))
    }
  }
  return out
}

/**
 * A shape's size round a text box (padding included) and the text's centre in unit coordinates: the largest box
 * (by area) centred there that the outline holds at every sampled row, kept off the stroked details along the
 * shape's edges. The text sits mid-way between the details; an outline that narrows to a point (a triangle) puts it
 * at the centroid's height instead, low in a triangle and high in a flipped one.
 */
export const sizeOf = (subs: ReadonlyArray<SubPath>) => {
  const outline = flatten(subs[0]?.points ?? [0, 0, 1, 0, 1, 1, 0, 1, 0, 0])
  const closed = subs[0]?.closed === true
  let l = 0
  let r = 1
  let t = 0
  let b = 1
  for (const sub of subs.slice(1)) {
    const p = flatten(sub.points)
    const xs = Array.filter(p, (_, i) => i % 2 === 0)
    const ys = Array.filter(p, (_, i) => i % 2 === 1)
    const x0 = Number.ReducerMin.combineAll(xs)
    const x1 = Number.ReducerMax.combineAll(xs)
    const y0 = Number.ReducerMin.combineAll(ys)
    const y1 = Number.ReducerMax.combineAll(ys)
    if (y1 <= 0.4) t = Math.max(t, y1 + 0.03)
    else if (y0 >= 0.6) b = Math.min(b, y0 - 0.03)
    else if (x1 <= 0.4) l = Math.max(l, x1 + 0.03)
    else if (x0 >= 0.6) r = Math.min(r, x0 - 0.03)
  }
  const across = (at: number) => crossings(outline, at)
  const span = (at: number) =>
    Math.max(0, Number.ReducerMax.combineAll(across(at))) - Math.min(1, Number.ReducerMin.combineAll(across(at)))
  const apex = subs.length === 1 && closed && Math.min(span(0.02), span(0.98)) < 0.2
  const cx = (l + r) / 2
  const cy = apex ? centroid(outline)[1] : (t + b) / 2
  // Half the room across at a height: to the nearest crossing on each side; an open outline is open on the far side.
  const room = (at: number) => {
    const xs = across(at)
    const left = Math.min(
      Number.ReducerMin.combineAll(Array.map(Array.filter(xs, Number.isLessThanOrEqualTo(cx)), (x) => cx - x)),
      closed ? Infinity : 0.5
    )
    const right = Math.min(
      Number.ReducerMin.combineAll(Array.map(Array.filter(xs, Number.isGreaterThanOrEqualTo(cx)), (x) => x - cx)),
      closed ? Infinity : 0.5
    )
    return globalThis.Number.isFinite(left) && globalThis.Number.isFinite(right) ? Math.min(left, right) : 0
  }
  let bx = (r - l) / 2
  let by = (b - t) / 2
  let best = 0
  for (let k = 1; k <= 24; k++) {
    const hy = (Math.min(cy - t, b - cy) * k) / 24
    let hx = Math.min(cx - l, r - cx)
    for (let j = 0; j <= 6; j++) hx = Math.min(hx, room(cy + ((2 * j) / 6 - 1) * hy * 0.999))
    if (hx * hy > best) {
      best = hx * hy
      bx = hx
      by = hy
    }
  }
  return { bx, by, cx, cy }
}

/** A closed polyline's centroid, or the box's centre when it encloses nothing. */
const centroid = (p: ReadonlyArray<number>): Pt => {
  let a = 0
  let x = 0
  let y = 0
  for (let i = 0; i + 3 < p.length; i += 2) {
    const c = v(p, i) * v(p, i + 3) - v(p, i + 2) * v(p, i + 1)
    a += c
    x += (v(p, i) + v(p, i + 2)) * c
    y += (v(p, i + 1) + v(p, i + 3)) * c
  }
  return Math.abs(a) < 1e-6 ? [0.5, 0.5] : [x / (3 * a), y / (3 * a)]
}

/** A path's tangent at its end (`end`) or start, as a unit vector pointing out of the line. */
export const tangent = (p: ReadonlyArray<number>, end: boolean): Pt => Geometry.endTangent(p, end)

/** A point at fraction `t` along a cubic chain, by segment. */
export const along = (p: ReadonlyArray<number>, t: number): Pt => {
  const segs = Math.max(1, (p.length - 2) / 6)
  const s = Math.min(segs - 1, Math.floor(t * segs))
  return bezier(p, s * 6, t * segs - s)
}

/** Whether a handle at (hx, hy) leaves (x, y) across (true), along (false), or neither clearly. */
export const across = (hx: number, hy: number, x: number, y: number): boolean | undefined =>
  Math.abs(hx - x) > Math.abs(hy - y) + 0.5 ? true : Math.abs(hy - y) > Math.abs(hx - x) + 0.5 ? false : undefined

/**
 * A route restyled: straight segments between its joints, or right angles that leave and enter each joint the way
 * its handles do (a side port's line leaves across), else down the flow.
 */
export const restyle = (p: ArrayLike<number>, routes: string, tb: boolean): Array<number> => {
  if (routes === "curved" || p.length < 8) return globalThis.Array.from(p)
  const out = [v(p, 0), v(p, 1)]
  for (let i = 2; i + 5 < p.length; i += 6) {
    const x = v(p, i + 4)
    const y = v(p, i + 5)
    const [x0 = 0, y0 = 0] = out.slice(-2)
    if (routes === "orthogonal" && Math.abs(x - x0) > 1 && Math.abs(y - y0) > 1) {
      const leaves = across(v(p, i), v(p, i + 1), x0, y0) ?? !tb
      const enters = across(v(p, i + 2), v(p, i + 3), x, y) ?? !tb
      const mid: ReadonlyArray<Pt> = leaves && enters
        ? [[(x0 + x) / 2, y0], [(x0 + x) / 2, y]]
        : leaves || enters
        ? [leaves ? [x, y0] : [x0, y]]
        : [[x0, (y0 + y) / 2], [x, (y0 + y) / 2]]
      for (const [mx, my] of mid) lines(out, mx, my)
    }
    lines(out, x, y)
  }
  return out
}

/** Moves a route's end (`end`) or start by `d` back along its tangent, its handle with it. */
export const shorten: (p: Array<number>, end: boolean, d: number) => void = Geometry.shortenEnd
