/**
 * Which marks are near a point: the scene's packed R-tree (`./spatial.ts`, over its marks where they are drawn, every
 * group, pose and the camera applied) gives the candidates near a box, and `hit` and `near` measure them there, where
 * no clip hides them (the mark's own, or a group's it sits in). They answer with the marks as authored. No Schema and
 * no Effect.
 */
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import { distance, finite, flatDistance, isOpen } from "./outline.ts"
import type * as Scene from "./sceneTypes.ts"
import { isPath } from "./sceneTypes.ts"
import { cuts, cutsOf, placed } from "./space.ts"
import { looseIndices, searchIndices } from "./spatial.ts"

type Mark = Scene.Mark
type Point = Scene.Point
type Box = Scene.Box

/**
 * The indices of the marks whose boxes come within `pad` of a box, in the scene's order, with every mark whose box is
 * not a number; every mark when the box padded is not a number. None when `pad` is negative or not a number.
 */
export const candidates = (scene: Scene.Scene, b: Box, pad: number): ReadonlyArray<number> => {
  if (globalThis.Number.isNaN(pad) || pad < 0) return []
  const query = { x: b.x - pad, y: b.y - pad, width: b.width + 2 * pad, height: b.height + 2 * pad }
  if (!finite(query)) return Array.map(scene.marks, (_, i) => i)
  const loose = looseIndices(scene)
  const found = searchIndices(scene, query)
  return loose.length === 0 ? found : Array.sort([...loose, ...found], Number.Order)
}

export const around = (at: Point): Box => ({ ...at, width: 0, height: 0 })

/**
 * How far a point is from a mark where it is drawn: from its outline and its own clip (`distance`), and from the clip
 * of each group it sits in, the farthest of them.
 */
const reachTo = (scene: Scene.Scene, authored: Mark | undefined, there: Mark, at: Point): number => {
  const own = distance(there, at)
  if (authored === undefined) return own
  return Array.reduce(cutsOf(scene, authored), own, (d, c) => Math.max(d, flatDistance(c, at, false)))
}

/**
 * The topmost mark of a part under a point, decorations skipped: shapes within `slop`, lines within `slop + 2`. A
 * point a clip hides (the mark's own, or a group's it sits in) is as far as the clip's edge.
 */
export const hit = (scene: Scene.Scene, at: Point, slop = 4): Mark | undefined => {
  const drawn = placed(scene).marks
  const cut = cuts(scene)
  const top = Array.findLast(candidates(scene, around(at), slop + 2), (i) => {
    const m = drawn[i]
    const reach = isPath(m) && isOpen(m.outline) ? slop + 2 : slop
    return m !== undefined && m.part !== undefined && m.role !== "decoration" &&
      (cut ? reachTo(scene, scene.marks[i], m, at) : distance(m, at)) <= reach
  })
  return Option.match(top, { onNone: () => undefined, onSome: (i) => scene.marks[i] })
}

/** The marks within `radius` of a point, nearest first, each with its distance from the point. */
export const near = (scene: Scene.Scene, at: Point, radius: number) => {
  const drawn = placed(scene).marks
  const cut = cuts(scene)
  return Array.sort(
    Array.flatMap(candidates(scene, around(at), radius), (i) => {
      const mark = scene.marks[i]
      const there = drawn[i]
      const d = there === undefined ? Infinity : (cut ? reachTo(scene, mark, there, at) : distance(there, at))
      return mark === undefined || !(d <= radius) ? [] : [{ mark, distance: d }]
    }),
    NEAREST
  )
}

/** Nearest first. */
const NEAREST: Order.Order<{ readonly distance: number }> = /*#__PURE__*/ Order.mapInput(
  Order.Number,
  (m) => m.distance
)
