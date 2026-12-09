/**
 * Which marks are near a point: a grid of 64 px cells over a scene's marks where they are drawn (every group, pose and
 * the camera applied), made on its first query and kept for the scene, gives the candidates near a box, and `hit` and
 * `near` measure them there, where no clip hides them (the mark's own, or a group's it sits in). They answer with the
 * marks as authored. No Schema and no Effect.
 */
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import { boxed, distance, finite, flatDistance } from "./outline.ts"
import type * as Scene from "./sceneTypes.ts"
import { cuts, cutsOf, placed } from "./space.ts"

type Mark = Scene.Mark
type Point = Scene.Point
type Box = Scene.Box

const add = <K, V>(map: Map<K, Array<V>>, key: K, value: V): unknown =>
  map.get(key)?.push(value) ?? map.set(key, [value])

const CELL = 64
const WIDE = globalThis.Number.MAX_SAFE_INTEGER
const grids = /*#__PURE__*/ new WeakMap<Scene.Scene, Map<number, Array<number>>>()

const cellsOf = (b: Box, pad: number): Array<number> => {
  const [cx0, cy0] = [Math.floor((b.x - pad) / CELL), Math.floor((b.y - pad) / CELL)]
  const [cx1, cy1] = [Math.floor((b.x + b.width + pad) / CELL), Math.floor((b.y + b.height + pad) / CELL)]
  const far = Math.max(Math.abs(cx0), Math.abs(cx1), Math.abs(cy0), Math.abs(cy1)) > 2 ** 20
  if (!finite(b) || far || (cx1 - cx0 + 1) * (cy1 - cy0 + 1) > 1024) return [WIDE]
  const out: Array<number> = []
  for (let cx = cx0; cx <= cx1; cx++) for (let cy = cy0; cy <= cy1; cy++) out.push(cx * 65_536 + cy)
  return out
}

export const candidates = (scene: Scene.Scene, b: Box, pad: number): ReadonlyArray<number> => {
  if (globalThis.Number.isNaN(pad) || pad < 0) return []
  const query = cellsOf(b, pad)
  if (query.length === 1 && query[0] === WIDE) return Array.map(scene.marks, (_, i) => i)
  let grid = grids.get(scene)
  if (grid === undefined) {
    grid = new Map()
    for (const [i, m] of placed(scene).marks.entries()) for (const k of cellsOf(boxed(m), 0)) add(grid, k, i)
    grids.set(scene, grid)
  }
  const out = new Set(grid.get(WIDE))
  for (const k of query) for (const i of grid.get(k) ?? []) out.add(i)
  return [...out].sort(Number.Order)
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
    const reach = m?._tag === "Path" && !m.outline.closed ? slop + 2 : slop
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
      const [mark, there] = [scene.marks[i], drawn[i]]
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
