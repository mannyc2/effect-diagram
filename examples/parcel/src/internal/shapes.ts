/**
 * The kit's geometry (Shapes.ts), as plain arithmetic: a point of the box bent, tipped, turned and seen in
 * perspective, and the outlines its parts are drawn from, as the kit's path segments. Every outline has the same
 * segments in every pose, as the kit's had.
 */
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"

/** A point of the picture, y down. */
export interface Point {
  readonly x: number
  readonly y: number
}

/** A point of the body, in pixels from its middle: x to its right, y up, z toward the eye. */
export interface V3 {
  readonly x: number
  readonly y: number
  readonly z: number
}

/** A path's segment, as the kit's pictures had them: a move, a line, a cubic or a close. */
export type Segment =
  | readonly ["M", number, number]
  | readonly ["L", number, number]
  | readonly ["C", number, number, number, number, number, number]
  | readonly ["Z"]

/** A path: one or more runs, each from a move. */
export type Segments = ReadonlyArray<Segment>

/**
 * How a box is bent, and its half-sizes: `rack` slides its top over its base by that share of its half-width; `bulge`
 * bows its side panels out most at their middles; `sag` drops the middle of its top edge by a share of its
 * half-height, or lifts it where it is less than 0.
 */
export interface Bend {
  readonly rack: number
  readonly bulge: number
  readonly sag: number
  readonly hw: number
  readonly hh: number
  readonly hd: number
}

/**
 * How the body is seen: turned by `yaw`, looked down on by `pitch`, leaning by `lean`, each about its foot, which
 * stands on the ground at `cx` across and `ground` down, lifted by `lift` pixels. `foot` is how far below the body's
 * middle its foot is, and the eye looks from `mid` pixels over the foot, `focal` pixels away. `tip`, before all of
 * them, turns the body as `lean` does but about the edge of its foot at `pivot` across, so that edge stays put.
 * `bend`, before even that, bends the box.
 */
export interface View {
  readonly yaw: number
  readonly pitch: number
  readonly lean: number
  readonly foot: number
  readonly mid: number
  readonly lift: number
  readonly cx: number
  readonly ground: number
  readonly focal: number
  readonly tip: number
  readonly pivot: number
  readonly bend: Bend
}

const unitClamp = (n: number): number => Number.clamp(n, { minimum: 0, maximum: 1 })

/** A point of the box bent: racked by its height, bowed out by its place on its panel, sagged by its place across. */
const bent = (view: View, p: V3): V3 => {
  const b = view.bend
  if (b.rack === 0 && b.bulge === 0 && b.sag === 0) return p
  const rise = (p.y - view.foot) / Math.max(1e-9, 2 * b.hh)
  // A rack goes on above the top, as a flap standing on it leans with it; a bow and a sag stop at the top.
  const up = unitClamp(rise)
  const across = p.x / Math.max(1e-9, b.hw)
  const deep = p.z / Math.max(1e-9, b.hd)
  // A panel bows most at its middle and not at all at its edges: across the side panels by height and depth.
  const belly = Math.max(0, 1 - (2 * up - 1) * (2 * up - 1))
  const x = p.x * (1 + b.bulge * 0.16 * belly * Math.max(0, 1 - deep * deep * 0.5)) + b.rack * b.hw * rise
  const z = p.z * (1 + b.bulge * 0.1 * belly)
  const y = p.y - b.sag * 0.16 * b.hh * Math.max(0, 1 - across * across) * up * up
  return { x, y, z }
}

const add = (a: V3, b: V3): V3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z })
const times = (a: V3, k: number): V3 => ({ x: a.x * k, y: a.y * k, z: a.z * k })

/** A direction tipped as the body is, in its own plane, the way `lean` turns it. */
const tipDirection = (tip: number, d: V3): V3 => {
  if (tip === 0) return d
  const ct = Math.cos(tip)
  const st = Math.sin(tip)
  return { x: d.x * ct - d.y * st, y: d.x * st + d.y * ct, z: d.z }
}

/** A point of the body tipped about the edge of its foot, `pivot` across and `foot` down, which stays put. */
const tipPoint = (view: View, p: V3): V3 => {
  if (view.tip === 0) return p
  const d = tipDirection(view.tip, { x: p.x - view.pivot, y: p.y - view.foot, z: p.z })
  return { x: d.x + view.pivot, y: d.y + view.foot, z: d.z }
}

/** A direction leaning, then turned, then seen from above. */
const spin = (view: View, p: V3): V3 => {
  const cl = Math.cos(view.lean)
  const sl = Math.sin(view.lean)
  const x1 = p.x * cl - p.y * sl
  const y1 = p.x * sl + p.y * cl
  const cy = Math.cos(view.yaw)
  const sy = Math.sin(view.yaw)
  const x2 = x1 * cy - p.z * sy
  const z2 = x1 * sy + p.z * cy
  const cp = Math.cos(view.pitch)
  const sp = Math.sin(view.pitch)
  return { x: x2, y: y1 * cp - z2 * sp, z: y1 * sp + z2 * cp }
}

/** A direction turned as the body is: tipped, leaning, then turned, then seen from above. */
const rotate = (view: View, d: V3): V3 => spin(view, tipDirection(view.tip, d))

/** A body point as the eye sees it, before perspective: tipped about its foot's edge, leaning about its middle. */
export const turned = (view: View, p: V3): V3 => {
  const at = tipPoint(view, bent(view, p))
  const q = spin(view, { x: at.x, y: at.y - view.foot, z: at.z })
  return { x: q.x, y: q.y + view.foot, z: q.z }
}

/** Where a turned point lands on the picture. */
export const onPicture = (view: View, q: V3): Point => {
  const f = view.focal / Math.max(view.focal * 0.2, view.focal - q.z)
  return { x: view.cx + q.x * f, y: view.ground - view.lift - view.mid - (q.y - view.foot - view.mid) * f }
}

/** Where a point of the body lands on the picture. */
export const project = (view: View, p: V3): Point => onPicture(view, turned(view, p))

/** A flat face of the body: its middle, and its two half-axes, the first across and the second up. */
export interface Plane {
  readonly center: V3
  readonly u: V3
  readonly v: V3
}

const cross = (a: V3, b: V3): V3 => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x })

/**
 * How much of a face the eye sees, from 0 edge-on or turned away to 1, eased over the last few degrees so a face
 * fades as it turns away and doesn't blink out.
 */
export const facing = (view: View, plane: Plane): number => {
  const center = turned(view, plane.center)
  const normal = rotate(view, cross(plane.u, plane.v))
  const toEye = { x: -center.x, y: view.foot + view.mid - center.y, z: view.focal - center.z }
  const length = Math.hypot(normal.x, normal.y, normal.z) * Math.hypot(toEye.x, toEye.y, toEye.z)
  const dot = normal.x * toEye.x + normal.y * toEye.y + normal.z * toEye.z
  const cosine = Option.getOrElse(Number.divide(dot, length), () => 0)
  return unitClamp(cosine / 0.06)
}

const unit = (a: V3): V3 => {
  const length = Math.hypot(a.x, a.y, a.z)
  return length === 0 ? a : times(a, 1 / length)
}

/** A point on a face, `x` pixels across and `y` up from its middle, on the picture. */
export const onPlane = (view: View, plane: Plane) => {
  const across = unit(plane.u)
  const up = unit(plane.v)
  return (point: Point): Point => project(view, add(plane.center, add(times(across, point.x), times(up, point.y))))
}

/** Each point of a path moved by a function. */
export const mapped = (segments: Segments, f: (point: Point) => Point): Segments =>
  Array.map(segments, (segment): Segment => {
    switch (segment[0]) {
      case "M":
      case "L": {
        const p = f({ x: segment[1], y: segment[2] })
        return [segment[0], p.x, p.y]
      }
      case "C": {
        const a = f({ x: segment[1], y: segment[2] })
        const b = f({ x: segment[3], y: segment[4] })
        const c = f({ x: segment[5], y: segment[6] })
        return ["C", a.x, a.y, b.x, b.y, c.x, c.y]
      }
      case "Z":
        return segment
    }
  })

/** How far a cubic's handles reach to draw a quarter of a circle. */
const KAPPA = 0.5523

/** A side of a rounded rectangle, from one point to another, bowed out along `normal` by `out` handles. */
const side = (from: Point, to: Point, normal: Point, out: number): Segment => [
  "C",
  from.x + (to.x - from.x) / 3 + normal.x * out,
  from.y + (to.y - from.y) / 3 + normal.y * out,
  from.x + ((to.x - from.x) * 2) / 3 + normal.x * out,
  from.y + ((to.y - from.y) * 2) / 3 + normal.y * out,
  to.x,
  to.y
]

/** A corner: its handles run along the sides it joins, first along the side it leaves, then the side it meets. */
const corner = (from: Point, to: Point, inX: boolean): Segment => {
  const c1 = inX
    ? { x: from.x + (to.x - from.x) * KAPPA, y: from.y }
    : { x: from.x, y: from.y + (to.y - from.y) * KAPPA }
  const c2 = inX ? { x: to.x, y: to.y + (from.y - to.y) * KAPPA } : { x: to.x + (from.x - to.x) * KAPPA, y: to.y }
  return ["C", c1.x, c1.y, c2.x, c2.y, to.x, to.y]
}

/**
 * A rectangle `a` across and `b` up from its middle, each corner rounded by its own radius, each side bowed out by
 * `bow`, as ten segments: a move, four sides and four corners, and a close. In local coordinates, y up.
 */
export const roundedRect = (
  a: number,
  b: number,
  radii: readonly [number, number, number, number],
  bow: number
): Segments => {
  const limit = Math.min(a, b)
  const held = (radius: number): number => Number.clamp(radius, { minimum: 0, maximum: limit })
  const tl = held(radii[0])
  const tr = held(radii[1])
  const br = held(radii[2])
  const bl = held(radii[3])
  // A cubic's middle sits three quarters of the way to its handles, so a bow of h needs handles h / 0.75 out.
  const out = bow / 0.75
  const p = {
    topL: { x: -a + tl, y: b },
    topR: { x: a - tr, y: b },
    rightT: { x: a, y: b - tr },
    rightB: { x: a, y: -b + br },
    bottomR: { x: a - br, y: -b },
    bottomL: { x: -a + bl, y: -b },
    leftB: { x: -a, y: -b + bl },
    leftT: { x: -a, y: b - tl }
  }
  return [
    ["M", p.topL.x, p.topL.y],
    side(p.topL, p.topR, { x: 0, y: 1 }, out),
    corner(p.topR, p.rightT, true),
    side(p.rightT, p.rightB, { x: 1, y: 0 }, out),
    corner(p.rightB, p.bottomR, false),
    side(p.bottomR, p.bottomL, { x: 0, y: -1 }, out),
    corner(p.bottomL, p.leftB, true),
    side(p.leftB, p.leftT, { x: -1, y: 0 }, out),
    corner(p.leftT, p.topL, false),
    ["Z"]
  ]
}

/** An ellipse about a point as six segments: a move, four quarters and a close. */
export const ellipse = (center: Point, rx: number, ry: number): Segments => {
  const { x, y } = center
  const kx = rx * KAPPA
  const ky = ry * KAPPA
  return [
    ["M", x + rx, y],
    ["C", x + rx, y + ky, x + kx, y + ry, x, y + ry],
    ["C", x - kx, y + ry, x - rx, y + ky, x - rx, y],
    ["C", x - rx, y - ky, x - kx, y - ry, x, y - ry],
    ["C", x + kx, y - ry, x + rx, y - ky, x + rx, y],
    ["Z"]
  ]
}

/**
 * A rod from one point to another with round ends `radius` wide, as eight segments: a move, a side, the far end in
 * two quarters, the other side, the near end in two quarters, and a close.
 */
export const capsule = (from: Point, to: Point, radius: number): Segments => {
  const length = Math.hypot(to.x - from.x, to.y - from.y)
  const d = length < 1e-6 ? { x: 1, y: 0 } : { x: (to.x - from.x) / length, y: (to.y - from.y) / length }
  const n = { x: -d.y, y: d.x }
  const r = radius
  const k = r * KAPPA
  const at = (base: Point, alongN: number, alongD: number): readonly [number, number] => [
    base.x + n.x * alongN + d.x * alongD,
    base.y + n.y * alongN + d.y * alongD
  ]
  return [
    ["M", ...at(from, r, 0)],
    ["L", ...at(to, r, 0)],
    ["C", ...at(to, r, k), ...at(to, k, r), ...at(to, 0, r)],
    ["C", ...at(to, -k, r), ...at(to, -r, k), ...at(to, -r, 0)],
    ["L", ...at(from, -r, 0)],
    ["C", ...at(from, -r, -k), ...at(from, -k, -r), ...at(from, 0, -r)],
    ["C", ...at(from, k, -r), ...at(from, r, -k), ...at(from, r, 0)],
    ["Z"]
  ]
}

/** A mouth's lips: its half-width drawn in by `round`, its corners lifted by `smile`, its middle's dip and its drop. */
const lips = (center: Point, half: number, smile: number, open: number, round: number) => {
  const w = half * (1 - 0.5 * round)
  const corners = center.y + smile * half * 0.32
  const dip = corners - smile * half * 0.62 + open * half * 0.12
  const drop = open * half * (0.95 + 0.7 * round)
  const reach = w * (0.55 + 0.4 * round)
  return { w, corners, dip, drop, reach }
}

/** The two lips about a point, the lower `drop` under the upper: a move, the upper lip, the lower lip back, a close. */
const lipsPath = (center: Point, w: number, corners: number, dip: number, drop: number, reach: number): Segments => [
  ["M", center.x - w, corners],
  ["C", center.x - reach, dip, center.x + reach, dip, center.x + w, corners],
  ["C", center.x + reach, dip - drop, center.x - reach, dip - drop, center.x - w, corners],
  ["Z"]
]

/**
 * A mouth `half` wide each way about a point, as four segments. Shut, the two lips are one line. `smile` lifts its
 * corners, `open` drops the lower lip, and `round` draws it in toward an O.
 */
export const mouth = (center: Point, half: number, smile: number, open: number, round: number): Segments => {
  const l = lips(center, half, smile, open, round)
  return lipsPath(center, l.w, l.corners, l.dip, l.drop, l.reach)
}

/**
 * The upper teeth inside a mouth drawn by `mouth` with the same numbers: the upper lip again, and a lower edge
 * `depth` of the way down to the lower lip, so the teeth never reach outside the mouth.
 */
export const teeth = (
  center: Point,
  half: number,
  smile: number,
  open: number,
  round: number,
  depth: number
): Segments => {
  const l = lips(center, half, smile, open, round)
  return lipsPath(center, l.w, l.corners, l.dip, l.drop * unitClamp(depth), l.reach)
}
