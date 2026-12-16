/**
 * A drawing given as a visual (contract C1, D1's pilot: flowchart, sequence and pie draw one; the other types give
 * their scene). Internal: flowchart, sequence and pie wrap their runs in `pictured`.
 *
 * The visual is the drawing's marks painted in the look as `draw` paints them, each run of marks that draws one part
 * (`mark.part`) a scene leaf bound to the part's key (a later run of the same part to `key#2`, `key#3`, …), so
 * `Visual.ref("nodes/a")` finds it and the prepared visual's `boxOf` gives the part's box. A run no part claims (a
 * title, a legend) is a leaf bound to nothing. The leaves sit on a canvas, each at the whole-pixel corner of its marks
 * and as large as they reach within the drawing, over the drawing emptied of marks (`Visual.withBackdrop`), which keeps
 * its type, fit, layout and every other field and gives the visual its size. The canvas names the layout engine that
 * placed the parts when one of the draw's engines did, so `Visual.audit` counts their marks as a solver's.
 *
 * Exact: a leaf's marks move to its corner and back by whole pixels, from a corner at or below each coordinate they
 * hold, so the visual prepares to the painted drawing; and the draw's own painting, run again over marks painted
 * already, leaves them as they are.
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import type * as Kernel from "@effect-diagram/doc/Kernel"
import * as Look from "@effect-diagram/scene/Look"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Visual from "@effect-diagram/scene/Visual"
import * as Array from "effect/Array"

/** The least x and y a mark's move changes: its transform's offset, else its centre, its outline's points or its corner. */
const least = (m: Scene.Mark, at: { x: number; y: number }): void => {
  if (m.transform !== undefined) {
    at.x = Math.min(at.x, m.transform[4])
    at.y = Math.min(at.y, m.transform[5])
    return
  }
  switch (m._tag) {
    case "Ellipse":
      at.x = Math.min(at.x, m.cx)
      at.y = Math.min(at.y, m.cy)
      return
    case "Path":
      for (const c of m.outline.contours) {
        for (let i = 0; i + 1 < c.points.length; i += 2) {
          at.x = Math.min(at.x, c.points[i] ?? Infinity)
          at.y = Math.min(at.y, c.points[i + 1] ?? Infinity)
        }
      }
      return
    default:
      at.x = Math.min(at.x, m.x)
      at.y = Math.min(at.y, m.y)
  }
}

/** A coordinate's whole pixel: its floor, or 0 past the origin or past exact integers. */
const whole = (v: number): number => (Number.isFinite(v) && v > 0 && v < 2 ** 52 ? Math.floor(v) : 0)

/** How far a leaf at `from` reaches to take in marks out to `to`, within `room`: the drawing's own size. */
const reach = (from: number, to: number, room: number): number =>
  Math.max(0, (Number.isFinite(to) ? Math.min(room, Math.ceil(to)) : room) - from)

/** One run of marks as a scene leaf at its corner, bound to its part's key when it draws one. */
const leafOf = (run: ReadonlyArray<Scene.Mark>, scene: Scene.Scene, seen: Map<string, number>) => {
  const at = { x: Infinity, y: Infinity }
  for (const m of run) least(m, at)
  const corner = { x: whole(at.x), y: whole(at.y) }
  const box = Scene.bounds(run)
  const local = corner.x === 0 && corner.y === 0
    ? run
    : Array.map(run, (m) => Scene.move(m, { x: -corner.x, y: -corner.y }))
  const size = [reach(corner.x, box.x + box.width, scene.width), reach(corner.y, box.y + box.height, scene.height)]
  const leaf = Visual.fromScene({ ...Scene.empty(size[0] ?? 0, size[1] ?? 0), marks: local }).pipe(Visual.place(corner))
  const part = run[0]?.part
  if (part === undefined) return leaf
  const n = (seen.get(part) ?? 0) + 1
  seen.set(part, n)
  return Visual.bind(leaf, Visual.ref(n === 1 ? part : `${part}#${n}`))
}

/** The marks in runs, each run the longest stretch drawing one part (or none), in drawing order. */
const runsOf = (marks: ReadonlyArray<Scene.Mark>): ReadonlyArray<ReadonlyArray<Scene.Mark>> => {
  const runs: Array<Array<Scene.Mark>> = []
  for (const m of marks) {
    const last = runs[runs.length - 1]
    if (last !== undefined && last[0]?.part === m.part) last.push(m)
    else runs.push([m])
  }
  return runs
}

/** A drawn scene as the type's visual (see the module), painted in the attempt's look. */
export const visualOf = (
  drawn: Scene.Scene,
  env: Diagram.DrawEnv,
  draws: ReadonlyArray<keyof Look.Style> = []
): Visual.Visual<"sync"> => {
  const [scene] = Scene.legible(Scene.repaint(Look.paint(drawn, env.style, env.look, draws), env.look), env.look)
  const seen = new Map<string, number>()
  const leaves = Array.map(runsOf(scene.marks), (run) => leafOf(run, scene, seen))
  const solved = Array.some(env.engines, (e) => e.name === scene.engine)
  const parts = Visual.canvas(leaves, solved ? { solver: scene.engine } : undefined)
  return Visual.withBackdrop(Visual.fromScene({ ...scene, marks: [] }), parts)
}

/**
 * A drawing's run giving its visual (`visualOf`) when it ends; on the way it peeks the scenes the run peeks, a
 * layout's best so far.
 */
export const pictured = (
  run: Kernel.Run<Scene.Scene>,
  env: Diagram.DrawEnv,
  draws?: ReadonlyArray<keyof Look.Style>
): Kernel.Run<Diagram.Picture> => {
  let made: { readonly scene: Scene.Scene; readonly visual: Visual.Visual<"sync"> } | undefined
  return {
    get units() {
      return run.units
    },
    step: (budget) => {
      const scene = run.step(budget)
      if (scene === undefined) return undefined
      if (made?.scene !== scene) made = { scene, visual: visualOf(scene, env, draws) }
      return made.visual
    },
    peek: () => run.peek?.()
  }
}
