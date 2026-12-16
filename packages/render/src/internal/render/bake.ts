/**
 * Strokes that keep their width (`Paint.strokeScaling: "fixed"`) made ready for resvg, which reads no `vector-effect`:
 * the SVG writer marks them `non-scaling-stroke` for browsers, and a PNG would draw them through every map they sit
 * in. Before a scene is written for a rasterizer, each such mark is drawn so that its line is `strokeWidth` px of the
 * drawing however it is mapped:
 * - under a map that only moves, turns and scales evenly, its width (and dashes) divided by that scale, its shape kept;
 * - under one that stretches or skews it, its shape baked: the outline mapped into the drawing's space and drawn as a
 *   path whose own transform undoes its groups' and the camera's maps, so nothing maps its line at all.
 *
 * Text, icons and pictures are left as they are, and so is a mark cut by a clip, under a map that cannot be undone, or
 * shrunk to nothing (drawn as nothing, its line has no width to divide).
 * Plain.
 */
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"

type Matrix = Scene.Matrix

/** `a` after `b`: the map that applies `b`, then `a`. */
const compose = (a: Matrix, b: Matrix): Matrix => [
  a[0] * b[0] + a[2] * b[1],
  a[1] * b[0] + a[3] * b[1],
  a[0] * b[2] + a[2] * b[3],
  a[1] * b[2] + a[3] * b[3],
  a[0] * b[4] + a[2] * b[5] + a[4],
  a[1] * b[4] + a[3] * b[5] + a[5]
]

/** The map that undoes `m`, none when it flattens the plane. */
const invert = (m: Matrix): Matrix | undefined => {
  const d = m[0] * m[3] - m[1] * m[2]
  if (!(Math.abs(d) > 1e-12)) return undefined
  return [m[3] / d, -m[1] / d, -m[2] / d, m[0] / d, (m[2] * m[5] - m[3] * m[4]) / d, (m[1] * m[4] - m[0] * m[5]) / d]
}

const EPS = 1e-9

/** How much `m` scales, when it scales evenly (turned or flipped, but not stretched or skewed). */
const evenScale = (m: Matrix): number | undefined => {
  const [sx, sy] = [Math.hypot(m[0], m[1]), Math.hypot(m[2], m[3])]
  const dot = m[0] * m[2] + m[1] * m[3]
  return Math.abs(sx - sy) <= EPS * Math.max(1, sx) && Math.abs(dot) <= EPS * Math.max(1, sx * sy) ? sx : undefined
}

/** A paint's line `k` times thinner: its width, its dashes and where its dashes start. */
const thinner = (paint: Scene.Paint, k: number): Scene.Paint => ({
  ...paint,
  strokeWidth: (paint.strokeWidth ?? 1) / k,
  ...(paint.dash !== undefined && { dash: Array.map(paint.dash, (d) => d / k) }),
  ...(paint.dashOffset !== undefined && { dashOffset: paint.dashOffset / k })
})

/** An outline through a map: every point of every contour, the cubics' handles too (affine maps keep cubics). */
const mapped = (outline: Scene.Outline, m: Matrix): Scene.Outline => ({
  ...outline,
  contours: Array.map(outline.contours, (c) => {
    const points: Array<number> = []
    for (let i = 0; i + 1 < c.points.length; i += 2) {
      const [x, y] = [c.points[i] ?? 0, c.points[i + 1] ?? 0]
      points.push(m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5])
    }
    return { points, closed: c.closed }
  })
})

/** What every mark carries but the pose, the transform and the clip: what a baked path keeps. */
const baseOf = (m: Scene.Rect | Scene.Ellipse | Scene.Path) => ({
  id: m.id,
  role: m.role,
  part: m.part,
  parts: m.parts,
  row: m.row,
  key: m.key,
  class: m.class,
  layer: m.layer,
  group: m.group,
  label: m.label,
  link: m.link
})

/** A mark whose line keeps its width drawn so that resvg draws it so, in a scene drawn `fit` times its size. */
const bakeMark = (scene: Scene.Scene, alone: Scene.Scene, m: Scene.Mark): Scene.Mark => {
  const paint = m.paint
  if (paint?.strokeScaling !== "fixed" || paint.stroke === undefined) return m
  if (m._tag !== "Rect" && m._tag !== "Ellipse" && m._tag !== "Path") return m
  if (m.clip !== undefined) return m
  const fit = scene.fit.scale
  const world = Scene.worldTransform(scene, m)
  const even = evenScale(world)
  if (even !== undefined) {
    const k = even * fit
    // A map that shrinks it to nothing (a pop-in's scale 0) draws no line, so its width is left as given.
    return Math.abs(k - 1) <= EPS || !(k > EPS) ? m : { ...m, paint: thinner(paint, k) }
  }
  const undo = invert(world)
  if (undo === undefined) return m
  // The mark's own map (its transform and pose): its world map in a scene of no groups and no camera.
  const own = Scene.worldTransform(alone, { ...m, group: undefined })
  return {
    ...baseOf(m),
    _tag: "Path",
    outline: mapped(Scene.outline(m), world),
    paint: thinner(paint, fit),
    transform: compose(own, undo)
  }
}

/** The scene with every line that keeps its width drawn so that resvg keeps it; the same scene when it has none. */
export const bakeFixedStrokes = (scene: Scene.Scene): Scene.Scene => {
  if (!Array.some(scene.marks, (m) => m.paint?.strokeScaling === "fixed")) return scene
  const alone: Scene.Scene = { ...scene, groups: [], camera: undefined }
  return { ...scene, marks: Array.map(scene.marks, (m) => bakeMark(scene, alone, m)) }
}
