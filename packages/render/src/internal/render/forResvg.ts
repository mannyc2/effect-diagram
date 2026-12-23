/**
 * A scene made ready for resvg before it is written for a rasterizer (`forResvg`): the marks drawn at no opacity taken
 * out, as no frame shows them, then the lines that keep their width drawn so that resvg keeps them. `Png` and `Frames`
 * write each scene through it, with the layers it draws kept near the canvas (`writeNear`).
 *
 * Strokes that keep their width (`Paint.strokeScaling: "fixed"`), which resvg would draw through every map they sit
 * in (it reads no `vector-effect`; the SVG writer marks them `non-scaling-stroke` for browsers), are drawn so that
 * the line is `strokeWidth` px of the drawing however it is mapped:
 * - under a map that only moves, turns and scales evenly, its width (and dashes) divided by that scale, its shape kept;
 * - under one that stretches or skews it, its shape baked: the outline mapped into the drawing's space and drawn as a
 *   path whose own transform undoes its groups' and the camera's maps, so nothing maps its line at all.
 *
 * Text, icons and pictures are left as they are, and so is a mark cut by a clip, under a map that cannot be undone, or
 * shrunk to nothing (drawn as nothing, its line has no width to divide). Plain.
 */
import * as Geometry from "@effect-diagram/scene/Geometry"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import { isShape } from "../svg/tags.ts"

/** The scene without its marks drawn at no opacity; the same scene when it has none. */
const dropUnseen = (scene: Scene.Scene): Scene.Scene => {
  const unseen = (m: Scene.Mark): boolean => m.paint?.opacity === 0
  return Array.some(scene.marks, unseen)
    ? { ...scene, marks: Array.filter(scene.marks, (m) => !unseen(m)) }
    : scene
}

// Lines that keep their width -----------------------------------------------------------------------------------------

type Matrix = Scene.Matrix

const EPS = 1e-9

/** How much `m` scales, when it scales evenly (turned or flipped, but not stretched or skewed). */
const evenScale = (m: Matrix): number | undefined => {
  const sx = Math.hypot(m[0], m[1])
  const sy = Math.hypot(m[2], m[3])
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
  contours: Array.map(outline.contours, (c) => ({ points: Geometry.mapFlat(m, c.points), closed: c.closed }))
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
  if (!isShape(m)) return m
  if (m.clip !== undefined) return m
  const fit = scene.fit.scale
  const world = Scene.worldTransform(scene, m)
  const even = evenScale(world)
  if (even !== undefined) {
    const k = even * fit
    // A map that shrinks it to nothing (a pop-in's scale 0) draws no line, so its width is left as given.
    return Math.abs(k - 1) <= EPS || !(k > EPS) ? m : { ...m, paint: thinner(paint, k) }
  }
  const undo = Geometry.invert(world)
  if (undo === undefined) return m
  // The mark's own map (its transform and pose): its world map in a scene of no groups and no camera.
  const own = Scene.worldTransform(alone, { ...m, group: undefined })
  return {
    ...baseOf(m),
    _tag: "Path",
    outline: mapped(Scene.outline(m), world),
    paint: thinner(paint, fit),
    transform: Geometry.times(own, undo)
  }
}

/** The scene with every line that keeps its width drawn so that resvg keeps it; the same scene when it has none. */
const bakeFixedStrokes = (scene: Scene.Scene): Scene.Scene => {
  if (!Array.some(scene.marks, (m) => m.paint?.strokeScaling === "fixed")) return scene
  const alone: Scene.Scene = { ...scene, groups: [], camera: undefined }
  return { ...scene, marks: Array.map(scene.marks, (m) => bakeMark(scene, alone, m)) }
}

/** The scene as a rasterizer is handed it: what is drawn at no opacity dropped, then its fixed lines drawn for resvg. */
export const forResvg = (scene: Scene.Scene): Scene.Scene => bakeFixedStrokes(dropUnseen(scene))
