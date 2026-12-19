/**
 * From the rig to shapes (r10 §3), as scene marks in the page's document coordinates, so the overlay, stills and
 * the geometry tests all read one drawing:
 *
 * - the body: a closed outline of exactly 48 points (R-CHAR-14), a stroke along a spine whose width varies from the
 *   head to a thinner tail (R-CHAR-13). A dot is that stroke with no length; past `LINE` radii the spine is the path
 *   it follows (an edge it traces, trimmed to the share travelled). `arrow` morphs the head into an arrowhead
 *   (R-CHAR-16). Squash and stretch along `axis`, area kept, is the library's `Scene.deform` (R-CHAR-12), and so is
 *   a lean over its feet, the same deform's skew;
 * - the face: eyes offset by `look`, lids, brows and a mouth; it fades out where the body is under 10 px thick;
 * - up to 12 pieces (split, merge, draw: R-CHAR-18).
 *
 * Two looks paint the same geometry (R-CHAR-35): ink, the library's standard look, on published pages, and pencil,
 * the same look under a muted fill and a dashed outline (`PAINT`), on a reader's edited copy. A look changes paint only.
 */
import * as Look from "effect-diagram/Look"
import * as Scene from "effect-diagram/Scene"
import * as Svg from "effect-diagram/Svg"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Number from "effect/Number"
import * as Record from "effect/Record"
import * as String from "effect/String"
import { isOutline } from "./Geometry.ts"
import { LINE, type Rig } from "./Rig.ts"
import type { State } from "./State.ts"

export type Mark = Scene.Mark

/** Whether a mark is a path, its outline its own. */
export const isPath = /*#__PURE__*/ Data.taggedEnum<Mark>().$is("Path")
export type Outline = Scene.Outline
export type LookName = "ink" | "pencil"

/** Where the body is: its head's centre in document px, its rig, and what it follows. */
export interface Body {
  readonly x: number
  readonly y: number
  readonly rig: Rig
  /** A spine in document px, head at its end (a traced edge); absent, a straight one from the axis and length. */
  readonly spine?: Outline | undefined
  /** The face's turn while rolling, in radians. */
  readonly spin?: number | undefined
  readonly opacity?: number | undefined
  /** An outline the body has become, in place of its own, and how much of its face still shows. */
  readonly outline?: Outline | undefined
  readonly face?: number | undefined
}

/** The overlay's elements, created once: every mark the character ever draws has one of these ids. */
export const ids = [
  "ch-trail",
  "ch-ghost",
  "ch-body",
  "ch-eye-l",
  "ch-eye-r",
  "ch-brow-l",
  "ch-brow-r",
  "ch-mouth",
  "ch-arrow",
  ...Array.makeBy(12, (i) => `ch-piece-${i}`)
] as const

export const POINTS = 48
// 9 points down each side and 15 round each cap: an odd cap puts its middle point on the arrow's tip.
const SIDE = 9
const CAP = 15

/** A closed outline through points, each segment straight (its controls on the chord). */
export const polygon = (pts: ReadonlyArray<number>, closed = true): Outline => {
  const out = [pts[0] ?? 0, pts[1] ?? 0]
  const n = pts.length / 2
  for (let i = 1; i <= (closed ? n : n - 1); i++) {
    const ax = pts[2 * (i - 1)] ?? 0
    const ay = pts[2 * (i - 1) + 1] ?? 0
    const bx = pts[2 * (i % n)] ?? 0
    const by = pts[2 * (i % n) + 1] ?? 0
    out.push(ax, ay, bx, by, bx, by)
  }
  return Scene.cubicOutline([{ points: out, closed }])
}

/** An outline's segment end points (its first contour's), the shape a morph reads. */
export const vertices = (o: Outline): Array<number> => {
  const p = o.contours[0]?.points ?? []
  const out = [p[0] ?? 0, p[1] ?? 0]
  for (let i = 6; i + 1 < p.length; i += 6) out.push(p[i] ?? 0, p[i + 1] ?? 0)
  return out
}

const f1 = (v: number): string => (Number.round(v, 1) || 0).toString()

/** A curve's six numbers from `i`, written out one by one: each frame writes every curve of the body. */
const curve = (p: ReadonlyArray<number>, i: number): string =>
  `C${f1(p[i]!)} ${f1(p[i + 1]!)} ${f1(p[i + 2]!)} ${f1(p[i + 3]!)} ${f1(p[i + 4]!)} ${f1(p[i + 5]!)}`

/** SVG path data with one decimal: what the overlay sets on an element each frame, and stills write. */
export const pathD = (o: Outline): string => {
  let d = ""
  for (const c of o.contours) d += contourD(c)
  return d
}

/** One contour's path data, with one decimal. */
const contourD = (o: Scene.Contour): string => {
  const p = o.points
  if (p.length < 2) return ""
  let d = `M${f1(p[0] ?? 0)} ${f1(p[1] ?? 0)}`
  for (let i = 2; i + 5 < p.length; i += 6) {
    const x0 = p[i - 2] ?? 0
    const y0 = p[i - 1] ?? 0
    const x1 = p[i + 4] ?? 0
    const y1 = p[i + 5] ?? 0
    const straight = (p[i] === x0 && p[i + 1] === y0 && p[i + 2] === x1 && p[i + 3] === y1) ||
      (p[i] === x1 && p[i + 1] === y1 && p[i + 2] === x1 && p[i + 3] === y1)
    d += straight ? `L${f1(x1)} ${f1(y1)}` : curve(p, i)
  }
  return o.closed ? `${d}Z` : d
}

/** The spine sampled tail to head: points and unit tangents. */
const spineOf = (b: Body): { readonly at: Array<number>; readonly dir: Array<number>; readonly length: number } => {
  const n = SIDE
  const at = new globalThis.Array<number>(2 * n)
  const dir = new globalThis.Array<number>(2 * n)
  if (b.spine !== undefined && (b.spine.contours[0]?.points.length ?? 0) >= 8) {
    const length = Scene.length(b.spine)
    for (let k = 0; k < n; k++) {
      const q = Scene.pointAt(b.spine, { share: k / (n - 1) })
      at[2 * k] = q.point.x
      at[2 * k + 1] = q.point.y
      dir[2 * k] = q.tangent.x
      dir[2 * k + 1] = q.tangent.y
    }
    return { at, dir, length }
  }
  const c = Math.cos(b.rig.axis)
  const s = Math.sin(b.rig.axis)
  const L = b.rig.length
  for (let k = 0; k < n; k++) {
    const back = L * (1 - k / (n - 1))
    at[2 * k] = b.x - c * back
    at[2 * k + 1] = b.y - s * back
    dir[2 * k] = c
    dir[2 * k + 1] = s
  }
  return { at, dir, length: L }
}

/** The head's cap point at `u` in [0, 1] (right side, through the front, to the left), arrow-morphed. */
const cap = (hx: number, hy: number, tx: number, ty: number, r: number, u: number, arrow: number): [number, number] => {
  const th = -Math.PI / 2 + u * Math.PI
  const cx = hx + r * (Math.cos(th) * tx - Math.sin(th) * ty)
  const cy = hy + r * (Math.cos(th) * ty + Math.sin(th) * tx)
  if (arrow <= 0) return [cx, cy]
  // The arrowhead: a base 2.5 r wide just behind the centre, its tip 1.7 r ahead, walked at the same share.
  const nx = -ty
  const ny = tx
  const corner = (
    side: number
  ): [number, number] => [hx - 0.15 * r * tx + side * 1.25 * r * nx, hy - 0.15 * r * ty + side * 1.25 * r * ny]
  const tip: [number, number] = [hx + 1.7 * r * tx, hy + 1.7 * r * ty]
  const [a, b, k] = u < 0.5 ? [corner(1), tip, u * 2] : [tip, corner(-1), (u - 0.5) * 2]
  const ax2 = a[0] + (b[0] - a[0]) * k
  const ay2 = a[1] + (b[1] - a[1]) * k
  return [cx + (ax2 - cx) * arrow, cy + (ay2 - cy) * arrow]
}

/** The body's outline: 48 points, a stroke along its spine thinning toward the tail, round or arrow at the head. */
export const bodyOutline = (b: Body): Outline => {
  const { arrow, radius: r, thinning } = b.rig
  const sp = spineOf(b)
  const stretch = Math.min(1, sp.length / (LINE * Math.max(1, r)))
  const tail = r * (1 - thinning * stretch)
  const width = (k: number) => tail + ((r - tail) * k) / (SIDE - 1)
  const pts: Array<number> = []
  for (let k = 0; k < SIDE; k++) {
    const x = sp.at[2 * k]!
    const y = sp.at[2 * k + 1]!
    const tx = sp.dir[2 * k]!
    const ty = sp.dir[2 * k + 1]!
    const w = width(k)
    pts.push(x + ty * w, y - tx * w)
  }
  const hx = sp.at[2 * SIDE - 2]!
  const hy = sp.at[2 * SIDE - 1]!
  const htx = sp.dir[2 * SIDE - 2]!
  const hty = sp.dir[2 * SIDE - 1]!
  for (let i = 1; i <= CAP; i++) pts.push(...cap(hx, hy, htx, hty, r, i / (CAP + 1), arrow))
  for (let k = SIDE - 1; k >= 0; k--) {
    const x = sp.at[2 * k]!
    const y = sp.at[2 * k + 1]!
    const tx = sp.dir[2 * k]!
    const ty = sp.dir[2 * k + 1]!
    const w = width(k)
    pts.push(x - ty * w, y + tx * w)
  }
  const qx = sp.at[0]!
  const qy = sp.at[1]!
  const qtx = sp.dir[0]!
  const qty = sp.dir[1]!
  for (let i = 1; i <= CAP; i++) pts.push(...cap(qx, qy, -qtx, -qty, tail, i / (CAP + 1), 0))
  return polygon(pts)
}

/** The head's centre: the spine's end, or the body's position. */
export const headOf = (b: Body): Scene.Point => {
  if (b.spine === undefined || (b.spine.contours[0]?.points.length ?? 0) < 8) return { x: b.x, y: b.y }
  return Scene.pointAt(b.spine, { share: 1 }).point
}

/** How thick the body is across, in px: what the face needs to show. */
export const thickness = (b: Body): number => 2 * b.rig.radius * (b.rig.squash >= 0 ? 1 / (1 + b.rig.squash) : 1)

const ellipse = (id: string, cx: number, cy: number, rx: number, ry: number, segments = 8): Scene.Path => ({
  _tag: "Path",
  id,
  role: "decoration",
  outline: Scene.outline({ _tag: "Ellipse", id, role: "decoration", cx, cy, rx, ry }, segments)
})
const line = (id: string, pts: ReadonlyArray<number>, closed = false): Scene.Path => ({
  _tag: "Path",
  id,
  role: "decoration",
  outline: polygon(pts, closed)
})

/** A dot of `radius` at a point, as a 12-segment outline: a piece. */
export const dot = (id: string, x: number, y: number, radius: number): Scene.Path =>
  ellipse(id, x, y, radius, radius, 12)

/** The face's marks, turned by `spin` about the head; none where the body is too thin to carry it. */
export const faceMarks = (b: Body): Array<Mark> => {
  const fade = Number.clamp((thickness(b) - 10) / 6, { minimum: 0, maximum: 1 }) * (b.face ?? 1)
  if (fade === 0) return []
  const { brows, lid, look, mouth, radius: r } = b.rig
  const h = headOf(b)
  const c = Math.cos(b.spin ?? 0)
  const s = Math.sin(b.spin ?? 0)
  const at = (x: number, y: number): [number, number] => [h.x + x * c - y * s, h.y + x * s + y * c]
  const lx = look.x * 0.16 * r
  const ly = look.y * 0.12 * r
  const eye = (id: string, side: number) => {
    const [x, y] = at(side * 0.34 * r + lx, -0.12 * r + ly)
    return ellipse(id, x, y, 0.12 * r, Math.max(0.015 * r, 0.17 * r * (1 - lid)))
  }
  const brow = (id: string, side: number) => {
    const y = -0.38 * r - brows.lift * 0.1 * r
    const tilt = brows.tilt * 0.08 * r * side
    return line(id, [...at(side * 0.22 * r + lx, y - tilt), ...at(side * 0.46 * r + lx, y + tilt)])
  }
  const half = 0.1 * r + 0.3 * r * mouth.width
  const bend = mouth.curve * 0.22 * r
  const open = Math.max(0, mouth.open * 0.3 * r)
  // One closed shape at every openness, so its fill is one paint that grows with its area: the lower lip runs back
  // under the upper, `open` px below it at the middle, drawing in from the corners to 0.8 of the width over the first
  // 0.4 px. Shut, it lies on the upper lip and the shape covers nothing.
  const inset = 1 - 0.2 * Math.min(1, open / 0.4)
  const lips: Array<number> = []
  for (let i = 0; i <= 6; i++) {
    const u = i / 6 - 0.5
    lips.push(...at(2 * half * u + lx * 0.5, 0.3 * r + bend * (1 - 4 * u * u)))
  }
  for (let i = 6; i >= 0; i--) {
    const u = i / 6 - 0.5
    lips.push(...at(2 * half * u * inset + lx * 0.5, 0.3 * r + (bend + open) * (1 - 4 * u * u)))
  }
  const marks: Array<Mark> = [
    eye("ch-eye-l", -1),
    eye("ch-eye-r", 1),
    brow("ch-brow-l", -1),
    brow("ch-brow-r", 1),
    line("ch-mouth", lips, true)
  ]
  return fade >= 1 ? marks : fade < 0.01 ? [] : Array.map(marks, (m) => ({ ...m, paint: { opacity: fade } }))
}

/** The pieces the rig holds, each a dot. */
export const pieceMarks = (b: Body): Array<Mark> =>
  Array.map(b.rig.pieces.slice(0, 12), (p, i) => dot(`ch-piece-${i}`, p.x, p.y, p.radius))

/** What a squash or a lean deforms: the body and its face. */
const SHAPED = ["ch-body", "ch-eye-l", "ch-eye-r", "ch-brow-l", "ch-brow-r", "ch-mouth"]

/**
 * The body, its face and pieces, then `extra` (a trail, a ghost, an arrow), squashed along the rig's axis about
 * the body's contact point by the library's deform, area kept by `keepArea`, then leant over its feet by the same
 * deform's skew: its base stays where it stands and its head goes over.
 */
export const marks = (b: Body, extra: ReadonlyArray<Mark> = []): ReadonlyArray<Mark> => {
  const body: Mark = { _tag: "Path", id: "ch-body", role: "decoration", outline: b.outline ?? bodyOutline(b) }
  const own = [
    b.opacity === undefined || b.opacity >= 1 ? body : { ...body, paint: { opacity: b.opacity } },
    ...faceMarks(b)
  ]
  const all = [
    ...Array.filter(extra, (m) => m.id === "ch-trail" || m.id === "ch-ghost"),
    ...own,
    ...pieceMarks(b),
    ...Array.filter(extra, (m) => m.id !== "ch-trail" && m.id !== "ch-ghost")
  ]
  const squash = b.rig.squash
  const lean = b.rig.lean
  if (Math.abs(squash) < 1e-4 && Math.abs(lean) < 1e-4) return all
  const h = headOf(b)
  const deg = (b.rig.axis * 180) / Math.PI
  const base = { x: h.x, y: h.y + b.rig.radius }
  const scene: Scene.Scene = { ...Scene.empty(0, 0), marks: all }
  // Squash sits on what it lands on: the origin is the body's low point along the axis.
  const squashed = Math.abs(squash) < 1e-4 ? scene : Scene.deform(scene, SHAPED, {
    origin: squash < 0 ? base : h,
    angle: squash < 0 ? 90 : deg,
    scale: 1 + squash,
    keep: b.rig.keepArea
  })
  // A skew along the ground: each point goes over by its height above the base, so + leans the head right.
  const leant = Math.abs(lean) < 1e-4
    ? squashed
    : Scene.deform(squashed, SHAPED, { origin: base, angle: 0, scale: 1, keep: 1, skew: (-lean * 180) / Math.PI })
  return leant.marks
}

// FROM THE STATE ---------------------------------------------------------------------------------------------------

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t
const unit = (v: number): number => Number.clamp(v, { minimum: 0, maximum: 1 })

/**
 * A part's outline as the body's own points: 48, evenly along it, clockwise on the page from its rightmost, as the
 * body's run, so a morph between them turns neither way.
 */
export const resample = (o: Outline): Array<number> => {
  const pts = Array.makeBy(POINTS, (i) => Scene.pointAt(o, { share: i / POINTS }).point)
  let area = 0
  for (let i = 0; i < POINTS; i++) {
    const a = pts[i]!
    const b = pts[(i + 1) % POINTS]!
    area += a.x * b.y - b.x * a.y
  }
  const turned = area < 0 ? Array.reverse(pts) : pts
  const start = Array.reduce(turned, 0, (best, p, i) => (p.x > turned[best]!.x ? i : best))
  return Array.flatMap([...turned.slice(start), ...turned.slice(0, start)], (p) => [p.x, p.y])
}

/** The character's marks in a state: its body (on the line it runs along, or become a shape) or its pieces. */
export const marksOf = (s: State): ReadonlyArray<Mark> => {
  const talk = unit(s.body.talk)
  const rig: Rig = {
    radius: s.body.radius,
    squash: s.body.squash,
    axis: (s.body.axis * Math.PI) / 180,
    lean: (s.body.lean * Math.PI) / 180,
    keepArea: 1,
    length: Math.max(0, s.body.length),
    thinning: s.body.thinning,
    arrow: unit(s.body.arrow),
    look: s.body.look,
    lid: lerp(s.face.lid, 1, unit(s.body.blink)),
    brows: s.face.brows,
    mouth: {
      open: lerp(s.face.mouth.open, s.body.jaw, talk),
      curve: lerp(s.face.mouth.curve, 0.3, talk),
      width: lerp(s.face.mouth.width, 0.55, talk)
    },
    pieces: s.apart > 0
      ? Array.map(s.pieces, (p, i) => ({
        id: `ch-piece-${i}`,
        x: lerp(s.at.x, p.x, s.apart),
        y: lerp(s.at.y, p.y, s.apart),
        radius: lerp(s.body.radius, 7, s.apart)
      }))
      : []
  }
  const opacity = unit(s.body.opacity)
  if (s.apart > 0) {
    const ps = pieceMarks({ x: s.at.x, y: s.at.y, rig })
    return opacity >= 1 ? ps : Array.map(ps, (m) => ({ ...m, paint: { opacity } }))
  }
  const path: Outline = Scene.cubicOutline([{ points: s.path, closed: false }])
  const riding = isOutline(s.path)
  const head = riding ? Scene.pointAt(path, { share: unit(s.head) }).point : s.at
  const morph = s.shape.length === 2 * POINTS ? unit(s.morph) : 0
  const b: Body = {
    x: head.x,
    y: head.y,
    rig,
    spine: riding && s.head - s.tail > 0.002 ? Scene.trim(path, unit(s.tail), unit(s.head)) : undefined,
    spin: s.body.spin,
    opacity,
    face: (1 - morph) * opacity
  }
  const own = vertices(bodyOutline(b))
  const trail: ReadonlyArray<Mark> = riding && s.trail > 0.01
    ? [{
      _tag: "Path",
      id: "ch-trail",
      role: "decoration",
      outline: Scene.trim(path, 0, Math.max(0.002, unit(s.head))),
      ...(s.trail >= 1 ? {} : { paint: { opacity: unit(s.trail) } })
    }]
    : []
  return marks(
    morph === 0 ? b : { ...b, outline: polygon(Array.makeBy(2 * POINTS, (i) => lerp(own[i]!, s.shape[i]!, morph))) },
    trail
  )
}

/** A scene of marks, as large as they reach. */
export const scene = (ms: ReadonlyArray<Mark>): Scene.Scene => {
  const b = Scene.bounds(ms)
  return {
    ...Scene.empty(Math.ceil(Math.max(1, b.x + b.width + 40)), Math.ceil(Math.max(1, b.y + b.height + 40))),
    marks: ms
  }
}

/** A mark's drawn outline as path data, its transform baked in: what the overlay sets on its element each frame. */
export const drawnD = (m: Mark): string => {
  const o = isPath(m) ? m.outline : Scene.outline(m)
  const t = m.transform
  if (t === undefined) return pathD(o)
  const contours = Array.map(o.contours, ({ closed, points: p }) => {
    const out = new globalThis.Array<number>(p.length)
    for (let i = 0; i + 1 < p.length; i += 2) {
      out[i] = t[0] * p[i]! + t[2] * p[i + 1]! + t[4]
      out[i + 1] = t[1] * p[i]! + t[3] * p[i + 1]! + t[5]
    }
    return { points: out, closed }
  })
  return pathD(Scene.cubicOutline(contours, o.fillRule))
}

/** A mark's points with its transform applied: what is drawn. */
export const drawnPoints = (m: Mark): Array<number> => {
  const o = isPath(m) ? m.outline : Scene.outline(m)
  const v = vertices(o)
  const t = m.transform
  if (t === undefined) return v
  const out = new globalThis.Array<number>(v.length)
  for (let i = 0; i + 1 < v.length; i += 2) {
    const x = v[i] ?? 0
    const y = v[i + 1] ?? 0
    out[i] = t[0] * x + t[2] * y + t[4]
    out[i + 1] = t[1] * x + t[3] * y + t[5]
  }
  return out
}

/** The centre of a drawn mark's points' box: where the body is, measured on what is drawn. */
export const centreOf = (m: Mark): Scene.Point => {
  const p = drawnPoints(m)
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (let i = 0; i + 1 < p.length; i += 2) {
    x0 = Math.min(x0, p[i]!)
    x1 = Math.max(x1, p[i]!)
    y0 = Math.min(y0, p[i + 1]!)
    y1 = Math.max(y1, p[i + 1]!)
  }
  return { x: (x0 + x1) / 2, y: (y0 + y1) / 2 }
}

// LOOKS --------------------------------------------------------------------------------------------------------------

/** The two looks: the library's standard look, as ink and, renamed, as pencil; `PAINT` tells them apart. */
export const looks: Readonly<Record<LookName, Look.Look>> = {
  ink: Look.standard,
  pencil: { ...Look.standard, name: "pencil" }
}

const PAINT: Readonly<Record<LookName, Readonly<Record<string, Scene.Paint>>>> = {
  ink: {
    body: { fill: "accent", stroke: "accentText", strokeWidth: 1.5 },
    face: { fill: "textOnAccent", stroke: "textOnAccent", strokeWidth: 1.6 },
    piece: { fill: "accent", stroke: "accentText", strokeWidth: 1 },
    trail: { stroke: "accentLine", strokeWidth: 3 },
    ghost: { fill: "accentTint", stroke: "accent", strokeWidth: 2 },
    arrow: { fill: "accent" }
  },
  pencil: {
    body: { fill: "subtle", stroke: "text", strokeWidth: 1.4, dash: [7, 1.5] },
    face: { fill: "text", stroke: "text", strokeWidth: 1.4 },
    piece: { fill: "subtle", stroke: "text", strokeWidth: 1.2, dash: [5, 1.5] },
    trail: { stroke: "text2", strokeWidth: 2, dash: [6, 2] },
    ghost: { fill: "muted", stroke: "text2", strokeWidth: 1.5, dash: [4, 2] },
    arrow: { fill: "text2" }
  }
}

/** Which paint a mark takes, by its id. */
export const role = (id: string): string =>
  id === "ch-body"
    ? "body"
    : String.startsWith(id, "ch-piece")
    ? "piece"
    : id === "ch-trail"
    ? "trail"
    : id === "ch-ghost"
    ? "ghost"
    : id === "ch-arrow"
    ? "arrow"
    : "face"

/** Marks painted in a look: positions untouched, so a script plays the same in both. */
export const paint = (ms: ReadonlyArray<Mark>, look: LookName): Array<Mark> =>
  Array.map(ms, (m) => {
    const p = PAINT[look][role(m.id)] ?? {}
    const open = isPath(m) && Array.every(m.outline.contours, (c) => !c.closed)
    const fill = open ? "none" : p.fill
    return { ...m, paint: { ...p, fill, ...(m.paint?.opacity === undefined ? {} : { opacity: m.paint.opacity }) } }
  })

/** A still of the character: its marks in a look, on a scene of the page's size, painted by the library. */
export const still = (ms: ReadonlyArray<Mark>, look: LookName, width: number, height: number): Scene.Scene =>
  Scene.repaint({ ...Scene.empty(width, height), type: "character", marks: paint(ms, look) }, looks[look])

/** The SVG of a still: `Svg.write`, so stills compare byte for byte. */
export const stillSvg = (ms: ReadonlyArray<Mark>, look: LookName, width: number, height: number): string =>
  Svg.write(still(ms, look, width, height), { idPrefix: "ch-" })

/** A dash pattern as CSS writes it: its lengths, space-separated. */
const dashes = (dash: ReadonlyArray<number>): string => Array.join(Array.map(dash, (n) => globalThis.String(n)), " ")

/**
 * The overlay's stylesheet for a look: the look's palette as custom properties (`Svg.toCss`, both schemes by the
 * OS), and each element's paint by its role.
 */
export const overlayCss = (look: LookName): string => {
  const sample = still(Array.map(ids, (id) => dot(id, 0, 0, 1)), look, 1, 1)
  const vars = Svg.toCss(sample.palette, "auto", `.ch-${look}`)
  const rules = Array.map(
    Record.toEntries(PAINT[look]),
    ([name, p]) =>
      `.ch-${look} .ch-${name}{fill:${p.fill === undefined ? "none" : `var(--ed-${p.fill})`};stroke:${
        p.stroke === undefined ? "none" : `var(--ed-${p.stroke})`
      };stroke-width:${p.strokeWidth ?? 0}${p.dash === undefined ? "" : `;stroke-dasharray:${dashes(p.dash)}`}}`
  )
  return vars + Array.join(rules, "") + `.ch-${look} .ch-face.ch-open{fill:none}`
}
