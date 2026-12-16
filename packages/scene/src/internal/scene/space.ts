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
import * as Option from "effect/Option"
import { boxOf, clipOutline, closedAll, flat, flatOf, flatten, ID, outline, rad, ringPoints, times } from "./outline.ts"
import type { Flat } from "./outline.ts"
import type * as Scene from "./sceneTypes.ts"

type Mark = Scene.Mark
type Matrix = Scene.Matrix
type Box = Scene.Box
type Group = Scene.Group
type Point = Scene.Point

const ORIGINS = {
  center: [0.5, 0.5],
  "top-left": [0, 0],
  top: [0.5, 0],
  "top-right": [1, 0],
  left: [0, 0.5],
  right: [1, 0.5],
  "bottom-left": [0, 1],
  bottom: [0.5, 1],
  "bottom-right": [1, 1]
} as const

/** The point an origin names in a box: a named spot, a share of the box (`[u, v]`), or a point as it is. */
export const originIn = (origin: Scene.Origin | undefined, b: Box): Point => {
  if (origin === undefined || typeof origin === "string") {
    const [u, v] = ORIGINS[origin ?? "center"]
    return { x: b.x + u * b.width, y: b.y + v * b.height }
  }
  return "x" in origin ? origin : { x: b.x + origin[0] * b.width, y: b.y + origin[1] * b.height }
}

/** A pose about its origin in `box`: scaled, skewed and turned about the origin (CSS's order), then moved. */
export const poseMatrix = (pose: Scene.Pose, box: Box): Matrix => {
  const o = originIn(pose.origin, box)
  const [sx, sy] = typeof pose.scale === "number" ? [pose.scale, pose.scale] : pose.scale ?? [1, 1]
  const [kx, ky] = pose.skew ?? [0, 0]
  const r = rad(pose.rotate ?? 0)
  const [c, s] = [Math.cos(r), Math.sin(r)]
  const turned = times(times([c, s, -s, c, 0, 0], [1, Math.tan(rad(ky)), Math.tan(rad(kx)), 1, 0, 0]), [
    sx,
    0,
    0,
    sy,
    0,
    0
  ])
  return times([1, 0, 0, 1, o.x + (pose.x ?? 0), o.y + (pose.y ?? 0)], times(turned, [1, 0, 0, 1, -o.x, -o.y]))
}

/** A mark's own map: its transform, then its pose about the box it has after that transform. */
export const markMatrix = (m: Mark): Matrix | undefined =>
  m.pose === undefined ? m.transform : times(poseMatrix(m.pose, flat(m).box), m.transform ?? ID)

const QR = (m: Matrix) => {
  const [sx, det] = [Math.hypot(m[0], m[1]), m[0] * m[3] - m[1] * m[2]]
  return sx > 1e-9 && det > 1e-9
    ? { sx, sy: det / sx, sh: (m[0] * m[2] + m[1] * m[3]) / (sx * sx), r: Math.atan2(m[1], m[0]) }
    : undefined
}
const lerp = (a: number, b: number, t: number): number => a * (1 - t) + b * t

/** Two transforms mixed at any `t`, past either end too: the parallax of a layer nearer than the world is over 1. */
const blend = (x: Matrix, y: Matrix, t: number): Matrix => {
  const [a, b] = [QR(x), QR(y)]
  if (a !== undefined && b !== undefined) {
    let dr = b.r - a.r
    if (dr > Math.PI) dr -= 2 * Math.PI
    else if (dr < -Math.PI) dr += 2 * Math.PI
    const [r, sx, sy, sh] = [a.r + dr * t, lerp(a.sx, b.sx, t), lerp(a.sy, b.sy, t), lerp(a.sh, b.sh, t)]
    const [ca, sa] = [Math.cos(r), Math.sin(r)]
    return [ca * sx, sa * sx, ca * sx * sh - sa * sy, sa * sx * sh + ca * sy, lerp(x[4], y[4], t), lerp(x[5], y[5], t)]
  }
  // dprint-ignore: the six entries
  return [lerp(x[0], y[0], t), lerp(x[1], y[1], t), lerp(x[2], y[2], t), lerp(x[3], y[3], t), lerp(x[4], y[4], t), lerp(x[5], y[5], t)]
}

/**
 * Two transforms mixed at `t`: turned, scaled and sheared apart by a QR decomposition, so that a half turn stays a turn
 * rather than collapsing through a point, and moved in a straight line. Exact at both ends; past them it carries on,
 * so a curve that overshoots turns and scales past its end too.
 */
export const mixMatrix = (x: Matrix, y: Matrix, t: number): Matrix => (t === 0 ? x : t === 1 ? y : blend(x, y, t))

const NOWHERE: Box = { x: 0, y: 0, width: 0, height: 0 }

/** What a scene's groups come to: each by id, its chain (root first, a loop cut where it closes) and its map. */
interface Space {
  readonly byId: ReadonlyMap<string, Group>
  readonly chains: Map<string, ReadonlyArray<Group>>
  readonly maps: Map<string, Matrix | undefined>
  /** The clips of each group and the groups around it, where they are drawn. */
  readonly cuts: Map<string, ReadonlyArray<Flat>>
}
const spaces = /*#__PURE__*/ new WeakMap<Scene.Scene, Space>()

const spaceOf = (scene: Scene.Scene): Space => {
  const known = spaces.get(scene)
  if (known !== undefined) return known
  const byId = new Map<string, Group>()
  for (const g of scene.groups ?? []) if (!byId.has(g.id)) byId.set(g.id, g)
  const out: Space = { byId, chains: new Map(), maps: new Map(), cuts: new Map() }
  spaces.set(scene, out)
  return out
}

/** A group's chain, root first: its parents up to one with none, cut where a parent is unknown or closes a loop. */
const chainOf = (space: Space, id: string): ReadonlyArray<Group> => {
  const known = space.chains.get(id)
  if (known !== undefined) return known
  const out: Array<Group> = []
  const seen = new Set<string>()
  for (let g = space.byId.get(id); g !== undefined && !seen.has(g.id);) {
    seen.add(g.id)
    out.unshift(g)
    g = g.parent === undefined ? undefined : space.byId.get(g.parent)
  }
  space.chains.set(id, out)
  return out
}

const NO_GROUPS: ReadonlyArray<Group> = []

/** The groups a mark sits in, root first; none when it names no group or one the scene does not have. */
export const groupsOf = (scene: Scene.Scene, m: Mark): ReadonlyArray<Group> =>
  m.group === undefined ? NO_GROUPS : chainOf(spaceOf(scene), m.group)

/** The box a group's marks take through `outer`, each mark's map and those of the groups inside this one applied first. */
const boxThrough = (scene: Scene.Scene, space: Space, g: Group, outer: Matrix): Box => {
  const corners: Array<number> = []
  for (const m of scene.marks) {
    const chain = groupsOf(scene, m)
    const at = chain.indexOf(g)
    if (at < 0) continue
    let map = markMatrix(m) ?? ID
    for (const inner of Array.reverse(chain.slice(at + 1))) map = times(groupMatrixIn(scene, space, inner) ?? ID, map)
    const b = boxOf(ringPoints(flatten(m._tag === "Path" ? m.outline : outline(m), times(outer, map))))
    corners.push(b.x, b.y, b.x + b.width, b.y + b.height)
  }
  return corners.length === 0 ? NOWHERE : boxOf(corners)
}

/** The box a group's marks take in the group's space, its own transform applied and its pose not. */
const heldBox = (scene: Scene.Scene, space: Space, g: Group): Box => boxThrough(scene, space, g, g.transform ?? ID)

const groupMatrixIn = (scene: Scene.Scene, space: Space, g: Group): Matrix | undefined => {
  if (space.maps.has(g.id)) return space.maps.get(g.id)
  // Its transform alone while its box is measured: a group in a loop of parents meets itself there, and stops.
  space.maps.set(g.id, g.transform)
  const pose = g.pose
  if (pose === undefined) return g.transform
  // An origin given as a point needs no box; any other is found in the box of what the group holds.
  const at = typeof pose.origin === "object" && "x" in pose.origin ? NOWHERE : undefined
  const out = times(poseMatrix(pose, at ?? heldBox(scene, space, g)), g.transform ?? ID)
  space.maps.set(g.id, out)
  return out
}

/** A group's map in its parent's space: its transform, then its pose about the box its marks take. */
export const groupMatrix = (scene: Scene.Scene, g: Group): Matrix | undefined => groupMatrixIn(scene, spaceOf(scene), g)

/**
 * The box of what a group holds in its parent's space: its own map applied (transform and pose), its parents' and the
 * camera's not. None (all zero) for a group the scene lacks or one that holds nothing.
 */
export const groupBounds = (scene: Scene.Scene, id: string): Box => {
  const space = spaceOf(scene)
  const g = space.byId.get(id)
  return g === undefined ? NOWHERE : boxThrough(scene, space, g, groupMatrixIn(scene, space, g) ?? ID)
}

/** How much of the camera a root group takes: none in the viewport, else its parallax (1 when it gives none). */
const weightOf = (root: Group | undefined): number => root?.space === "viewport" ? 0 : root?.parallax ?? 1

/**
 * The camera a mark under this root group sees: the scene's, mixed toward none by the group's parallax (under 1, a
 * layer behind the world, which moves less; over 1, one nearer, which moves more).
 */
export const cameraFor = (scene: Scene.Scene, root: Group | undefined): Matrix | undefined => {
  const w = weightOf(root)
  return scene.camera === undefined || !(w > 0) ? undefined : w === 1 ? scene.camera : blend(ID, scene.camera, w)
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

const clipped = (g: Scene.Group): boolean => g.clip !== undefined

/** Whether any group of a scene is cut to a clip. */
export const cuts = (scene: Scene.Scene): boolean => scene.groups !== undefined && Array.some(scene.groups, clipped)

/** Whether anything but a mark's own transform places it: a group, a pose or a camera. */
export const spaced = (scene: Scene.Scene): boolean =>
  (scene.groups?.length ?? 0) > 0 || scene.camera !== undefined || Array.some(scene.marks, (m) => m.pose !== undefined)

const placedScenes = /*#__PURE__*/ new WeakMap<Scene.Scene, Scene.Scene>()

/**
 * The scene with each mark's whole map in its `transform` and its groups' opacity in its own, and no pose, group or
 * camera left to apply: itself when nothing but marks' transforms places them. Kept per scene; placing it again
 * changes nothing.
 */
export const placed = (scene: Scene.Scene): Scene.Scene => {
  const known = placedScenes.get(scene)
  if (known !== undefined) return known
  let out = scene
  if (spaced(scene)) {
    const { camera: _camera, groups: _groups, ...rest } = scene
    out = {
      ...rest,
      marks: Array.map(scene.marks, (m): Mark => {
        const map = worldMatrix(scene, m)
        if (map === m.transform && m.pose === undefined && m.group === undefined) return m
        const [{ group: _group, pose: _pose, ...own }, opacity] = [m, opacityOf(scene, m)]
        const painted = opacity === (m.paint?.opacity ?? 1) ? own : { ...own, paint: { ...m.paint, opacity } }
        return map === undefined ? painted : { ...painted, transform: map }
      })
    }
    placedScenes.set(out, out)
  }
  placedScenes.set(scene, out)
  return out
}

/** A mark's opacity as drawn: its own times each of its groups'. */
export const opacityOf = (scene: Scene.Scene, m: Mark): number =>
  Array.reduce(groupsOf(scene, m), m.paint?.opacity ?? 1, (o, g) => o * (g.opacity ?? 1))

/** Where a point of the drawing shows in the viewport: through the camera. */
export const project = (scene: Scene.Scene, point: Point): Point => {
  const c = scene.camera
  return c === undefined
    ? point
    : { x: c[0] * point.x + c[2] * point.y + c[4], y: c[1] * point.x + c[3] * point.y + c[5] }
}

/** The point of the drawing that shows at a point of the viewport: back through the camera; none when the camera flattens it. */
export const unproject = (scene: Scene.Scene, point: Point): Option.Option<Point> => {
  const c = scene.camera
  if (c === undefined) return Option.some(point)
  const det = c[0] * c[3] - c[1] * c[2]
  if (det === 0 || !globalThis.Number.isFinite(det)) return Option.none()
  const [x, y] = [point.x - c[4], point.y - c[5]]
  return Option.some({ x: (c[3] * x - c[2] * y) / det, y: (c[0] * y - c[1] * x) / det })
}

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

/** An open with the key its runs are known by: two marks in a row with the same key share the node. */
interface Keyed {
  readonly key: string
  readonly open: Open
}

const NONE: ReadonlyArray<Keyed> = []

const keyed = (made: Map<string, Keyed>, key: string, open: () => Open): Keyed => {
  const known = made.get(key)
  if (known !== undefined) return known
  const out = { key, open: open() }
  made.set(key, out)
  return out
}

/** What a writer opens around one mark, outermost first: the camera it takes, its groups, else its layer. */
const opensOf = (scene: Scene.Scene, made: Map<string, Keyed>, m: Mark): ReadonlyArray<Keyed> => {
  const camera = scene.camera
  if (m.group === undefined && camera === undefined) {
    return m.layer === undefined ? NONE : [keyed(made, `l${m.layer}`, () => ({ _tag: "Layer", id: m.layer ?? "" }))]
  }
  const chain = groupsOf(scene, m)
  const out: Array<Keyed> = []
  const w = weightOf(chain[0])
  if (camera !== undefined && w > 0) {
    out.push(keyed(made, `c${w}`, () => ({ _tag: "Camera", transform: cameraFor(scene, chain[0]) ?? camera })))
  }
  for (const g of chain) {
    out.push(keyed(made, `g${g.id}`, () => {
      const transform = groupMatrix(scene, g)
      const opacity = g.opacity === undefined || g.opacity === 1 ? undefined : g.opacity
      return {
        _tag: "Group",
        id: g.id,
        ...(transform !== undefined && { transform }),
        ...(opacity !== undefined && { opacity }),
        ...(g.clip !== undefined && { clip: g.clip }),
        ...(g.effect !== undefined && { effect: g.effect }),
        ...(g.blend !== undefined && g.blend !== "normal" && { blend: g.blend })
      }
    }))
  }
  if (chain.length === 0 && m.layer !== undefined) {
    out.push(keyed(made, `l${m.layer}`, () => ({ _tag: "Layer", id: m.layer ?? "" })))
  }
  return out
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

/**
 * A scene without groups or a camera as writers draw it: its marks in order, each run of a layer in one node. Every
 * diagram's scene takes this way, which makes nothing for a mark in no layer: the general one cost `Svg.write` 2.6%.
 */
const layered = (scene: Scene.Scene): ReadonlyArray<Nested> => {
  const out: Array<Nested> = []
  let run: { readonly _tag: "Layer"; readonly id: string; readonly children: Array<Nested> } | undefined
  for (const m of scene.marks) {
    if (m.layer === undefined) {
      run = undefined
      out.push(drawn(m))
    } else if (run?.id === m.layer) {
      run.children.push(drawn(m))
    } else {
      run = { _tag: "Layer", id: m.layer, children: [drawn(m)] }
      out.push(run)
    }
  }
  return out
}

/** The scene's marks as writers draw them, each consecutive run of a group, a layer or the camera opened once. */
export const nested = (scene: Scene.Scene): ReadonlyArray<Nested> => {
  if (scene.camera === undefined && (scene.groups === undefined || scene.groups.length === 0)) return layered(scene)
  const root: Array<Nested> = []
  const made = new Map<string, Keyed>()
  const open: Array<{ readonly key: string; readonly children: Array<Nested> }> = []
  let into = root
  for (const m of scene.marks) {
    const opens = opensOf(scene, made, m)
    let depth = 0
    while (depth < open.length && open[depth]?.key === opens[depth]?.key) depth++
    if (depth < open.length) {
      open.length = depth
      into = depth === 0 ? root : open[depth - 1]?.children ?? root
    }
    for (let k = depth; k < opens.length; k++) {
      const o = opens[k]
      if (o === undefined) continue
      const children: Array<Nested> = []
      into.push({ ...o.open, children })
      open.push({ key: o.key, children })
      into = children
    }
    into.push(drawn(m))
  }
  return root
}
