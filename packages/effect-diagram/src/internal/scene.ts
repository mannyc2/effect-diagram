/**
 * The plain half of `Scene`: outlines, the hit grid, distances, arc length, placements, page boxes, parts,
 * deformation, repainting and the lint. No Schema and no Effect.
 */
import type * as Look from "../Look.ts"
import type * as Problem from "../Problem.ts"
import type * as Scene from "../Scene.ts"
import * as Color from "./color.ts"
import * as Looks from "./look.ts"

type Mark = Scene.Mark
type Point = Scene.Point
type Box = Scene.Box
type Outline = Scene.Outline
type Matrix = Scene.Matrix

const K = 0.5523
const ID: Matrix = [1, 0, 0, 1, 0, 0]
const rad = (deg: number) => (deg * Math.PI) / 180
const clamp01 = (v: number) => Math.min(1, Math.max(0, v))

/** `q` then `p`, as one map. */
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
  return { x, y: m.y - m.font.size * 0.95, width: w, height: lh * (m.lines.length - 1) + m.font.size * 1.2 }
}

/** Splits a cubic (8 numbers) at `t` (de Casteljau). */
const split = (c: ReadonlyArray<number>, t: number): readonly [Array<number>, Array<number>] => {
  const v = (i: number) => c[i] ?? 0
  const mix = (a: number, b: number) => a + (b - a) * t
  const [ax, ay, bx, by, cx, cy] = [
    mix(v(0), v(2)),
    mix(v(1), v(3)),
    mix(v(2), v(4)),
    mix(v(3), v(5)),
    mix(v(4), v(6)),
    mix(v(5), v(7))
  ]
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
  // Split the longest segment at its middle until there are enough.
  while (segments !== undefined && points.length >= 8 && (points.length - 2) / 6 < segments) {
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

/**
 * An outline as a polyline, each cubic cut into as many chords as Wang's bound needs to stay within half a pixel; a
 * cubic `fine` turns down (its eight numbers) is its one chord.
 */
const flatten = (o: Outline, t?: Matrix, fine?: (cubic: ReadonlyArray<number>) => boolean): Array<number> => {
  const p = o.points
  const v = (i: number) => p[i] ?? 0
  const out: Array<number> = []
  const push = (x: number, y: number) => (t === undefined ? out.push(x, y) : out.push(...pair(apply(t, x, y))))
  if (p.length >= 2) push(v(0), v(1))
  for (let seg = 0; seg < segmentsOf(o); seg++) {
    const i = seg * 6
    const m = fine?.(p.slice(i, i + 8)) === false ? 0 : Math.max(
      Math.hypot(v(i) - 2 * v(i + 2) + v(i + 4), v(i + 1) - 2 * v(i + 3) + v(i + 5)),
      Math.hypot(v(i + 2) - 2 * v(i + 4) + v(i + 6), v(i + 3) - 2 * v(i + 5) + v(i + 7))
    )
    const n = Math.min(256, Math.max(1, Math.ceil(Math.sqrt(1.5 * m))))
    // The point at s as cubic() computes it, without its derivative or an object per chord.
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

/** A mark as drawn: its outline flattened in the scene's space (after its transform), and the box around it. */
const flat = (mark: Mark): Flat => {
  const known = flats.get(mark)
  if (known !== undefined) return known
  const o = mark._tag === "Path" ? mark.outline : outline(mark)
  const points = flatten(o, mark.transform)
  const out = { points, closed: o.closed, box: boxOf(points) }
  flats.set(mark, out)
  return out
}

/** A mark's box: a square mark's own when it has no transform, the flattened outline's otherwise. */
const boxed = (m: Mark): Box =>
  m.transform !== undefined || m._tag === "Path" || m._tag === "Ellipse" ? flat(m).box : square(m)

export const bounds = (marks: ReadonlyArray<Mark>): Box => {
  const corners = marks.map(boxed).filter(finite).flatMap((b) => [b.x, b.y, b.x + b.width, b.y + b.height])
  return corners.length === 0 ? { x: 0, y: 0, width: 0, height: 0 } : boxOf(corners)
}

const segment = (px: number, py: number, ax: number, ay: number, bx: number, by: number): number => {
  const [dx, dy] = [bx - ax, by - ay]
  const t = dx === 0 && dy === 0 ? 0 : clamp01(((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy))
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy))
}

/** Even-odd: whether a point is inside a closed polyline. */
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
  const { points: p, closed } = flat(mark)
  if (!edge && closed && inside(p, at.x, at.y)) return 0
  let d = p.length >= 2 ? Math.hypot(at.x - (p[0] ?? 0), at.y - (p[1] ?? 0)) : Infinity
  for (let i = 0; i + 3 < p.length; i += 2) {
    d = Math.min(d, segment(at.x, at.y, p[i] ?? 0, p[i + 1] ?? 0, p[i + 2] ?? 0, p[i + 3] ?? 0))
  }
  return d
}

const CELL = 64
const WIDE = Number.MAX_SAFE_INTEGER
const grids = /*#__PURE__*/ new WeakMap<Scene.Scene, Map<number, Array<number>>>()

/** The grid cells a box covers, padded, or WIDE when it covers too many to list. */
const cellsOf = (b: Box, pad: number): Array<number> => {
  const [cx0, cy0] = [Math.floor((b.x - pad) / CELL), Math.floor((b.y - pad) / CELL)]
  const [cx1, cy1] = [Math.floor((b.x + b.width + pad) / CELL), Math.floor((b.y + b.height + pad) / CELL)]
  // Past 2^20 cells from the origin a step of one cell is lost to rounding, so such a box counts as wide.
  const far = Math.max(Math.abs(cx0), Math.abs(cx1), Math.abs(cy0), Math.abs(cy1)) > 2 ** 20
  if (!finite(b) || far || (cx1 - cx0 + 1) * (cy1 - cy0 + 1) > 1024) return [WIDE]
  const out: Array<number> = []
  for (let cx = cx0; cx <= cx1; cx++) for (let cy = cy0; cy <= cy1; cy++) out.push(cx * 65_536 + cy)
  return out
}

/** The marks whose boxes may reach within `pad` of a box, in drawing order, by the grid built once per scene. */
const candidates = (scene: Scene.Scene, b: Box, pad: number): ReadonlyArray<number> => {
  let grid = grids.get(scene)
  if (grid === undefined) {
    grid = new Map()
    for (const [i, m] of scene.marks.entries()) {
      for (const k of cellsOf(boxed(m), 0)) add(grid, k, i)
    }
    grids.set(scene, grid)
  }
  const out = new Set(grid.get(WIDE))
  for (const k of cellsOf(b, pad)) for (const i of grid.get(k) ?? []) out.add(i)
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
    .flatMap((
      i
    ) => (scene.marks[i] === undefined ? [] : [{ mark: scene.marks[i], distance: distance(scene.marks[i], at) }]))
    .filter((m) => m.distance <= radius)
    .sort((a, b) => a.distance - b.distance)

export const find = (scene: Scene.Scene, id: string): Mark | undefined => scene.marks.find((m) => m.id === id)

const shows = (m: Mark, part: string) => m.part === part || (m.parts?.includes(part) ?? false)

export const ofPart = (scene: Scene.Scene, part: string): ReadonlyArray<Mark> =>
  scene.marks.filter((m) => shows(m, part))

/** Where a line attaches to a mark, on a side or toward a point: the outline's nearest crossing of the ray. */
export const anchor = (mark: Mark, toward: Point | "top" | "right" | "bottom" | "left"): Point => {
  const own = flatten(outline(mark))
  const b = boxOf(own)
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
  for (let i = 0; i + 3 < own.length; i += 2) {
    const [ax, ay, ex, ey] = [
      (own[i] ?? 0) - cx,
      (own[i + 1] ?? 0) - cy,
      (own[i + 2] ?? 0) - (own[i] ?? 0),
      (own[i + 3] ?? 0) - (own[i + 1] ?? 0)
    ]
    const den = dx * ey - dy * ex
    const [t, s] = [(ax * ey - ay * ex) / den, (ax * dy - ay * dx) / den]
    if (den !== 0 && t > 0 && s >= 0 && s <= 1) best = Math.min(best, t)
  }
  return best === Infinity ? { x: cx, y: cy } : { x: cx + dx * best, y: cy + dy * best }
}

const SAMPLES = 16
const tables = /*#__PURE__*/ new WeakMap<Outline, { readonly at: Array<number>; readonly len: Array<number> }>()

/** The arc-length table: cumulative length at 16 samples per segment, built once per outline. */
const table = (o: Outline) => {
  const known = tables.get(o)
  if (known !== undefined) return known
  const out = { at: [0], len: [0] }
  let [total, prev] = [0, cubic(o.points, 0, 0)]
  for (let seg = 0; seg < segmentsOf(o); seg++) {
    for (let k = 1; k <= SAMPLES; k++) {
      const q = cubic(o.points, seg, k / SAMPLES)
      total += Math.hypot(q.x - prev.x, q.y - prev.y)
      prev = q
      out.at.push(seg + k / SAMPLES)
      out.len.push(total)
    }
  }
  tables.set(o, out)
  return out
}

/** An outline's length in px, by arc length. */
export const length = (o: Outline): number => table(o).len.at(-1) ?? 0

/** Where along an outline a length falls: the segment's index plus the parameter within it. */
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
  const total = length(o)
  const u = locate(o, "share" in where ? clamp01(where.share) * total : Math.min(total, Math.max(0, where.distance)))
  const seg = Math.max(0, Math.min(segmentsOf(o) - 1, Math.floor(u)))
  const q = segmentsOf(o) === 0
    ? { x: o.points[0] ?? 0, y: o.points[1] ?? 0, dx: 1, dy: 0 }
    : cubic(o.points, seg, Math.min(1, u - seg))
  const n = Math.hypot(q.dx, q.dy)
  const tangent = n === 0 ? { x: 1, y: 0 } : { x: q.dx / n, y: q.dy / n }
  return { point: { x: q.x, y: q.y }, tangent, angle: (Math.atan2(tangent.y, tangent.x) * 180) / Math.PI }
}

/** The stretch of an outline between two shares of its length. */
export const trim = (o: Outline, from: number, to: number): Outline => {
  const total = length(o)
  const [a, b] = [locate(o, clamp01(Math.min(from, to)) * total), locate(o, clamp01(Math.max(from, to)) * total)]
  const out: Array<number> = []
  for (let seg = Math.floor(a); seg < Math.min(Math.ceil(b), segmentsOf(o)); seg++) {
    const [t0, t1] = [seg === Math.floor(a) ? a - seg : 0, seg === Math.floor(b) ? b - seg : 1]
    const [head] = split(o.points.slice(seg * 6, seg * 6 + 8), t1)
    const [, part] = split(head, t1 === 0 ? 0 : t0 / t1)
    out.push(...(out.length === 0 ? part : part.slice(2)))
  }
  if (out.length > 0) return { points: out, closed: o.closed && from <= 0 && to >= 1 }
  const { point } = pointAt(o, { share: clamp01(from) })
  return { points: [point.x, point.y], closed: false }
}

/** A placement as a matrix: scaled, then turned clockwise, then moved to its origin. */
const placed = (p: Scene.Placement): Matrix => {
  const [c, s] = [Math.cos(rad(p.rotate)) * p.scale, Math.sin(rad(p.rotate)) * p.scale]
  return [c, s, -s, c, p.x, p.y]
}

/** The placement of a drawing at `inner` inside a drawing at `outer`. */
export const compose = (outer: Scene.Placement, inner: Scene.Placement): Scene.Placement => ({
  ...apply(placed(outer), inner.x, inner.y),
  scale: outer.scale * inner.scale,
  rotate: outer.rotate + inner.rotate
})

/** A drawing's point, or outline, in the space a placement maps it into. */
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

/** A point of the placed space back in the drawing's coordinates. */
export const fromSpace = (placement: Scene.Placement, point: Point): Point => {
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

/** A page's boxes as a scene: each box a `Rect` whose id and part are the box's id, labelled by its name or text. */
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

/** Every addressable part with its key, role, label and box, in reading order. */
export const parts = (scene: Scene.Scene) => {
  const by = new Map<string, Array<Mark>>()
  for (const m of scene.marks) {
    for (const p of new Set([m.part, ...(m.parts ?? [])])) if (p !== undefined) add(by, p, m)
  }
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

/** The box around some marks (by mark id or part key) plus padding. */
export const frame = (scene: Scene.Scene, ids: ReadonlyArray<string>, padding = 0): Box => {
  const b = bounds(scene.marks.filter((m) => picks(m, ids)))
  return { x: b.x - padding, y: b.y - padding, width: b.width + padding * 2, height: b.height + padding * 2 }
}

/** Top edges of boxes and shapes, left to right: surfaces a character can stand on. */
export const surfaces = (scene: Scene.Scene) =>
  scene.marks
    .filter((m) => (m.role === "node" || m.role === "group") && m._tag !== "Text" && finite(flat(m).box))
    .map((m) => ({ id: m.id, b: flat(m).box }))
    .map(({ id, b }) => ({ id, from: { x: b.x, y: b.y }, to: { x: b.x + b.width, y: b.y } }))
    .sort((a, b) => a.from.x - b.from.x)

/** Marks deformed after layout, by mark id or part key, labels included; nothing is laid out again. */
export const deform = (scene: Scene.Scene, ids: ReadonlyArray<string>, by: Scene.Deform): Scene.Scene => {
  const [c, s, o] = [Math.cos(rad(by.angle)), Math.sin(rad(by.angle)), by.origin]
  // Move the origin to 0, turn the axis flat, scale and skew, turn back, move back.
  const steps: ReadonlyArray<Matrix> = [
    [1, 0, 0, 1, o.x, o.y],
    [c, s, -s, c, 0, 0],
    [1, 0, Math.tan(rad(by.skew ?? 0)), 1, 0, 0],
    [by.scale, 0, 0, by.scale ** -by.keep, 0, 0],
    [c, -s, s, c, 0, 0],
    [1, 0, 0, 1, -o.x, -o.y]
  ]
  const m = steps.reduce((acc, q) => times(acc, q), ID)
  return {
    ...scene,
    marks: scene.marks.map((k) => (picks(k, ids) ? { ...k, transform: times(m, k.transform ?? ID) } : k))
  }
}

/** The same scene in a look whose change only paints; swatches the look does not name are kept. */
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

/** Whether segments AB and CD cross. */
const meets = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number) => {
  const den = (bx - ax) * (dy - cy) - (by - ay) * (dx - cx)
  const t = ((cx - ax) * (dy - cy) - (cy - ay) * (dx - cx)) / den
  if (den === 0 || !(t >= 0 && t <= 1)) return false
  const u = ((cx - ax) * (by - ay) - (cy - ay) * (bx - ax)) / den
  return u >= 0 && u <= 1
}

/** A polyline's chords sixteen at a time (32 numbers): each span's least and greatest x and y, kept once a line. */
const SPAN = 32
const spans = /*#__PURE__*/ new WeakMap<ReadonlyArray<number>, ReadonlyArray<number>>()
const spansOf = (p: ReadonlyArray<number>): ReadonlyArray<number> => {
  const known = spans.get(p)
  if (known !== undefined) return known
  const out: Array<number> = []
  // A span's last chord ends at the next span's first point; Math.min and Math.max keep a NaN.
  for (let i = 0; i < p.length; i += SPAN) {
    const q = p.slice(i, i + SPAN + 2)
    const [x, y] = [q.filter((_, j) => j % 2 === 0), q.filter((_, j) => j % 2 === 1)]
    out.push(Math.min(...x), Math.min(...y), Math.max(...x), Math.max(...y))
  }
  spans.set(p, out)
  return out
}

/**
 * Whether a polyline crosses a box: a point inside, or a chord across one of its diagonals. A chord whose own box
 * misses the box has neither, so it is passed by unmeasured, and so is a span of chords whose box misses it.
 */
const crosses = (p: ReadonlyArray<number>, b: Box): boolean => {
  const [x1, y1, s] = [b.x + b.width, b.y + b.height, spansOf(p)]
  const at = (k: number) => s[k] ?? NaN
  for (let i = 0; i + 1 < p.length; i += 2) {
    const k = (4 * i) / SPAN
    if (i % SPAN === 0 && (at(k + 2) < b.x || at(k) > x1 || at(k + 3) < b.y || at(k + 1) > y1)) {
      i += SPAN - 2
      continue
    }
    const [ax, ay, bx, by] = [p[i] ?? 0, p[i + 1] ?? 0, p[i + 2] ?? p[i] ?? 0, p[i + 3] ?? p[i + 1] ?? 0]
    if (Math.max(ax, bx) < b.x || Math.min(ax, bx) > x1 || Math.max(ay, by) < b.y || Math.min(ay, by) > y1) continue
    const within = ax >= b.x && ax <= x1 && ay >= b.y && ay <= y1
    if (within || meets(ax, ay, bx, by, b.x, b.y, x1, y1) || meets(ax, ay, bx, by, b.x, y1, x1, b.y)) return true
  }
  return false
}

/**
 * Inside a mark with no transform, by its geometry: a rectangle's box, an ellipse's equation, a closed path's outline
 * flattened only near the point; undefined in a rounded corner, where only the outline tells.
 */
const within = (m: Mark, at: Point): boolean | undefined => {
  if (m.transform !== undefined || m._tag === "Text" || m._tag === "Icon") return undefined
  // A cubic whose control points' box is clear of the point crosses a ray from it as often, oddly or evenly, as its
  // chord does, both lying in that box: only the cubics near the point are flattened.
  const near = (c: ReadonlyArray<number>) => overlaps(boxOf(c), around(at), -1)
  const path = m._tag === "Path" && m.outline.closed && near(m.outline.points)
  if (m._tag === "Path") return path && inside(flatten(m.outline, undefined, near), at.x, at.y)
  if (m._tag === "Ellipse") return ((at.x - m.cx) / m.rx) ** 2 + ((at.y - m.cy) / m.ry) ** 2 <= 1
  const [dx, dy] = [Math.min(at.x - m.x, m.x + m.width - at.x), Math.min(at.y - m.y, m.y + m.height - at.y)]
  return dx < 0 || dy < 0 ? false : dx >= (m.radius ?? 0) || dy >= (m.radius ?? 0) ? true : undefined
}

/** A box the mark lies within, from its outline's control points where it has no transform: nothing flattened. */
const loose = (m: Mark): Box =>
  m.transform !== undefined || m._tag === "Rect" || m._tag === "Text" || m._tag === "Icon"
    ? boxed(m)
    : boxOf(m._tag === "Path" ? m.outline.points : outline(m).points)

/** Whether a mark is a filled shape over a point, hiding what is drawn before it. */
const covers = (m: Mark | undefined, at: Point) =>
  m !== undefined && m._tag !== "Text" && m.paint?.fill !== undefined && m.paint.fill !== "none" &&
  (within(m, at) ?? (flat(m).closed && inside(flat(m).points, at.x, at.y)))

/** Roles whose shapes words may lie on: a region (a group, a lane), the grid and axes, and a link's band (sankey's). */
const GROUND: ReadonlySet<Scene.Role> = /*#__PURE__*/ new Set(["group", "lane", "grid", "axis", "edge"])

/** A part's filled shape that words of another part may not lie on (not text: the caller asks of shapes alone). */
const body = (o: Mark, fill = o.paint?.fill) =>
  fill !== undefined && fill !== "none" && fill !== "transparent" && !GROUND.has(o.role) && o.part !== undefined

/**
 * For each label of a scene, the topmost shape of another part its words lie over: a `body` whose box (by its control
 * points) meets their ink (their box short of its line spacing) and that is inside at the middle of where they meet
 * or halfway to a corner of it, with nothing later drawn over it there but the words' own backing (a halo hides the
 * shape for them); unless it holds the words' part, covering the middle of the part's marks but words, or the words'.
 */
const shapesUnder = (scene: Scene.Scene, can: ReadonlyArray<number>) => {
  const [marks, bodies, at] = [scene.marks, new Array<number>(), new Float64Array(4 * scene.marks.length)]
  // Each body's box by its index, as x0 y0 x1 y1: an ellipse's from its radii, a path's from its control points.
  for (let j = 0; j < marks.length; j++) {
    const o = can[j] === 3 ? marks[j] : undefined
    const c = o === undefined ? undefined : o._tag === "Ellipse" && o.transform === undefined
      ? { x: o.cx - o.rx, y: o.cy - o.ry, width: 2 * o.rx, height: 2 * o.ry }
      : loose(o)
    if (c === undefined) continue
    bodies.push(j)
    at.set([c.x, c.y, c.x + c.width, c.y + c.height], 4 * j)
  }
  // The middle of each part's box, around its marks but its words (by their control points); none for words alone.
  const middles = new Map<string, Point | undefined>()
  const middle = (part: string) => {
    if (!middles.has(part)) {
      const own = marks.filter((k) => k.part === part && k._tag !== "Text").map(loose)
      const b = boxOf(own.flatMap((c) => [c.x, c.y, c.x + c.width, c.y + c.height]))
      middles.set(part, own.length === 0 ? undefined : { x: b.x + b.width / 2, y: b.y + b.height / 2 })
    }
    return middles.get(part)
  }
  // The ink and the shape meet in a box: its middle and the points halfway to its corners.
  const lies = (
    m: Scene.Text,
    b: Box,
    [j, o]: readonly [number, Mark],
    ink: ReadonlyArray<number>,
    behind: ReadonlyArray<number>
  ) => {
    const own = (m.part === undefined ? undefined : middle(m.part)) ?? { x: b.x + b.width / 2, y: b.y + b.height / 2 }
    if (m.parts?.includes(o.part ?? "") === true || covers(o, own)) return false
    const [rx, ry] = [Math.max(ink[0] ?? 0, at[4 * j] ?? 0), Math.max(ink[1] ?? 0, at[4 * j + 1] ?? 0)]
    const [rw, rh] = [Math.min(ink[2] ?? 0, at[4 * j + 2] ?? 0) - rx, Math.min(ink[3] ?? 0, at[4 * j + 3] ?? 0) - ry]
    const hidden = (q: Point) =>
      behind.some((h) => h > j && !(marks[h]?.role === "label" && marks[h]?.part === m.part) && covers(marks[h], q))
    return [[2, 2], [1, 1], [3, 1], [1, 3], [3, 3]].some(([u = 2, v = 2]) => {
      const q = { x: rx + (u / 4) * rw, y: ry + (v / 4) * rh }
      return covers(o, q) && !hidden(q)
    })
  }
  return (i: number, m: Scene.Text, b: Box, behind: ReadonlyArray<number>): Mark | undefined => {
    const x0 = b.x + 0.05 * b.width
    const y0 = b.y + 0.2 * b.height
    const x1 = b.x + 0.95 * b.width
    const y1 = b.y + 0.8 * b.height
    // A large scene's grid names the marks near the words; a small one's bodies are few.
    const pool = marks.length > 128 ? behind : bodies
    let found: Mark | undefined
    for (let t = 0; t < pool.length && (pool[t] ?? i) < i; t++) {
      const j = pool[t] ?? i
      const meets = can[j] === 3 && (at[4 * j] ?? 0) < x1 && (at[4 * j + 2] ?? 0) > x0 && (at[4 * j + 1] ?? 0) < y1 &&
        (at[4 * j + 3] ?? 0) > y0
      const o = meets ? marks[j] : undefined
      if (o !== undefined && o.part !== m.part && lies(m, b, [j, o], [x0, y0, x1, y1], behind)) found = o
    }
    return found
  }
}

/**
 * Checks any scene, whatever drew it: duplicate ids, non-finite numbers, marks outside the scene, text over text,
 * over lines or over another part's shape, text under the floor (11 px at the scene's scale), press targets under
 * 24 px, and text contrast against what it sits on, in each scheme the palette has.
 */
export const lint = (scene: Scene.Scene): ReadonlyArray<Problem.Problem> => check(scene, true)

/** Text over text, lines or another part's shape, the one check a draw reports (the pipeline's finish). */
export const overlapsOf = (scene: Scene.Scene): ReadonlyArray<Problem.Problem> => check(scene, false)

const check = (scene: Scene.Scene, all: boolean): ReadonlyArray<Problem.Problem> => {
  const out: Array<Problem.Problem> = []
  const say = (code: Problem.Problem["code"], m: Mark, message: string, more?: Partial<Problem.Problem>) =>
    out.push({
      code,
      severity: code === "small-target" ? "info" : "warning",
      at: m.part === undefined ? "" : `/${m.part}`,
      message,
      ...more
    })
  const colour = (token: string, scheme: "light" | "dark") => {
    const swatch = scene.palette[token]
    return swatch === undefined ? token : scheme === "dark" ? swatch.dark ?? swatch.light : swatch.light
  }
  const schemes = Object.values(scene.palette).some((s) => s.dark !== undefined)
    ? ["light", "dark"] as const
    : ["light"] as const
  const ids = new Set<string>()
  const boxes: Array<Box> = []
  const box = (j: number, mark: Mark) => (boxes[j] ??= boxed(mark))
  // A line's curve lies within its control points, so their box rules out a line far off without flattening it.
  const hulls: Array<Box> = []
  const order = [...scene.marks.keys()]
  // What a label can overlap, by index: 1 for a text, 2 for an open line, 3 for a part's shape (`shapesUnder`'s).
  const can = scene.marks.map((
    o
  ) => (o._tag === "Text" ? 1 : o._tag === "Path" && !o.outline.closed ? 2 : body(o) ? 3 : 0))
  const under = shapesUnder(scene, can)
  const rough = (j: number, o: Mark, b: Box) =>
    o._tag !== "Path" || o.transform !== undefined || overlaps(b, hulls[j] ??= boxOf(o.outline.points), -1)
  for (const [i, m] of scene.marks.entries()) {
    if (!all && m._tag !== "Text") continue
    if (ids.has(m.id)) say("duplicate-id", m, `mark id ${m.id} is used twice`, { severity: "error" })
    ids.add(m.id)
    const b = box(i, m)
    if (!finite(b)) {
      say("wrong-value", m, `mark ${m.id} has a number that is not finite`, { severity: "error" })
      continue
    }
    if (b.x < -1 || b.y < -1 || b.x + b.width > scene.width + 1 || b.y + b.height > scene.height + 1) {
      say("wrong-value", m, `mark ${m.id} runs outside the scene`)
    }
    const small = Math.min(b.width, b.height) * scene.fit.scale < 24
    if (m._tag !== "Text" && (m.role === "node" || m.role === "handle") && m.part !== undefined && small) {
      say("small-target", m, `${m.id} is under 24 px to press`)
    }
    if (m._tag !== "Text") continue
    const size = m.font.size * scene.fit.scale
    if (size < 11) say("small-text", m, `${m.id} is ${size.toFixed(1)} px, under 11`)
    const centre = { x: b.x + b.width / 2, y: b.y + b.height / 2 }
    // Overlaps alone in a small scene: every mark before the label, which needs no grid (and no shape's box).
    const behind = all || scene.marks.length > 128 ? candidates(scene, b, 0).filter((j) => j < i) : order.slice(0, i)
    // The topmost filled shape under the label's centre (-1 for none), found once when first asked.
    let top: number | undefined
    const over = () => (top ??= behind.findLast((k) => covers(scene.marks[k], centre)) ?? -1)
    for (const j of behind) {
      // Only text and open lines can be overlapped; a filled shape under a label only covers a line.
      const o = scene.marks[j]
      if (o === undefined || !(can[j] === 1 || can[j] === 2) || !rough(j, o, b) || !overlaps(b, box(j, o))) continue
      if (o._tag === "Text") say("overlap", m, `${m.id} overlaps the text ${o.id}`, { related: [o.id] })
      else if (crosses(flat(o).points, b) && over() <= j) {
        say("overlap", m, `${m.id} lies over the line ${o.id}`, { related: [o.id] })
      }
    }
    const shape = under(i, m, b, behind)
    if (shape !== undefined) say("overlap", m, `${m.id} lies over ${shape.id}, another part's`, { related: [shape.id] })
    if (!all) continue
    // What the label sits on: each filled shape under its centre over the last, by its opacity, from the canvas up.
    const unders = behind.flatMap((k) => (covers(scene.marks[k], centre) ? [scene.marks[k]?.paint] : []))
    for (const scheme of schemes) {
      const on = (bg: string, p?: Scene.Paint) => Color.over(colour(p?.fill ?? "canvas", scheme), bg, p?.opacity)
      const bg = unders.reduce(on, colour("canvas", scheme))
      const fg = Color.over(colour(m.paint?.fill ?? "text", scheme), bg, m.paint?.opacity)
      const r = Color.ratio(fg, bg)
      if (r !== undefined && r < 4.5) {
        say("low-contrast", m, `${m.id} (${fg}) on ${bg} in ${scheme} is ${r.toFixed(2)}:1, under 4.5:1`, {
          expected: 4.5
        })
      }
    }
  }
  return out
}

/**
 * Where a mark's colour is judged, against what lies under it: a label's words and a filled shape's border at its
 * centre, a line (an open path, or an outline drawn unfilled) at the middle of a segment in its first, middle and
 * last thirds. A gridline is exempt, and so is a stroke in the canvas colour (a casing or a ring, which draws the
 * ground over what it crosses) or in its shape's own fill (which draws no edge).
 */
const spots = (m: Mark): { readonly line: boolean; readonly at: ReadonlyArray<Point> } | undefined => {
  const { stroke, fill, strokeWidth = 1 } = m.paint ?? {}
  const text = m._tag === "Text"
  if (text ? m.lines.every((l) => l === "") : m._tag === "Icon" || m.role === "grid" || !(strokeWidth > 0)) return
  if (!text && (stroke === undefined || stroke === "none" || stroke === "canvas" || stroke === fill)) return
  if (text || (fill !== undefined && fill !== "none" && fill !== "transparent")) {
    const b = loose(m)
    return { line: false, at: [{ x: b.x + b.width / 2, y: b.y + b.height / 2 }] }
  }
  const o = m._tag === "Path" ? m.outline : outline(m)
  const [n, v] = [segmentsOf(o), (k: number, j: number) => o.points[6 * k + j] ?? 0]
  // A segment's middle, its cubic at a half: (p0 + 3 c1 + 3 c2 + p1) / 8.
  const mid = (k: number, d: number) => (v(k, d) + 3 * v(k, d + 2) + 3 * v(k, d + 4) + v(k, d + 6)) / 8
  const ks = new Set([n / 6, n / 2, (5 * n) / 6].map(Math.floor))
  return n < 1 ? undefined : { line: true, at: [...ks].map((k) => apply(m.transform, mid(k, 0), mid(k, 1))) }
}

/**
 * Words and lines on an author's colours, where they are drawn (every draw runs it, in the pipeline's finish): a
 * label at 4.5:1, and a line or a border at 3:1 (WCAG 2.2's 1.4.3 and 1.4.11), each judged only where an author's
 * colour is involved, as its own colour or under it (a fill the palette does not name); on the look's colours alone a
 * mark is the look's, whose pairs `Look.audit` holds. What a mark lies on is every filled shape drawn before it there,
 * each composited by its alpha over the last, from the canvas up; `spots` says where a mark is judged. A line along
 * the outline of a shape of its own part (a slice's rim, a curve's outline over its area) is that shape's boundary:
 * it lies on what the shape separates, so the shape is left out where the line runs within reach of its edge. A
 * border whose own fill parts it from its ground by 3:1 needs no stroke to be seen.
 *
 * A colour the look paints (a palette token) keeps its colour where it reads, else takes in each scheme the first of
 * the look's colours for it (`text` for words; `edge`, then `strong` for lines), its `textOnAccent` (the ink across
 * from the canvas), then black and white, that does, or where none does the one that reads best, said
 * `low-contrast`. A label a type paints `ink` (its words on a fill the author chose, a palette name or a colour) takes
 * that pick wherever it lies, the ground's tokens read in each scheme. The marks of a line's part drawn just after it
 * in its colour (an arrowhead, a shape's details) take its pick. A pick that differs between the schemes is a swatch
 * of its own, `ink-<light><dark>`. A colour the author set, for words or a stroke, is kept and said `low-contrast`
 * with its ratio where it reads under its floor, once a part for words and once for lines. A scene with no colour the
 * palette does not name comes back as it is.
 */
export const legible = (scene: Scene.Scene, look: Look.Look): [Scene.Scene, Array<Problem.Problem>] => {
  const named = (c: string | undefined, by = scene.palette) => c === undefined || c === "none" || Object.hasOwn(by, c)
  if (scene.marks.every((m) => named(m.paint?.fill) && named(m.paint?.stroke))) return [scene, []]
  const [marks, palette, said] = [[...scene.marks], { ...scene.palette }, new Set()]
  const problems = new Array<Problem.Problem>()
  const swatch = (c: string) => palette[c] ?? Looks.swatchOf(look, c)
  const colour = (c: string, s?: string) => (s === "dark" ? swatch(c)?.dark : undefined) ?? swatch(c)?.light ?? c
  const over = (on: string, o: Mark, s: string) => Color.over(colour(o.paint?.fill ?? "", s), on, o.paint?.opacity)
  const schemes = Object.values(palette).some((w) => w.dark !== undefined) ? ["light", "dark"] : ["light"]
  // The shapes an author painted, by index: a colour the look paints is judged only over one of them.
  const authored = scene.marks.flatMap((
    m,
    j
  ) => (m._tag === "Text" || named(m.paint?.fill) ? [] : [{ j, m, box: loose(m) }]))
  for (const [i, first] of scene.marks.entries()) {
    const m = marks[i] ?? first
    const text = m._tag === "Text"
    const ink = text && m.paint?.fill === "ink"
    const c = text ? (ink ? "text" : m.paint?.fill ?? "text") : m.paint?.stroke ?? "none"
    const look = named(c, palette) && !ink
    // Nothing to judge: a colour the look paints with no author's shape drawn before it, or a mark `spots` exempts.
    const where = look && (authored[0]?.j ?? i) >= i ? undefined : spots(m)
    if (where === undefined) continue
    const box = loose(m)
    const near = look ? authored.filter((a) => a.j < i && overlaps(a.box, box, -1)) : []
    if (look && !where.at.some((q) => near.some((a) => covers(a.m, q)))) continue
    const reach = (m.paint?.strokeWidth ?? 1) / 2 + 1
    const grounds = where.at.map((q) => {
      const edge = (o: Mark) => where.line && m.part !== undefined && o.part === m.part && distance(o, q, true) <= reach
      const under = scene.marks.slice(0, i).filter((o) => covers(o, q) && !edge(o))
      return schemes.map((s) => under.reduce((on, o) => over(on, o, s), colour("canvas", s)))
    })
    const floor = text ? 4.5 : 3
    // What a colour reads on each ground in a scheme (NaN where a colour does not parse: never picked), and the least.
    const ratio = (k: string, s: number, g = "") =>
      Color.ratio(Color.over(colour(k, schemes[s]), g, m.paint?.opacity), g)
    const reads = (k: string, s: number) => grounds.map((g) => ratio(k, s, g[s]) ?? NaN)
    const known = new Map<string, number>()
    const least = (k: string, s: number) =>
      known.get(s + k) ?? known.set(s + k, Math.min(...reads(k, s))).get(s + k) ?? NaN
    const border = !text && !where.line && m.paint?.fill !== undefined
    const short = (k: string, s: number) => least(k, s) < floor && !(border && least(m.paint?.fill ?? "", s) >= 3)
    if (!ink && schemes.every((_, s) => !short(c, s))) continue
    // An author's colour is kept; the look's takes the first of its own that reads, else the one that reads best.
    const inks = [...(text ? ["text"] : ["edge", "strong"]), "textOnAccent", "#000000", "#ffffff"]
    const tried = look || ink ? [c, ...inks] : [c]
    const best = (s: number) => tried.reduce((a, b) => (least(b, s) > least(a, s) ? b : a))
    const picks = schemes.map((_, s) => tried.find((t) => !short(t, s)) ?? best(s))
    const s = picks.findIndex((t, s) => short(t, s))
    const [k = c, at] = [picks[s], m.part ? `/${m.part}` : ""]
    if (s >= 0 && !said.has(`${floor}${at}`)) {
      const on = grounds[reads(k, s).indexOf(least(k, s))]?.[s] ?? grounds[0]?.[s]
      const message = `${m.id} (${k}) on ${on} in ${schemes[s]} is ${least(k, s).toFixed(2)}:1, under ${floor}:1`
      problems.push({ code: "low-contrast", severity: "warning", at, message })
      said.add(`${floor}${at}`)
    }
    if (tried.length === 1) continue
    const [l = c, d = c] = [picks[0], picks.at(-1)]
    const [light, dark] = [colour(l, "light"), colour(d, "dark")]
    // Black or white in both schemes is written as itself; a pair the look has no token for, as a swatch of its own.
    const token = l === d ? l : `ink-${(light + dark).replace(/\W/g, "")}`
    if (!token.startsWith("#")) palette[token] ??= swatch(token) ?? { light, dark }
    // The mark, and for a line the marks of its part drawn just after it in its colour: a head, a shape's details.
    const swap = (x?: string) => (x === c ? token : x)
    for (let k = i; k === i || (!text && m.part !== undefined && marks[k]?.part === m.part); k++) {
      const o = marks[k]
      if (o === undefined || (k > i && (o.paint === undefined || o._tag === "Text"))) continue
      const fill = text ? token : k > i ? swap(o.paint?.fill) : o.paint?.fill
      marks[k] = { ...o, paint: { ...o.paint, fill, ...(!text && { stroke: swap(o.paint?.stroke) }) } }
    }
  }
  return [{ ...scene, marks, palette }, problems]
}

export const overlay = (scene: Scene.Scene, marks: ReadonlyArray<Mark>): Scene.Scene => ({
  ...scene,
  marks: [...scene.marks, ...marks]
})

/** A mark moved by dx, dy: through its transform when it has one, else its geometry. */
export const move = (m: Mark, dx: number, dy: number): Mark => {
  if (m.transform !== undefined) return { ...m, transform: times([1, 0, 0, 1, dx, dy], m.transform) }
  switch (m._tag) {
    case "Ellipse":
      return { ...m, cx: m.cx + dx, cy: m.cy + dy }
    case "Path":
      return { ...m, outline: { ...m.outline, points: m.outline.points.map((v, i) => v + (i % 2 === 0 ? dx : dy)) } }
    default:
      return { ...m, x: m.x + dx, y: m.y + dy }
  }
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

/** One plain number format: two decimals at most, no negative zero. */
const num = (v: number): string => String(Math.round(v * 100) / 100 || 0)

/** A link's address if it is http, https, mailto, tel or relative; otherwise none. Spaces and controls are dropped. */
export const safeHref = (href: string): string | undefined => {
  // oxlint-disable-next-line no-control-regex
  const h = href.replace(/[\u0000-\u0020\u007f]/g, "")
  return /^(https?:|mailto:|tel:|(?![a-z][a-z0-9+.-]*:))/i.test(h) ? h : undefined
}

/** Path data for an outline; a cubic whose handles lie on its chord is written as a line. */
export const pathData = ({ points: p, closed }: Scene.Outline): string => {
  const v = (i: number) => p[i] ?? 0
  let d = p.length < 2 ? "" : `M${num(v(0))} ${num(v(1))}`
  for (let i = 2; i + 5 < p.length; i += 6) {
    const [x0, y0, x1, y1] = [v(i - 2), v(i - 1), v(i + 4), v(i + 5)]
    const off = (j: number) =>
      Math.abs((x1 - x0) * (v(j + 1) - y0) - (y1 - y0) * (v(j) - x0)) > 0.01 * Math.max(1, Math.hypot(x1 - x0, y1 - y0))
    d += off(i) || off(i + 2)
      ? `C${p.slice(i, i + 6).map(num).join(" ")}`
      : `L${num(x1)} ${num(y1)}`
  }
  return closed && d !== "" ? d + "Z" : d
}
