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
 * - a group at an opacity under 1, with no effect, loses its marks when every one of them misses the canvas.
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

// Marks no frame shows -----------------------------------------------------------------------------------------------

type Corners = { readonly x0: number; readonly y0: number; readonly x1: number; readonly y1: number }

/** The box of a mark as drawn (its outline through its whole map), grown by its line and a pixel. */
const drawnBox = (scene: Scene.Scene, m: Scene.Mark): Corners => {
  const w = Scene.worldTransform(scene, m)
  const xs: Array<number> = []
  const ys: Array<number> = []
  for (const c of Scene.outline(m).contours) {
    for (let i = 0; i + 1 < c.points.length; i += 2) {
      const x = c.points[i] ?? 0
      const y = c.points[i + 1] ?? 0
      xs.push(w[0] * x + w[2] * y + w[4])
      ys.push(w[1] * x + w[3] * y + w[5])
    }
  }
  const grow = ((m.paint?.strokeWidth ?? 0) / 2) * Math.max(Math.hypot(w[0], w[1]), Math.hypot(w[2], w[3])) + 1
  const lo = (v: Array<number>) => Array.reduce(v, Infinity, (a, b) => Math.min(a, b))
  const hi = (v: Array<number>) => Array.reduce(v, -Infinity, (a, b) => Math.max(a, b))
  return { x0: lo(xs) - grow, y0: lo(ys) - grow, x1: hi(xs) + grow, y1: hi(ys) + grow }
}

/** Whether a mark, as drawn, misses the scene's canvas; a mark with no outline points, or none finite, does not. */
const misses = (scene: Scene.Scene, m: Scene.Mark): boolean => {
  const b = drawnBox(scene, m)
  if (!Array.every([b.x0, b.y0, b.x1, b.y1], Number.isFinite)) return false
  return b.x1 < 0 || b.y1 < 0 || b.x0 > scene.width || b.y0 > scene.height
}

const faded = (opacity: number | undefined): boolean => opacity !== undefined && opacity < 1

/** A scene's groups: by id, and the one each mark and group sits in. */
const groupsIn = (scene: Scene.Scene) => {
  const all = scene.groups ?? []
  const byId = new Map(Array.map(all, (g) => [g.id, g] as const))
  const named = (id: string | undefined): Scene.Group | undefined => (id === undefined ? undefined : byId.get(id))
  return { all, around: (m: Scene.Mark) => named(m.group), parent: (g: Scene.Group) => named(g.parent) }
}

/**
 * The groups that pass `test`, or sit in one that does, however deep. Each group is asked once: a walk out from a
 * group stops at one already known, or where its groups come back on themselves (each group of such a ring sits in
 * all of it).
 */
const groupsWithin = (
  { all, parent }: ReturnType<typeof groupsIn>,
  test: (g: Scene.Group) => boolean
): ReadonlySet<Scene.Group> => {
  const known = new Map<Scene.Group, boolean>()
  for (const start of all) {
    const chain = new Set<Scene.Group>()
    let g: Scene.Group | undefined = start
    while (g !== undefined && !known.has(g) && !chain.has(g)) {
      chain.add(g)
      g = parent(g)
    }
    const walked = [...chain]
    let passes = g !== undefined && (known.get(g) ?? Array.some(walked.slice(walked.indexOf(g)), test))
    for (const inner of Array.reverse(walked)) {
      passes = passes || test(inner)
      known.set(inner, passes)
    }
  }
  return new Set(Array.filter(all, (g) => known.get(g) === true))
}

/**
 * The scene without the marks no frame shows; the same scene when every mark shows. What its groups say is read once a
 * group, so the work grows with the marks and the groups, not with one times the other.
 */
const dropUnseen = (scene: Scene.Scene): Scene.Scene => {
  const groups = groupsIn(scene)
  if (
    !Array.some(scene.marks, (m) => faded(m.paint?.opacity)) && !Array.some(groups.all, (g) => faded(g.opacity))
  ) return scene
  const inside = (some: ReadonlySet<Scene.Group>, m: Scene.Mark): boolean => {
    const g = groups.around(m)
    return g !== undefined && some.has(g)
  }
  const fading = groupsWithin(groups, (g) => faded(g.opacity))
  const missing = new Set(
    Array.filter(scene.marks, (m) => (faded(m.paint?.opacity) || inside(fading, m)) && misses(scene, m))
  )
  // The groups that hold a mark that shows on the canvas, however deep: a walk out stops at one already found.
  const showing = new Set<Scene.Group>()
  for (const m of scene.marks) {
    if (missing.has(m)) continue
    for (let g = groups.around(m); g !== undefined && !showing.has(g); g = groups.parent(g)) showing.add(g)
  }
  // A faded group with no effect of its own (a shadow may reach in) none of whose marks shows on the canvas.
  const gone = groupsWithin(groups, (g) => faded(g.opacity) && g.effect === undefined && !showing.has(g))
  const unseen = (m: Scene.Mark): boolean =>
    m.paint?.opacity === 0 ||
    (faded(m.paint?.opacity) && m.paint?.effect === undefined && missing.has(m)) ||
    inside(gone, m)
  const marks = Array.filter(scene.marks, (m) => !unseen(m))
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

/** The scene as a rasterizer is handed it: what no frame shows dropped, then its fixed lines drawn for resvg. */
export const forResvg = (scene: Scene.Scene): Scene.Scene => bakeFixedStrokes(dropUnseen(scene))
