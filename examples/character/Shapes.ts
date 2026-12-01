/**
 * The character's geometry, as plain arithmetic: a point of the box turned and seen in perspective, and the outlines
 * its parts are drawn from. Every outline has the same segments in every pose, so two drawings of a character blend
 * mark by mark, and a change of pose tweens with no work of its own.
 *
 * @since 0.1.0
 */
import type { Mark } from "../../src/index.ts"

/**
 * A point of the body, in pixels from its middle: x to its right, y up, z toward the eye.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type V3 = Readonly<{ x: number; y: number; z: number }>

/**
 * How the body is seen: turned by `yaw`, looked down on by `pitch`, leaning by `lean`, each about its foot, which
 * stands on the ground at `cx` across and `ground` down, lifted by `lift` pixels. `foot` is how far below the body's
 * middle its foot is, and the eye looks from `mid` pixels over the foot, `focal` pixels away. `tip`, before all of
 * them, turns the body as `lean` does but about the edge of its foot at `pivot` across, so that edge stays put.
 * `bend`, before even that, bends the box as a box bends: its top slid over its base, its panels bowed out, its top
 * edge sagged.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type View = Readonly<{
  yaw: number
  pitch: number
  lean: number
  foot: number
  mid: number
  lift: number
  cx: number
  ground: number
  focal: number
  tip?: number | undefined
  pivot?: number | undefined
  bend?: Bend | undefined
}>

/**
 * How a box is bent, and its half-sizes: `rack` slides its top over its base by that share of its half-width; `bulge`
 * bows its side panels out most at their middles, as cardboard under a load does, its corners staying where they are;
 * `sag` drops the middle of its top edge by a share of its half-height, or lifts it where it is less than 0.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Bend = Readonly<{ rack: number; bulge: number; sag: number; hw: number; hh: number; hd: number }>

/** A point of the box bent: racked by its height, bowed out by its place on its panel, and sagged by its place across the top. */
const bent = (view: View, p: V3): V3 => {
  const b = view.bend
  if (b === undefined || (b.rack === 0 && b.bulge === 0 && b.sag === 0)) return p
  const rise = (p.y - view.foot) / Math.max(1e-9, 2 * b.hh)
  // A rack goes on above the top, as a flap standing on it leans with it; a bow and a sag stop at the top.
  const up = Math.max(0, Math.min(1, rise))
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
  const [ct, st] = [Math.cos(tip), Math.sin(tip)]
  return { x: d.x * ct - d.y * st, y: d.x * st + d.y * ct, z: d.z }
}

/** A point of the body tipped about the edge of its foot, `pivot` across and `foot` down, which stays put. */
const tipPoint = (view: View, p: V3): V3 => {
  const tip = view.tip ?? 0
  if (tip === 0) return p
  const pivot = view.pivot ?? 0
  const d = tipDirection(tip, { x: p.x - pivot, y: p.y - view.foot, z: p.z })
  return { x: d.x + pivot, y: d.y + view.foot, z: d.z }
}

/** A direction leaning, then turned, then seen from above. */
const spin = (view: View, p: V3): V3 => {
  const [cl, sl] = [Math.cos(view.lean), Math.sin(view.lean)]
  const x1 = p.x * cl - p.y * sl
  const y1 = p.x * sl + p.y * cl
  const [cy, sy] = [Math.cos(view.yaw), Math.sin(view.yaw)]
  const x2 = x1 * cy - p.z * sy
  const z2 = x1 * sy + p.z * cy
  const [cp, sp] = [Math.cos(view.pitch), Math.sin(view.pitch)]
  return { x: x2, y: y1 * cp - z2 * sp, z: y1 * sp + z2 * cp }
}

/** A direction turned as the body is: tipped, leaning, then turned, then seen from above. */
const rotate = (view: View, d: V3): V3 => spin(view, tipDirection(view.tip ?? 0, d))

/**
 * A point of the body as the eye sees it, before perspective: it tips about the edge of its foot and leans about the
 * foot's middle, so the foot stays put.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const turned = (view: View, p: V3): V3 => {
  const at = tipPoint(view, bent(view, p))
  const q = spin(view, { x: at.x, y: at.y - view.foot, z: at.z })
  return { x: q.x, y: q.y + view.foot, z: q.z }
}

/**
 * Where a turned point lands on the picture.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const onPicture = (view: View, q: V3): Mark.Point => {
  const f = view.focal / Math.max(view.focal * 0.2, view.focal - q.z)
  return { x: view.cx + q.x * f, y: view.ground - view.lift - view.mid - (q.y - view.foot - view.mid) * f }
}

/**
 * Where a point of the body lands on the picture.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const project = (view: View, p: V3): Mark.Point => onPicture(view, turned(view, p))

/**
 * A flat face of the body: its middle, and its two half-axes, the first across and the second up.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Plane = Readonly<{ center: V3; u: V3; v: V3 }>

/**
 * How much of a face the eye sees, from 0 edge-on or turned away to 1, eased over the last few degrees so a face
 * fades as it turns away and doesn't blink out.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const facing = (view: View, plane: Plane): number => {
  const center = turned(view, plane.center)
  const normal = rotate(view, cross(plane.u, plane.v))
  const toEye = { x: -center.x, y: view.foot + view.mid - center.y, z: view.focal - center.z }
  const length = Math.hypot(normal.x, normal.y, normal.z) * Math.hypot(toEye.x, toEye.y, toEye.z)
  const cosine = length === 0 ? 0 : (normal.x * toEye.x + normal.y * toEye.y + normal.z * toEye.z) / length
  return Math.max(0, Math.min(1, cosine / 0.06))
}

const cross = (a: V3, b: V3): V3 => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x })

/**
 * A point on a face, `s` pixels across and `t` up from its middle, on the picture.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const onPlane = (view: View, plane: Plane) => {
  const across = unit(plane.u)
  const up = unit(plane.v)
  return (point: Mark.Point): Mark.Point => project(view, add(plane.center, add(times(across, point.x), times(up, point.y))))
}

const unit = (a: V3): V3 => {
  const length = Math.hypot(a.x, a.y, a.z)
  return length === 0 ? a : times(a, 1 / length)
}

/**
 * Each point of a path moved by a function.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const mapped = (segments: ReadonlyArray<Mark.Segment>, f: (point: Mark.Point) => Mark.Point): ReadonlyArray<Mark.Segment> =>
  segments.map((segment): Mark.Segment => {
    switch (segment[0]) {
      case "M":
      case "L": {
        const p = f({ x: segment[1], y: segment[2] })
        return [segment[0], p.x, p.y]
      }
      case "C": {
        const [a, b, c] = [f({ x: segment[1], y: segment[2] }), f({ x: segment[3], y: segment[4] }), f({ x: segment[5], y: segment[6] })]
        return ["C", a.x, a.y, b.x, b.y, c.x, c.y]
      }
      case "Z":
        return segment
    }
  })

/** How far a cubic's handles reach to draw a quarter of a circle. */
const KAPPA = 0.5523

/**
 * A rectangle `a` across and `b` up from its middle, each corner rounded by its own radius, each side bowed out by
 * `bow`, as ten segments: a move, four sides and four corners, and a close. In local coordinates, y up.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const roundedRect = (a: number, b: number, radii: readonly [number, number, number, number], bow: number): ReadonlyArray<Mark.Segment> => {
  const limit = Math.min(a, b)
  const held = (radius: number): number => Math.max(0, Math.min(limit, radius))
  const [tl, tr, br, bl] = [held(radii[0]), held(radii[1]), held(radii[2]), held(radii[3])]
  // A cubic's middle sits three quarters of the way to its handles, so a bow of h needs handles h / 0.75 out.
  const out = bow / 0.75
  const side = (from: Mark.Point, to: Mark.Point, normal: Mark.Point): Mark.Segment => [
    "C",
    from.x + (to.x - from.x) / 3 + normal.x * out,
    from.y + (to.y - from.y) / 3 + normal.y * out,
    from.x + ((to.x - from.x) * 2) / 3 + normal.x * out,
    from.y + ((to.y - from.y) * 2) / 3 + normal.y * out,
    to.x,
    to.y
  ]
  const corner = (from: Mark.Point, to: Mark.Point, inX: boolean): Mark.Segment => {
    // The handles run along the sides the corner joins: first along the side it leaves, then the side it meets.
    const c1 = inX ? { x: from.x + (to.x - from.x) * KAPPA, y: from.y } : { x: from.x, y: from.y + (to.y - from.y) * KAPPA }
    const c2 = inX ? { x: to.x, y: to.y + (from.y - to.y) * KAPPA } : { x: to.x + (from.x - to.x) * KAPPA, y: to.y }
    return ["C", c1.x, c1.y, c2.x, c2.y, to.x, to.y]
  }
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
    side(p.topL, p.topR, { x: 0, y: 1 }),
    corner(p.topR, p.rightT, true),
    side(p.rightT, p.rightB, { x: 1, y: 0 }),
    corner(p.rightB, p.bottomR, false),
    side(p.bottomR, p.bottomL, { x: 0, y: -1 }),
    corner(p.bottomL, p.leftB, true),
    side(p.leftB, p.leftT, { x: -1, y: 0 }),
    corner(p.leftT, p.topL, false),
    ["Z"]
  ]
}

/**
 * An ellipse about a point as six segments: a move, four quarters and a close.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const ellipse = (center: Mark.Point, rx: number, ry: number): ReadonlyArray<Mark.Segment> => {
  const { x, y } = center
  const [kx, ky] = [rx * KAPPA, ry * KAPPA]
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
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const capsule = (from: Mark.Point, to: Mark.Point, radius: number): ReadonlyArray<Mark.Segment> => {
  const length = Math.hypot(to.x - from.x, to.y - from.y)
  const d = length < 1e-6 ? { x: 1, y: 0 } : { x: (to.x - from.x) / length, y: (to.y - from.y) / length }
  const n = { x: -d.y, y: d.x }
  const r = radius
  const k = r * KAPPA
  const at = (base: Mark.Point, alongN: number, alongD: number): readonly [number, number] => [base.x + n.x * alongN + d.x * alongD, base.y + n.y * alongN + d.y * alongD]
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

/**
 * A mouth `half` wide each way about a point, as four segments: a move, the upper lip, the lower lip back, and a
 * close. Shut, the two lips are one line. `smile` lifts its corners, `open` drops the lower lip, and `round` draws it
 * in toward an O.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const mouth = (center: Mark.Point, half: number, smile: number, open: number, round: number): ReadonlyArray<Mark.Segment> => {
  const w = half * (1 - 0.5 * round)
  const lift = smile * half * 0.32
  const corners = center.y + lift
  const dip = corners - smile * half * 0.62 + open * half * 0.12
  const drop = open * half * (0.95 + 0.7 * round)
  const reach = w * (0.55 + 0.4 * round)
  return [
    ["M", center.x - w, corners],
    ["C", center.x - reach, dip, center.x + reach, dip, center.x + w, corners],
    ["C", center.x + reach, dip - drop, center.x - reach, dip - drop, center.x - w, corners],
    ["Z"]
  ]
}

/**
 * The upper teeth inside a mouth drawn by `mouth` with the same numbers, as four segments: the upper lip again, and a
 * lower edge `depth` of the way down to the lower lip, so the teeth never reach outside the mouth.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const teeth = (center: Mark.Point, half: number, smile: number, open: number, round: number, depth: number): ReadonlyArray<Mark.Segment> => {
  const w = half * (1 - 0.5 * round)
  const corners = center.y + smile * half * 0.32
  const dip = corners - smile * half * 0.62 + open * half * 0.12
  const drop = open * half * (0.95 + 0.7 * round) * Math.max(0, Math.min(1, depth))
  const reach = w * (0.55 + 0.4 * round)
  return [
    ["M", center.x - w, corners],
    ["C", center.x - reach, dip, center.x + reach, dip, center.x + w, corners],
    ["C", center.x + reach, dip - drop, center.x - reach, dip - drop, center.x - w, corners],
    ["Z"]
  ]
}

/**
 * The points of a path, in order, for its box.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const points = (segments: ReadonlyArray<Mark.Segment>): ReadonlyArray<Mark.Point> =>
  segments.flatMap((segment): ReadonlyArray<Mark.Point> =>
    segment[0] === "Z" ? [] : segment[0] === "C" ? [{ x: segment[1], y: segment[2] }, { x: segment[3], y: segment[4] }, { x: segment[5], y: segment[6] }] : [{ x: segment[1], y: segment[2] }]
  )
