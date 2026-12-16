/**
 * Marks no frame shows, taken out before a scene is written for resvg. resvg 2.6 (WASM and native alike) panics on a
 * layer that lies wholly off its canvas above or to the left (a mark or group drawn at an opacity under 1: its box cut
 * to the canvas is none, and it unwraps that): WASM throws `unreachable`, and the native module aborts the process.
 * A camera that zooms in leaves fading marks there (a morph's entering marks, beside the one it frames), so:
 *
 * - a mark drawn at no opacity is dropped wherever it is;
 * - a mark at an opacity under 1, with no effect of its own, is dropped when its box, as drawn, misses the canvas;
 * - a group at an opacity under 1, with no effect, loses its marks when every one of them misses the canvas.
 *
 * Each such mark draws nothing, so the frame is the same without it. Plain.
 */
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"

type Box = { readonly x0: number; readonly y0: number; readonly x1: number; readonly y1: number }

/** The box of a mark as drawn (its outline through its whole map), grown by its line and a pixel. */
const drawnBox = (scene: Scene.Scene, m: Scene.Mark): Box => {
  const w = Scene.worldTransform(scene, m)
  const xs: Array<number> = []
  const ys: Array<number> = []
  for (const c of Scene.outline(m).contours) {
    for (let i = 0; i + 1 < c.points.length; i += 2) {
      const [x, y] = [c.points[i] ?? 0, c.points[i + 1] ?? 0]
      xs.push(w[0] * x + w[2] * y + w[4])
      ys.push(w[1] * x + w[3] * y + w[5])
    }
  }
  const grow = ((m.paint?.strokeWidth ?? 0) / 2) * Math.max(Math.hypot(w[0], w[1]), Math.hypot(w[2], w[3])) + 1
  const [lo, hi] = [
    (v: Array<number>) => Array.reduce(v, Infinity, (a, b) => Math.min(a, b)),
    (v: Array<number>) => Array.reduce(v, -Infinity, (a, b) => Math.max(a, b))
  ]
  return { x0: lo(xs) - grow, y0: lo(ys) - grow, x1: hi(xs) + grow, y1: hi(ys) + grow }
}

/** Whether a mark, as drawn, misses the scene's canvas; a mark with no outline points, or none finite, does not. */
const misses = (scene: Scene.Scene, m: Scene.Mark): boolean => {
  const b = drawnBox(scene, m)
  if (!Array.every([b.x0, b.y0, b.x1, b.y1], Number.isFinite)) return false
  return b.x1 < 0 || b.y1 < 0 || b.x0 > scene.width || b.y0 > scene.height
}

const faded = (opacity: number | undefined): boolean => opacity !== undefined && opacity < 1

/** The groups a mark sits in, from its own out. */
const groupsOf = (byId: ReadonlyMap<string, Scene.Group>, m: Scene.Mark): ReadonlyArray<Scene.Group> => {
  const out: Array<Scene.Group> = []
  for (let g = m.group === undefined ? undefined : byId.get(m.group); g !== undefined && !out.includes(g);) {
    out.push(g)
    g = g.parent === undefined ? undefined : byId.get(g.parent)
  }
  return out
}

/** The scene without the marks no frame shows; the same scene when every mark shows. */
export const dropUnseen = (scene: Scene.Scene): Scene.Scene => {
  const byId = new Map(Array.map(scene.groups ?? [], (g) => [g.id, g] as const))
  const fadedGroups = Array.filter(scene.groups ?? [], (g) => faded(g.opacity))
  if (!Array.some(scene.marks, (m) => faded(m.paint?.opacity)) && fadedGroups.length === 0) return scene
  const inFaded = (m: Scene.Mark): boolean => Array.some(groupsOf(byId, m), (g) => faded(g.opacity))
  const missing = new Set(
    Array.filter(scene.marks, (m) => (faded(m.paint?.opacity) || inFaded(m)) && misses(scene, m))
  )
  // A faded group with no effect of its own (a shadow may reach in) none of whose marks shows on the canvas.
  const gone = new Set(Array.filter(fadedGroups, (g) =>
    g.effect === undefined &&
    Array.every(Array.filter(scene.marks, (m) => groupsOf(byId, m).includes(g)), (m) => missing.has(m))))
  const unseen = (m: Scene.Mark): boolean =>
    m.paint?.opacity === 0 ||
    (faded(m.paint?.opacity) && m.paint?.effect === undefined && missing.has(m)) ||
    Array.some(groupsOf(byId, m), (g) => gone.has(g))
  const marks = Array.filter(scene.marks, (m) => !unseen(m))
  return marks.length === scene.marks.length ? scene : { ...scene, marks }
}
