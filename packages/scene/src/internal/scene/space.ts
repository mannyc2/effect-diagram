/**
 * Where a mark is drawn: its own pose about its box, the groups it sits in (each posed about the box of what it holds,
 * after its transform), root first, and the scene's camera, which a root group takes in full (`parallax` 1, the
 * default), in part, or not at all (`space: "viewport"`).
 *
 * A scene without groups, poses or a camera is placed as it is. One with them is placed once (kept per scene) into a
 * scene whose marks carry their whole map in `transform`, which every query of geometry reads: hit-testing, the
 * parts and their boxes, frames, and the lint. Writers read `nested`: runs of marks in their groups. No Schema and no
 * Effect.
 */
import * as Array from "effect/Array"
import { memoize, memoizeIdempotent } from "effect/Function"
import * as Option from "effect/Option"
import { apply, invertOver, mix, similarity, translation } from "../geometry/affine.ts"
import { spot, union } from "../geometry/box.ts"
import type { Vec } from "../geometry/vec.ts"
import { clipOutline, closedAll, flat, flatOf, ID, outlineOf, rad, times } from "./outline.ts"
import type { Flat } from "./outline.ts"
import type * as Scene from "./sceneTypes.ts"

type Mark = Scene.Mark
type Matrix = Scene.Matrix
type Box = Scene.Box
type Group = Scene.Group
type Point = Scene.Point

const ORIGINS: Readonly<Record<Extract<Scene.Origin, string>, Vec>> = {
  center: [0.5, 0.5],
  "top-left": [0, 0],
  top: [0.5, 0],
  "top-right": [1, 0],
  left: [0, 0.5],
  right: [1, 0.5],
  "bottom-left": [0, 1],
  bottom: [0.5, 1],
  "bottom-right": [1, 1]
}

/** The point an origin names in a box: a named spot, a share of the box (`[u, v]`), or a point as it is. */
export const originIn = (origin: Scene.Origin | undefined, b: Box): Point => {
  if (origin === undefined || typeof origin === "string") {
    return spot(b, ...ORIGINS[origin ?? "center"])
  }
  return "x" in origin ? origin : spot(b, ...origin)
}

/** A pose about its origin in `box`: scaled, skewed and turned about the origin (CSS's order), then moved. */
export const poseMatrix = (pose: Scene.Pose, box: Box): Matrix => {
  const o = originIn(pose.origin, box)
  const [sx, sy] = typeof pose.scale === "number" ? [pose.scale, pose.scale] : pose.scale ?? [1, 1]
  const [kx, ky] = pose.skew ?? [0, 0]
  const skewed = times(similarity(pose.rotate ?? 0, 1), [1, Math.tan(rad(ky)), Math.tan(rad(kx)), 1, 0, 0])
  const held = times(times(skewed, [sx, 0, 0, sy, 0, 0]), translation(-o.x, -o.y))
  return times(translation(o.x + (pose.x ?? 0), o.y + (pose.y ?? 0)), held)
}

/** A mark's own map: its transform, then its pose about the box it has after that transform. */
export const markMatrix = (m: Mark): Matrix | undefined =>
  m.pose === undefined ? m.transform : times(poseMatrix(m.pose, flat(m).box), m.transform ?? ID)

const NOWHERE: Box = { x: 0, y: 0, width: 0, height: 0 }

/** What a scene's groups come to: each by id, its chain (root first, a loop cut where it closes) and its map. */
interface Space {
  readonly byId: ReadonlyMap<string, Group>
  readonly chains: Map<string, ReadonlyArray<Group>>
  readonly maps: Map<string, Matrix | undefined>
  /** The clips of each group and the groups around it, where they are drawn. */
  readonly cuts: Map<string, ReadonlyArray<Flat>>
}

const spaceOf = /*#__PURE__*/ memoize((scene: Scene.Scene): Space => {
  const byId = new Map<string, Group>()
  for (const g of scene.groups ?? []) if (!byId.has(g.id)) byId.set(g.id, g)
  return { byId, chains: new Map(), maps: new Map(), cuts: new Map() }
})

/** A group's chain, root first: its parents up to one with none, cut where a parent is unknown or closes a loop. */
export const chainOf = (scene: Scene.Scene, id: string): ReadonlyArray<Group> => {
  const { byId, chains } = spaceOf(scene)
  const known = chains.get(id)
  if (known !== undefined) return known
  const out: Array<Group> = []
  for (let g = byId.get(id); g !== undefined && !out.includes(g);) {
    out.unshift(g)
    g = g.parent === undefined ? undefined : byId.get(g.parent)
  }
  chains.set(id, out)
  return out
}

const NO_GROUPS: ReadonlyArray<Group> = []

/** The groups a mark sits in, root first; none when it names no group or one the scene does not have. */
export const groupsOf = (scene: Scene.Scene, m: Mark): ReadonlyArray<Group> =>
  m.group === undefined ? NO_GROUPS : chainOf(scene, m.group)

/** The box a group's marks take through `outer`, each mark's map and those of the groups inside this one applied first. */
const boxThrough = (scene: Scene.Scene, g: Group, outer: Matrix): Box => {
  const boxes: Array<Box> = []
  for (const m of scene.marks) {
    const chain = groupsOf(scene, m)
    const at = chain.indexOf(g)
    if (at < 0) continue
    let map = markMatrix(m) ?? ID
    for (const inner of Array.reverse(chain.slice(at + 1))) map = times(groupMatrix(scene, inner) ?? ID, map)
    boxes.push(flatOf(outlineOf(m), times(outer, map)).box)
  }
  return union(boxes) ?? NOWHERE
}

/** A group's map in its parent's space: its transform, then its pose about the box its marks take. */
export const groupMatrix = (scene: Scene.Scene, g: Group): Matrix | undefined => {
  const { maps } = spaceOf(scene)
  if (maps.has(g.id)) return maps.get(g.id)
  // Its transform alone while its box is measured: a group in a loop of parents meets itself there, and stops.
  maps.set(g.id, g.transform)
  const { pose, transform = ID } = g
  if (pose === undefined) return g.transform
  // An origin given as a point needs no box; any other is found in the box of what the group holds.
  const needless = typeof pose.origin === "object" && "x" in pose.origin
  const out = times(poseMatrix(pose, needless ? NOWHERE : boxThrough(scene, g, transform)), transform)
  maps.set(g.id, out)
  return out
}

/**
 * The box of what a group holds in its parent's space: its own map applied (transform and pose), its parents' and the
 * camera's not. None (all zero) for a group the scene lacks or one that holds nothing.
 */
export const groupBounds = (scene: Scene.Scene, id: string): Box => {
  const g = spaceOf(scene).byId.get(id)
  return g === undefined ? NOWHERE : boxThrough(scene, g, groupMatrix(scene, g) ?? ID)
}

/** How much of the camera a root group takes: none in the viewport, else its parallax (1 when it gives none). */
const weightOf = (root: Group | undefined): number => root?.space === "viewport" ? 0 : root?.parallax ?? 1

/**
 * The camera a mark under this root group sees: the scene's, mixed toward none by the group's parallax (under 1, a
 * layer behind the world, which moves less; over 1, one nearer, which moves more).
 */
export const cameraFor = (scene: Scene.Scene, root: Group | undefined): Matrix | undefined => {
  const w = weightOf(root)
  return scene.camera === undefined || !(w > 0) ? undefined : w === 1 ? scene.camera : mix(ID, scene.camera, w)
}

/** A mark's whole map: its own, then each group's from the innermost out, then the camera. */
export const worldMatrix = (scene: Scene.Scene, m: Mark): Matrix | undefined => {
  const chain = groupsOf(scene, m)
  let map = markMatrix(m)
  for (const g of Array.reverse(chain)) {
    const own = groupMatrix(scene, g)
    if (own !== undefined) map = times(own, map ?? ID)
  }
  const camera = cameraFor(scene, chain[0])
  return camera === undefined ? map : times(camera, map ?? ID)
}

const UNCUT: ReadonlyArray<Flat> = []

/**
 * The clips of the groups a mark sits in, each where it is drawn (through the group's map, those around it and the
 * camera): nothing of the mark shows outside any of them. Kept per group.
 */
export const cutsOf = (scene: Scene.Scene, m: Mark): ReadonlyArray<Flat> => {
  const chain = groupsOf(scene, m)
  const inner = chain[chain.length - 1]
  if (inner === undefined) return UNCUT
  const space = spaceOf(scene)
  const known = space.cuts.get(inner.id)
  if (known !== undefined) return known
  const out: Array<Flat> = []
  let map = cameraFor(scene, chain[0])
  for (const g of chain) {
    const own = groupMatrix(scene, g)
    if (own !== undefined) map = times(map ?? ID, own)
    if (g.clip !== undefined) out.push(flatOf(closedAll(clipOutline(g.clip)), map))
  }
  const cuts = out.length === 0 ? UNCUT : out
  space.cuts.set(inner.id, cuts)
  return cuts
}

/** Whether any group of a scene is cut to a clip. */
export const cuts = (scene: Scene.Scene): boolean => Array.some(scene.groups ?? [], (g) => g.clip !== undefined)

/** Whether anything but a mark's own transform places it: a group, a pose or a camera. */
export const spaced = (scene: Scene.Scene): boolean =>
  (scene.groups?.length ?? 0) > 0 || scene.camera !== undefined || Array.some(scene.marks, (m) => m.pose !== undefined)

/**
 * The scene with each mark's whole map in its `transform` and its groups' opacity in its own, and no pose, group or
 * camera left to apply: itself when nothing but marks' transforms places them. Kept per scene; placing it again
 * changes nothing.
 */
export const placed = /*#__PURE__*/ memoizeIdempotent((scene: Scene.Scene): Scene.Scene => {
  if (!spaced(scene)) return scene
  const { camera: _camera, groups: _groups, ...rest } = scene
  return {
    ...rest,
    marks: Array.map(scene.marks, (m): Mark => {
      const map = worldMatrix(scene, m)
      if (map === m.transform && m.pose === undefined && m.group === undefined) return m
      const { group: _group, pose: _pose, ...own } = m
      const opacity = opacityOf(scene, m)
      const painted = opacity === (m.paint?.opacity ?? 1) ? own : { ...own, paint: { ...m.paint, opacity } }
      return map === undefined ? painted : { ...painted, transform: map }
    })
  }
})

/** A mark's opacity as drawn: its own times each of its groups'. */
export const opacityOf = (scene: Scene.Scene, m: Mark): number =>
  Array.reduce(groupsOf(scene, m), m.paint?.opacity ?? 1, (o, g) => o * (g.opacity ?? 1))

/** Where a point of the drawing shows in the viewport: through the camera. */
export const project = (scene: Scene.Scene, point: Point): Point => apply(scene.camera, point)

/** The point of the drawing that shows at a point of the viewport: back through the camera; none when the camera flattens it. */
export const unproject = (scene: Scene.Scene, point: Point): Option.Option<Point> =>
  Option.map(Option.fromUndefinedOr(invertOver(scene.camera ?? ID, 0)), (back) => apply(back, point))

/** Some marks added as one group: each takes the group's id, they follow the scene's marks, and the group is listed. */
export const group = (scene: Scene.Scene, g: Group, marks: ReadonlyArray<Mark>): Scene.Scene => ({
  ...scene,
  groups: [...Array.filter(scene.groups ?? [], (o) => o.id !== g.id), g],
  marks: [...scene.marks, ...Array.map(marks, (m) => ({ ...m, group: g.id }))]
})

/** What a writer opens around a run of marks: the camera, a group (with what it is cut to, its effects and blend) or a layer. */
type Open =
  | { readonly _tag: "Camera"; readonly transform: Matrix }
  | {
    readonly _tag: "Group"
    readonly id: string
    readonly transform?: Matrix
    readonly opacity?: number
    readonly clip?: Scene.ClipShape
    readonly effect?: string | ReadonlyArray<string>
    readonly blend?: Scene.BlendMode
  }
  | { readonly _tag: "Layer"; readonly id: string }

/** What two marks in a row share to be drawn in one node: how much of the camera they take, a layer's id, or a group. */
type Level = number | string | Group

/** What a writer opens around one mark, outermost first: the camera it takes, its groups, else its layer. */
const levelsOf = (scene: Scene.Scene, m: Mark): ReadonlyArray<Level> => {
  const chain = groupsOf(scene, m)
  const held = chain.length > 0 || m.layer === undefined ? chain : [m.layer]
  const w = scene.camera === undefined ? 0 : weightOf(chain[0])
  return w > 0 ? [w, ...held] : held
}

/** A level as the node a writer opens for it, under a root group. */
const openOf = (scene: Scene.Scene, level: Level, root: Group | undefined): Open => {
  if (typeof level === "number") return { _tag: "Camera", transform: cameraFor(scene, root) ?? ID }
  if (typeof level === "string") return { _tag: "Layer", id: level }
  const { blend, clip, effect, id, opacity } = level
  const transform = groupMatrix(scene, level)
  return {
    _tag: "Group",
    id,
    ...(transform !== undefined && { transform }),
    ...(opacity !== undefined && opacity !== 1 && { opacity }),
    ...(clip !== undefined && { clip }),
    ...(effect !== undefined && { effect }),
    ...(blend !== undefined && blend !== "normal" && { blend })
  }
}

/** One mark drawn with a pose: the map its own element takes (its transform, then its pose). */
export interface Posed {
  /** A mark with its pose. */
  readonly _tag: "Posed"
  /** The mark, drawn in its own coordinates. */
  readonly mark: Mark
  /** The map its element takes: its transform, then its pose. */
  readonly transform: Matrix
}

/** A scene as writers draw it: marks in order, each run of a group (or layer) in one node, world runs in the camera. */
export type Nested = Mark | Posed | (Open & { readonly children: ReadonlyArray<Nested> })

/** A mark as writers draw it: itself, or with its pose, the map its own element takes. */
const drawn = (m: Mark): Nested => {
  const own = m.pose === undefined ? undefined : markMatrix(m)
  return own === undefined ? m : { _tag: "Posed", mark: m, transform: own }
}

/** The scene's marks as writers draw them, each consecutive run of a group, a layer or the camera opened once. */
export const nested = (scene: Scene.Scene): ReadonlyArray<Nested> => {
  const root: Array<Nested> = []
  const open: Array<{ readonly level: Level; readonly children: Array<Nested> }> = []
  let into = root
  let last: Mark | undefined
  for (const m of scene.marks) {
    // A mark in the same group and layer as the one before it goes where that went.
    if (last === undefined || m.group !== last.group || m.layer !== last.layer) {
      const levels = levelsOf(scene, m)
      let depth = 0
      while (depth < open.length && open[depth]?.level === levels[depth]) depth++
      open.length = depth
      into = open[depth - 1]?.children ?? root
      for (const level of levels.slice(depth)) {
        const children: Array<Nested> = []
        into.push({ ...openOf(scene, level, groupsOf(scene, m)[0]), children })
        open.push({ level, children })
        into = children
      }
    }
    last = m
    into.push(drawn(m))
  }
  return root
}
