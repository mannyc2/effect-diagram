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
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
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
  const px = out[out.length - 2] ?? x
  const py = out[out.length - 1] ?? y
  out.push(px + (x - px) / 3, py + (y - py) / 3, px + ((x - px) * 2) / 3, py + ((y - py) * 2) / 3, x, y)
}

/** An outline of the contours given, their insides by `fillRule` ("nonzero" unless given). */
export const cubicOutline = (
  contours: ReadonlyArray<Scene.Contour>,
  fillRule: "nonzero" | "evenodd" = "nonzero"
): Outline => ({ contours, fillRule })

/** An outline of one contour. */
export const one = (points: ReadonlyArray<number>, closed: boolean): Outline => ({
  contours: [{ points, closed }],
  fillRule: "nonzero"
})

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
    else line(out, p.x, p.y)
  }
  return one(out, options?.closed ?? false)
}

/** Whether an outline only draws lines: no contour closes. A line's hit and lint go by its stroke, not its inside. */
export const isOpen = (o: Outline): boolean => Array.every(o.contours, (c) => !c.closed)

/** Every contour's points, one after the other: for the box around an outline's control points. */
export const allPoints = (o: Outline): ReadonlyArray<number> =>
  o.contours.length === 1 ? (o.contours[0]?.points ?? []) : Array.flatMap(o.contours, (c) => c.points)

/** The outline with each contour's points mapped in pairs. */
export const mapPoints = (o: Outline, f: (x: number, y: number) => Point): Outline => ({
  ...o,
  contours: Array.map(o.contours, (c) => ({
    ...c,
    points: Array.flatMap(c.points, (v, i) => (i % 2 === 1 ? [] : pair(f(v, c.points[i + 1] ?? 0))))
  }))
})

/** The outline with every contour closed: a clip's shape. */
export const closedAll = (o: Outline): Outline => ({
  ...o,
  contours: Array.map(o.contours, (c) => (c.closed ? c : { ...c, closed: true }))
})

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
export const textBox = (m: Scene.Text): Box => {
  // pattern-exception: PAT-04 — every text mark's box, in every bounds and lint (bench: widest line of 200k marks, 1.4 ms native reduce, 2.9 ms Array.reduce)
  // oxlint-disable-next-line effecttsgo/prefer-effect-array
  const w = m.widths.length === 1 ? Math.max(0, m.widths[0] ?? 0) : Math.max(0, Number.ReducerMax.combineAll(m.widths))
  const x = m.anchor === "start" ? m.x : m.anchor === "middle" ? m.x - w / 2 : m.x - w
  const lh = (m.font.lineHeight ?? 1.25) * m.font.size
  const h = m.lines.length === 0 ? 0 : lh * (m.lines.length - 1) + m.font.size * 1.2
  return { x, y: m.y - m.font.size * 0.95, width: w, height: Math.max(0, h) }
}

/** Splits a cubic (8 numbers) at `t` (de Casteljau). */
const split = (c: ReadonlyArray<number>, t: number): readonly [Array<number>, Array<number>] => {
  const v = (i: number) => c[i] ?? 0
  const mix = (a: number, b: number) => a + (b - a) * t
  const ax = mix(v(0), v(2))
  const ay = mix(v(1), v(3))
  const bx = mix(v(2), v(4))
  const by = mix(v(3), v(5))
  const cx = mix(v(4), v(6))
  const cy = mix(v(5), v(7))
  const dx = mix(ax, bx)
  const dy = mix(ay, by)
  const ex = mix(bx, cx)
  const ey = mix(by, cy)
  const mx = mix(dx, ex)
  const my = mix(dy, ey)
  return [[v(0), v(1), ax, ay, dx, dy, mx, my], [mx, my, ex, ey, cx, cy, v(6), v(7)]]
}

/** A point and the derivative on segment `seg` of flat cubic points at `t`. */
export const cubic = (p: ReadonlyArray<number>, seg: number, t: number) => {
  const v = (k: number) => p[seg * 6 + k] ?? 0
  const u = 1 - t
  const at = (k: number) =>
    u * u * u * v(k) + 3 * u * u * t * v(k + 2) + 3 * u * t * t * v(k + 4) + t * t * t * v(k + 6)
  const d = (k: number) =>
    3 * u * u * (v(k + 2) - v(k)) + 6 * u * t * (v(k + 4) - v(k + 2)) + 3 * t * t * (v(k + 6) - v(k + 4))
  return { x: at(0), y: at(1), dx: d(0), dy: d(1) }
}
export const segmentsOf = (c: Scene.Contour) => Math.max(0, Math.floor((c.points.length - 2) / 6))

/** The box of a mark drawn as one: a rectangle, an image, a text or an icon. */
const square = (m: Scene.Rect | Scene.Image | Scene.Text | Scene.Icon): Box =>
  m._tag === "Rect" || m._tag === "Image" ? m : m._tag === "Text" ? textBox(m) : { ...m, width: m.size, height: m.size }

/** An ellipse's outline, clockwise from its right, a cubic per quarter. */
const ellipseOutline = (cx: number, cy: number, rx: number, ry: number): Array<number> => {
  const kx = rx * K
  const ky = ry * K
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
    ? one(rectOutline(c.x, c.y, Math.max(0, c.width), Math.max(0, c.height), c.radius ?? 0), true)
    : one(ellipseOutline(c.cx, c.cy, Math.max(0, c.rx), Math.max(0, c.ry)), true)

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
  if (mark._tag === "Path") {
    return {
      ...mark.outline,
      contours: Array.map(mark.outline.contours, (c) => ({ points: finer(c.points, segments), closed: c.closed }))
    }
  }
  if (mark._tag === "Ellipse") return one(finer(ellipseOutline(mark.cx, mark.cy, mark.rx, mark.ry), segments), true)
  const b = square(mark)
  const r = mark._tag === "Rect" || mark._tag === "Image" ? mark.radius ?? 0 : 0
  return one(finer(rectOutline(b.x, b.y, b.width, b.height, r), segments), true)
}

/** A contour as a polyline, each cubic cut into chords by Wang's bound within half a pixel. */
const flattenContour = (
  c: Scene.Contour,
  t: Matrix | undefined,
  fine: ((cubic: ReadonlyArray<number>) => boolean) | undefined
): Array<number> => {
  const p = c.points
  const v = (i: number) => p[i] ?? 0
  const out: Array<number> = []
  const push = (x: number, y: number) => (t === undefined ? out.push(x, y) : out.push(...pair(apply(t, x, y))))
  const scale = t === undefined ? 1 : Math.max(Math.hypot(t[0], t[1]), Math.hypot(t[2], t[3]))
  if (p.length >= 2) push(v(0), v(1))
  for (let seg = 0; seg < segmentsOf(c); seg++) {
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

/** A contour flattened: its polyline, and whether it closes back to its start. */
export interface Ring {
  readonly points: ReadonlyArray<number>
  readonly closed: boolean
}

/** An outline as polylines, a ring per contour, through a map when given. */
export const flatten = (
  o: Outline,
  t?: Matrix,
  fine?: (cubic: ReadonlyArray<number>) => boolean
): Array<Ring> => Array.map(o.contours, (c) => ({ points: flattenContour(c, t, fine), closed: c.closed }))

/** Every ring's points, one after the other: for the box around them. */
export const ringPoints = (rings: ReadonlyArray<Ring>): ReadonlyArray<number> =>
  rings.length === 1 ? (rings[0]?.points ?? []) : Array.flatMap(rings, (r) => r.points)

/** An outline flattened where it is drawn: its rings, its fill rule, whether any ring closes, and its box. */
export interface Flat {
  readonly rings: ReadonlyArray<Ring>
  readonly fillRule: "nonzero" | "evenodd"
  readonly closed: boolean
  readonly box: Box
}
const flats = /*#__PURE__*/ new WeakMap<Mark, Flat>()
const clipFlats = /*#__PURE__*/ new WeakMap<Mark, Flat>()

/** An outline as polylines through a map, with its box. */
export const flatOf = (o: Outline, t: Matrix | undefined): Flat => {
  const rings = flatten(o, t)
  return {
    rings,
    fillRule: o.fillRule,
    closed: Array.some(rings, (r) => r.closed),
    box: boxOf(ringPoints(rings))
  }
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
  const out = flatOf(closedAll(clipOutline(m.clip)), m.transform)
  clipFlats.set(m, out)
  return out
}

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
  const x0 = b.x
  const y0 = b.y
  const x1 = b.x + b.width
  const y1 = b.y + b.height
  const ax = t[0] * x0 + t[2] * y0 + t[4]
  const ay = t[1] * x0 + t[3] * y0 + t[5]
  const bx = t[0] * x1 + t[2] * y0 + t[4]
  const by = t[1] * x1 + t[3] * y0 + t[5]
  const cx = t[0] * x1 + t[2] * y1 + t[4]
  const cy = t[1] * x1 + t[3] * y1 + t[5]
  const dx = t[0] * x0 + t[2] * y1 + t[4]
  const dy = t[1] * x0 + t[3] * y1 + t[5]
  const minX = Math.min(ax, bx, cx, dx)
  const minY = Math.min(ay, by, cy, dy)
  return { x: minX, y: minY, width: Math.max(ax, bx, cx, dx) - minX, height: Math.max(ay, by, cy, dy) - minY }
}

/** Whether a mark's transformed bounding box equals the exact bounding box of its 4 transformed box corners. */
const exactAffineBox = (m: Mark): m is Scene.Rect | Scene.Image | Scene.Text | Scene.Icon => {
  if (m._tag === "Text" || m._tag === "Icon") return true
  if (m._tag !== "Rect" && m._tag !== "Image") return false
  if (m.radius === undefined || m.radius <= 0) return true
  const t = m.transform
  return t === undefined || (t[1] === 0 && t[2] === 0)
}

/** The box of what a mark draws: its shape's, where its clip cuts it. */
export const boxed = (m: Mark): Box => {
  let own: Box
  if (m._tag === "Path" || m._tag === "Ellipse") {
    own = flat(m).box
  } else if (m.transform === undefined) {
    own = square(m)
  } else {
    own = exactAffineBox(m) ? transformBox(square(m), m.transform) : flat(m).box
  }
  const clip = m.clip === undefined ? undefined : clipFlat(m)
  return clip === undefined ? own : meet(own, clip.box)
}

export const bounds = (marks: ReadonlyArray<Mark>): Box => {
  const corners = cornersOf(Array.filter(Array.map(marks, (m) => boxed(m)), (b) => finite(b)))
  return corners.length === 0 ? { x: 0, y: 0, width: 0, height: 0 } : boxOf(corners)
}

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
  const clip = mark.clip === undefined ? undefined : clipFlat(mark)
  return clip === undefined ? own : Math.max(own, flatDistance(clip, at, false))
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

/** Where a line attaches to a mark, on a side or toward a point: the outline's nearest crossing of the ray. */
export const anchor = (mark: Mark, toward: Point | "top" | "right" | "bottom" | "left"): Point => {
  const { box: b, rings } = flat(mark)
  const cx = b.x + b.width / 2
  const cy = b.y + b.height / 2
  const sides = {
    top: { x: cx, y: b.y },
    bottom: { x: cx, y: b.y + b.height },
    left: { x: b.x, y: cy },
    right: { x: b.x + b.width, y: cy }
  }
  if (typeof toward === "string") return sides[toward]
  const dx = toward.x - cx
  const dy = toward.y - cy
  let best = Infinity
  const ray = (x0: number, y0: number, x1: number, y1: number) => {
    const ax = x0 - cx
    const ay = y0 - cy
    const ex = x1 - x0
    const ey = y1 - y0
    const den = dx * ey - dy * ex
    const t = (ax * ey - ay * ex) / den
    const s = (ax * dy - ay * dx) / den
    if (den !== 0 && t > 0 && s >= 0 && s <= 1) best = Math.min(best, t)
  }
  for (const { closed, points: own } of rings) {
    for (let i = 0; i + 3 < own.length; i += 2) ray(own[i] ?? 0, own[i + 1] ?? 0, own[i + 2] ?? 0, own[i + 3] ?? 0)
    if (closed && own.length >= 4) ray(own[own.length - 2] ?? 0, own[own.length - 1] ?? 0, own[0] ?? 0, own[1] ?? 0)
  }
  return best === Infinity ? { x: cx, y: cy } : { x: cx + dx * best, y: cy + dy * best }
}

/** A contour's points, a straight segment back to its start added when it closes away from it. */
export const closedPoints = (c: Scene.Contour): ReadonlyArray<number> => {
  const end = segmentsOf(c) * 6
  if (!c.closed || end === 0 || (c.points[end] === c.points[0] && c.points[end + 1] === c.points[1])) return c.points
  const out = c.points.slice(0, end + 2)
  line(out, c.points[0] ?? 0, c.points[1] ?? 0)
  return out
}

const SAMPLES = 16
/** A contour's arc-length table: its points, and the length reached at each sample along its segments. */
interface Table {
  readonly pts: ReadonlyArray<number>
  readonly at: Array<number>
  readonly len: Array<number>
}
const tables = /*#__PURE__*/ new WeakMap<Scene.Contour, Table>()

const table = (c: Scene.Contour): Table => {
  const known = tables.get(c)
  if (known !== undefined) return known
  const pts = closedPoints(c)
  const segs = Math.max(0, Math.floor((pts.length - 2) / 6))
  const out = { pts, at: [0], len: [0] }
  let total = 0
  let prev = cubic(pts, 0, 0)
  for (let seg = 0; seg < segs; seg++) {
    for (let k = 1; k <= SAMPLES; k++) {
      const q = cubic(pts, seg, k / SAMPLES)
      total += Math.hypot(q.x - prev.x, q.y - prev.y)
      prev = q
      out.at.push(seg + k / SAMPLES)
      out.len.push(total)
    }
  }
  tables.set(c, out)
  return out
}

const contourLength = (c: Scene.Contour): number => table(c).len.at(-1) ?? 0

/** An outline's arc length: its contours' lengths added. */
export const length = (o: Outline): number => Number.sumAll(Array.map(o.contours, contourLength))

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
  const segs = Math.max(0, Math.floor((pts.length - 2) / 6))
  const u = locate(c, d)
  // pattern-exception: PAT-04 — for every point a mark is sent to, each frame it moves (bench: corpus draw 1.110 with effect/Number on this and the other per-call paths, 0.977 native, A/A 1.004)
  // oxlint-disable-next-line effecttsgo/prefer-effect-number
  const seg = Math.max(0, Math.min(segs - 1, Math.floor(u)))
  const q = segs === 0 ? { x: pts[0] ?? 0, y: pts[1] ?? 0, dx: 1, dy: 0 } : cubic(pts, seg, Math.min(1, u - seg))
  const n = Math.hypot(q.dx, q.dy)
  const tangent = n === 0 ? { x: 1, y: 0 } : { x: q.dx / n, y: q.dy / n }
  return { point: { x: q.x, y: q.y }, tangent, angle: (Math.atan2(tangent.y, tangent.x) * 180) / Math.PI }
}

/** The contours that draw something: those with a point. */
const drawn = (o: Outline): ReadonlyArray<Scene.Contour> => Array.filter(o.contours, (c) => c.points.length >= 2)

/**
 * A point along an outline by arc length, with the unit tangent and its angle in degrees. The contours are walked one
 * after the other, as they are listed.
 */
export const pointAt = (o: Outline, where: { readonly distance: number } | { readonly share: number }): Along => {
  const total = length(o)
  // pattern-exception: PAT-04 — for every point a mark is sent to, each frame it moves (bench: corpus draw 1.110 with effect/Number on this and the other per-call paths, 0.977 native, A/A 1.004)
  // oxlint-disable-next-line effecttsgo/prefer-effect-number
  const d = "share" in where ? clamp01(where.share) * total : Math.min(total, Math.max(0, where.distance))
  const cs = drawn(o)
  let start = 0
  for (let i = 0; i < cs.length; i++) {
    const c = cs[i]
    if (c === undefined) continue
    const len = contourLength(c)
    if (d <= start + len || i === cs.length - 1) return pointOn(c, d - start)
    start += len
  }
  return { point: { x: 0, y: 0 }, tangent: { x: 1, y: 0 }, angle: 0 }
}

/** The stretch of one contour between two arc lengths along it. */
const trimContour = (c: Scene.Contour, d0: number, d1: number): Array<number> => {
  const { pts } = table(c)
  const a = locate(c, d0)
  const b = locate(c, d1)
  const segs = Math.max(0, Math.floor((pts.length - 2) / 6))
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
  const cs = drawn(o)
  if (cs.length === 0) return { contours: [{ points: [], closed: false }], fillRule: o.fillRule }
  const lo = Math.min(from, to)
  const hi = Math.max(from, to)
  const total = length(o)
  const d0 = clamp01(lo) * total
  const d1 = clamp01(hi) * total
  const out: Array<Scene.Contour> = []
  let start = 0
  for (const c of cs) {
    const len = contourLength(c)
    const end = start + len
    if (end >= d0 && start <= d1) {
      const points = trimContour(c, Math.max(0, d0 - start), Math.min(len, d1 - start))
      const whole = d0 <= start && (start > 0 || lo <= 0) && d1 >= end && (end < total || hi >= 1)
      if (points.length > 0) out.push({ points, closed: c.closed && whole })
    }
    start = end
  }
  if (out.length > 0) return { contours: out, fillRule: o.fillRule }
  const { point } = pointAt(o, { share: clamp01(from) })
  return { contours: [{ points: [point.x, point.y], closed: false }], fillRule: o.fillRule }
}

const placed = (p: Scene.Placement): Matrix => {
  const c = Math.cos(rad(p.rotate)) * p.scale
  const s = Math.sin(rad(p.rotate)) * p.scale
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
  if (!("contours" in value)) return apply(m, value.x, value.y)
  return mapPoints(value, (x, y) => apply(m, x, y))
}

export const fromSpace = (placement: Scene.Placement, point: Point): Point => {
  if (placement.scale === 0 || !globalThis.Number.isFinite(placement.scale)) return { x: 0, y: 0 }
  const c = Math.cos(rad(placement.rotate))
  const s = Math.sin(rad(placement.rotate))
  const dx = (point.x - placement.x) / placement.scale
  const dy = (point.y - placement.y) / placement.scale
  return { x: c * dx + s * dy, y: -s * dx + c * dy }
}

/** A mark moved by dx, dy: through its transform when it has one, else its geometry. */
export const move = (m: Mark, dx: number, dy: number): Mark => {
  if (m.transform !== undefined) return { ...m, transform: times([1, 0, 0, 1, dx, dy], m.transform) }
  if (m._tag === "Ellipse") return { ...m, cx: m.cx + dx, cy: m.cy + dy }
  if (m._tag === "Path") {
    return {
      ...m,
      outline: {
        ...m.outline,
        contours: Array.map(m.outline.contours, (c) => ({
          ...c,
          points: Array.map(c.points, (v, i) => v + (i % 2 === 0 ? dx : dy))
        }))
      }
    }
  }
  return { ...(m satisfies Scene.Rect | Scene.Image | Scene.Text | Scene.Icon), x: m.x + dx, y: m.y + dy }
}
