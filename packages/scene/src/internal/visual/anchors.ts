/**
 * Anchors: the points of the Fletcher / CeTZ algebra on laid-out nodes. A named spot or an angle is traced on the
 * node's outline (its rectangle, rounded corners, ellipse or path, every contour of it, or its backdrop's) with
 * `Scene.trace`, at the crossing farthest along the ray from the node's centre (a concave node's outer side, a ring's
 * outer contour), the trace taken where the node is at rest and then carried through the node's pose, so a posed
 * node's anchor is on its posed outline.
 */
import * as Option from "effect/Option"
import { apply } from "../scene/outline.ts"
import type * as Scene from "../scene/sceneTypes.ts"
import { trace as traceMark } from "../scene/trace.ts"
import { SPOT } from "./arrange.ts"
import type { Laid, Shape } from "./laid.ts"
import type { AnchorExpr, Ref } from "./visualTypes.ts"

/** A node as anchors see it: its box at rest, its outline's shape, and its pose's map (none at rest). */
export interface Target {
  readonly box: Scene.Box
  readonly shape: Shape
  readonly matrix?: Scene.Matrix | undefined
}

/** The shape a node is traced by: a backdrop's when it has one. */
export const shapeOf = (l: Laid): Shape => {
  if (l.shape._tag !== "Like") return l.shape
  const back = l.children[l.shape.index]
  return back === undefined ? { _tag: "Box" } : shapeOf(back)
}

const center = (b: Scene.Box): Scene.Point => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 })

const markOf = (t: Target): Scene.Mark => {
  const { x, y, width, height } = t.box
  switch (t.shape._tag) {
    case "Ellipse":
      return {
        _tag: "Ellipse",
        id: "",
        role: "node",
        cx: x + width / 2,
        cy: y + height / 2,
        rx: width / 2,
        ry: height / 2
      }
    case "Poly":
      return { _tag: "Path", id: "", role: "node", outline: t.shape.outline, transform: [1, 0, 0, 1, x, y] }
    case "Rect":
      return { _tag: "Rect", id: "", role: "node", x, y, width, height, radius: t.shape.radius }
    default:
      return { _tag: "Rect", id: "", role: "node", x, y, width, height }
  }
}

/**
 * The point of a node's outline (or box) on the ray from its centre toward a point at rest, where the ray last leaves
 * it; the centre when the node has no size or the point is the centre.
 */
export const trace = (t: Target, toward: Scene.Point, box: boolean): Scene.Point => {
  const b = t.box
  const c = center(b)
  if (b.width <= 0 || b.height <= 0) return c
  const mark = markOf(box ? { box: b, shape: { _tag: "Box" } } : t)
  return Option.getOrElse(traceMark(mark, { x: toward.x - c.x, y: toward.y - c.y }, { origin: c }), () => c)
}

/** Where a spot of a box is. */
export const spotOf = (b: Scene.Box, spot: keyof typeof SPOT): Scene.Point => {
  const [u, v] = SPOT[spot]
  return { x: b.x + u * b.width, y: b.y + v * b.height }
}

const moved = (t: Target, p: Scene.Point): Scene.Point => (t.matrix === undefined ? p : apply(t.matrix, p.x, p.y))

/** What an endpoint snaps to: the outline, the box, or nothing (the anchor exactly). */
export type Snap = "outline" | "box" | "exact"

/** A point of the anchor algebra, its refs looked up as targets. */
export const point = (expr: AnchorExpr, lookup: (ref: Ref) => Target, snap: Snap = "outline"): Scene.Point => {
  switch (expr._tag) {
    case "AnchorRef": {
      const t = lookup(expr.ref)
      const at = spotOf(t.box, expr.spot)
      return moved(t, snap === "outline" && expr.spot !== "center" ? trace(t, at, false) : at)
    }
    case "Angle": {
      const t = lookup(expr.ref)
      const c = center(t.box)
      const r = (expr.deg * Math.PI) / 180
      const far = t.box.width + t.box.height + 1
      return moved(t, trace(t, { x: c.x + Math.cos(r) * far, y: c.y + Math.sin(r) * far }, snap !== "outline"))
    }
    case "Lerp": {
      const [a, b] = [point(expr.a, lookup, snap), point(expr.b, lookup, snap)]
      return { x: a.x + (b.x - a.x) * expr.t, y: a.y + (b.y - a.y) * expr.t }
    }
    case "Hv": {
      const [a, b] = [point(expr.a, lookup, snap), point(expr.b, lookup, snap)]
      return { x: b.x, y: a.y }
    }
    case "Vh": {
      const [a, b] = [point(expr.a, lookup, snap), point(expr.b, lookup, snap)]
      return { x: a.x, y: b.y }
    }
    case "Offset": {
      const p = point(expr.base, lookup, snap)
      return { x: p.x + expr.dx, y: p.y + expr.dy }
    }
  }
}

/** The refs an anchor reads, in order. */
export const refsOf = (expr: AnchorExpr): ReadonlyArray<Ref> => {
  switch (expr._tag) {
    case "AnchorRef":
    case "Angle":
      return [expr.ref]
    case "Lerp":
    case "Hv":
    case "Vh":
      return [...refsOf(expr.a), ...refsOf(expr.b)]
    case "Offset":
      return refsOf(expr.base)
  }
}

/** The node an endpoint is the centre of, when it is one: such an end is cut where the line leaves the node. */
export const centred = (expr: AnchorExpr): Ref | undefined =>
  expr._tag === "AnchorRef" && expr.spot === "center" ? expr.ref : undefined

/** A map undone: none when it flattens the plane. */
export const invert = (m: Scene.Matrix): Scene.Matrix | undefined => {
  const [a, b, c, d, e, f] = m
  const det = a * d - b * c
  if (Math.abs(det) < 1e-12) return undefined
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det]
}

/** A centred end cut where the line toward `next` leaves the node's outline (or box), the node posed. */
export const cut = (t: Target, next: Scene.Point, box: boolean): Scene.Point => {
  const back = t.matrix === undefined ? undefined : invert(t.matrix)
  const toward = back === undefined ? next : apply(back, next.x, next.y)
  return moved(t, trace(t, toward, box))
}

/** The direction a spot faces out of its box, for a curve's tangent: none for the centre. */
export const facing = (expr: AnchorExpr): Scene.Point | undefined => {
  if (expr._tag === "Offset") return facing(expr.base)
  if (expr._tag !== "AnchorRef" || expr.spot === "center") return undefined
  const [u, v] = SPOT[expr.spot]
  const [x, y] = [u * 2 - 1, v * 2 - 1]
  const n = Math.hypot(x, y)
  return { x: x / n, y: y / n }
}
