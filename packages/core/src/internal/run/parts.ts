/**
 * A drawing taken apart into a visual of its parts, which `Visual.compile` puts back together exactly.
 *
 * Each run of marks that draws one model part (`mark.part`) is a scene leaf bound to the part's key (a later run of the
 * same part to `key#2`, `key#3`, …), so `Visual.ref("nodes/a")` finds it and connectors and callouts can reach it. The
 * leaves sit on a canvas, each at its marks' whole-pixel corner, behind the drawing emptied of marks
 * (`Visual.withBackdrop`), which keeps its type, fit, layout and every other field and gives the visual its size. A run of marks no part claims (a
 * title, a legend) is a scene leaf bound to nothing. The canvas names the layout solver that placed the parts when the
 * type's engine did, so `Visual.audit` counts their marks as a solver's.
 *
 * Exact: a part's marks move to its corner and back by whole pixels, from a corner at or below each coordinate they
 * hold, so each move subtracts an integer no greater than a non-negative number and adds it back, which floating point
 * does without rounding.
 *
 * A type whose drawing is given as a visual (contract C1, D1's pilot: flowchart, sequence and pie) wraps its run in
 * `pictured`: its drawing painted in the look as `draw` paints it, taken apart so, each leaf as large as its marks
 * reach within the drawing (`"reach"`); the draw's own painting, run again over marks painted already, leaves them as
 * they are. The painted scene is kept beside the visual (`compiled`): what the visual compiles back to, so fitting
 * measures each attempt by it and lays out only the one it keeps (`finish`).
 */
import type * as Kernel from "@effect-diagram/doc/Kernel"
import * as Look from "@effect-diagram/scene/Look"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Visual from "@effect-diagram/scene/Visual"
import * as Array from "effect/Array"
import type { DrawEnv, Picture } from "./diagramTypes.ts"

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
        const p = c.points
        for (let i = 0; i + 1 < p.length; i += 2) {
          at.x = Math.min(at.x, p[i] ?? Infinity)
          at.y = Math.min(at.y, p[i + 1] ?? Infinity)
        }
      }
      return
    default:
      at.x = Math.min(at.x, m.x)
      at.y = Math.min(at.y, m.y)
  }
}

const whole = (v: number): number => (Number.isFinite(v) && v > 0 && v < 2 ** 52 ? Math.floor(v) : 0)

/** The whole-pixel corner a run of marks moves to: the floor of its least coordinate, or 0 past the origin. */
const cornerOf = (marks: ReadonlyArray<Scene.Mark>): Scene.Point => {
  const at = { x: Infinity, y: Infinity }
  for (const m of marks) least(m, at)
  return { x: whole(at.x), y: whole(at.y) }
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

/**
 * How large a run's leaf is: the rest of the drawing from its corner (`"rest"`), or as far as its marks reach within
 * the drawing, to the next whole pixel (`"reach"`).
 */
export type Sizing = "rest" | "reach"

/** How far a leaf at `from` reaches to take in marks out to `to`, within `room`: the drawing's own size. */
const reach = (from: number, to: number, room: number): number =>
  Math.max(0, (Number.isFinite(to) ? Math.min(room, Math.ceil(to)) : room) - from)

/** A run's leaf's size, at its corner. */
const sizeOf = (
  run: ReadonlyArray<Scene.Mark>,
  scene: Scene.Scene,
  corner: Scene.Point,
  sizing: Sizing
): readonly [number, number] => {
  if (sizing === "rest") return [Math.max(0, scene.width - corner.x), Math.max(0, scene.height - corner.y)]
  const box = Scene.bounds(run)
  return [reach(corner.x, box.x + box.width, scene.width), reach(corner.y, box.y + box.height, scene.height)]
}

/** One run as a scene leaf at its corner, bound to its part's key when it draws one. */
const leafOf = (
  run: ReadonlyArray<Scene.Mark>,
  scene: Scene.Scene,
  seen: Map<string, number>,
  sizing: Sizing
): Visual.Visual<"sync"> => {
  const corner = cornerOf(run)
  const local = corner.x === 0 && corner.y === 0
    ? run
    : Array.map(run, (m) => Scene.move(m, { x: -corner.x, y: -corner.y }))
  const [width, height] = sizeOf(run, scene, corner, sizing)
  const leaf = Visual.fromScene({ ...Scene.empty(width, height), marks: local }).pipe(Visual.place(corner))
  const part = run[0]?.part
  if (part === undefined) return leaf
  const n = (seen.get(part) ?? 0) + 1
  seen.set(part, n)
  return Visual.bind(leaf, Visual.ref(n === 1 ? part : `${part}#${n}`))
}

/**
 * A drawn scene as a visual of its parts (see the module), the canvas filled by `solver` when a layout solver placed
 * them, each leaf sized as `sizing` says (the rest of the drawing from its corner unless told).
 */
export const partsOf = (
  scene: Scene.Scene,
  solver: string | undefined,
  sizing: Sizing = "rest"
): Visual.Visual<"sync"> => {
  const seen = new Map<string, number>()
  const leaves = Array.map(runsOf(scene.marks), (run) => leafOf(run, scene, seen, sizing))
  const parts = Visual.canvas(leaves, solver === undefined ? undefined : { solver })
  return Visual.withBackdrop(Visual.fromScene({ ...scene, marks: [] }), parts)
}

/** Each visual `pictured` gave, by the painted scene it was taken apart from. */
const painted = /*#__PURE__*/ new WeakMap<Visual.Visual<"sync">, Scene.Scene>()

/**
 * The scene a visual `pictured` gave compiles back to, with no layout: the painted scene it was taken apart from (a
 * `-0` it holds compiles to `0`, alike to every measure). Undefined for any other visual.
 */
export const compiled = (visual: Visual.Visual<"sync">): Scene.Scene | undefined => painted.get(visual)

/**
 * A drawn scene as a type's visual: painted in the attempt's look as `draw` paints it, then taken apart. Unobserved:
 * this painting is each attempt's, and the draw's own painting of the fitted scene (`Pipeline.finishWith`) is the one
 * it tells, once a draw however many attempts fitting runs.
 */
const visualOf = (
  drawn: Scene.Scene,
  env: DrawEnv,
  draws: ReadonlyArray<keyof Look.Style>
): Visual.Visual<"sync"> => {
  const [scene] = Scene.legible(Scene.repaint(Look.paint(drawn, env.style, env.look, draws), env.look), env.look)
  const solved = Array.some(env.engines, (e) => e.name === scene.engine)
  const visual = partsOf(scene, solved ? scene.engine : undefined, "reach")
  painted.set(visual, scene)
  return visual
}

/**
 * A drawing's run giving its visual when it ends (see the module); on the way it peeks the scenes the run peeks, a
 * layout's best so far.
 */
export const pictured = (
  run: Kernel.Run<Scene.Scene>,
  env: DrawEnv,
  draws: ReadonlyArray<keyof Look.Style> = []
): Kernel.Run<Picture> => {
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
