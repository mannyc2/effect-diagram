/**
 * A scene made ready for resvg before it is written for a rasterizer (`forResvg`): the marks no frame shows taken out,
 * then the lines that keep their width drawn so that resvg keeps them. `Png` and `Frames` write each scene through it.
 *
 * Marks no frame shows: resvg 2.6 (WASM and native alike) panics on a layer that lies wholly off its canvas above or
 * to the left (a mark or group drawn at an opacity under 1: its box cut to the canvas is none, and it unwraps that):
 * WASM throws `unreachable`, and the native module aborts the process. A camera that zooms in leaves fading marks
 * there (a morph's entering marks, beside the one it frames), so:
 *
 * - a mark drawn at no opacity is dropped wherever it is;
 * - a mark at an opacity under 1, with no effect of its own, is dropped when its box, as drawn, misses the canvas;
 * - a group at an opacity under 1, with no effect, loses the marks of each run it is drawn in (`Scene.nested`) when
 *   every one of them misses the canvas.
 *
 * Each such mark draws nothing, so the frame is the same without it.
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
import { isGroup, isPosed, isShape } from "../svg/tags.ts"

// Marks no frame shows -----------------------------------------------------------------------------------------------

/** Whether a mark's outline as drawn, grown by its line and a pixel, misses the canvas; one with no finite box does not. */
const misses = (scene: Scene.Scene, m: Scene.Mark): boolean => {
  const w = Scene.worldTransform(scene, m)
  const box = Geometry.boxOfFlat(Array.flatMap(Scene.outline(m).contours, (c) => Geometry.mapFlat(w, c.points)))
  if (box === undefined || !Geometry.isFiniteBox(box)) return false
  const line = ((m.paint?.strokeWidth ?? 0) / 2) * Math.max(Math.hypot(w[0], w[1]), Math.hypot(w[2], w[3]))
  return !Geometry.overlaps(Geometry.inflate(box, line + 1), { x: 0, y: 0, width: scene.width, height: scene.height })
}

const faded = (opacity: number | undefined): boolean => opacity !== undefined && opacity < 1

/** The scene without the marks no frame shows; the same scene when every mark shows. */
const dropUnseen = (scene: Scene.Scene): Scene.Scene => {
  const groups = Array.some(scene.groups ?? [], (g) => faded(g.opacity))
  if (!groups && !Array.some(scene.marks, (m) => faded(m.paint?.opacity))) return scene
  let marks: Array<Scene.Mark> = []
  /** Takes the marks nodes hold that show, and says whether one is on the canvas; asked of those that fade alone. */
  const visit = (nodes: ReadonlyArray<Scene.Nested>, fading: boolean): boolean => {
    let shows = false
    for (const n of nodes) {
      if ("children" in n) {
        const own = isGroup(n) && faded(n.opacity)
        const before = marks.length
        const within = visit(n.children, fading || own)
        // An effect of its own may reach in (a shadow).
        if (own && n.effect === undefined && !within) marks = Array.take(marks, before)
        shows = shows || within
      } else {
        const m = isPosed(n) ? n.mark : n
        const own = faded(m.paint?.opacity)
        const missing = (fading || own) && misses(scene, m)
        if (m.paint?.opacity !== 0 && !(own && missing && m.paint?.effect === undefined)) marks.push(m)
        shows = shows || !missing
      }
    }
    return shows
  }
  visit(groups ? Scene.nested(scene) : scene.marks, false)
  return marks.length === scene.marks.length ? scene : { ...scene, marks }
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

/** A mark whose line keeps its width drawn so that resvg draws it so, in a scene drawn `fit` times its size. */
const bakeMark = (scene: Scene.Scene, alone: Scene.Scene, m: Scene.Mark): Scene.Mark => {
  const paint = m.paint
  if (paint?.strokeScaling !== "fixed" || paint.stroke === undefined || !isShape(m) || m.clip !== undefined) return m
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
    ...m,
    _tag: "Path",
    pose: undefined,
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

/** The scene as a rasterizer is handed it: what no frame shows dropped, then its fixed lines drawn for resvg. */
export const forResvg = (scene: Scene.Scene): Scene.Scene => bakeFixedStrokes(dropUnseen(scene))
