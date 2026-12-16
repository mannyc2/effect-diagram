/**
 * The kit's named places on the picture (Layout.ts): where each hand floats, where the box stands and where its crown
 * is, found from the outline the eye sees.
 */
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import { type Face, faces, type Geometry, PICTURE } from "./box.ts"
import type { Hand, Model } from "./model.ts"
import * as Shapes from "./shapes.ts"

type Point = Shapes.Point

/**
 * Where a hand beside the box floats from: the box's middle on the picture, and how far out its outline reaches and
 * the spread puts a hand past it, in pixels.
 */
const besideOf = (model: Model, g: Geometry) => {
  const { hd, hw, size, view } = g
  const outline = hw * Math.abs(Math.cos(view.yaw)) + hd * Math.abs(Math.sin(view.yaw))
  return { middle: Shapes.project(view, { x: 0, y: 0, z: 0 }), reach: outline + model.hands.spread * size }
}

/**
 * A hand's middle on the picture, `side` -1 for the left and 1 for the right. Beside the box, a hand floats out from
 * its outline as the eye sees it, `x` past the spread, and leans with it. In front, it sits on the face, `x` from its
 * middle. `front` blends the two, so a hand comes round to the face.
 */
export const handMiddle = (model: Model, g: Geometry, side: number, h: Hand): Point => {
  const { hd, size, view } = g
  const { middle, reach } = besideOf(model, g)
  const out = { x: side * (reach + h.x * size), y: h.y * size }
  const cl = Math.cos(view.lean + view.tip)
  const sl = Math.sin(view.lean + view.tip)
  const beside = { x: middle.x + out.x * cl - out.y * sl, y: middle.y - (out.x * sl + out.y * cl) }
  const onFace = Shapes.project(view, { x: side * h.x * size, y: h.y * size, z: hd + 4 })
  return { x: beside.x + (onFace.x - beside.x) * h.front, y: beside.y + (onFace.y - beside.y) * h.front }
}

/** The roots of a t² + b t + c between 0 and 1, open at both ends. */
const rootsIn = (a: number, b: number, c: number): ReadonlyArray<number> => {
  const inside = (t: number) => t > 0 && t < 1
  if (Math.abs(a) < 1e-12) return Math.abs(b) < 1e-12 ? [] : Array.filter([-c / b], inside)
  const d = b * b - 4 * a * c
  if (d < 0) return []
  const r = Math.sqrt(d)
  return Array.filter([(-b - r) / (2 * a), (-b + r) / (2 * a)], inside)
}

/** A cubic's point at `t`. */
const onCubic = (p0: Point, p1: Point, p2: Point, p3: Point, t: number): Point => {
  const s = 1 - t
  const k0 = s * s * s
  const k1 = 3 * s * s * t
  const k2 = 3 * s * t * t
  const k3 = t * t * t
  return { x: k0 * p0.x + k1 * p1.x + k2 * p2.x + k3 * p3.x, y: k0 * p0.y + k1 * p1.y + k2 * p2.y + k3 * p3.y }
}

/** The points a cubic turns back at across or down: where its slope, a quadratic in t for each axis, is 0. */
const turns = (p0: Point, p1: Point, p2: Point, p3: Point): ReadonlyArray<Point> =>
  Array.flatMap(["x", "y"] as const, (axis) => {
    const a = p1[axis] - p0[axis]
    const b = p2[axis] - p1[axis]
    const c = p3[axis] - p2[axis]
    return Array.map(rootsIn(a - 2 * b + c, 2 * (b - a), a), (t) => onCubic(p0, p1, p2, p3, t))
  })

/** The points a path passes through where it turns back across or down: each end, and each curve's own extremes. */
const extremes = (segments: Shapes.Segments): ReadonlyArray<Point> => {
  const out: Array<Point> = []
  let at: Point = { x: 0, y: 0 }
  for (const segment of segments) {
    if (segment[0] === "M" || segment[0] === "L") {
      at = { x: segment[1], y: segment[2] }
      out.push(at)
    } else if (segment[0] === "C") {
      const end = { x: segment[5], y: segment[6] }
      out.push(...turns(at, { x: segment[1], y: segment[2] }, { x: segment[3], y: segment[4] }, end))
      at = end
      out.push(at)
    }
  }
  return out
}

/** The points the outline the eye sees passes through where it turns back across or down. */
const outlinePoints = (all: ReadonlyArray<Face>): ReadonlyArray<Point> => {
  const seen = Array.filter(all, (face) => face.shown > 0.01)
  return Array.flatMap(seen, (face) => extremes(face.path))
}

/** The point of a list furthest one way: the first of the best. */
const furthest = (points: ReadonlyArray<Point>, score: (p: Point) => number, otherwise: Point): Point =>
  Option.getOrElse(
    Option.map(
      Array.head(points),
      (first) => Array.reduce(points, first, (best, p) => (score(p) > score(best) ? p : best))
    ),
    () => otherwise
  )

/**
 * Where the box stands: `foot`, across the middle of its bottom and down the lowest point of its outline, the point to
 * put on a floor; `lowest`, that point itself; `corners`, the bottom face's four square corners as the eye sees them,
 * back left, back right, front right, front left.
 */
export interface Footing {
  readonly foot: Point
  readonly lowest: Point
  readonly corners: readonly [Point, Point, Point, Point]
}

/**
 * Where the box stands, at any squash, turn, lean, tip and hop: its lowest point is that of the faces the eye sees,
 * their rounded corners counted as drawn, and a hop lifts it with the box. Across, the foot is where the middle of its
 * bottom stands untipped, so a tip turns the box over its edge and the edge stays where it was.
 */
export const footing = (model: Model, g: Geometry): Footing => {
  const lowest = furthest(outlinePoints(faces(model, g)), (p) => p.y, { x: PICTURE.cx, y: PICTURE.ground })
  const at = (x: number, z: number): Point => Shapes.project(g.view, { x, y: -g.hh, z })
  return {
    foot: { x: Shapes.project({ ...g.view, tip: 0 }, { x: 0, y: -g.hh, z: 0 }).x, y: lowest.y },
    lowest,
    corners: [at(-g.hw, -g.hd), at(g.hw, -g.hd), at(g.hw, g.hd), at(-g.hw, g.hd)]
  }
}

/**
 * The head's crown: `top`, the highest point of the outline the eye sees, and `corners`, the top face's four square
 * corners as the eye sees them, back left, back right, front right, front left.
 */
export interface Crown {
  readonly top: Point
  readonly corners: readonly [Point, Point, Point, Point]
}

/** The head's crown at any squash, turn, lean, tip and hop. */
export const crown = (model: Model, g: Geometry): Crown => {
  const top = furthest(outlinePoints(faces(model, g)), (p) => -p.y, { x: PICTURE.cx, y: PICTURE.ground - 2 * g.hh })
  const at = (x: number, z: number): Point => Shapes.project(g.view, { x, y: g.hh, z })
  return { top, corners: [at(-g.hw, -g.hd), at(g.hw, -g.hd), at(g.hw, g.hd), at(-g.hw, g.hd)] }
}
