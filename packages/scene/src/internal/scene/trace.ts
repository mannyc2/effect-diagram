/**
 * Where a ray from inside a mark leaves its outline: each cubic met exactly (its crossings of the ray found on the
 * stretches where it runs one way, and halved down to the last bit), in the mark's own space, so a mark moved, turned
 * or scaled traces the same point moved, turned or scaled; a mark its map flattens (a scale of 0) is traced where it
 * is drawn, as a line or a point. No Schema and no Effect.
 */
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import { applyXY, det, invertOver } from "../geometry/affine.ts"
import { isFiniteBox } from "../geometry/box.ts"
import { bernstein, slope } from "../geometry/cubic.ts"
import { closedPoints, flatDistance, flatOf, inside, outline } from "./outline.ts"
import type * as Scene from "./sceneTypes.ts"
import { markMatrix } from "./space.ts"

type Mark = Scene.Mark
type Point = Scene.Point
type Matrix = Scene.Matrix

/** How a ray is cast at a mark: which crossing, from where, to the line or past its stroke, and how far back. */
export interface TraceOptions {
  /** The crossing farthest along the ray (`"outermost"`, the default) or the nearest (`"first"`). */
  readonly hit?: "outermost" | "first" | undefined
  /**
   * Where the ray starts: the centre of the mark's own box (`"anchor"`, the default), the point inside it farthest from
   * its edges (`"polylabel"`, for a concave shape), or a point in the space the mark is drawn in.
   */
  readonly origin?: "anchor" | "polylabel" | Point | undefined
  /**
   * Where the ray stops: on the outline's centre line (`"path"`, the default) or past the stroke's outer edge
   * (`"outer"`: half the stroke's width over the cosine of the angle the ray meets the outline at, no more than 4 times
   * it, as a mitre is).
   */
  readonly stroke?: "path" | "outer" | undefined
  /** How much farther along the ray to stop, in px of the space the mark is drawn in: room for an arrowhead. */
  readonly setback?: number | undefined
}

/** SVG's mitre limit: a stroke's corner reaches at most 4 half-widths out. */
const MITER = 4

const linear = (m: Matrix | undefined, p: Point): Point =>
  m === undefined ? p : { x: m[0] * p.x + m[2] * p.y, y: m[1] * p.x + m[3] * p.y }

/**
 * A cubic's value at `s` by de Casteljau's halving (lerps of lerps): exact where the cubic is constant (a straight
 * side's own coordinate), which the sum of Bernstein terms is not.
 */
const casteljau = (b0: number, b1: number, b2: number, b3: number, s: number): number => {
  const lerp = (a: number, b: number) => a + (b - a) * s
  const c0 = lerp(b0, b1)
  const c1 = lerp(b1, b2)
  const c2 = lerp(b2, b3)
  return lerp(lerp(c0, c1), lerp(c1, c2))
}

/** Where a cubic's derivative is 0 inside (0, 1), in order: the ends of the stretches where it runs one way. */
const turns = (b0: number, b1: number, b2: number, b3: number): Array<number> => {
  // f'(s) / 3 = a s² + b s + c
  const a = b3 - 3 * b2 + 3 * b1 - b0
  const b = 2 * (b2 - 2 * b1 + b0)
  const c = b1 - b0
  const roots: Array<number> = []
  if (Math.abs(a) <= 1e-12 * (Math.abs(b) + Math.abs(c))) {
    if (b !== 0) roots.push(-c / b)
  } else {
    const disc = b * b - 4 * a * c
    if (disc >= 0) {
      const q = -0.5 * (b + Math.sign(b || 1) * Math.sqrt(disc))
      roots.push(q / a)
      if (q !== 0) roots.push(c / q)
    }
  }
  return Array.sort(Array.filter(roots, (s) => Number.between(s, { minimum: 0, maximum: 1 })), Number.Order)
}

/** The roots in [0, 1] of a cubic given by its Bernstein coefficients, each halved down to the last bit. */
const roots = (b0: number, b1: number, b2: number, b3: number): Array<number> => {
  if (Math.sign(Math.min(b0, b1, b2, b3)) === 1 || Math.sign(Math.max(b0, b1, b2, b3)) === -1) return []
  const cuts = [0, ...turns(b0, b1, b2, b3), 1]
  const out: Array<number> = []
  for (let i = 0; i + 1 < cuts.length; i++) {
    let lo = cuts[i] ?? 0
    let hi = cuts[i + 1] ?? 1
    let flo = bernstein(b0, b1, b2, b3, lo)
    let fhi = bernstein(b0, b1, b2, b3, hi)
    // A root at a cut is the next stretch's start, so taken there; the last stretch's end has no next stretch.
    if (flo === 0 || fhi === 0) {
      if (flo === 0) out.push(lo)
      if (fhi === 0 && i + 2 === cuts.length) out.push(hi)
      continue
    }
    if (flo > 0 === fhi > 0) continue
    for (let k = 0; k < 64 && hi - lo > 0; k++) {
      const mid = (lo + hi) / 2
      if (mid === lo || mid === hi) break
      const fm = bernstein(b0, b1, b2, b3, mid)
      if (fm === 0) {
        lo = mid
        hi = mid
      } else if (fm > 0 === flo > 0) {
        lo = mid
        flo = fm
      } else {
        hi = mid
        fhi = fm
      }
    }
    out.push(Math.abs(flo) <= Math.abs(fhi) ? lo : hi)
  }
  return out
}

interface Crossing {
  readonly t: number
  readonly point: Point
  /** The outline's direction there. */
  readonly tangent: Point
}

/** Where the cubic at `v` meets the ray `o + t d` at `s`, if past its start (t > `start`). */
const crossingAt = (
  v: (k: number) => number,
  o: Point,
  d: Point,
  s: number,
  start: number
): Crossing | undefined => {
  const on = { x: casteljau(v(0), v(2), v(4), v(6), s), y: casteljau(v(1), v(3), v(5), v(7), s) }
  const t = ((on.x - o.x) * d.x + (on.y - o.y) * d.y) / (d.x * d.x + d.y * d.y)
  if (!(t > start)) return undefined
  // The crossing is on the ray: taken there, the rounding across it goes (a level ray keeps its own y exactly).
  const point = { x: d.x === 0 ? o.x : on.x, y: d.y === 0 ? o.y : on.y }
  return { t, point, tangent: { x: slope(v(0), v(2), v(4), v(6), s), y: slope(v(1), v(3), v(5), v(7), s) } }
}

/** How near the ray's line a control point may be, over its distance from the ray's start, and still lie on it. */
const ALONG = 1e-9

/**
 * How near a point of an outline `box` big may be to a ray's start and still be where it starts: a billionth of the
 * numbers either is worked out from, so the rounding of a map undone never tells the two apart.
 */
const slackOf = (box: Scene.Box, o: Point): number =>
  ALONG * (Math.abs(o.x) + Math.abs(o.y) + Math.abs(box.x) + Math.abs(box.y) + box.width + box.height)

/**
 * Every crossing of the ray `o + t d` with the outline's cubics, past its start by more than `slack`: where each
 * changes side of the ray's line, and each of its ends that lies on the line (to a billionth of its distance from
 * `o`), so a ray through a corner, through an open end or along a side meets it there whichever way its sides round.
 */
const crossings = (outline: Scene.Outline, o: Point, d: Point, slack: number): Array<Crossing> => {
  const nx = -d.y
  const ny = d.x
  const unit = Math.hypot(d.x, d.y)
  const start = slack / unit
  const out: Array<Crossing> = []
  for (const c of outline.contours) {
    const p = closedPoints(c)
    for (let i = 0; i + 7 < p.length; i += 6) {
      const v = (k: number) => p[i + k] ?? 0
      const f = (k: number) => nx * (v(k) - o.x) + ny * (v(k + 1) - o.y)
      const on = (k: number) => Math.abs(f(k)) <= ALONG * unit * (1 + Math.abs(v(k) - o.x) + Math.abs(v(k + 1) - o.y))
      const ends = [...(on(0) ? [0] : []), ...(on(6) ? [1] : [])]
      const along = ends.length === 2 && on(2) && on(4)
      for (const s of along ? ends : [...ends, ...roots(f(0), f(2), f(4), f(6))]) {
        const found = crossingAt(v, o, d, s, start)
        if (found !== undefined) out.push(found)
      }
    }
  }
  return out
}

/** The point inside rings farthest from their edges, found on a grid that closes in on the best cell 6 times. */
const polylabel = (outline: Scene.Outline, box: Scene.Box): Point => {
  const f = flatOf(outline, undefined)
  let cx = box.x + box.width / 2
  let cy = box.y + box.height / 2
  let half = Math.max(box.width, box.height) / 2
  let best = { x: cx, y: cy }
  let score = -1
  for (let level = 0; level < 6 && half > 0; level++) {
    const step = half / 4
    for (let i = -4; i <= 4; i++) {
      for (let j = -4; j <= 4; j++) {
        const at = { x: cx + i * step, y: cy + j * step }
        if (!inside(f.rings, f.fillRule, at.x, at.y)) continue
        const d = flatDistance(f, at, true)
        if (d > score) {
          best = at
          score = d
        }
      }
    }
    cx = best.x
    cy = best.y
    half = step
  }
  return best
}

/**
 * Where a ray leaves (or, for `"first"`, enters) a box, where it starts if the box has no area; none when it misses by
 * more than `slack`.
 */
const boxExit = (b: Scene.Box, o: Point, d: Point, first: boolean, slack: number): Crossing | undefined => {
  const start = slack / Math.hypot(d.x, d.y)
  let enter = -Infinity
  let exit = Infinity
  let inTangent = { x: 0, y: 1 }
  let outTangent = { x: 0, y: 1 }
  for (
    const [p, dp, lo, hi, side] of [[o.x, d.x, b.x, b.x + b.width, { x: 0, y: 1 }], [o.y, d.y, b.y, b.y + b.height, {
      x: 1,
      y: 0
    }]] as const
  ) {
    if (dp === 0) {
      if (!Number.between(p, { minimum: lo - slack, maximum: hi + slack })) return undefined
      continue
    }
    const t0 = Math.min((lo - p) / dp, (hi - p) / dp)
    const t1 = Math.max((lo - p) / dp, (hi - p) / dp)
    if (t0 > enter) {
      enter = t0
      inTangent = side
    }
    if (t1 < exit) {
      exit = t1
      outTangent = side
    }
  }
  // A ray from an edge, or from a line with no area, starts on it, a rounding to either side.
  if (exit < -start || enter > Math.max(exit, start)) return undefined
  const enters = first && enter > start
  const t = Math.max(0, enters ? enter : exit)
  return { t, point: { x: o.x + d.x * t, y: o.y + d.y * t }, tangent: enters ? inTangent : outTangent }
}

const strokeOf = (m: Mark, map: Matrix | undefined): number => {
  const p = m.paint
  if (p === undefined || p.stroke === undefined || p.stroke === "none" || p.stroke === "transparent") return 0
  const w = Math.max(0, p.strokeWidth ?? 1)
  return p.strokeScaling === "fixed" || map === undefined
    ? w
    : w * Math.sqrt(Math.abs(det(map)))
}

const isPoint = (p: Point): boolean => globalThis.Number.isFinite(p.x) && globalThis.Number.isFinite(p.y)

/** Where the ray starts, in the mark's own space: the centre of its box, the point farthest inside, or one given. */
const originOf = (
  from: NonNullable<TraceOptions["origin"]>,
  own: Scene.Outline,
  box: Scene.Box,
  back: Matrix | undefined
): Point =>
  from === "anchor"
    ? { x: box.x + box.width / 2, y: box.y + box.height / 2 }
    : from === "polylabel"
    ? polylabel(own, box)
    : applyXY(back, from.x, from.y)

/** The crossing farthest along the ray, or for `first` the nearest; none when there is none. */
const chosen = (all: ReadonlyArray<Crossing>, first: boolean): Crossing | undefined => {
  let found: Crossing | undefined = undefined
  for (const c of all) if (found === undefined || (first ? c.t < found.t : c.t > found.t)) found = c
  return found
}

/**
 * How far past the outline to stop, in px where the mark is drawn: past the stroke's outer edge when asked (half its
 * width over the cosine of the angle the ray meets the outline at, no more than a mitre's reach), then the setback.
 * `edge` is the outline's direction where it is drawn.
 */
const pastBy = (self: Mark, map: Matrix | undefined, unit: Point, edge: Point, options?: TraceOptions): number => {
  const cos = Option.getOrElse(
    Number.divide(Math.abs(unit.x * -edge.y + unit.y * edge.x), Math.hypot(edge.x, edge.y)),
    () => 1
  )
  const width = options?.stroke === "outer" ? strokeOf(self, map) : 0
  return (width / 2) / Math.max(cos, 1 / MITER) + Math.max(0, options?.setback ?? 0)
}

/** Under this length a direction is too near the least a number holds for its length to be measured well. */
const TINY = 1e-290

/** `direction` as a unit: one too short to measure well is scaled to about 1 and measured again. */
const unitOf = (direction: Point): Point => {
  const length = Math.hypot(direction.x, direction.y)
  const unit = { x: direction.x / length, y: direction.y / length }
  return length < TINY ? unitOf(unit) : unit
}

/** The point `past` px farther along `direction` than `at`; none if it is not a number. */
const stoppedAt = (at: Point, direction: Point, past: number): Option.Option<Point> => {
  const unit = unitOf(direction)
  const out = past > 0 ? { x: at.x + unit.x * past, y: at.y + unit.y * past } : at
  return isPoint(out) ? Option.some(out) : Option.none()
}

const dot = (a: Point, b: Point): number => a.x * b.x + a.y * b.y

/** The least and the most of `g · p` over an outline's points: each cubic's ends, and where it turns along `g`. */
const spanAlong = (own: Scene.Outline, g: Point): readonly [number, number] => {
  let lo = Infinity
  let hi = -Infinity
  for (const c of own.contours) {
    const p = closedPoints(c)
    const f = (k: number) => g.x * (p[k] ?? 0) + g.y * (p[k + 1] ?? 0)
    for (let i = 0; i + 7 < p.length; i += 6) {
      const b0 = f(i)
      const b1 = f(i + 2)
      const b2 = f(i + 4)
      const b3 = f(i + 6)
      for (const s of [0, ...turns(b0, b1, b2, b3), 1]) {
        const v = bernstein(b0, b1, b2, b3, s)
        lo = Math.min(lo, v)
        hi = Math.max(hi, v)
      }
    }
  }
  return [lo, hi]
}

/**
 * A mark whose map cannot be undone (a scale of 0 on one axis, or on both) is drawn with no area, as a line or a
 * point, and traced there as a mark with no area is: a ray along the line leaves it at its end, any other ray from
 * a point of it where it starts, and a ray from elsewhere where it meets the line (none when it does not).
 *
 * The map draws every point `p` at `T + along (g · p)`: `along` is the line's way (the longer column's), and `g`
 * says how far along it a point of the mark's own space lands. The ray is cast in the line's frame, at a box of no
 * height from the least to the most the outline reaches.
 */
const flattened = (self: Mark, map: Matrix, direction: Point, options?: TraceOptions): Option.Option<Point> => {
  const own = self._tag === "Path" ? self.outline : outline(self)
  const box = flatOf(own, undefined).box
  if (!Array.every(map, globalThis.Number.isFinite) || !isFiniteBox(box)) return Option.none()
  const a = Math.hypot(map[0], map[1])
  const b = Math.hypot(map[2], map[3])
  const along = a === 0 && b === 0
    ? { x: 1, y: 0 }
    : a >= b
    ? { x: map[0] / a, y: map[1] / a }
    : { x: map[2] / b, y: map[3] / b }
  const g = { x: along.x * map[0] + along.y * map[1], y: along.x * map[2] + along.y * map[3] }
  const frame = (p: Point): Point => ({ x: p.x * along.x + p.y * along.y, y: p.y * along.x - p.x * along.y })
  const [lo, hi] = spanAlong(own, g)
  const from = options?.origin ?? "anchor"
  // The centre of the mark's box is drawn within the line; it is kept there against rounding.
  const o = from === "anchor" || from === "polylabel"
    ? { x: Number.clamp(dot(g, originOf(from, own, box, undefined)), { minimum: lo, maximum: hi }), y: 0 }
    : frame({ x: from.x - map[4], y: from.y - map[5] })
  const d = frame(direction)
  const line = { x: lo, y: 0, width: hi - lo, height: 0 }
  // A ray within a billionth of the line's way runs along it.
  const ray = { x: d.x, y: Math.abs(d.y) <= ALONG * Math.hypot(d.x, d.y) ? 0 : d.y }
  const found = isPoint(o) && isFiniteBox(line)
    ? boxExit(line, o, ray, options?.hit === "first", slackOf(line, o))
    : undefined
  if (found === undefined) return Option.none()
  const world = (p: Point): Point => ({ x: p.x * along.x - p.y * along.y, y: p.x * along.y + p.y * along.x })
  const at = world(found.point)
  return stoppedAt(
    { x: map[4] + at.x, y: map[5] + at.y },
    direction,
    pastBy(self, map, unitOf(direction), world(found.tangent), options)
  )
}

/**
 * The direction in the mark's own space, as a unit (a direction too short to square still has a way); none when it
 * has none there.
 */
const localOf = (back: Matrix | undefined, direction: Point): Option.Option<Point> => {
  const own = linear(back, direction)
  const length = Math.hypot(own.x, own.y)
  const d = { x: own.x / length, y: own.y / length }
  return length > 0 && isPoint(d) ? Option.some(d) : Option.none()
}

/**
 * Where a ray from inside a mark, along `direction`, meets its outline where it is drawn (its transform and pose
 * applied); the outermost crossing unless `options.hit` asks for the first. The point it starts at is no crossing, so
 * a ray from a point of the outline goes on to the next. With no crossing, where the ray leaves the outline's box. A mark its map flattens to a line or a point is traced there (`flattened`). None when the
 * direction is 0 or not a number, the mark's map is not a number, its outline has no box, or the ray misses even that.
 */
export const trace = (self: Mark, direction: Point, options?: TraceOptions): Option.Option<Point> => {
  if (!isPoint(direction) || !(Math.hypot(direction.x, direction.y) > 0)) return Option.none()
  const map = markMatrix(self)
  // However small the map draws the mark, it is undone; only one flat exactly (or not a number) has no way back.
  const back = map === undefined ? undefined : invertOver(map, 0)
  if (map !== undefined && back === undefined) {
    return det(map) === 0 ? flattened(self, map, direction, options) : Option.none()
  }
  return Option.flatMap(localOf(back, direction), (d) => {
    const own = self._tag === "Path" ? self.outline : outline(self)
    const box = flatOf(own, undefined).box
    const o = originOf(options?.origin ?? "anchor", own, box, back)
    if (!isFiniteBox(box) || !isPoint(o)) return Option.none()
    const first = options?.hit === "first"
    const slack = slackOf(box, o)
    const found = chosen(crossings(own, o, d, slack), first) ?? boxExit(box, o, d, first, slack)
    if (found === undefined) return Option.none()
    const at = applyXY(map, found.point.x, found.point.y)
    return stoppedAt(at, direction, pastBy(self, map, unitOf(direction), linear(map, found.tangent), options))
  })
}
