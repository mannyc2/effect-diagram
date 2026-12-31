/**
 * One mark's geometry, plain: its outline as cubics and as a polyline, its box, the distance to a point and where a line
 * attaches, arc length along an outline (a point on it, a stretch of it), placements between spaces, and a mark moved.
 * No Schema and no Effect.
 */
import * as Array from "effect/Array"
import { memoize } from "effect/Function"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import { applyXY, ID, mapFlat, similarity, times, translation } from "../geometry/affine.ts"
import { boxOfAll, center, spot, union } from "../geometry/box.ts"
import { bernstein, boxOutline, closeExplicitly, evalAt, KAPPA, lineTo, segmentsOf, split } from "../geometry/cubic.ts"
import { rayRings } from "../geometry/ray.ts"
import { deg, type Vec } from "../geometry/vec.ts"
import { isBoxed, isEllipse, isPath, isText, matchClip } from "./guards.ts"
import { leading, overLeading } from "./kinds.ts"
import type * as Scene from "./sceneTypes.ts"

export { applyXY as apply, ID, times } from "../geometry/affine.ts"
export { boxOfAll as boxOf, isFiniteBox as finite } from "../geometry/box.ts"
export { rad } from "../geometry/vec.ts"

type Mark = Scene.Mark
type Point = Scene.Point
type Box = Scene.Box
type Outline = Scene.Outline
type Matrix = Scene.Matrix

// pattern-exception: PAT-04 — a share along an outline, for every point a mark is sent to (bench: corpus draw 1.110 with effect/Number on this and the other per-call paths, 0.977 native, A/A 1.004)
// oxlint-disable-next-line effecttsgo/prefer-effect-number
const clamp01 = (v: number) => Math.min(1, Math.max(0, v))

/** An outline of the contours given, their insides by `fillRule` ("nonzero" unless given). */
export const cubicOutline = (
  contours: ReadonlyArray<Scene.Contour>,
  fillRule: "nonzero" | "evenodd" = "nonzero"
): Outline => ({ contours, fillRule })

/** An outline of one contour. */
export const one = (points: ReadonlyArray<number>, closed: boolean): Outline => cubicOutline([{ points, closed }])

/**
 * An outline through points, each two joined by a straight segment; closed when asked, its last point joined back to
 * its first as every closed contour is (no segment is added for it).
 */
export const polyline = (
  points: ReadonlyArray<Point>,
  options?: { readonly closed?: boolean | undefined }
): Outline => {
  const out: Array<number> = []
  for (const p of points) {
    if (out.length === 0) out.push(p.x, p.y)
    else lineTo(out, p.x, p.y)
  }
  return one(out, options?.closed ?? false)
}

/** Whether an outline only draws lines: no contour closes. A line's hit and lint go by its stroke, not its inside. */
export const isOpen = (o: Outline): boolean => Array.every(o.contours, (c) => !c.closed)

/** The outline through a map. */
const mapped = (o: Outline, t: Matrix): Outline => ({
  ...o,
  contours: Array.map(o.contours, (c) => ({ ...c, points: mapFlat(t, c.points) }))
})

/** The outline with every contour closed: a clip's shape. */
export const closedAll = (o: Outline): Outline => ({
  ...o,
  contours: Array.map(o.contours, (c) => (c.closed ? c : { ...c, closed: true }))
})

/** A text mark's box: from above the first baseline to below the last. */
export const textBox = (m: Scene.Text): Box => {
  // pattern-exception: PAT-04 — every text mark's box, in every bounds and lint (bench: widest line of 200k marks, 1.4 ms native reduce, 2.9 ms Array.reduce)
  // oxlint-disable-next-line effecttsgo/prefer-effect-array
  const w = m.widths.length === 1 ? Math.max(0, m.widths[0] ?? 0) : Math.max(0, Number.ReducerMax.combineAll(m.widths))
  const x = m.anchor === "start" ? m.x : m.anchor === "middle" ? m.x - w / 2 : m.x - w
  const h = m.lines.length === 0 ? 0 : leading(m.font) * (m.lines.length - 1) + m.font.size * 1.2
  const box = { x, y: m.y - m.font.size * 0.95, width: w, height: Math.max(0, h) }
  if (m.pieces === undefined) return box
  const over = overLeading(m)
  return { ...box, y: box.y - (over[0] ?? 0), height: box.height + Number.sumAll(over) }
}

/**
 * The box of a mark drawn as one: a rectangle, an image, a text or an icon. A plain box, never the mark, whose fields
 * differ from one to the next: what reads many boxes is several times slower when they are not alike.
 */
const square = (m: Scene.Rect | Scene.Image | Scene.Text | Scene.Icon): Box => {
  if (isText(m)) return textBox(m)
  const { x, y } = m
  return isBoxed(m) ? { x, y, width: m.width, height: m.height } : { x, y, width: m.size, height: m.size }
}

/** An ellipse's outline, clockwise from its right, a cubic per quarter. */
const ellipseOutline = (cx: number, cy: number, rx: number, ry: number): Array<number> => {
  const kx = rx * KAPPA
  const ky = ry * KAPPA
  // dprint-ignore: one quarter per line
  return [cx + rx, cy,
    cx + rx, cy + ky, cx + kx, cy + ry, cx, cy + ry,
    cx - kx, cy + ry, cx - rx, cy + ky, cx - rx, cy,
    cx - rx, cy - ky, cx - kx, cy - ry, cx, cy - ry,
    cx + kx, cy - ry, cx + rx, cy - ky, cx + rx, cy]
}

/** A clip as an outline, in the space of what it cuts. */
export const clipOutline: (c: Scene.ClipShape) => Outline = /*#__PURE__*/ matchClip({
  Outline: (c) => c.outline,
  Rect: (c) => one(boxOutline(c.x, c.y, Math.max(0, c.width), Math.max(0, c.height), c.radius ?? 0), true),
  Ellipse: (c) => one(ellipseOutline(c.cx, c.cy, Math.max(0, c.rx), Math.max(0, c.ry)), true)
})

/**
 * The most segments `finer` cuts a contour to: each cut scans every segment, so a count costs its square, and a
 * caller's huge finite count (1e9) would never finish. Past a few thousand no eye sees a finer curve.
 */
const MAX_SEGMENTS = 4096

/** Flat cubic points cut at their longest segments' middles until there are `segments` (at most `MAX_SEGMENTS`). */
const finer = (source: ReadonlyArray<number>, segments: number | undefined): Array<number> => {
  const points = [...source]
  const want = segments !== undefined && globalThis.Number.isFinite(segments) ? Math.min(segments, MAX_SEGMENTS) : 0
  while (points.length >= 8 && (points.length - 2) / 6 < want) {
    let longest = -1
    let at = 0
    for (let i = 0; i + 7 < points.length; i += 6) {
      const d = Math.hypot((points[i + 6] ?? 0) - (points[i] ?? 0), (points[i + 7] ?? 0) - (points[i + 1] ?? 0))
      if (d > longest) {
        longest = d
        at = i
      }
    }
    const [left, right] = split(points.slice(at, at + 8), 0.5)
    points.splice(at, 8, ...left, ...right.slice(2))
  }
  return points
}

/**
 * Any mark as an outline, each contour cut to at least `segments` cubic segments, for morphing; rectangles keep their
 * round corners.
 */
export const outline = (mark: Mark, segments?: number): Outline => {
  if (isPath(mark)) {
    return {
      ...mark.outline,
      contours: Array.map(mark.outline.contours, (c) => ({ points: finer(c.points, segments), closed: c.closed }))
    }
  }
  if (isEllipse(mark)) return one(finer(ellipseOutline(mark.cx, mark.cy, mark.rx, mark.ry), segments), true)
  const b = square(mark)
  const r = isBoxed(mark) ? mark.radius ?? 0 : 0
  return one(finer(boxOutline(b.x, b.y, b.width, b.height, r), segments), true)
}

/** A mark's outline as it is drawn: a path's own, uncopied; any other mark's made from its shape. */
export const outlineOf = (mark: Mark): Outline => (isPath(mark) ? mark.outline : outline(mark))

/** A contour as a polyline through a map, each cubic cut into chords by Wang's bound within half a pixel. */
const flattenContour = ({ points: p }: Scene.Contour, t: Matrix | undefined): ReadonlyArray<number> => {
  const v = (i: number) => p[i] ?? 0
  const out = p.length < 2 ? [] : [v(0), v(1)]
  const scale = t === undefined ? 1 : Math.max(Math.hypot(t[0], t[1]), Math.hypot(t[2], t[3]))
  for (let i = 0; i < segmentsOf(p) * 6; i += 6) {
    const bend = scale * Math.max(
      Math.hypot(v(i) - 2 * v(i + 2) + v(i + 4), v(i + 1) - 2 * v(i + 3) + v(i + 5)),
      Math.hypot(v(i + 2) - 2 * v(i + 4) + v(i + 6), v(i + 3) - 2 * v(i + 5) + v(i + 7))
    )
    if (!globalThis.Number.isFinite(bend)) {
      out.push(NaN, NaN)
      continue
    }
    // pattern-exception: PAT-04 — once a cubic, for every curve flattened (bench: corpus draw 1.110 with effect/Number on this and the other per-call paths, 0.977 native, A/A 1.004)
    // oxlint-disable-next-line effecttsgo/prefer-effect-number
    const n = Math.min(256, Math.max(1, Math.ceil(Math.sqrt(1.5 * bend))))
    for (let k = 1; k < n; k++) {
      out.push(
        bernstein(v(i), v(i + 2), v(i + 4), v(i + 6), k / n),
        bernstein(v(i + 1), v(i + 3), v(i + 5), v(i + 7), k / n)
      )
    }
    out.push(v(i + 6), v(i + 7))
  }
  return t === undefined ? out : mapFlat(t, out)
}

/** A contour flattened: its polyline, and whether it closes back to its start. */
export interface Ring {
  readonly points: ReadonlyArray<number>
  readonly closed: boolean
}

/** An outline as polylines, a ring per contour, through a map when given. */
export const flatten = (o: Outline, t?: Matrix): Array<Ring> =>
  Array.map(o.contours, (c) => ({ points: flattenContour(c, t), closed: c.closed }))

/** An outline flattened where it is drawn: its rings, its fill rule, whether any ring closes, and its box. */
export interface Flat {
  readonly rings: ReadonlyArray<Ring>
  readonly fillRule: "nonzero" | "evenodd"
  readonly closed: boolean
  readonly box: Box
}
/** An outline as polylines through a map, with its box. */
export const flatOf = (o: Outline, t: Matrix | undefined): Flat => {
  const rings = flatten(o, t)
  return {
    rings,
    fillRule: o.fillRule,
    closed: Array.some(rings, (r) => r.closed),
    box: boxOfAll(rings)
  }
}

/** A mark's outline flattened where its map draws it. Kept per mark. */
export const flat = /*#__PURE__*/ memoize((mark: Mark): Flat => flatOf(outlineOf(mark), mark.transform))

/** A mark's clip where it is drawn, through its map; none when it is not cut. Kept per mark. */
export const clipFlat = /*#__PURE__*/ memoize((m: Mark): Flat | null =>
  m.clip === undefined ? null : flatOf(closedAll(clipOutline(m.clip)), m.transform)
)

/** Where two boxes meet: a box with no width or no height where they do not. */
export const meet = (a: Box, b: Box): Box => {
  const x = Math.max(a.x, b.x)
  const y = Math.max(a.y, b.y)
  return {
    x,
    y,
    width: Math.max(0, Math.min(a.x + a.width, b.x + b.width) - x),
    height: Math.max(0, Math.min(a.y + a.height, b.y + b.height) - y)
  }
}

/** Exact axis-aligned bounding box of a rectangle transformed by affine matrix `t`. */
export const transformBox = (b: Box, t: Matrix): Box => {
  const right = b.x + b.width
  const bottom = b.y + b.height
  return boxOfAll([{ points: mapFlat(t, [b.x, b.y, right, b.y, right, bottom, b.x, bottom]) }])
}

/**
 * The box of a mark's shape, its clip aside. One drawn as a box is its four corners through its map, which is exact
 * for words, an icon and square corners, and for round corners where the map neither turns nor skews; any other is its
 * drawn outline's.
 */
const shapeBox = (m: Mark): Box => {
  if (isPath(m) || isEllipse(m)) return flat(m).box
  const t = m.transform
  if (t === undefined) return square(m)
  const round = isBoxed(m) && m.radius !== undefined && m.radius > 0
  return round && (t[1] !== 0 || t[2] !== 0) ? flat(m).box : transformBox(square(m), t)
}

/** The box of what a mark draws: its shape's, where its clip cuts it. */
export const boxed = (m: Mark): Box => {
  const own = shapeBox(m)
  const clip = m.clip === undefined ? null : clipFlat(m)
  return clip === null ? own : meet(own, clip.box)
}

/**
 * A mark's box, loosely: an ellipse's or a path's untransformed by its geometry (a path's control points), any
 * other's drawn box.
 */
export const loose = (m: Mark): Box => {
  if (m.transform !== undefined) return boxed(m)
  if (isPath(m)) return boxOfAll(m.outline.contours)
  return isEllipse(m) ? { x: m.cx - m.rx, y: m.cy - m.ry, width: 2 * m.rx, height: 2 * m.ry } : boxed(m)
}

export const bounds = (marks: ReadonlyArray<Mark>): Box =>
  union(Array.map(marks, (m) => boxed(m))) ?? { x: 0, y: 0, width: 0, height: 0 }

const segment = (px: number, py: number, ax: number, ay: number, bx: number, by: number): number => {
  const dx = bx - ax
  const dy = by - ay
  const t = dx === 0 && dy === 0 ? 0 : clamp01(((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy))
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy))
}

/**
 * Whether a point is inside the closed rings, by the fill rule: a winding number that is not 0 for "nonzero", an odd
 * count of crossings for "evenodd". An open ring holds nothing. For one ring that does not cross itself the two agree.
 */
export const inside = (
  rings: ReadonlyArray<Ring>,
  fillRule: "nonzero" | "evenodd",
  x: number,
  y: number
): boolean => {
  let odd = false
  let wind = 0
  for (const { closed, points: p } of rings) {
    if (!closed) continue
    for (let i = 0, j = p.length - 2; i + 1 < p.length; j = i, i += 2) {
      const xi = p[i] ?? 0
      const yi = p[i + 1] ?? 0
      const xj = p[j] ?? 0
      const yj = p[j + 1] ?? 0
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) {
        odd = !odd
        wind += yi > yj ? 1 : -1
      }
    }
  }
  return fillRule === "evenodd" ? odd : wind !== 0
}

/**
 * The distance from a point to a mark's outline as drawn; 0 inside a closed shape, unless `edge` asks for its edge's.
 * A cut mark's is the farther of its outline's and its clip's: a point its clip hides is as far as the clip's edge.
 */
export const distance = (mark: Mark, at: Point, edge = false): number => {
  const own = flatDistance(flat(mark), at, edge)
  const clip = mark.clip === undefined ? null : clipFlat(mark)
  return clip === null ? own : Math.max(own, flatDistance(clip, at, false))
}

/** The distance from a point to polylines; 0 inside closed ones, unless `edge` asks for their edges'. */
export const flatDistance = (f: Flat, at: Point, edge: boolean): number => {
  if (!edge && f.closed && inside(f.rings, f.fillRule, at.x, at.y)) return 0
  let d = Infinity
  for (const { closed, points: p } of f.rings) {
    if (p.length >= 2) d = Math.min(d, Math.hypot(at.x - (p[0] ?? 0), at.y - (p[1] ?? 0)))
    for (let i = 0; i + 3 < p.length; i += 2) {
      d = Math.min(d, segment(at.x, at.y, p[i] ?? 0, p[i + 1] ?? 0, p[i + 2] ?? 0, p[i + 3] ?? 0))
    }
    if (closed && p.length >= 4) {
      d = Math.min(d, segment(at.x, at.y, p[p.length - 2] ?? 0, p[p.length - 1] ?? 0, p[0] ?? 0, p[1] ?? 0))
    }
  }
  return d
}

/** The middle of each side, as shares of a box. */
const SIDES: Readonly<Record<"top" | "right" | "bottom" | "left", Vec>> = {
  top: [0.5, 0],
  right: [1, 0.5],
  bottom: [0.5, 1],
  left: [0, 0.5]
}

/** Where a line attaches to a mark, on a side or toward a point: the outline's nearest crossing of the ray. */
export const anchor = (mark: Mark, toward: Point | "top" | "right" | "bottom" | "left"): Point => {
  const { box: b, rings } = flat(mark)
  if (typeof toward === "string") return spot(b, ...SIDES[toward])
  const from = center(b)
  const dx = toward.x - from.x
  const dy = toward.y - from.y
  const sides = Array.map(rings, (r) => (r.closed ? [...r.points, ...r.points.slice(0, 2)] : r.points))
  const t = rayRings(from.x, from.y, dx, dy, sides)
  return t === Infinity ? from : { x: from.x + dx * t, y: from.y + dy * t }
}

/** A contour's points, a straight segment back to its start added when it closes away from it. */
export const closedPoints = (c: Scene.Contour): ReadonlyArray<number> => c.closed ? closeExplicitly(c.points) : c.points

const SAMPLES = 16
/** A contour's arc-length table: its points, and the length reached at each sample along its segments. */
interface Table {
  readonly pts: ReadonlyArray<number>
  readonly at: Array<number>
  readonly len: Array<number>
}

const table = /*#__PURE__*/ memoize((c: Scene.Contour): Table => {
  const pts = closedPoints(c)
  const out = { pts, at: [0], len: [0] }
  let total = 0
  let prev = evalAt(pts, 0, 0)
  for (let seg = 0; seg < segmentsOf(pts); seg++) {
    for (let k = 1; k <= SAMPLES; k++) {
      const q = evalAt(pts, seg, k / SAMPLES)
      total += Math.hypot(q.x - prev.x, q.y - prev.y)
      prev = q
      out.at.push(seg + k / SAMPLES)
      out.len.push(total)
    }
  }
  return out
})

/** A contour that draws something (it has a point), where along its outline's arc it starts, and its own length. */
interface Span {
  readonly c: Scene.Contour
  readonly from: number
  readonly len: number
}

/** An outline's contours that draw something, one after the other as they are listed, and their length in all. */
const spansOf = (o: Outline): { readonly spans: ReadonlyArray<Span>; readonly total: number } => {
  let total = 0
  const spans = Array.map(Array.filter(o.contours, (c) => c.points.length >= 2), (c) => {
    const span = { c, from: total, len: table(c).len.at(-1) ?? 0 }
    total += span.len
    return span
  })
  return { spans, total }
}

/** An outline's arc length: its contours' lengths added. */
export const length = (o: Outline): number => spansOf(o).total

/** Where along a contour, as a segment and a share of it, `d` of its length is reached: an end when `d` is past it. */
const locate = (c: Scene.Contour, d: number): number => {
  const { at, len } = table(c)
  let lo = 0
  let hi = len.length - 1
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    ;[lo, hi] = (len[mid] ?? 0) < d ? [mid, hi] : [lo, mid]
  }
  const l0 = len[lo] ?? 0
  const l1 = len[hi] ?? 0
  const a0 = at[lo] ?? 0
  const a1 = at[hi] ?? 0
  return a0 + (a1 - a0) * (l1 > l0 ? clamp01((d - l0) / (l1 - l0)) : 0)
}

/** A point along an outline's arc. */
export interface Along {
  readonly point: Point
  readonly tangent: Point
  readonly angle: number
}

/** The point `d` along one contour, with its unit tangent and the tangent's angle in degrees. */
const pointOn = (c: Scene.Contour, d: number): Along => {
  const { pts } = table(c)
  const segs = segmentsOf(pts)
  const u = locate(c, d)
  // pattern-exception: PAT-04 — for every point a mark is sent to, each frame it moves (bench: corpus draw 1.110 with effect/Number on this and the other per-call paths, 0.977 native, A/A 1.004)
  // oxlint-disable-next-line effecttsgo/prefer-effect-number
  const seg = Math.max(0, Math.min(segs - 1, Math.floor(u)))
  const q = segs === 0 ? { x: pts[0] ?? 0, y: pts[1] ?? 0, dx: 1, dy: 0 } : evalAt(pts, seg, Math.min(1, u - seg))
  const n = Math.hypot(q.dx, q.dy)
  const tangent = n === 0 ? { x: 1, y: 0 } : { x: q.dx / n, y: q.dy / n }
  return { point: { x: q.x, y: q.y }, tangent, angle: deg(Math.atan2(tangent.y, tangent.x)) }
}

/**
 * A point along an outline by arc length, with the unit tangent and its angle in degrees. The contours are walked one
 * after the other, as they are listed.
 */
export const pointAt = (o: Outline, where: { readonly distance: number } | { readonly share: number }): Along => {
  const { spans, total } = spansOf(o)
  // pattern-exception: PAT-04 — for every point a mark is sent to, each frame it moves (bench: corpus draw 1.110 with effect/Number on this and the other per-call paths, 0.977 native, A/A 1.004)
  // oxlint-disable-next-line effecttsgo/prefer-effect-number
  const d = "share" in where ? clamp01(where.share) * total : Math.min(total, Math.max(0, where.distance))
  return Option.match(Option.orElse(Array.findFirst(spans, (s) => d <= s.from + s.len), () => Array.last(spans)), {
    onNone: () => ({ point: { x: 0, y: 0 }, tangent: { x: 1, y: 0 }, angle: 0 }),
    onSome: (on) => pointOn(on.c, d - on.from)
  })
}

/** The stretch of one contour between two arc lengths along it. */
const trimContour = (c: Scene.Contour, d0: number, d1: number): Array<number> => {
  const { pts } = table(c)
  const a = locate(c, d0)
  const b = locate(c, d1)
  const segs = segmentsOf(pts)
  const out: Array<number> = []
  for (let seg = Math.floor(a); seg < Math.min(Math.ceil(b), segs); seg++) {
    const t0 = seg === Math.floor(a) ? a - seg : 0
    const t1 = seg === Math.floor(b) ? b - seg : 1
    const [head] = split(pts.slice(seg * 6, seg * 6 + 8), t1)
    const [, part] = split(head, Option.getOrElse(Number.divide(t0, t1), () => 0))
    out.push(...(out.length === 0 ? part : part.slice(2)))
  }
  return out
}

/**
 * The stretch of an outline between two shares of its length, a contour per piece; a contour wholly inside the stretch
 * stays closed if it was.
 */
export const trim = (o: Outline, from: number, to: number): Outline => {
  const { spans, total } = spansOf(o)
  if (spans.length === 0) return cubicOutline([{ points: [], closed: false }], o.fillRule)
  const lo = Math.min(from, to)
  const hi = Math.max(from, to)
  const d0 = clamp01(lo) * total
  const d1 = clamp01(hi) * total
  const out = Array.flatMap(spans, ({ c, from: start, len }): ReadonlyArray<Scene.Contour> => {
    const end = start + len
    if (!(end >= d0 && start <= d1)) return []
    const points = trimContour(c, d0 - start, Math.min(len, d1 - start))
    const whole = d0 <= start && (start > 0 || lo <= 0) && d1 >= end && (end < total || hi >= 1)
    return points.length === 0 ? [] : [{ points, closed: c.closed && whole }]
  })
  if (out.length > 0) return cubicOutline(out, o.fillRule)
  const { point } = pointAt(o, { share: from })
  return cubicOutline([{ points: [point.x, point.y], closed: false }], o.fillRule)
}

/** A placement as a map: scaled, then turned about the origin, then moved to its `x`, `y`. */
export const matrixOf = (p: Scene.Placement): Matrix => similarity(p.rotate, p.scale, p.x, p.y)

export const compose = (outer: Scene.Placement, inner: Scene.Placement): Scene.Placement => ({
  ...applyXY(matrixOf(outer), inner.x, inner.y),
  scale: outer.scale * inner.scale,
  rotate: outer.rotate + inner.rotate
})

export function toSpace(placement: Scene.Placement, point: Point): Point
export function toSpace(placement: Scene.Placement, outline: Outline): Outline
export function toSpace(placement: Scene.Placement, value: Point | Outline): Point | Outline {
  const m = matrixOf(placement)
  return "contours" in value ? mapped(value, m) : applyXY(m, value.x, value.y)
}

export const fromSpace = (placement: Scene.Placement, point: Point): Point => {
  if (placement.scale === 0 || !globalThis.Number.isFinite(placement.scale)) return { x: 0, y: 0 }
  const { rotate, scale, x, y } = placement
  return applyXY(similarity(-rotate, 1), (point.x - x) / scale, (point.y - y) / scale)
}

/** What is posed about a point, posed about that point moved; about a share of its box, as it is. */
const poseMoved = <A extends { readonly pose?: Scene.Pose | undefined }>(posed: A, by: Matrix): A => {
  const { pose } = posed
  return typeof pose?.origin === "object" && "x" in pose.origin
    ? { ...posed, pose: { ...pose, origin: applyXY(by, pose.origin.x, pose.origin.y) } }
    : posed
}

/**
 * A mark moved by dx, dy: its geometry, or through its transform when it has one or is cut, as its clip is in its own
 * coordinates.
 */
export const move = (m: Mark, dx: number, dy: number): Mark => {
  const by = translation(dx, dy)
  if (m.transform !== undefined || m.clip !== undefined) {
    return poseMoved({ ...m, transform: times(by, m.transform ?? ID) }, by)
  }
  if (isPath(m)) return poseMoved({ ...m, outline: mapped(m.outline, by) }, by)
  const { x, y } = isEllipse(m) ? applyXY(by, m.cx, m.cy) : applyXY(by, m.x, m.y)
  return poseMoved(isEllipse(m) ? { ...m, cx: x, cy: y } : { ...m, x, y }, by)
}

/** A group moved by dx, dy with all it holds: its marks, its clip and the groups in it, all in its own coordinates. */
export const moveGroup = (g: Scene.Group, dx: number, dy: number): Scene.Group => {
  const by = translation(dx, dy)
  return poseMoved({ ...g, transform: times(by, g.transform ?? ID) }, by)
}
