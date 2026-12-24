/**
 * Anchors: the points of the Fletcher / CeTZ algebra on laid-out nodes. A named spot or an angle is traced on the
 * node's outline (its rectangle, rounded corners, ellipse or path, every contour of it, or its backdrop's) with
 * `Scene.trace`, at the crossing farthest along the ray from the node's centre (a concave node's outer side, a ring's
 * outer contour), the trace taken where the node is at rest and then carried through the node's pose, so a posed
 * node's anchor is on its posed outline.
 */
import * as Data from "effect/Data"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import { applyXY, invert } from "../geometry/affine.ts"
import { center, spot } from "../geometry/box.ts"
import { isGlyph, isPath } from "../scene/guards.ts"
import type * as Scene from "../scene/sceneTypes.ts"
import { trace as traceMark } from "../scene/trace.ts"
import { SPOT } from "./arrange.ts"
import { isMarkLeaf, type Laid } from "./laid.ts"
import { inBox } from "./leaf.ts"
import type { AnchorExpr, Ref } from "./visualTypes.ts"

const { $is: anchorIs, $match: matchAnchor } = /*#__PURE__*/ Data.taggedEnum<AnchorExpr>()
const isAnchorRef = /*#__PURE__*/ anchorIs("AnchorRef")
const isAngle = /*#__PURE__*/ anchorIs("Angle")
const isLerp = /*#__PURE__*/ anchorIs("Lerp")
const isHv = /*#__PURE__*/ anchorIs("Hv")
const isVh = /*#__PURE__*/ anchorIs("Vh")
const isOffset = /*#__PURE__*/ anchorIs("Offset")

/** Whether a place is an anchor, not a point: a point has no tag. */
export const isAnchor = (u: unknown): u is AnchorExpr => Predicate.hasProperty(u, "_tag")

/** A node as anchors see it: its box at rest, the mark it is traced as in it, and its pose's map (none at rest). */
export interface Target {
  readonly box: Scene.Box
  /** None for a node traced as its box. */
  readonly mark?: Scene.Mark | undefined
  readonly matrix?: Scene.Matrix | undefined
}

/** The mark a node is traced as, its leaf's or its backdrop's: none for words, an icon and what holds others. */
export const tracedAs = (l: Laid): Scene.Mark | undefined => {
  const first = l.children[0]
  if (l.tracedAsFirst) return first && tracedAs(first)
  return isMarkLeaf(l.leaf) && !isGlyph(l.leaf.mark) ? l.leaf.mark : undefined
}

/**
 * The point of a node's outline (or box) on the ray from its centre toward a point at rest, where the ray last leaves
 * it; the centre when the node has no size or the point is the centre.
 */
export const trace = (t: Target, toward: Scene.Point, box: boolean): Scene.Point => {
  const b = t.box
  const c = center(b)
  if (b.width <= 0 || b.height <= 0) return c
  const mark: Scene.Mark = box || t.mark === undefined
    ? { _tag: "Rect", id: "", role: "node", ...b }
    : isPath(t.mark)
    ? { ...t.mark, transform: [1, 0, 0, 1, b.x, b.y] }
    : inBox(t.mark, "", b)
  return Option.getOrElse(traceMark(mark, { x: toward.x - c.x, y: toward.y - c.y }, { origin: c }), () => c)
}

/** Where a spot of a box is. */
const spotOf = (b: Scene.Box, name: keyof typeof SPOT): Scene.Point => spot(b, ...SPOT[name])

const moved = (t: Target, p: Scene.Point): Scene.Point => (t.matrix === undefined ? p : applyXY(t.matrix, p.x, p.y))

/** What an endpoint snaps to: the outline, the box, or nothing (the anchor exactly). */
type Snap = "outline" | "box" | "exact"

/**
 * A point of the anchor algebra, its refs looked up as targets. Guards, not a matcher, as the cases read the lookup:
 * every link's ends are found this way on every evaluation.
 */
export const point = (expr: AnchorExpr, lookup: (ref: Ref) => Target, snap: Snap = "outline"): Scene.Point => {
  if (isAnchorRef(expr)) {
    const t = lookup(expr.ref)
    const at = spotOf(t.box, expr.spot)
    return moved(t, snap === "outline" && expr.spot !== "center" ? trace(t, at, false) : at)
  }
  if (isAngle(expr)) {
    const t = lookup(expr.ref)
    const c = center(t.box)
    const r = (expr.deg * Math.PI) / 180
    const far = t.box.width + t.box.height + 1
    return moved(t, trace(t, { x: c.x + Math.cos(r) * far, y: c.y + Math.sin(r) * far }, snap !== "outline"))
  }
  if (isLerp(expr)) {
    const a = point(expr.a, lookup, snap)
    const b = point(expr.b, lookup, snap)
    return { x: a.x + (b.x - a.x) * expr.t, y: a.y + (b.y - a.y) * expr.t }
  }
  if (isHv(expr)) {
    const a = point(expr.a, lookup, snap)
    const b = point(expr.b, lookup, snap)
    return { x: b.x, y: a.y }
  }
  if (isVh(expr)) {
    const a = point(expr.a, lookup, snap)
    const b = point(expr.b, lookup, snap)
    return { x: a.x, y: b.y }
  }
  if (isOffset(expr)) {
    const p = point(expr.base, lookup, snap)
    return { x: p.x + expr.dx, y: p.y + expr.dy }
  }
  return expr satisfies never
}

const refOf = (expr: { readonly ref: Ref }): ReadonlyArray<Ref> => [expr.ref]
const refsOfBoth = (expr: { readonly a: AnchorExpr; readonly b: AnchorExpr }): ReadonlyArray<Ref> => [
  ...refsOf(expr.a),
  ...refsOf(expr.b)
]

/** The refs an anchor reads, in order. */
export const refsOf: (expr: AnchorExpr) => ReadonlyArray<Ref> = /*#__PURE__*/ matchAnchor({
  AnchorRef: refOf,
  Angle: refOf,
  Lerp: refsOfBoth,
  Hv: refsOfBoth,
  Vh: refsOfBoth,
  Offset: (expr) => refsOf(expr.base)
})

/** The node an endpoint is the centre of, when it is one: such an end is cut where the line leaves the node. */
export const centred = (expr: AnchorExpr): Ref | undefined =>
  isAnchorRef(expr) && expr.spot === "center" ? expr.ref : undefined

/** A map undone: none when it flattens the plane or is not a number (`Geometry.invert`). */
export { invert }

/** A centred end cut where the line toward `next` leaves the node's outline (or box), the node posed. */
export const cut = (t: Target, next: Scene.Point, box: boolean): Scene.Point => {
  const back = t.matrix === undefined ? undefined : invert(t.matrix)
  const toward = back === undefined ? next : applyXY(back, next.x, next.y)
  return moved(t, trace(t, toward, box))
}

/** The direction a spot faces out of its box, for a curve's tangent: none for the centre. */
export const facing = (expr: AnchorExpr): Scene.Point | undefined => {
  if (isOffset(expr)) return facing(expr.base)
  if (!isAnchorRef(expr) || expr.spot === "center") return undefined
  const [u, v] = SPOT[expr.spot]
  const x = u * 2 - 1
  const y = v * 2 - 1
  const n = Math.hypot(x, y)
  return { x: x / n, y: y / n }
}
