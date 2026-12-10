/**
 * The geometry the graph kit's stages share: the look's outlines parsed once and kept by path (`parse`), the room a
 * shape holds round a text (`sizeOf`), and lines as flat chains of cubics: points along them, their tangents and
 * crossings, routes restyled, and ends drawn back.
 */
import * as Scene from "@effect-diagram/scene/Scene"
import type * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Record from "effect/Record"
import { type SubPath, unitPath } from "./draw.ts"

export type Pt = readonly [x: number, y: number]

/** Small round marks with their label underneath. */
export const DOTS: ReadonlyArray<string> = ["sm-circ", "f-circ", "fr-circ", "cross-circ", "hourglass", "bolt"]

/** Outlines parsed, flattened, and the box each holds (it does not depend on the text), by path: drawings reuse them. */
export const PARSED = /*#__PURE__*/ new Map<string, ReadonlyArray<SubPath>>()

export const FLAT = /*#__PURE__*/ new Map<string, ReadonlyArray<number>>()

export const FITS = /*#__PURE__*/ new Map<string, { bx: number; by: number; cx: number; cy: number }>()

export const once = <A>(cache: Map<string, A>, key: string, make: (key: string) => A): A => {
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

export const parse = unitPath

/** The point at `u` on the cubic whose four points start at index `i` of a flat chain. */
export const bezier = (p: ReadonlyArray<number>, i: number, u: number): Pt => {
  const [a, b, c, d] = [(1 - u) ** 3, 3 * (1 - u) ** 2 * u, 3 * (1 - u) * u * u, u ** 3]
  const at = (j: number) => a * v(p, i + j) + b * v(p, i + j + 2) + c * v(p, i + j + 4) + d * v(p, i + j + 6)
  return [at(0), at(1)]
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
    const [p, q] = [v(poly, i + 1), v(poly, i + 3)]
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
  let [l, r, t, b] = [0, 1, 0, 1]
  for (const sub of subs.slice(1)) {
    const p = flatten(sub.points)
    const xs = Array.filter(p, (_, i) => i % 2 === 0)
    const ys = Array.filter(p, (_, i) => i % 2 === 1)
    const [x0, x1, y0, y1] = [
      Number.ReducerMin.combineAll(xs),
      Number.ReducerMax.combineAll(xs),
      Number.ReducerMin.combineAll(ys),
      Number.ReducerMax.combineAll(ys)
    ]
    if (y1 <= 0.4) t = Math.max(t, y1 + 0.03)
    else if (y0 >= 0.6) b = Math.min(b, y0 - 0.03)
    else if (x1 <= 0.4) l = Math.max(l, x1 + 0.03)
    else if (x0 >= 0.6) r = Math.min(r, x0 - 0.03)
  }
  const across = (at: number) => crossings(outline, at)
  const span = (at: number) =>
    Math.max(0, Number.ReducerMax.combineAll(across(at))) - Math.min(1, Number.ReducerMin.combineAll(across(at)))
  const apex = subs.length === 1 && closed && Math.min(span(0.02), span(0.98)) < 0.2
  const [cx, cy] = [(l + r) / 2, apex ? centroid(outline)[1] : (t + b) / 2]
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
  let [bx, by] = [(r - l) / 2, (b - t) / 2]
  let best = 0
  for (let k = 1; k <= 24; k++) {
    const hy = (Math.min(cy - t, b - cy) * k) / 24
    let hx = Math.min(cx - l, r - cx)
    for (let j = 0; j <= 6; j++) hx = Math.min(hx, room(cy + ((2 * j) / 6 - 1) * hy * 0.999))
    if (hx * hy > best) [best, bx, by] = [hx * hy, hx, hy]
  }
  return { bx, by, cx, cy }
}

/** A closed polyline's centroid, or the box's centre when it encloses nothing. */
const centroid = (p: ReadonlyArray<number>): Pt => {
  let [a, x, y] = [0, 0, 0]
  for (let i = 0; i + 3 < p.length; i += 2) {
    const c = v(p, i) * v(p, i + 3) - v(p, i + 2) * v(p, i + 1)
    a += c
    x += (v(p, i) + v(p, i + 2)) * c
    y += (v(p, i + 1) + v(p, i + 3)) * c
  }
  return Math.abs(a) < 1e-6 ? [0.5, 0.5] : [x / (3 * a), y / (3 * a)]
}

/** A path's tangent at its end (`end`) or start, as a unit vector pointing out of the line. */
export const tangent = (p: ReadonlyArray<number>, end: boolean): Pt => {
  const n = p.length
  for (let k = 2; k < n; k += 2) {
    const [ax, ay, bx, by] = end
      ? [v(p, n - 2), v(p, n - 1), v(p, n - 2 - k), v(p, n - 1 - k)]
      : [v(p, 0), v(p, 1), v(p, k), v(p, k + 1)]
    const len = Math.hypot(ax - bx, ay - by)
    if (len > 0.5) return [(ax - bx) / len, (ay - by) / len]
  }
  return [1, 0]
}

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
    const [x, y] = [v(p, i + 4), v(p, i + 5)]
    const [x0 = 0, y0 = 0] = out.slice(-2)
    if (routes === "orthogonal" && Math.abs(x - x0) > 1 && Math.abs(y - y0) > 1) {
      const leaves = across(v(p, i), v(p, i + 1), x0, y0) ?? !tb
      const enters = across(v(p, i + 2), v(p, i + 3), x, y) ?? !tb
      const mid: ReadonlyArray<Pt> = leaves && enters
        ? [[(x0 + x) / 2, y0], [(x0 + x) / 2, y]]
        : leaves || enters
        ? [leaves ? [x, y0] : [x0, y]]
        : [[x0, (y0 + y) / 2], [x, (y0 + y) / 2]]
      for (const [mx, my] of mid) Scene.lineTo(out, mx, my)
    }
    Scene.lineTo(out, x, y)
  }
  return out
}

/** Moves a route's end (`end`) or start by `d` back along its tangent, its handle with it. */
export const shorten = (p: Array<number>, end: boolean, d: number) => {
  const [tx, ty] = tangent(p, end)
  const [i, j] = end ? [p.length - 2, p.length - 4] : [0, 2]
  for (const k of [i, j]) {
    p[k] = v(p, k) - tx * d
    p[k + 1] = v(p, k + 1) - ty * d
  }
}
