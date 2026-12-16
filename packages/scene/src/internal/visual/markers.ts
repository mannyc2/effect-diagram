/**
 * Line ends drawn as marks: a look's marker (SVG path data in a unit box, tip at x = 1) set at a path's end along its
 * tangent, scaled with the stroke, the path shortened under a filled one so the line stops at it. The scene's paint
 * names a marker; this is what draws it, as the graph types draw theirs.
 */
import * as Array from "effect/Array"
import { endTangent, shortenEnd } from "../geometry/cubic.ts"
import { markerLength, placeMarker } from "../geometry/marker.ts"
import { parsePath } from "../geometry/path.ts"
import type * as Look from "../look/lookTypes.ts"
import * as Ids from "../scene/ids.ts"
import { one } from "../scene/outline.ts"
import type * as Scene from "../scene/sceneTypes.ts"

/**
 * A path with its ends marked: the marks of its head and tail, and its outline shortened under filled ones. An
 * unknown marker name draws as the look's arrow.
 */
export const marked = (
  id: string,
  outline: Scene.Outline,
  ends: { readonly head?: string | undefined; readonly tail?: string | undefined },
  look: Look.Look,
  stroke: { readonly color: string; readonly width: number },
  base: Omit<Scene.Path, "_tag" | "id" | "outline" | "paint">
): { readonly outline: Scene.Outline; readonly marks: ReadonlyArray<Scene.Mark> } => {
  const first = outline.contours[0]
  const points = [...(first?.points ?? [])]
  const marks: Array<Scene.Mark> = []
  const add = (end: boolean, name: string | undefined) => {
    if (name === undefined || name === "none" || points.length < 4) return
    const def = look.markers[name] ?? look.markers["arrow"]
    if (def === undefined) return
    const len = markerLength(def.size, stroke.width)
    const [tx, ty] = endTangent(points, end)
    const n = points.length
    const ex = end ? (points[n - 2] ?? 0) : (points[0] ?? 0)
    const ey = end ? (points[n - 1] ?? 0) : (points[1] ?? 0)
    Array.forEach(parsePath(def.path), (sub, j) => {
      const filled = def.filled !== false && sub.closed
      const paint = filled
        ? { fill: stroke.color }
        : { fill: sub.closed ? "canvas" : "none", stroke: stroke.color, strokeWidth: stroke.width }
      marks.push({
        ...base,
        _tag: "Path",
        id: Ids.sub(id, `${end ? "head" : "tail"}${j}`),
        outline: one(placeMarker(sub.points, ex, ey, tx, ty, len), sub.closed),
        paint
      })
    })
    // Under a filled marker the line stops short of its tip, its last handle drawn back with it.
    if (def.filled !== false) shortenEnd(points, end, len * 0.8)
  }
  add(true, ends.head)
  add(false, ends.tail)
  return {
    outline: {
      contours: [{ points, closed: first?.closed ?? false }, ...Array.drop(outline.contours, 1)],
      fillRule: outline.fillRule
    },
    marks
  }
}
