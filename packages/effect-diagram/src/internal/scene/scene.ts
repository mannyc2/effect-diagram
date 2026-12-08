/**
 * The plain half of `Scene`: outlines, the hit grid, distances, arc length, placements, page boxes, parts,
 * deformation, repainting and the lint. No Schema and no Effect.
 */
import type * as Problem from "../../Problem.ts"
import * as Color from "../look/color.ts"
import * as Looks from "../look/look.ts"
import type * as Look from "../look/lookTypes.ts"
import { problem } from "../model/problem.ts"
import { K } from "./geom.ts"
import type * as Scene from "./sceneTypes.ts"

type Mark = Scene.Mark
type Point = Scene.Point
type Box = Scene.Box
type Outline = Scene.Outline
type Matrix = Scene.Matrix

const ID: Matrix = [1, 0, 0, 1, 0, 0]
const rad = (deg: number) => (deg * Math.PI) / 180
const clamp01 = (v: number) => Math.min(1, Math.max(0, v))

// dprint-ignore: the six products
const times = (p: Matrix, q: Matrix): Matrix => [
  p[0] * q[0] + p[2] * q[1], p[1] * q[0] + p[3] * q[1], p[0] * q[2] + p[2] * q[3], p[1] * q[2] + p[3] * q[3],
  p[0] * q[4] + p[2] * q[5] + p[4], p[1] * q[4] + p[3] * q[5] + p[5]
]
const apply = (t: Matrix | undefined, x: number, y: number): Point =>
  t === undefined ? { x, y } : { x: t[0] * x + t[2] * y + t[4], y: t[1] * x + t[3] * y + t[5] }
const pair = (q: Point): Array<number> => [q.x, q.y]
const add = <K, V>(map: Map<K, Array<V>>, key: K, value: V): unknown =>
  map.get(key)?.push(value) ?? map.set(key, [value])

/** The box around a flat list of points; NaN when there are none or one is not a number. */
const boxOf = (p: ReadonlyArray<number>): Box => {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity]
  for (let i = 0; i + 1 < p.length; i += 2) {
    x0 = Math.min(x0, p[i] ?? 0)
    x1 = Math.max(x1, p[i] ?? 0)
    y0 = Math.min(y0, p[i + 1] ?? 0)
    y1 = Math.max(y1, p[i + 1] ?? 0)
  }
  return p.length < 2 ? { x: NaN, y: NaN, width: NaN, height: NaN } : { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }
}
const finite = (b: Box) => [b.x, b.y, b.width, b.height].every(Number.isFinite)
const cornersOf = (boxes: ReadonlyArray<Box>): Array<number> =>
  boxes.flatMap((b) => [b.x, b.y, b.x + b.width, b.y + b.height])

/** Appends a straight segment as a cubic, its handles at the thirds. */
export const line = (out: Array<number>, x: number, y: number): void => {
  const [px, py] = [out[out.length - 2] ?? x, out[out.length - 1] ?? y]
  out.push(px + (x - px) / 3, py + (y - py) / 3, px + ((x - px) * 2) / 3, py + ((y - py) * 2) / 3, x, y)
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
  const w = m.widths.reduce((a, b) => Math.max(a, b), 0)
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
const segmentsOf = (o: Outline) => Math.max(0, Math.floor((o.points.length - 2) / 6))

/** The box of a mark drawn as one: a rectangle, a text or an icon. */
const square = (m: Scene.Rect | Scene.Text | Scene.Icon): Box =>
  m._tag === "Rect" ? m : m._tag === "Text" ? textBox(m) : { ...m, width: m.size, height: m.size }

/** Any mark as an outline with `segments` cubic segments, for morphing; rectangles keep their round corners. */
export const outline = (mark: Mark, segments?: number): Outline => {
  let [points, closed] = [new Array<number>(), true]
  if (mark._tag === "Path") [points, closed] = [[...mark.outline.points], mark.outline.closed]
  else if (mark._tag === "Ellipse") {
    const { cx, cy, rx, ry } = mark
    const [kx, ky] = [rx * K, ry * K]
    // dprint-ignore: one quarter per line
    points = [cx + rx, cy,
      cx + rx, cy + ky, cx + kx, cy + ry, cx, cy + ry,
      cx - kx, cy + ry, cx - rx, cy + ky, cx - rx, cy,
      cx - rx, cy - ky, cx - kx, cy - ry, cx, cy - ry,
      cx + kx, cy - ry, cx + rx, cy - ky, cx + rx, cy]
  } else {
    const b = square(mark)
    points = rectOutline(b.x, b.y, b.width, b.height, mark._tag === "Rect" ? mark.radius ?? 0 : 0)
  }
  while (
    segments !== undefined && Number.isFinite(segments) && points.length >= 8 && (points.length - 2) / 6 < segments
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
const flatten = (o: Outline, t?: Matrix, fine?: (cubic: ReadonlyArray<number>) => boolean): Array<number> => {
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
    if (!Number.isFinite(m)) {
      push(NaN, NaN)
      continue
    }
    const n = Math.min(256, Math.max(1, Math.ceil(Math.sqrt(1.5 * m))))
    const at = (j: number, s: number, u = 1 - s) =>
      u * u * u * v(i + j) + 3 * u * u * s * v(i + j + 2) + 3 * u * s * s * v(i + j + 4) + s * s * s * v(i + j + 6)
    for (let k = 1; k <= n; k++) push(at(0, k / n), at(1, k / n))
  }
  return out
}

interface Flat {
  readonly points: ReadonlyArray<number>
  readonly closed: boolean
  readonly box: Box
}
const flats = /*#__PURE__*/ new WeakMap<Mark, Flat>()

const flat = (mark: Mark): Flat => {
  const known = flats.get(mark)
  if (known !== undefined) return known
  const o = mark._tag === "Path" ? mark.outline : outline(mark)
  const points = flatten(o, mark.transform)
  const out = { points, closed: o.closed, box: boxOf(points) }
  flats.set(mark, out)
  return out
}

const boxed = (m: Mark): Box =>
  m.transform !== undefined || m._tag === "Path" || m._tag === "Ellipse" ? flat(m).box : square(m)

export const bounds = (marks: ReadonlyArray<Mark>): Box => {
  const corners = cornersOf(marks.map(boxed).filter(finite))
  return corners.length === 0 ? { x: 0, y: 0, width: 0, height: 0 } : boxOf(corners)
}

const segment = (px: number, py: number, ax: number, ay: number, bx: number, by: number): number => {
  const [dx, dy] = [bx - ax, by - ay]
  const t = dx === 0 && dy === 0 ? 0 : clamp01(((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy))
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy))
}

const inside = (p: ReadonlyArray<number>, x: number, y: number): boolean => {
  let odd = false
  for (let i = 0, j = p.length - 2; i + 1 < p.length; j = i, i += 2) {
    const [xi, yi, xj, yj] = [p[i] ?? 0, p[i + 1] ?? 0, p[j] ?? 0, p[j + 1] ?? 0]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) odd = !odd
  }
  return odd
}

/** The distance from a point to a mark's outline as drawn; 0 inside a closed shape, unless `edge` asks for its edge's. */
export const distance = (mark: Mark, at: Point, edge = false): number => {
  const { closed, points: p } = flat(mark)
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

const CELL = 64
const WIDE = Number.MAX_SAFE_INTEGER
const grids = /*#__PURE__*/ new WeakMap<Scene.Scene, Map<number, Array<number>>>()

const cellsOf = (b: Box, pad: number): Array<number> => {
  const [cx0, cy0] = [Math.floor((b.x - pad) / CELL), Math.floor((b.y - pad) / CELL)]
  const [cx1, cy1] = [Math.floor((b.x + b.width + pad) / CELL), Math.floor((b.y + b.height + pad) / CELL)]
  const far = Math.max(Math.abs(cx0), Math.abs(cx1), Math.abs(cy0), Math.abs(cy1)) > 2 ** 20
  if (!finite(b) || far || (cx1 - cx0 + 1) * (cy1 - cy0 + 1) > 1024) return [WIDE]
  const out: Array<number> = []
  for (let cx = cx0; cx <= cx1; cx++) for (let cy = cy0; cy <= cy1; cy++) out.push(cx * 65_536 + cy)
  return out
}

const candidates = (scene: Scene.Scene, b: Box, pad: number): ReadonlyArray<number> => {
  if (Number.isNaN(pad) || pad < 0) return []
  const query = cellsOf(b, pad)
  if (query.length === 1 && query[0] === WIDE) return scene.marks.map((_, i) => i)
  let grid = grids.get(scene)
  if (grid === undefined) {
    grid = new Map()
    for (const [i, m] of scene.marks.entries()) for (const k of cellsOf(boxed(m), 0)) add(grid, k, i)
    grids.set(scene, grid)
  }
  const out = new Set(grid.get(WIDE))
  for (const k of query) for (const i of grid.get(k) ?? []) out.add(i)
  return [...out].sort((x, y) => x - y)
}

const around = (at: Point): Box => ({ ...at, width: 0, height: 0 })

/** The topmost mark of a part under a point, decorations skipped: shapes within `slop`, lines within `slop + 2`. */
export const hit = (scene: Scene.Scene, at: Point, slop = 4): Mark | undefined => {
  const found = candidates(scene, around(at), slop + 2).filter((i) => {
    const m = scene.marks[i]
    const reach = m?._tag === "Path" && !m.outline.closed ? slop + 2 : slop
    return m !== undefined && m.part !== undefined && m.role !== "decoration" && distance(m, at) <= reach
  })
  return scene.marks[found[found.length - 1] ?? -1]
}

/** The marks within `radius` of a point, nearest first, each with its distance from the point. */
export const near = (scene: Scene.Scene, at: Point, radius: number) =>
  candidates(scene, around(at), radius)
    .flatMap((i) => {
      const mark = scene.marks[i]
      return mark === undefined ? [] : [{ mark, distance: distance(mark, at) }]
    })
    .filter((m) => m.distance <= radius)
    .sort((a, b) => a.distance - b.distance)

export const find = (scene: Scene.Scene, id: string): Mark | undefined => scene.marks.find((m) => m.id === id)
const shows = (m: Mark, part: string) => m.part === part || (m.parts?.includes(part) ?? false)
export const ofPart = (scene: Scene.Scene, part: string): ReadonlyArray<Mark> =>
  scene.marks.filter((m) => shows(m, part))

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
  const u = locate(o, "share" in where ? clamp01(where.share) * total : Math.min(total, Math.max(0, where.distance)))
  const seg = Math.max(0, Math.min(segs - 1, Math.floor(u)))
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
    const [, part] = split(head, t1 === 0 ? 0 : t0 / t1)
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
  return {
    points: value.points.flatMap((v, i, p) => (i % 2 === 1 ? [] : pair(apply(m, v, p[i + 1] ?? 0)))),
    closed: value.closed
  }
}

export const fromSpace = (placement: Scene.Placement, point: Point): Point => {
  if (placement.scale === 0 || !Number.isFinite(placement.scale)) return { x: 0, y: 0 }
  const [c, s] = [Math.cos(rad(placement.rotate)), Math.sin(rad(placement.rotate))]
  const [dx, dy] = [(point.x - placement.x) / placement.scale, (point.y - placement.y) / placement.scale]
  return { x: c * dx + s * dy, y: -s * dx + c * dy }
}

// dprint-ignore: the fields of a scene with nothing drawn
export const empty = (width: number, height: number): Scene.Scene => ({
  type: "empty", width, height, marks: [], title: "", description: "", provisional: false,
  fit: { form: "as-is", tried: [], given: undefined, needed: width, scale: 1, smallestText: 0, changes: [], problems: [] },
  look: "standard", palette: {}, engine: "none", layout: [], points: {}
})

export const fromPage = (boxes: ReadonlyArray<Scene.PageBox>, space: "viewport" | "document"): Scene.Scene => {
  const marks = boxes.map((b): Mark => ({
    _tag: "Rect",
    id: b.id,
    part: b.id,
    role: "node",
    ...b[space],
    label: b.name ?? b.text
  }))
  const all = bounds(marks)
  return { ...empty(all.x + all.width, all.y + all.height), type: "page", marks }
}

export const parts = (scene: Scene.Scene) => {
  const by = new Map<string, Array<Mark>>()
  for (const m of scene.marks) for (const p of new Set([m.part, ...(m.parts ?? [])])) if (p !== undefined) add(by, p, m)
  return [...by].flatMap(([part, marks]) => {
    const main = marks.find((m) => m._tag !== "Text") ?? marks[0]
    const text = marks.find((m): m is Scene.Text => m._tag === "Text")
    return main === undefined
      ? []
      : [{ part, role: main.role, label: main.label ?? text?.lines.join(" ") ?? part, box: bounds(marks) }]
  }).sort((a, b) =>
    Math.round(a.box.y) - Math.round(b.box.y) || Math.round(a.box.x) - Math.round(b.box.x) || (a.part < b.part ? -1 : 1)
  )
}

const picks = (m: Mark, ids: ReadonlyArray<string>) => ids.includes(m.id) || ids.some((id) => shows(m, id))

export const frame = (scene: Scene.Scene, ids: ReadonlyArray<string>, padding = 0): Box => {
  const b = bounds(scene.marks.filter((m) => picks(m, ids)))
  return { x: b.x - padding, y: b.y - padding, width: b.width + padding * 2, height: b.height + padding * 2 }
}

export const surfaces = (scene: Scene.Scene) =>
  scene.marks
    .filter((m) => (m.role === "node" || m.role === "group") && m._tag !== "Text" && finite(flat(m).box))
    .map((m) => {
      const b = flat(m).box
      return { id: m.id, from: { x: b.x, y: b.y }, to: { x: b.x + b.width, y: b.y } }
    })
    .sort((a, b) => a.from.x - b.from.x)

export const deform = (scene: Scene.Scene, ids: ReadonlyArray<string>, by: Scene.Deform): Scene.Scene => {
  const skew = by.skew ?? 0
  if (!(by.scale > 0) || !Number.isFinite(by.scale) || !Number.isFinite(skew) || Math.abs(skew % 180) === 90) {
    return scene
  }
  const [tan, sy] = [Math.tan(rad(skew)), by.scale ** -by.keep]
  if (!Number.isFinite(tan) || !Number.isFinite(sy)) return scene
  const [c, s, o] = [Math.cos(rad(by.angle)), Math.sin(rad(by.angle)), by.origin]
  const steps: ReadonlyArray<Matrix> = [
    [1, 0, 0, 1, o.x, o.y],
    [c, s, -s, c, 0, 0],
    [1, 0, tan, 1, 0, 0],
    [by.scale, 0, 0, sy, 0, 0],
    [c, -s, s, c, 0, 0],
    [1, 0, 0, 1, -o.x, -o.y]
  ]
  const m = steps.reduce(times, ID)
  return {
    ...scene,
    marks: scene.marks.map((k) => (picks(k, ids) ? { ...k, transform: times(m, k.transform ?? ID) } : k))
  }
}

export const repaint = (scene: Scene.Scene, look: Look.Look): Scene.Scene => {
  const palette: Record<string, Scene.Swatch> = { ...scene.palette }
  const used = scene.marks.flatMap((m) => [m.paint?.fill, m.paint?.stroke])
  for (const token of new Set(["canvas", "text", ...Object.keys(scene.palette), ...used])) {
    const swatch = token === undefined ? undefined : Looks.swatchOf(look, token)
    if (token !== undefined && swatch !== undefined) palette[token] = swatch
  }
  return { ...scene, look: look.name, palette }
}

const overlaps = (a: Box, b: Box, s = 0.5) =>
  a.x < b.x + b.width - s && b.x < a.x + a.width - s && a.y < b.y + b.height - s && b.y < a.y + a.height - s

const meets = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number) => {
  const den = (bx - ax) * (dy - cy) - (by - ay) * (dx - cx)
  const t = ((cx - ax) * (dy - cy) - (cy - ay) * (dx - cx)) / den
  if (den === 0 || !(t >= 0 && t <= 1)) return false
  const u = ((cx - ax) * (by - ay) - (cy - ay) * (bx - ax)) / den
  return u >= 0 && u <= 1
}

const SPAN = 32
const spans = /*#__PURE__*/ new WeakMap<ReadonlyArray<number>, ReadonlyArray<number>>()
const spansOf = (p: ReadonlyArray<number>): ReadonlyArray<number> => {
  const known = spans.get(p)
  if (known !== undefined) return known
  const out: Array<number> = []
  for (let i = 0; i < p.length; i += SPAN) {
    const q = p.slice(i, i + SPAN + 2)
    const [x, y] = [q.filter((_, j) => j % 2 === 0), q.filter((_, j) => j % 2 === 1)]
    out.push(Math.min(...x), Math.min(...y), Math.max(...x), Math.max(...y))
  }
  spans.set(p, out)
  return out
}

const crosses = (p: ReadonlyArray<number>, b: Box): boolean => {
  const [x1, y1, s] = [b.x + b.width, b.y + b.height, spansOf(p)]
  const miss = (ax: number, ay: number, bx: number, by: number) => bx < b.x || ax > x1 || by < b.y || ay > y1
  for (let i = 0; i + 1 < p.length; i += 2) {
    const k = (4 * i) / SPAN
    if (i % SPAN === 0 && miss(s[k] ?? NaN, s[k + 1] ?? NaN, s[k + 2] ?? NaN, s[k + 3] ?? NaN)) {
      i += SPAN - 2
      continue
    }
    const [ax, ay] = [p[i] ?? 0, p[i + 1] ?? 0]
    const [bx, by] = [p[i + 2] ?? ax, p[i + 3] ?? ay]
    if (miss(Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by))) continue
    if (
      !miss(ax, ay, ax, ay) ||
      meets(ax, ay, bx, by, b.x, b.y, x1, y1) ||
      meets(ax, ay, bx, by, b.x, y1, x1, b.y)
    ) return true
  }
  return false
}

const within = (m: Mark, at: Point): boolean | undefined => {
  if (m.transform !== undefined || m._tag === "Text" || m._tag === "Icon") return undefined
  if (m._tag === "Path") {
    const ray = (c: ReadonlyArray<number>) => {
      const b = boxOf(c)
      return b.y <= at.y + 1 && b.y + b.height >= at.y - 1 && b.x + b.width >= at.x - 1
    }
    return m.outline.closed && overlaps(boxOf(m.outline.points), around(at), -1) &&
      inside(flatten(m.outline, undefined, ray), at.x, at.y)
  }
  if (m._tag === "Ellipse") {
    return m.rx > 0 && m.ry > 0 && ((at.x - m.cx) / m.rx) ** 2 + ((at.y - m.cy) / m.ry) ** 2 <= 1
  }
  const [dx, dy] = [Math.min(at.x - m.x, m.x + m.width - at.x), Math.min(at.y - m.y, m.y + m.height - at.y)]
  return dx < 0 || dy < 0 ? false : dx >= (m.radius ?? 0) || dy >= (m.radius ?? 0) ? true : undefined
}

const center = (b: Box): Point => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 })
const schemesOf = (palette: Scene.Scene["palette"]) =>
  Object.values(palette).some((s) => s.dark !== undefined) ? (["light", "dark"] as const) : (["light"] as const)

const loose = (m: Mark): Box =>
  m.transform !== undefined || (m._tag !== "Path" && m._tag !== "Ellipse")
    ? boxed(m)
    : m._tag === "Ellipse"
    ? { x: m.cx - m.rx, y: m.cy - m.ry, width: 2 * m.rx, height: 2 * m.ry }
    : boxOf(m.outline.points)

const filled = (f: string | undefined) => f !== undefined && f !== "none" && f !== "transparent"
const covers = (m: Mark | undefined, at: Point) =>
  m !== undefined && m._tag !== "Text" && filled(m.paint?.fill) &&
  (within(m, at) ?? (flat(m).closed && inside(flat(m).points, at.x, at.y)))
/** Whether a mark's middle lies on one of `shapes`' fills. */
export const lies = (m: Mark, shapes: ReadonlyArray<Mark>): boolean => shapes.some((o) => covers(o, center(loose(m))))

const GROUND: ReadonlySet<Scene.Role> = /*#__PURE__*/ new Set(["group", "lane", "grid", "axis", "edge"])
const body = (o: Mark) => filled(o.paint?.fill) && !GROUND.has(o.role) && o.part !== undefined
const groundOn = (under: ReadonlyArray<Mark>, colour: (c: string) => string) =>
  under.reduce((on, o) => Color.over(colour(o.paint?.fill ?? "canvas"), on, o.paint?.opacity), colour("canvas"))

const shapesUnder = (scene: Scene.Scene, can: ReadonlyArray<number>) => {
  const [marks, bodies, boxAt] = [scene.marks, new Array<number>(), new Array<Box | undefined>()]
  for (let j = 0; j < can.length; j++) {
    const o = can[j] === 3 ? marks[j] : undefined
    if (o !== undefined) {
      bodies.push(j)
      boxAt[j] = loose(o)
    }
  }
  const middles = new Map<string, Point | undefined>()
  const middle = (part: string) => {
    if (!middles.has(part)) {
      const own = marks.filter((k) => k.part === part && k._tag !== "Text").map(loose)
      middles.set(part, own.length === 0 ? undefined : center(boxOf(cornersOf(own))))
    }
    return middles.get(part)
  }
  return (i: number, m: Scene.Text, b: Box, behind: ReadonlyArray<number>): Mark | undefined => {
    const ink: Box = { x: b.x + 0.05 * b.width, y: b.y + 0.2 * b.height, width: 0.9 * b.width, height: 0.6 * b.height }
    const pool = marks.length > 128 ? behind : bodies
    let found: Mark | undefined
    for (let t = 0; t < pool.length && (pool[t] ?? i) < i; t++) {
      const j = pool[t] ?? i
      const [o, c] = [marks[j], boxAt[j]]
      if (o === undefined || c === undefined || o.part === m.part || !overlaps(ink, c, 0)) continue
      const own = (m.part === undefined ? undefined : middle(m.part)) ?? center(b)
      if (m.parts?.includes(o.part ?? "") === true || covers(o, own)) continue
      const [rx, ry] = [Math.max(ink.x, c.x), Math.max(ink.y, c.y)]
      const [rw, rh] = [
        Math.min(ink.x + ink.width, c.x + c.width) - rx,
        Math.min(ink.y + ink.height, c.y + c.height) - ry
      ]
      const hit = [[2, 2], [1, 1], [3, 1], [1, 3], [3, 3]].some(([u = 2, v = 2]) => {
        const q = { x: rx + (u / 4) * rw, y: ry + (v / 4) * rh }
        return covers(o, q) &&
          !behind.some((h) =>
            h > j && !(marks[h]?.role === "label" && marks[h]?.part === m.part) && covers(marks[h], q)
          )
      })
      if (hit) found = o
    }
    return found
  }
}

type Code = Problem.Problem["code"]
const report = (out: Array<Problem.Problem>, code: Code, m: Mark, message: string, more?: Partial<Problem.Problem>) =>
  out.push(problem(code, m.part ? `/${m.part}` : "", message, more))

/** Text over text, lines or another part's shape, the one check a draw reports (the pipeline's finish). */
export const overlapsOf = (scene: Scene.Scene): ReadonlyArray<Problem.Problem> => {
  const out: Array<Problem.Problem> = []
  const boxes: Array<Box> = []
  const box = (j: number, mark: Mark) => (boxes[j] ??= boxed(mark))
  const hulls: Array<Box> = []
  const order = [...scene.marks.keys()]
  const can = scene.marks.map((o) =>
    o._tag === "Text" ? 1 : o._tag === "Path" && !o.outline.closed ? 2 : body(o) ? 3 : 0
  )
  const under = shapesUnder(scene, can)
  const rough = (j: number, o: Mark, b: Box) =>
    o._tag !== "Path" || o.transform !== undefined || overlaps(b, hulls[j] ??= boxOf(o.outline.points), -1)
  for (const [i, m] of scene.marks.entries()) {
    if (m._tag !== "Text") continue
    const b = box(i, m)
    if (!finite(b)) continue
    const centre = center(b)
    const behind = scene.marks.length > 128 ? candidates(scene, b, 0).filter((j) => j < i) : order.slice(0, i)
    let top: number | undefined
    const over = () => (top ??= behind.findLast((k) => covers(scene.marks[k], centre)) ?? -1)
    for (const j of behind) {
      const o = scene.marks[j]
      if (o === undefined || !(can[j] === 1 || can[j] === 2) || !rough(j, o, b) || !overlaps(b, box(j, o))) continue
      if (o._tag === "Text") report(out, "overlap", m, `${m.id} overlaps the text ${o.id}`, { related: [o.id] })
      else if (crosses(flat(o).points, b) && over() <= j) {
        report(out, "overlap", m, `${m.id} lies over the line ${o.id}`, { related: [o.id] })
      }
    }
    const shape = under(i, m, b, behind)
    if (shape !== undefined) {
      report(out, "overlap", m, `${m.id} lies over ${shape.id}, another part's`, { related: [shape.id] })
    }
  }
  return out
}

/** Checks any scene: duplicate ids, non-finite/outside marks, overlaps, small text/targets, and text contrast. */
export const lint = (scene: Scene.Scene): ReadonlyArray<Problem.Problem> => {
  const out: Array<Problem.Problem> = []
  const colour = (token: string, scheme: "light" | "dark") => {
    const swatch = scene.palette[token]
    return swatch === undefined ? token : scheme === "dark" ? swatch.dark ?? swatch.light : swatch.light
  }
  const [schemes, ids] = [schemesOf(scene.palette), new Set<string>()]
  const checkText = (i: number, m: Scene.Text, b: Box) => {
    const size = m.font.size * scene.fit.scale
    if (size < 11) report(out, "small-text", m, `${m.id} is ${size.toFixed(1)} px, under 11`)
    const centre = center(b)
    const unders = candidates(scene, b, 0).flatMap((k) => {
      const o = k < i ? scene.marks[k] : undefined
      return o !== undefined && covers(o, centre) ? [o] : []
    })
    for (const scheme of schemes) {
      const bg = groundOn(unders, (c) => colour(c, scheme))
      const fg = Color.over(colour(m.paint?.fill ?? "text", scheme), bg, m.paint?.opacity)
      const r = Color.ratio(fg, bg)
      if (r !== undefined && r < 4.5) {
        report(out, "low-contrast", m, `${m.id} (${fg}) on ${bg} in ${scheme} is ${r.toFixed(2)}:1, under 4.5:1`, {
          expected: 4.5
        })
      }
    }
  }
  const press = (b: Box) => Math.min(b.width, b.height) * scene.fit.scale >= 24
  const roomy = new Set(
    scene.marks.filter((m) => m.role === "node" && m.part !== undefined && m._tag !== "Text" && press(boxed(m)))
      .map((m) => m.part)
  )
  for (const [i, m] of scene.marks.entries()) {
    if (ids.has(m.id)) report(out, "duplicate-id", m, `mark id ${m.id} is used twice`)
    ids.add(m.id)
    const b = boxed(m)
    if (!finite(b)) {
      report(out, "wrong-value", m, `mark ${m.id} has a number that is not finite`)
      continue
    }
    if (b.x < -1 || b.y < -1 || b.x + b.width > scene.width + 1 || b.y + b.height > scene.height + 1) {
      report(out, "wrong-value", m, `mark ${m.id} runs outside the scene`)
    }
    if (m._tag === "Text") checkText(i, m, b)
    else if (m.part !== undefined && (m.role === "handle" || (m.role === "node" && !roomy.has(m.part))) && !press(b)) {
      report(out, "small-target", m, `${m.id} is under 24 px to press`)
    }
  }
  return [...out, ...overlapsOf(scene)]
}

const spots = (m: Mark): { readonly line: boolean; readonly at: ReadonlyArray<Point> } | undefined => {
  const { fill, stroke, strokeWidth = 1 } = m.paint ?? {}
  const text = m._tag === "Text"
  if (text ? m.lines.every((l) => l === "") : m._tag === "Icon" || m.role === "grid" || !(strokeWidth > 0)) return
  if (!text && (stroke === undefined || stroke === "none" || stroke === "canvas" || stroke === fill)) return
  if (text || filled(fill)) return { line: false, at: [center(loose(m))] }
  const o = m._tag === "Path" ? m.outline : outline(m)
  const [n, v] = [segmentsOf(o), (k: number, j: number) => o.points[6 * k + j] ?? 0]
  const mid = (k: number, d: number) => (v(k, d) + 3 * v(k, d + 2) + 3 * v(k, d + 4) + v(k, d + 6)) / 8
  const ks = new Set([1, 3, 5].map((t) => Math.floor((t * n) / 6)))
  return n < 1 ? undefined : { line: true, at: [...ks].map((k) => apply(m.transform, mid(k, 0), mid(k, 1))) }
}

/** Words (4.5:1) and lines/borders (3:1) on authored colours (WCAG 1.4.3, 1.4.11), run in every draw's finish. */
export const legible = (scene: Scene.Scene, look: Look.Look): [Scene.Scene, Array<Problem.Problem>] => {
  const named = (c: string | undefined, by = scene.palette) => c === undefined || c === "none" || Object.hasOwn(by, c)
  if (scene.marks.every((m) => named(m.paint?.fill) && named(m.paint?.stroke))) return [scene, []]
  const [marks, palette, said] = [[...scene.marks], { ...scene.palette }, new Set<string>()]
  const problems: Array<Problem.Problem> = []
  const swatch = (c: string) => palette[c] ?? Looks.swatchOf(look, c)
  const colour = (c: string, s?: string) => (s === "dark" ? swatch(c)?.dark : undefined) ?? swatch(c)?.light ?? c
  const schemes = schemesOf(palette)
  const authored = scene.marks.flatMap((m, j) =>
    m._tag === "Text" || named(m.paint?.fill) ? [] : [{ j, m, box: loose(m) }]
  )
  scene.marks.forEach((first, i) => {
    const m = marks[i] ?? first
    const mp = m.paint ?? {}
    const text = m._tag === "Text"
    const ink = text && mp.fill === "ink"
    const c = text ? (ink ? "text" : mp.fill ?? "text") : mp.stroke ?? "none"
    const isLook = named(c, palette) && !ink
    const where = isLook && (authored[0]?.j ?? i) >= i ? undefined : spots(m)
    if (where === undefined) return
    const box = loose(m)
    if (isLook && !where.at.some((q) => authored.some((a) => a.j < i && overlaps(a.box, box, -1) && covers(a.m, q)))) {
      return
    }
    const r = (mp.strokeWidth ?? 1) / 2 + 1
    const onEdge = (o: Mark, q: Point) =>
      [[r, 0], [-r, 0], [0, r], [0, -r]].some(([dx = 0, dy = 0]) => !covers(o, { x: q.x + dx, y: q.y + dy }))
    const grounds = where.at.map((q) => {
      const under = scene.marks.slice(0, i).filter((o) =>
        covers(o, q) && !(where.line && m.part !== undefined && o.part === m.part && onEdge(o, q))
      )
      return schemes.map((s) => groundOn(under, (k) => colour(k, s)))
    })
    const score = (k: string, s: number): readonly [number, string] => {
      let [min, bg] = [Infinity, grounds[0]?.[s] ?? ""]
      for (const g of grounds) {
        const on = g[s] ?? ""
        const v = Color.ratio(Color.over(colour(k, schemes[s]), on, mp.opacity), on) ?? NaN
        if (Number.isNaN(v) || v < min) [min, bg] = [v, on]
      }
      return [min, bg]
    }
    const pick = () => {
      const [floor, border] = [text ? 4.5 : 3, !text && !where.line && mp.fill !== undefined]
      const short = (k: string, s: number) => score(k, s)[0] < floor && !(border && score(mp.fill ?? "", s)[0] >= 3)
      if (!ink && schemes.every((_, s) => !short(c, s))) return
      const tried = isLook || ink
        ? [c, ...(text ? ["text"] : ["edge", "strong"]), "textOnAccent", "#000000", "#ffffff"]
        : [c]
      const picks = schemes.map((_, s) =>
        tried.find((t) => !short(t, s)) ?? tried.reduce((a, b) => (score(b, s)[0] > score(a, s)[0] ? b : a))
      )
      const s = picks.findIndex((t, idx) => short(t, idx))
      const [k = c, at] = [picks[s], m.part ? `/${m.part}` : ""]
      if (s >= 0 && !said.has(`${floor}${at}`)) {
        const [v, on] = score(k, s)
        report(
          problems,
          "low-contrast",
          m,
          `${m.id} (${k}) on ${on} in ${schemes[s]} is ${v.toFixed(2)}:1, under ${floor}:1`
        )
        said.add(`${floor}${at}`)
      }
      return tried.length === 1 ? undefined : picks
    }
    const picks = pick()
    if (picks === undefined) return
    const paint = () => {
      const [l = c, d = c] = [picks[0], picks.at(-1)]
      const [light, dark] = [colour(l, "light"), colour(d, "dark")]
      const token = l === d ? l : `ink-${(light + dark).replace(/\W/g, "")}`
      if (!token.startsWith("#")) palette[token] ??= swatch(token) ?? { light, dark }
      const rep = (x?: string) => (x === c ? token : x)
      const part = text ? undefined : m.part
      for (let j = i; j === i || (part !== undefined && marks[j]?.part === part); j++) {
        const o = marks[j]
        if (o === undefined || (j > i && (o.paint === undefined || o._tag === "Text"))) continue
        const p = o.paint ?? {}
        const fill = text ? token : j > i ? rep(p.fill) : p.fill
        marks[j] = { ...o, paint: { ...p, fill, ...(!text && { stroke: rep(p.stroke) }) } }
      }
    }
    paint()
  })
  return [{ ...scene, marks, palette }, problems]
}

export const overlay = (scene: Scene.Scene, marks: ReadonlyArray<Mark>): Scene.Scene => ({
  ...scene,
  marks: [...scene.marks, ...marks]
})

/** A mark moved by dx, dy: through its transform when it has one, else its geometry. */
export const move = (m: Mark, dx: number, dy: number): Mark => {
  if (m.transform !== undefined) return { ...m, transform: times([1, 0, 0, 1, dx, dy], m.transform) }
  if (m._tag === "Ellipse") return { ...m, cx: m.cx + dx, cy: m.cy + dy }
  if (m._tag === "Path") {
    return { ...m, outline: { ...m.outline, points: m.outline.points.map((v, i) => v + (i % 2 === 0 ? dx : dy)) } }
  }
  return { ...(m satisfies Scene.Rect | Scene.Text | Scene.Icon), x: m.x + dx, y: m.y + dy }
}

export const translate = (scene: Scene.Scene, by: Point): Scene.Scene => ({
  ...scene,
  marks: scene.marks.map((m) => move(m, by.x, by.y)),
  points: Object.fromEntries(Object.entries(scene.points).map(([k, p]) => [k, { x: p.x + by.x, y: p.y + by.y }]))
})

export const filter = (scene: Scene.Scene, keep: (mark: Mark) => boolean): Scene.Scene => ({
  ...scene,
  marks: scene.marks.filter(keep)
})

/** One plain number format: two decimals at most, no negative zero, finite only. */
export const num = (v: number): string => {
  const r = Math.round(v * 100) / 100
  return Number.isFinite(r) ? String(r || 0) : "0"
}

/** A link's address if it is http, https, mailto, tel or relative; otherwise none. Controls are stripped, spaces kept. */
export const safeHref = (href: string): string | undefined => {
  // oxlint-disable-next-line no-control-regex
  const h = href.replace(/[\u0000-\u001f\u007f]/g, "").trim()
  if (h === "" || /^(\/\/|\/\\|\\)/.test(h)) return undefined
  return /^(https?:|mailto:|tel:|(?![a-z][a-z0-9+.-]*:))/i.test(h) ? h : undefined
}

/** Path data for an outline; a cubic whose handles lie on its chord is written as a line. */
export const pathData = ({ closed, points: p }: Scene.Outline): string => {
  const v = (i: number) => p[i] ?? 0
  let d = p.length < 2 ? "" : `M${num(v(0))} ${num(v(1))}`
  for (let i = 2; i + 5 < p.length; i += 6) {
    const [x0, y0, x1, y1] = [v(i - 2), v(i - 1), v(i + 4), v(i + 5)]
    const off = (j: number) =>
      Math.abs((x1 - x0) * (v(j + 1) - y0) - (y1 - y0) * (v(j) - x0)) > 0.01 * Math.max(1, Math.hypot(x1 - x0, y1 - y0))
    d += off(i) || off(i + 2) ? `C${p.slice(i, i + 6).map(num).join(" ")}` : `L${num(x1)} ${num(y1)}`
  }
  return closed && d !== "" ? d + "Z" : d
}
