/**
 * One mark's geometry, plain: its outline as cubics and as a polyline, its box, the distance to a point and where a line
 * attaches, arc length along an outline (a point on it, a stretch of it), placements between spaces, and a mark moved.
 * No Schema and no Effect.
 */
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import type * as Scene from "./sceneTypes.ts"

type Mark = Scene.Mark
type Point = Scene.Point
type Box = Scene.Box
type Outline = Scene.Outline
type Matrix = Scene.Matrix

/** How far a quarter circle's cubic reaches toward its corner, as a share of the radius: 4(√2 − 1)/3, rounded. */
const K = 0.5523

export const ID: Matrix = [1, 0, 0, 1, 0, 0]
export const rad = (deg: number) => (deg * Math.PI) / 180
// pattern-exception: PAT-04 — a share along an outline, for every point a mark is sent to (bench: corpus draw 1.110 with effect/Number on this and the other per-call paths, 0.977 native, A/A 1.004)
// oxlint-disable-next-line effecttsgo/prefer-effect-number
const clamp01 = (v: number) => Math.min(1, Math.max(0, v))

// dprint-ignore: the six products
export const times = (p: Matrix, q: Matrix): Matrix => [
  p[0] * q[0] + p[2] * q[1], p[1] * q[0] + p[3] * q[1], p[0] * q[2] + p[2] * q[3], p[1] * q[2] + p[3] * q[3],
  p[0] * q[4] + p[2] * q[5] + p[4], p[1] * q[4] + p[3] * q[5] + p[5]
]
export const apply = (t: Matrix | undefined, x: number, y: number): Point =>
  t === undefined ? { x, y } : { x: t[0] * x + t[2] * y + t[4], y: t[1] * x + t[3] * y + t[5] }
const pair = (q: Point): Array<number> => [q.x, q.y]

/** The box around a flat list of points; NaN when there are none or one is not a number. */
export const boxOf = (p: ReadonlyArray<number>): Box => {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity]
  for (let i = 0; i + 1 < p.length; i += 2) {
    x0 = Math.min(x0, p[i] ?? 0)
    x1 = Math.max(x1, p[i] ?? 0)
    y0 = Math.min(y0, p[i + 1] ?? 0)
    y1 = Math.max(y1, p[i + 1] ?? 0)
  }
  return p.length < 2 ? { x: NaN, y: NaN, width: NaN, height: NaN } : { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }
}
export const finite = (b: Box): boolean =>
  globalThis.Number.isFinite(b.x) && globalThis.Number.isFinite(b.y) && globalThis.Number.isFinite(b.width) &&
  globalThis.Number.isFinite(b.height)
export const cornersOf = (boxes: ReadonlyArray<Box>): Array<number> =>
  Array.flatMap(boxes, (b) => [b.x, b.y, b.x + b.width, b.y + b.height])

/** Appends a straight segment as a cubic, its handles at the thirds. */
export const line = (out: Array<number>, x: number, y: number): void => {
  const [px, py] = [out[out.length - 2] ?? x, out[out.length - 1] ?? y]
  out.push(px + (x - px) / 3, py + (y - py) / 3, px + ((x - px) * 2) / 3, py + ((y - py) * 2) / 3, x, y)
}

/** An open outline through points, each two joined by a straight segment (a cubic, its handles at the thirds). */
export const polyline = (points: ReadonlyArray<Point>): Outline => {
  const out: Array<number> = []
  for (const p of points) {
    if (out.length === 0) out.push(p.x, p.y)
    else line(out, p.x, p.y)
  }
  return { points: out, closed: false }
}

/** A box's outline, clockwise from the top left, its corners rounded as quarter ellipses. */
const rectOutline = (x: number, y: number, w: number, h: number, radius: number): Array<number> => {
  const r = Math.max(0, Math.min(radius, w / 2, h / 2))
  const k = r * K
  const o = [x + r, y]
  const corner = (...c: Array<number>) => r > 0 && o.push(...c)
  line(o, x + w - r, y)
  corner(x + w - r + k, y, x + w, y + r - k, x + w, y + r)
  line(o, x + w, y + h - r)
  corner(x + w, y + h - r + k, x + w - r + k, y + h, x + w - r, y + h)
  line(o, x + r, y + h)
  corner(x + r - k, y + h, x, y + h - r + k, x, y + h - r)
  line(o, x, y + r)
  corner(x, y + r - k, x + r - k, y, x + r, y)
  return o
}

/** A text mark's box: from above the first baseline to below the last. */
const textBox = (m: Scene.Text): Box => {
  // pattern-exception: PAT-04 — every text mark's box, in every bounds and lint (bench: widest line of 200k marks, 1.4 ms native reduce, 2.9 ms Array.reduce)
  // oxlint-disable-next-line effecttsgo/prefer-effect-array
  const w = Math.max(0, Number.ReducerMax.combineAll(m.widths))
  const x = m.anchor === "start" ? m.x : m.anchor === "middle" ? m.x - w / 2 : m.x - w
  const lh = (m.font.lineHeight ?? 1.25) * m.font.size
  const h = m.lines.length === 0 ? 0 : lh * (m.lines.length - 1) + m.font.size * 1.2
  return { x, y: m.y - m.font.size * 0.95, width: w, height: Math.max(0, h) }
}

/** Splits a cubic (8 numbers) at `t` (de Casteljau). */
const split = (c: ReadonlyArray<number>, t: number): readonly [Array<number>, Array<number>] => {
  const v = (i: number) => c[i] ?? 0
  const mix = (a: number, b: number) => a + (b - a) * t
  const [ax, ay, bx, by] = [mix(v(0), v(2)), mix(v(1), v(3)), mix(v(2), v(4)), mix(v(3), v(5))]
  const [cx, cy] = [mix(v(4), v(6)), mix(v(5), v(7))]
  const [dx, dy, ex, ey] = [mix(ax, bx), mix(ay, by), mix(bx, cx), mix(by, cy)]
  const [mx, my] = [mix(dx, ex), mix(dy, ey)]
  return [[v(0), v(1), ax, ay, dx, dy, mx, my], [mx, my, ex, ey, cx, cy, v(6), v(7)]]
}

/** A point and the derivative on segment `seg` of flat cubic points at `t`. */
const cubic = (p: ReadonlyArray<number>, seg: number, t: number) => {
  const v = (k: number) => p[seg * 6 + k] ?? 0
  const u = 1 - t
  const at = (k: number) =>
    u * u * u * v(k) + 3 * u * u * t * v(k + 2) + 3 * u * t * t * v(k + 4) + t * t * t * v(k + 6)
  const d = (k: number) =>
    3 * u * u * (v(k + 2) - v(k)) + 6 * u * t * (v(k + 4) - v(k + 2)) + 3 * t * t * (v(k + 6) - v(k + 4))
  return { x: at(0), y: at(1), dx: d(0), dy: d(1) }
}
export const segmentsOf = (o: Outline) => Math.max(0, Math.floor((o.points.length - 2) / 6))

/** The box of a mark drawn as one: a rectangle, an image, a text or an icon. */
const square = (m: Scene.Rect | Scene.Image | Scene.Text | Scene.Icon): Box =>
  m._tag === "Rect" || m._tag === "Image" ? m : m._tag === "Text" ? textBox(m) : { ...m, width: m.size, height: m.size }

/** An ellipse's outline, clockwise from its right, a cubic per quarter. */
const ellipseOutline = (cx: number, cy: number, rx: number, ry: number): Array<number> => {
  const [kx, ky] = [rx * K, ry * K]
  // dprint-ignore: one quarter per line
  return [cx + rx, cy,
    cx + rx, cy + ky, cx + kx, cy + ry, cx, cy + ry,
    cx - kx, cy + ry, cx - rx, cy + ky, cx - rx, cy,
    cx - rx, cy - ky, cx - kx, cy - ry, cx, cy - ry,
    cx + kx, cy - ry, cx + rx, cy - ky, cx + rx, cy]
}

/** A clip as an outline, in the space of what it cuts. */
export const clipOutline = (c: Scene.ClipShape): Outline =>
  c._tag === "Outline"
    ? c.outline
    : c._tag === "Rect"
    ? { points: rectOutline(c.x, c.y, Math.max(0, c.width), Math.max(0, c.height), c.radius ?? 0), closed: true }
    : { points: ellipseOutline(c.cx, c.cy, Math.max(0, c.rx), Math.max(0, c.ry)), closed: true }

/** Any mark as an outline with `segments` cubic segments, for morphing; rectangles keep their round corners. */
export const outline = (mark: Mark, segments?: number): Outline => {
  let points: Array<number> = []
  let closed = true
  if (mark._tag === "Path") [points, closed] = [[...mark.outline.points], mark.outline.closed]
  else if (mark._tag === "Ellipse") points = ellipseOutline(mark.cx, mark.cy, mark.rx, mark.ry)
  else {
    const b = square(mark)
    points = rectOutline(
      b.x,
      b.y,
      b.width,
      b.height,
      mark._tag === "Rect" || mark._tag === "Image" ? mark.radius ?? 0 : 0
    )
  }
  while (
    segments !== undefined && globalThis.Number.isFinite(segments) && points.length >= 8 &&
    (points.length - 2) / 6 < segments
  ) {
    let [longest, at] = [-1, 0]
    for (let i = 0; i + 7 < points.length; i += 6) {
      const d = Math.hypot((points[i + 6] ?? 0) - (points[i] ?? 0), (points[i + 7] ?? 0) - (points[i + 1] ?? 0))
      if (d > longest) [longest, at] = [d, i]
    }
    const [left, right] = split(points.slice(at, at + 8), 0.5)
    points.splice(at, 8, ...left, ...right.slice(2))
  }
  return { points, closed }
}

/** An outline as a polyline, each cubic cut into chords by Wang's bound within half a pixel. */
export const flatten = (o: Outline, t?: Matrix, fine?: (cubic: ReadonlyArray<number>) => boolean): Array<number> => {
  const p = o.points
  const v = (i: number) => p[i] ?? 0
  const out: Array<number> = []
  const push = (x: number, y: number) => (t === undefined ? out.push(x, y) : out.push(...pair(apply(t, x, y))))
  const scale = t === undefined ? 1 : Math.max(Math.hypot(t[0], t[1]), Math.hypot(t[2], t[3]))
  if (p.length >= 2) push(v(0), v(1))
  for (let seg = 0; seg < segmentsOf(o); seg++) {
    const i = seg * 6
    const m = fine?.(p.slice(i, i + 8)) === false
      ? 0
      : Math.max(
        Math.hypot(v(i) - 2 * v(i + 2) + v(i + 4), v(i + 1) - 2 * v(i + 3) + v(i + 5)),
        Math.hypot(v(i + 2) - 2 * v(i + 4) + v(i + 6), v(i + 3) - 2 * v(i + 5) + v(i + 7))
      ) * scale
    if (!globalThis.Number.isFinite(m)) {
      push(NaN, NaN)
      continue
    }
    // pattern-exception: PAT-04 — once a cubic, for every curve flattened (bench: corpus draw 1.110 with effect/Number on this and the other per-call paths, 0.977 native, A/A 1.004)
    // oxlint-disable-next-line effecttsgo/prefer-effect-number
    const n = Math.min(256, Math.max(1, Math.ceil(Math.sqrt(1.5 * m))))
    const at = (j: number, s: number, u = 1 - s) =>
      u * u * u * v(i + j) + 3 * u * u * s * v(i + j + 2) + 3 * u * s * s * v(i + j + 4) + s * s * s * v(i + j + 6)
    for (let k = 1; k <= n; k++) push(at(0, k / n), at(1, k / n))
  }
  return out
}

export interface Flat {
  readonly points: ReadonlyArray<number>
  readonly closed: boolean
  readonly box: Box
}
const flats = /*#__PURE__*/ new WeakMap<Mark, Flat>()
const clipFlats = /*#__PURE__*/ new WeakMap<Mark, Flat>()

/** An outline as a polyline through a map, with its box. */
export const flatOf = (o: Outline, t: Matrix | undefined): Flat => {
  const points = flatten(o, t)
  return { points, closed: o.closed, box: boxOf(points) }
}

export const flat = (mark: Mark): Flat => {
  const known = flats.get(mark)
  if (known !== undefined) return known
  const out = flatOf(mark._tag === "Path" ? mark.outline : outline(mark), mark.transform)
  flats.set(mark, out)
  return out
}

/** A mark's clip where it is drawn, through its map; none when it is not cut. Kept per mark. */
export const clipFlat = (m: Mark): Flat | undefined => {
  if (m.clip === undefined) return undefined
  const known = clipFlats.get(m)
  if (known !== undefined) return known
  const out = flatOf({ ...clipOutline(m.clip), closed: true }, m.transform)
  clipFlats.set(m, out)
  return out
}

/** Where two boxes meet: a box with no width or no height where they do not. */
export const meet = (a: Box, b: Box): Box => {
  const [x, y] = [Math.max(a.x, b.x), Math.max(a.y, b.y)]
  return {
    x,
    y,
    width: Math.max(0, Math.min(a.x + a.width, b.x + b.width) - x),
    height: Math.max(0, Math.min(a.y + a.height, b.y + b.height) - y)
  }
}

/** The box of what a mark draws: its shape's, where its clip cuts it. */
export const boxed = (m: Mark): Box => {
  const own = m.transform !== undefined || m._tag === "Path" || m._tag === "Ellipse" ? flat(m).box : square(m)
  const clip = m.clip === undefined ? undefined : clipFlat(m)
  return clip === undefined ? own : meet(own, clip.box)
}

export const bounds = (marks: ReadonlyArray<Mark>): Box => {
  const corners = cornersOf(Array.filter(Array.map(marks, (m) => boxed(m)), (b) => finite(b)))
  return corners.length === 0 ? { x: 0, y: 0, width: 0, height: 0 } : boxOf(corners)
}

const segment = (px: number, py: number, ax: number, ay: number, bx: number, by: number): number => {
  const [dx, dy] = [bx - ax, by - ay]
  const t = dx === 0 && dy === 0 ? 0 : clamp01(((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy))
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy))
}

export const inside = (p: ReadonlyArray<number>, x: number, y: number): boolean => {
  let odd = false
  for (let i = 0, j = p.length - 2; i + 1 < p.length; j = i, i += 2) {
    const [xi, yi, xj, yj] = [p[i] ?? 0, p[i + 1] ?? 0, p[j] ?? 0, p[j + 1] ?? 0]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) odd = !odd
  }
  return odd
}

/**
 * The distance from a point to a mark's outline as drawn; 0 inside a closed shape, unless `edge` asks for its edge's.
 * A cut mark's is the farther of its outline's and its clip's: a point its clip hides is as far as the clip's edge.
 */
export const distance = (mark: Mark, at: Point, edge = false): number => {
  const own = flatDistance(flat(mark), at, edge)
  const clip = mark.clip === undefined ? undefined : clipFlat(mark)
  return clip === undefined ? own : Math.max(own, flatDistance(clip, at, false))
}

/** The distance from a point to a polyline; 0 inside a closed one, unless `edge` asks for its edge's. */
export const flatDistance = ({ closed, points: p }: Flat, at: Point, edge: boolean): number => {
  if (!edge && closed && inside(p, at.x, at.y)) return 0
  let d = p.length >= 2 ? Math.hypot(at.x - (p[0] ?? 0), at.y - (p[1] ?? 0)) : Infinity
  for (let i = 0; i + 3 < p.length; i += 2) {
    d = Math.min(d, segment(at.x, at.y, p[i] ?? 0, p[i + 1] ?? 0, p[i + 2] ?? 0, p[i + 3] ?? 0))
  }
  if (closed && p.length >= 4) {
    d = Math.min(d, segment(at.x, at.y, p[p.length - 2] ?? 0, p[p.length - 1] ?? 0, p[0] ?? 0, p[1] ?? 0))
  }
  return d
}

/** Where a line attaches to a mark, on a side or toward a point: the outline's nearest crossing of the ray. */
export const anchor = (mark: Mark, toward: Point | "top" | "right" | "bottom" | "left"): Point => {
  const { closed, points: own, box: b } = flat(mark)
  const [cx, cy] = [b.x + b.width / 2, b.y + b.height / 2]
  const sides = {
    top: { x: cx, y: b.y },
    bottom: { x: cx, y: b.y + b.height },
    left: { x: b.x, y: cy },
    right: { x: b.x + b.width, y: cy }
  }
  if (typeof toward === "string") return sides[toward]
  const [dx, dy] = [toward.x - cx, toward.y - cy]
  let best = Infinity
  const ray = (x0: number, y0: number, x1: number, y1: number) => {
    const [ax, ay, ex, ey] = [x0 - cx, y0 - cy, x1 - x0, y1 - y0]
    const den = dx * ey - dy * ex
    const [t, s] = [(ax * ey - ay * ex) / den, (ax * dy - ay * dx) / den]
    if (den !== 0 && t > 0 && s >= 0 && s <= 1) best = Math.min(best, t)
  }
  for (let i = 0; i + 3 < own.length; i += 2) ray(own[i] ?? 0, own[i + 1] ?? 0, own[i + 2] ?? 0, own[i + 3] ?? 0)
  if (closed && own.length >= 4) ray(own[own.length - 2] ?? 0, own[own.length - 1] ?? 0, own[0] ?? 0, own[1] ?? 0)
  return best === Infinity ? { x: cx, y: cy } : { x: cx + dx * best, y: cy + dy * best }
}

const closedPoints = (o: Outline): ReadonlyArray<number> => {
  const end = segmentsOf(o) * 6
  if (!o.closed || end === 0 || (o.points[end] === o.points[0] && o.points[end + 1] === o.points[1])) return o.points
  const out = o.points.slice(0, end + 2)
  line(out, o.points[0] ?? 0, o.points[1] ?? 0)
  return out
}

const SAMPLES = 16
const tables = /*#__PURE__*/ new WeakMap<
  Outline,
  { readonly pts: ReadonlyArray<number>; readonly at: Array<number>; readonly len: Array<number> }
>()

const table = (o: Outline) => {
  const known = tables.get(o)
  if (known !== undefined) return known
  const pts = closedPoints(o)
  const segs = Math.max(0, Math.floor((pts.length - 2) / 6))
  const out = { pts, at: [0], len: [0] }
  let [total, prev] = [0, cubic(pts, 0, 0)]
  for (let seg = 0; seg < segs; seg++) {
    for (let k = 1; k <= SAMPLES; k++) {
      const q = cubic(pts, seg, k / SAMPLES)
      total += Math.hypot(q.x - prev.x, q.y - prev.y)
      prev = q
      out.at.push(seg + k / SAMPLES)
      out.len.push(total)
    }
  }
  tables.set(o, out)
  return out
}

export const length = (o: Outline): number => table(o).len.at(-1) ?? 0

const locate = (o: Outline, d: number): number => {
  const { at, len } = table(o)
  let [lo, hi] = [0, len.length - 1]
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    ;[lo, hi] = (len[mid] ?? 0) < d ? [mid, hi] : [lo, mid]
  }
  const [l0, l1, a0, a1] = [len[lo] ?? 0, len[hi] ?? 0, at[lo] ?? 0, at[hi] ?? 0]
  return a0 + (a1 - a0) * (l1 > l0 ? clamp01((d - l0) / (l1 - l0)) : 0)
}

/** A point along an outline by arc length, with the unit tangent and its angle in degrees. */
export const pointAt = (o: Outline, where: { readonly distance: number } | { readonly share: number }) => {
  const { pts } = table(o)
  const segs = Math.max(0, Math.floor((pts.length - 2) / 6))
  const total = length(o)
  // pattern-exception: PAT-04 — for every point a mark is sent to, each frame it moves (bench: corpus draw 1.110 with effect/Number on this and the other per-call paths, 0.977 native, A/A 1.004)
  /* oxlint-disable effecttsgo/prefer-effect-number */
  const u = locate(o, "share" in where ? clamp01(where.share) * total : Math.min(total, Math.max(0, where.distance)))
  const seg = Math.max(0, Math.min(segs - 1, Math.floor(u)))
  /* oxlint-enable effecttsgo/prefer-effect-number */
  const q = segs === 0 ? { x: pts[0] ?? 0, y: pts[1] ?? 0, dx: 1, dy: 0 } : cubic(pts, seg, Math.min(1, u - seg))
  const n = Math.hypot(q.dx, q.dy)
  const tangent = n === 0 ? { x: 1, y: 0 } : { x: q.dx / n, y: q.dy / n }
  return { point: { x: q.x, y: q.y }, tangent, angle: (Math.atan2(tangent.y, tangent.x) * 180) / Math.PI }
}

/** The stretch of an outline between two shares of its length. */
export const trim = (o: Outline, from: number, to: number): Outline => {
  const { pts } = table(o)
  if (pts.length < 2) return { points: [], closed: false }
  const [lo, hi, total] = [Math.min(from, to), Math.max(from, to), length(o)]
  const [a, b] = [locate(o, clamp01(lo) * total), locate(o, clamp01(hi) * total)]
  const segs = Math.max(0, Math.floor((pts.length - 2) / 6))
  const out: Array<number> = []
  for (let seg = Math.floor(a); seg < Math.min(Math.ceil(b), segs); seg++) {
    const [t0, t1] = [seg === Math.floor(a) ? a - seg : 0, seg === Math.floor(b) ? b - seg : 1]
    const [head] = split(pts.slice(seg * 6, seg * 6 + 8), t1)
    const [, part] = split(head, Option.getOrElse(Number.divide(t0, t1), () => 0))
    out.push(...(out.length === 0 ? part : part.slice(2)))
  }
  if (out.length > 0) return { points: out, closed: o.closed && lo <= 0 && hi >= 1 }
  const { point } = pointAt(o, { share: clamp01(from) })
  return { points: [point.x, point.y], closed: false }
}

const placed = (p: Scene.Placement): Matrix => {
  const [c, s] = [Math.cos(rad(p.rotate)) * p.scale, Math.sin(rad(p.rotate)) * p.scale]
  return [c, s, -s, c, p.x, p.y]
}

export const compose = (outer: Scene.Placement, inner: Scene.Placement): Scene.Placement => ({
  ...apply(placed(outer), inner.x, inner.y),
  scale: outer.scale * inner.scale,
  rotate: outer.rotate + inner.rotate
})

export function toSpace(placement: Scene.Placement, point: Point): Point
export function toSpace(placement: Scene.Placement, outline: Outline): Outline
export function toSpace(placement: Scene.Placement, value: Point | Outline): Point | Outline {
  const m = placed(placement)
  if (!("points" in value)) return apply(m, value.x, value.y)
  const p = value.points
  return {
    points: Array.flatMap(p, (v, i) => (i % 2 === 1 ? [] : pair(apply(m, v, p[i + 1] ?? 0)))),
    closed: value.closed
  }
}

export const fromSpace = (placement: Scene.Placement, point: Point): Point => {
  if (placement.scale === 0 || !globalThis.Number.isFinite(placement.scale)) return { x: 0, y: 0 }
  const [c, s] = [Math.cos(rad(placement.rotate)), Math.sin(rad(placement.rotate))]
  const [dx, dy] = [(point.x - placement.x) / placement.scale, (point.y - placement.y) / placement.scale]
  return { x: c * dx + s * dy, y: -s * dx + c * dy }
}

/** A mark moved by dx, dy: through its transform when it has one, else its geometry. */
export const move = (m: Mark, dx: number, dy: number): Mark => {
  if (m.transform !== undefined) return { ...m, transform: times([1, 0, 0, 1, dx, dy], m.transform) }
  if (m._tag === "Ellipse") return { ...m, cx: m.cx + dx, cy: m.cy + dy }
  if (m._tag === "Path") {
    return {
      ...m,
      outline: { ...m.outline, points: Array.map(m.outline.points, (v, i) => v + (i % 2 === 0 ? dx : dy)) }
    }
  }
  return { ...(m satisfies Scene.Rect | Scene.Image | Scene.Text | Scene.Icon), x: m.x + dx, y: m.y + dy }
}
