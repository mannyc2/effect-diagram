/**
 * The marks a line's end is drawn as where the end isn't the arrowhead the layout draws: a triangle, a diamond,
 * a cross, a circle, a bar or a crow's foot. The flowchart draws its lines' own ends with them, and the graph
 * family's types the ends of their relations.
 */
import type { Edge } from "../../model/Diagram.ts"
import * as Geometry from "../model/Geometry.ts"
import * as Mark from "../../model/Mark.ts"
import type { Mark as MarkType, Of, Point } from "../../model/Mark.ts"

const unit = (from: Point, to: Point): Point => {
  const dx = to.x - from.x
  const dy = to.y - from.y
  const length = Math.hypot(dx, dy)
  return length === 0 ? { x: 0, y: 0 } : { x: dx / length, y: dy / length }
}

/** The direction a curve runs as it reaches its end. */
export const directionAt = (curve: Readonly<{ start: Point; c1: Point; c2: Point; end: Point }>): Point => {
  for (const before of [curve.c2, curve.c1, curve.start]) {
    const direction = unit(before, curve.end)
    if (direction.x !== 0 || direction.y !== 0) return direction
  }
  return { x: 1, y: 0 }
}

/** The point `back` behind `at`, against the direction a line runs, and `side` to one side of it. */
export const along = (at: Point, direction: Point, back: number, side: number): Point => ({
  x: at.x - direction.x * back - direction.y * side,
  y: at.y - direction.y * back + direction.x * side
})

/** The marks one end of a line is drawn as, at the point it meets a node, the line running toward the node. */
export const endMarks = (id: string, name: string, of: Of, kind: string, at: Point, direction: Point): ReadonlyArray<MarkType> => {
  const base = { of, role: "end" }
  const outline = (suffix: string, points: ReadonlyArray<Point>, filled: boolean): MarkType => ({
    id: `${id}:${name}:${suffix}`,
    ...base,
    shape: Mark.Path.polygon(points),
    fill: filled ? "line" : "bg",
    stroke: "line",
    strokeWidth: 1.25
  })
  const stroke = (suffix: string, points: ReadonlyArray<Point>): MarkType => ({
    id: `${id}:${name}:${suffix}`,
    ...base,
    shape: Mark.Path.line(points),
    stroke: "line",
    strokeWidth: 1.25
  })
  const ring = (suffix: string, back: number, radius = 4.5): MarkType => {
    const middle = along(at, direction, back, 0)
    return { id: `${id}:${name}:${suffix}`, ...base, shape: { type: "ellipse", cx: middle.x, cy: middle.y, rx: radius, ry: radius }, fill: "bg", stroke: "line", strokeWidth: 1.25 }
  }
  const bar = (suffix: string, back: number): MarkType => stroke(suffix, [along(at, direction, back, -6), along(at, direction, back, 6)])
  const foot = (suffix: string, back: number): MarkType =>
    stroke(suffix, [along(at, direction, 0, -7), along(at, direction, back, 0), along(at, direction, 0, 7), along(at, direction, back, 0), at])
  switch (kind) {
    case "arrow":
      return [{ id: `${id}:${name}:shape`, ...base, shape: Mark.Path.polygon([at, along(at, direction, Geometry.ARROW.length, -Geometry.ARROW.width / 2), along(at, direction, Geometry.ARROW.length, Geometry.ARROW.width / 2)]), fill: "line" }]
    case "triangle":
      return [outline("shape", [at, along(at, direction, 14, -7), along(at, direction, 14, 7)], false)]
    case "diamond":
      return [outline("shape", [at, along(at, direction, 9, -6), along(at, direction, 18, 0), along(at, direction, 9, 6)], false)]
    case "filled-diamond":
      return [outline("shape", [at, along(at, direction, 9, -6), along(at, direction, 18, 0), along(at, direction, 9, 6)], true)]
    case "open":
      return [stroke("shape", [along(at, direction, 11, -6), at, along(at, direction, 11, 6)])]
    case "cross":
      return [
        stroke("a", [along(at, direction, 4, -5), along(at, direction, 14, 5)]),
        stroke("b", [along(at, direction, 4, 5), along(at, direction, 14, -5)])
      ]
    case "circle":
      return [ring("shape", 6)]
    case "circle-plus":
      return [
        ring("ring", 9, 8),
        stroke("bar", [along(at, direction, 9, -8), along(at, direction, 9, 8)]),
        stroke("cross", [along(at, direction, 1, 0), along(at, direction, 17, 0)])
      ]
    case "one":
      return [bar("bar", 8)]
    case "only-one":
      return [bar("bar-1", 7), bar("bar-2", 12)]
    case "zero-or-one":
      return [bar("bar", 7), ring("ring", 17)]
    case "one-or-more":
      return [foot("foot", 14), bar("bar", 18)]
    case "zero-or-more":
      return [foot("foot", 14), ring("ring", 23)]
    default:
      return []
  }
}

/** Ends that need a mark of their own: the others are an arrowhead or nothing, which the layout draws. */
const OWN = new Set(["triangle", "diamond", "filled-diamond", "open", "cross", "circle", "circle-plus", "one", "only-one", "zero-or-one", "one-or-more", "zero-or-more"])

export const isOwn = (end: string | undefined): boolean => end !== undefined && OWN.has(end)

/**
 * An edge as the layout draws it: with an arrowhead only where its end is the arrow, and a mark of its own
 * elsewhere. The layout draws a head at a line's end or at both ends, so a head at the start alone is left to
 * whoever draws the ends.
 */
export const arrowed = (edge: Edge): Edge => {
  const start = edge.ends?.start
  const end = edge.ends?.end
  const head = (name: string | undefined, fallback: boolean): boolean => (name === undefined ? fallback : name === "arrow")
  const atEnd = head(end, edge.arrow !== "none")
  const atStart = head(start, edge.arrow === "both")
  return { ...edge, arrow: atEnd ? (atStart ? "both" : "end") : "none" }
}
