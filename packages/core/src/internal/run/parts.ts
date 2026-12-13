/**
 * A drawing taken apart into a visual of its parts, which `Visual.compile` puts back together exactly.
 *
 * Each run of marks that draws one model part (`mark.part`) is a scene leaf bound to the part's key (a later run of the
 * same part to `key#2`, `key#3`, …), so `Visual.ref("nodes/a")` finds it and connectors and callouts can reach it. The
 * leaves sit on a canvas, each at its marks' whole-pixel corner, over the drawing emptied of marks
 * (`Visual.withBackdrop`), which keeps its type, fit, layout and every other field. A run of marks no part claims (a
 * title, a legend) is a scene leaf bound to nothing. The canvas names the layout solver that placed the parts when the
 * type's engine did, so `Visual.audit` counts their marks as a solver's.
 *
 * Exact: a part's marks move to its corner and back by whole pixels, from a corner at or below each coordinate they
 * hold, so each move subtracts an integer no greater than a non-negative number and adds it back, which floating point
 * does without rounding.
 */
import * as Scene from "@effect-diagram/scene/Scene"
import * as Visual from "@effect-diagram/scene/Visual"
import * as Array from "effect/Array"

/** Every coordinate a mark's move changes: its transform's offset, else its centre, its outline's points or its corner. */
const coordinates = (m: Scene.Mark): { readonly xs: ReadonlyArray<number>; readonly ys: ReadonlyArray<number> } => {
  if (m.transform !== undefined) return { xs: [m.transform[4]], ys: [m.transform[5]] }
  switch (m._tag) {
    case "Ellipse":
      return { xs: [m.cx], ys: [m.cy] }
    case "Path": {
      const xs: Array<number> = []
      const ys: Array<number> = []
      for (const c of m.outline.contours) {
        c.points.forEach((v, i) => (i % 2 === 0 ? xs : ys).push(v))
      }
      return { xs, ys }
    }
    default:
      return { xs: [m.x], ys: [m.y] }
  }
}

/** The whole-pixel corner a run of marks moves to: the floor of its least coordinate, or 0 past the origin. */
const cornerOf = (marks: ReadonlyArray<Scene.Mark>): Scene.Point => {
  let x = Infinity
  let y = Infinity
  for (const m of marks) {
    const c = coordinates(m)
    for (const v of c.xs) x = Math.min(x, v)
    for (const v of c.ys) y = Math.min(y, v)
  }
  const whole = (v: number) => (Number.isFinite(v) && v > 0 && v < 2 ** 52 ? Math.floor(v) : 0)
  return { x: whole(x), y: whole(y) }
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

/** One run as a scene leaf at its corner, bound to its part's key when it draws one. */
const leafOf = (
  run: ReadonlyArray<Scene.Mark>,
  scene: Scene.Scene,
  seen: Map<string, number>
): Visual.Visual<"sync"> => {
  const corner = cornerOf(run)
  const local = corner.x === 0 && corner.y === 0
    ? run
    : Array.map(run, (m) => Scene.move(m, { x: -corner.x, y: -corner.y }))
  const leaf = Visual.fromScene({
    ...Scene.empty(Math.max(0, scene.width - corner.x), Math.max(0, scene.height - corner.y)),
    marks: local
  }).pipe(Visual.place(corner))
  const part = run[0]?.part
  if (part === undefined) return leaf
  const n = (seen.get(part) ?? 0) + 1
  seen.set(part, n)
  return Visual.bind(leaf, Visual.ref(n === 1 ? part : `${part}#${n}`))
}

/**
 * A drawn scene as a visual of its parts (see the module), the canvas filled by `solver` when a layout solver placed
 * them.
 */
export const partsOf = (scene: Scene.Scene, solver: string | undefined): Visual.Visual<"sync"> => {
  const seen = new Map<string, number>()
  const leaves = Array.map(runsOf(scene.marks), (run) => leafOf(run, scene, seen))
  const parts = Visual.canvas(leaves, {
    width: scene.width,
    height: scene.height,
    ...(solver === undefined ? {} : { solver })
  })
  return Visual.withBackdrop(parts, Visual.fromScene({ ...scene, marks: [] }))
}
