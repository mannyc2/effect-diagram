/**
 * A scene's marks looked up, each lookup made once and kept for the scene: by id, part and group as they are authored,
 * and by box where they are drawn (every group, pose and the camera applied). `hit` and `near` measure what a search
 * finds, where no clip hides it (the mark's own, or a group's it sits in), and answer with the marks as authored. No
 * Schema and no Effect.
 */
import * as Array from "effect/Array"
import { memoize } from "effect/Function"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Predicate from "effect/Predicate"
import { inflate, overlaps, union } from "../geometry/box.ts"
import { isPath } from "./guards.ts"
import { boxed, distance, finite, flatDistance, isOpen } from "./outline.ts"
import type * as Scene from "./sceneTypes.ts"
import { cutsOf, groupsOf, placed } from "./space.ts"

type Box = Scene.Box
type Mark = Scene.Mark
type Point = Scene.Point

/** Where the marks are in the scene's order, by each key `keys` gives them. */
const by = (scene: Scene.Scene, keys: (m: Mark) => ReadonlyArray<string>) => {
  const out = new Map<string, Array<number>>()
  for (const [i, m] of scene.marks.entries()) {
    for (const key of keys(m)) {
      const at = out.get(key)
      if (at === undefined) out.set(key, [i])
      else if (at.at(-1) !== i) at.push(i)
    }
  }
  return out
}

/** Where marks are in the scene's order: by id, by part (`part` and `parts`), and by every group they sit in. */
export const lookupOf = /*#__PURE__*/ memoize((scene: Scene.Scene) => ({
  byId: by(scene, (m) => [m.id]),
  byPart: by(scene, (m) => Array.filter([m.part, ...(m.parts ?? [])], Predicate.isNotUndefined)),
  byGroup: by(scene, (m) => Array.map(groupsOf(scene, m), (g) => g.id))
}))

const boxedIn = /*#__PURE__*/ memoize((drawn: Scene.Scene) => ({
  drawn,
  boxes: Array.map(drawn.marks, (m) => boxed(m))
}))

/** The scene as drawn, and each mark's box there. */
export const boxesOf = (scene: Scene.Scene) => boxedIn(placed(scene))

/** The box round the marks, parts and groups named, or round every mark, grown by `padding`: all zero round nothing. */
export const boundsOf = (scene: Scene.Scene, names?: ReadonlyArray<string>, padding = 0): Box => {
  const { boxes } = boxesOf(scene)
  const { byGroup, byId, byPart } = lookupOf(scene)
  const held = names === undefined ? boxes : Array.flatMap(
    names,
    (name) =>
      Array.flatMap(
        [byId, byPart, byGroup],
        (at) => Array.getSomes(Array.map(at.get(name) ?? [], (i) => Array.get(boxes, i)))
      )
  )
  return inflate(union(held) ?? { x: 0, y: 0, width: 0, height: 0 }, padding)
}

/** How many boxes one a level up is drawn round, and how many are looked through one by one, with no level over them. */
const FAN = 16
const FEW = 64

/** Past any drawing: the box of a mark whose own is not a number, so that no search misses it. */
const FAR = 1e150
const EVERYWHERE: Box = { x: -FAR, y: -FAR, width: 2 * FAR, height: 2 * FAR }

/** The marks' boxes, the box round each run of `FAN` of them, round each run of those, and so on up to a few. */
const runsOf = /*#__PURE__*/ memoize((drawn: Scene.Scene): ReadonlyArray<ReadonlyArray<Box>> => {
  let top: ReadonlyArray<Box> = Array.map(boxedIn(drawn).boxes, (b) => (finite(b) ? b : EVERYWHERE))
  const out = [top]
  while (top.length > FEW) {
    top = Array.map(Array.chunksOf(top, FAN), (run) => union(run) ?? EVERYWHERE)
    out.push(top)
  }
  return out
})

/**
 * The marks whose boxes meet a box, edges touching too, in the scene's order, with those whose own are not numbers: all
 * of them, or those behind the mark at `before`.
 */
export const search = (scene: Scene.Scene, box: Box, before = Infinity): ReadonlyArray<number> => {
  const runs = runsOf(placed(scene))
  const out: Array<number> = []
  const walk = (level: number, from: number, to: number): void => {
    const run = runs[level] ?? []
    const end = Math.min(to, run.length, level === 0 ? before : to)
    for (let i = from; i < end; i++) {
      if (!overlaps(run[i] ?? EVERYWHERE, box, -1e-9)) continue
      if (level === 0) out.push(i)
      else walk(level - 1, i * FAN, (i + 1) * FAN)
    }
  }
  walk(runs.length - 1, 0, Infinity)
  return out
}

/** The marks whose boxes meet a box, as `search` finds them, but for those whose own are not numbers. */
export const meeting = (scene: Scene.Scene, box: Box): ReadonlyArray<Mark> => {
  const { boxes } = boxesOf(scene)
  return Array.getSomes(
    Array.map(search(scene, box), (i) => Option.filter(Array.get(scene.marks, i), () => finite(boxes[i] ?? EVERYWHERE)))
  )
}

const NEAREST = /*#__PURE__*/ Order.mapInput(Order.Number, (m: { readonly distance: number }) => m.distance)

/** Up to `k` of the marks `keep` passes, nearest a point by their boxes (0 inside one), then in the scene's order. */
export const nearest = (scene: Scene.Scene, at: Point, k: number, keep: (m: Mark) => boolean): ReadonlyArray<Mark> => {
  const kept = Array.flatMap(Array.zip(scene.marks, boxesOf(scene).boxes), ([mark, b]) =>
    finite(b) && keep(mark)
      ? [{
        mark,
        distance: Math.hypot(
          Math.max(b.x - at.x, 0, at.x - b.x - b.width),
          Math.max(b.y - at.y, 0, at.y - b.y - b.height)
        )
      }]
      : [])
  return Array.map(Array.take(Array.sort(kept, NEAREST), k > 0 ? k : 0), (m) => m.mark)
}

/** The marks within `reach` of a point, by their boxes, and how far each is: the farthest of it and what clips it. */
const within = (scene: Scene.Scene, at: Point, reach: number) =>
  Array.flatMap(search(scene, inflate({ ...at, width: 0, height: 0 }, Math.min(reach, FAR))), (i) => {
    const mark = scene.marks[i]
    const there = placed(scene).marks[i]
    if (mark === undefined || there === undefined) return []
    const far = () =>
      Array.reduce(cutsOf(scene, mark), distance(there, at), (d, clip) => Math.max(d, flatDistance(clip, at, false)))
    return [{ mark, far }]
  })

/**
 * The topmost mark of a part under a point, decorations skipped: shapes within `slop`, lines within `slop + 2`. A
 * point a clip hides (the mark's own, or a group's it sits in) is as far as the clip's edge.
 */
export const hit = (scene: Scene.Scene, at: Point, slop = 4): Mark | undefined =>
  Option.getOrUndefined(
    Array.findLast(within(scene, at, slop + 2), ({ far, mark }) =>
      mark.part !== undefined && mark.role !== "decoration" &&
      far() <= (isPath(mark) && isOpen(mark.outline) ? slop + 2 : slop))
  )?.mark

/** The marks within `radius` of a point, nearest first, each with its distance from the point. */
export const near = (scene: Scene.Scene, at: Point, radius: number) =>
  Array.sort(
    Array.filter(
      Array.map(within(scene, at, radius), ({ far, mark }) => ({ mark, distance: far() })),
      (m) => m.distance <= radius
    ),
    NEAREST
  )
