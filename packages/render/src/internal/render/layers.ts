/**
 * Layers: what `Frames` draws once and pastes. A layer is a top-level group that holds effects or pictures, drawn in
 * one run, whose blends fall inside effects of its own, so that it composes as one picture. What it holds is drawn
 * into a picture (a sprite) at the map one frame draws it at; a later frame that draws the same content pastes that
 * sprite instead of drawing it:
 *
 * - in place, the same pixels, where its map differs only by whole device pixels (`Frames` moves the camera by whole
 *   pixels, so a layer the camera pans over stays exact);
 * - scaled and turned, while it moves (`"moving"`): from the sprite whose scale is nearest, never more than a little
 *   larger. A frame where the layer rests (the frame before or after draws it at the same map) draws it exactly.
 *
 * A layer whose root takes no effect, clip or blend leaves its own map and fade to the paste, so a group that pops in
 * is drawn once however it scales; a root with effects keeps its map, as its effects fall in its parent's space. A
 * layer off the canvas is not drawn, nor one fully faded. Layers are read from the scene as writers draw it
 * (`Scene.nested`): a group drawn in one run is one node there. Plain.
 */
import * as Geometry from "@effect-diagram/scene/Geometry"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import { drawnBy, effectsOf, reach, strokeOf, widest } from "../svg/defs.ts"
import { through } from "../svg/near.ts"
import { isCamera, isGroup, isLayer, isPosed } from "../svg/tags.ts"
import { layerAt } from "./resvg.ts"

type Matrix = Scene.Matrix
type Box = Scene.Box
type Group = Scene.Group
type Node = Scene.Nested
/** A group as writers draw it: a run of its marks in one node, its map and styles resolved. */
type GroupNode = Extract<Node, { readonly _tag: "Group" }>

/** How frames reuse layers: scaled and turned while they move, or only where the pixels are the same. */
export type Reuse = "moving" | "exact"

/** A layer as one frame draws it. */
export interface Layer {
  /** Its root group's id. */
  readonly id: string
  /** What it draws: the scene of what it holds, the root's own map and fade left out when the paste takes them. */
  readonly content: Scene.Scene
  /** What it draws, as SVG: two frames with the same key draw the same picture at the same map. */
  readonly key: string
  /** Device pixels from the content's own coordinates. */
  readonly map: Matrix
  /** How far the content draws, in its own coordinates: each mark's box, its lines, and its effects' reach. */
  readonly box: Box
  /** The paste's fade and blend. */
  readonly opacity: number
  readonly blend: Scene.BlendMode | undefined
  /** Its marks: `count` in a row from `first`, where its paste goes. */
  readonly first: number
  readonly count: number
}

/** A sprite to draw: its address, and the scene it is a picture of. */
export interface Fresh {
  readonly address: string
  readonly content: Scene.Scene
}

/** A frame as planned: its scene with each layer pasted, the sprites first drawn for it, and those no frame pastes again. */
interface Plan {
  readonly scene: Scene.Scene
  readonly fresh: ReadonlyArray<Fresh>
  readonly dropped: ReadonlyArray<string>
}

/** A sprite as drawn: what it draws, at which map, its rect in device pixels there, and the last frame that pasted it. */
interface Sprite {
  readonly address: string
  readonly key: string
  readonly map: Matrix
  readonly rect: Box
  last: number
}

/** The group the pastes sit in: pinned to the viewport, so a paste's map is the device's, over the camera. */
const PASTES = "effect-diagram:pastes"

/** How much a paste may scale a sprite: from 60% (each step still reads every pixel it drops) to a hair over 100%. */
const SMALLEST = 0.6
const LARGEST = 1.05

/** Sprites kept past their last paste, in frames planned: enough for a layer to rest a moment and move on. */
const KEEP = 3

/**
 * How much of a layer's extent its effects and pictures must cover for it to be worth a sprite: half. A group whose
 * costly part is small beside it (a title bar with one sticker) is drawn in each frame instead.
 */
const DENSE = 0.5

/** The most device pixels a sprite takes: a layer larger than four 4K frames is drawn in each frame instead. */
const MOST = 4 * 3840 * 2160

const area = (b: Box): number => Math.max(0, b.width) * Math.max(0, b.height)

const blends = (b: Scene.BlendMode | undefined): boolean => b !== undefined && b !== "normal"

/** Whether a group draws what it holds into a picture of its own first: its effects or its clip. */
const isolates = (defs: Scene.Defs | undefined, g: GroupNode): boolean =>
  effectsOf(defs, g.effect).length > 0 || g.clip !== undefined

/** How many marks nodes hold. */
const marksIn = (nodes: ReadonlyArray<Node>): number =>
  Number.sumAll(Array.map(nodes, (n) => ("children" in n ? marksIn(n.children) : 1)))

/** A top-level node: the camera it sits in, and its marks, `count` in a row from `first`. */
interface Top<N> {
  readonly node: N
  readonly outer: Matrix
  readonly first: number
  readonly count: number
}

/** Each top-level group drawn in one run; a group drawn in more than one run (its marks apart) is none. */
const runsOf = (nodes: ReadonlyArray<Node>): ReadonlyArray<Top<GroupNode>> => {
  const runs = new Map<string, Top<GroupNode> | undefined>()
  let first = 0
  const visit = (all: ReadonlyArray<Node>, outer: Matrix): void => {
    for (const node of all) {
      if (isCamera(node)) {
        visit(node.children, node.transform)
        continue
      }
      const count = marksIn([node])
      if (isGroup(node)) runs.set(node.id, runs.has(node.id) ? undefined : { node, outer, first, count })
      first += count
    }
  }
  visit(nodes, Geometry.ID)
  return Array.filter(Array.fromIterable(runs.values()), (r) => r !== undefined)
}

/**
 * The groups a run opens inside it, as the scene gives them (`byId`), outermost first; none when it is not a layer: it
 * holds no effect and no picture, or a blend inside it falls in no group that isolates (the root among them, whose own
 * blend the paste takes).
 */
const groupsOf = (
  defs: Scene.Defs | undefined,
  root: GroupNode,
  byId: ReadonlyMap<string, Group>
): ReadonlySet<Group> | undefined => {
  const groups = new Set<Group>()
  let pays = effectsOf(defs, root.effect).length > 0
  const composes = (nodes: ReadonlyArray<Node>, isolated: boolean): boolean =>
    Array.every(nodes, (n) => {
      if (isCamera(n) || isLayer(n)) return composes(n.children, isolated)
      const group = isGroup(n)
      const mark = isPosed(n) ? n.mark : n
      const own = group ? n : "paint" in mark ? mark.paint : undefined
      pays = pays || Scene.isImage(mark) || effectsOf(defs, own?.effect).length > 0
      if (!isolated && blends(own?.blend)) return false
      if (!group) return true
      const given = byId.get(n.id)
      if (given !== undefined) groups.add(given)
      return composes(n.children, isolated || isolates(defs, n))
    })
  return composes(root.children, isolates(defs, root)) && pays ? groups : undefined
}

/** How far something draws, and whether it costs to draw: a picture, or effects. */
interface Reach {
  readonly box: Box
  readonly costs: boolean
}

/**
 * How far a mark draws through the map `t`: its box with half its line, its effects' reach and, for text, half its size
 * (glyphs reach past their line's box).
 */
const markReach = (defs: Scene.Defs | undefined, m: Scene.Mark, t: Matrix): Reach => {
  const effects = effectsOf(defs, m.paint?.effect)
  const by = strokeOf(m) / 2 + reach(effects) + (Scene.isText(m) ? m.font.size / 2 : 0)
  return { box: through(Geometry.inflate(Scene.bounds([m]), by + 1), t), costs: Scene.isImage(m) || effects.length > 0 }
}

/** How far each mark in `nodes` draws, and each group with effects: its filter region. */
const reaches = (defs: Scene.Defs | undefined, nodes: ReadonlyArray<Node>, t: Matrix): ReadonlyArray<Reach> =>
  Array.flatMap(nodes, (n) => {
    if (!("children" in n)) return [markReach(defs, isPosed(n) ? { ...n.mark, transform: n.transform } : n, t)]
    const inside = reaches(
      defs,
      n.children,
      isLayer(n) || n.transform === undefined ? t : Geometry.times(t, n.transform)
    )
    const effects = isGroup(n) ? effectsOf(defs, n.effect) : []
    if (!isGroup(n) || effects.length === 0) return inside
    const marks = drawnBy(n.children, n.transform)
    const by = reach(effects) + widest(marks) / 2
    return [...inside, { box: through(Geometry.inflate(Scene.bounds(marks), by + 1), t), costs: true }]
  })

/** How far a scene draws. None when what costs to draw covers too little of it to be worth a sprite. */
const worthOf = (scene: Scene.Scene): Box | undefined => {
  const all = reaches(scene.defs, Scene.nested(scene), Geometry.ID)
  const box = Geometry.union(Array.map(all, (r) => r.box))
  const costly = Number.sumAll(Array.map(Array.filter(all, (r) => r.costs), (r) => area(r.box)))
  return box !== undefined && costly >= DENSE * area(box) ? box : undefined
}

type Drawn = Pick<Layer, "box" | "key">

/** What a run was found to draw, and the objects that was made of: while they stay the same, so does it. */
interface Known {
  readonly parts: ReadonlyArray<unknown>
  /** None when it is not worth a sprite. */
  readonly drawn: Drawn | undefined
}

const sameParts = (a: ReadonlyArray<unknown>, b: ReadonlyArray<unknown>): boolean =>
  a.length === b.length && Array.every(a, (p, i) => p === b[i])

const near = (a: number, b: number) => Math.abs(a - b) <= 1e-9

const sameLinear = (p: Matrix, q: Matrix): boolean =>
  near(p[0], q[0]) && near(p[1], q[1]) && near(p[2], q[2]) && near(p[3], q[3])

const sameMap = (p: Matrix, q: Matrix): boolean => sameLinear(p, q) && near(p[4], q[4]) && near(p[5], q[5])

/** The whole-pixel move from one map to another, when that is all that differs. */
const whole = (to: Matrix, from: Matrix): Scene.Point | undefined => {
  const dx = to[4] - from[4]
  const dy = to[5] - from[5]
  const x = Math.round(dx)
  const y = Math.round(dy)
  return sameLinear(to, from) && Math.abs(dx - x) <= 1e-6 && Math.abs(dy - y) <= 1e-6 ? { x, y } : undefined
}

/** A layer as the frame beside it draws it, when that one draws the same. */
const beside = (l: Layer, other: ReadonlyArray<Layer> | undefined): Layer | undefined =>
  Option.getOrUndefined(Array.findFirst(other ?? [], (o) => o.id === l.id && o.key === l.key))

/** The map from the sprite a moving layer pastes scaled and turned: the one whose scale is nearest, if near enough. */
const nearest = (
  l: Layer,
  sprites: ReadonlyArray<Sprite>
): { readonly sprite: Sprite; readonly by: Matrix } | undefined => {
  let best: { readonly sprite: Sprite; readonly by: Matrix; readonly off: number } | undefined
  for (const sprite of sprites) {
    const back = Geometry.invert(sprite.map)
    if (back === undefined) continue
    const by = Geometry.times(l.map, back)
    // The paste's two scales: the square roots of the eigenvalues of its linear part times its transpose.
    const p = by[0] * by[0] + by[1] * by[1] + by[2] * by[2] + by[3] * by[3]
    const q = Geometry.det(by)
    const root = Math.sqrt(Math.max(0, p * p / 4 - q * q))
    const most = Math.sqrt(p / 2 + root)
    const least = Math.sqrt(Math.max(0, p / 2 - root))
    if (most > LARGEST || least < SMALLEST) continue
    const off = Math.max(Math.abs(Math.log(most)), Math.abs(Math.log(least)))
    if (best === undefined || off < best.off) best = { sprite, by, off }
  }
  return best
}

/** How a frame draws a layer that shows, when not by its marks: a sprite at a whole-pixel move or a map, or one drawn now. */
export type Way =
  | { readonly way: "moved"; readonly sprite: Sprite; readonly by: Scene.Point }
  | { readonly way: "mapped"; readonly sprite: Sprite; readonly by: Matrix }
  | { readonly way: "drawn" }

/**
 * The way a layer is pasted, given the sprites of what it draws (`own`) and the layer as the frames `before` and `after`
 * draw it: a sprite at a whole-pixel move; else, while it moves, one scaled and turned; else one drawn now, if it rests
 * or the next frame pastes it too. None draws the layer in the frame.
 */
export const wayOf = (
  l: Layer,
  own: ReadonlyArray<Sprite>,
  before: Layer | undefined,
  after: Layer | undefined,
  reuse: Reuse
): Way | undefined => {
  for (const sprite of own) {
    const by = whole(l.map, sprite.map)
    if (by !== undefined) return { way: "moved", sprite, by }
  }
  const rests = Array.some([before, after], (o) => o !== undefined && sameMap(o.map, l.map))
  const moving = reuse === "moving"
  const found = moving && !rests ? nearest(l, own) : undefined
  if (found !== undefined) return { way: "mapped", ...found }
  const again = after !== undefined && (moving || whole(after.map, l.map) !== undefined)
  return rests || again ? { way: "drawn" } : undefined
}

/** Where a layer's pixels lie at its map, cut to whole device pixels around it; none when they are too many. */
const rectOf = (l: Layer): Box | undefined => {
  const at = through(l.box, l.map)
  const x = Math.floor(at.x) - 1
  const y = Math.floor(at.y) - 1
  const width = Math.ceil(at.x + at.width) + 1 - x
  const height = Math.ceil(at.y + at.height) + 1 - y
  return width > 0 && height > 0 && width * height <= MOST ? { x, y, width, height } : undefined
}

/** The scene a sprite is a picture of: what a layer draws at its map in `rect`; `s` is the device pixels per scene unit. */
const pictured = ({ content, map: m }: Layer, { height, width, x, y }: Box, s: number): Scene.Scene => ({
  ...content,
  width: width / s,
  height: height / s,
  camera: [m[0] / s, m[1] / s, m[2] / s, m[3] / s, (m[4] - x) / s, (m[5] - y) / s],
  fit: { ...content.fit, scale: 1 }
})

/** The mark that pastes a sprite in a layer's place; `k` is the device pixels per scene unit. */
const pasteOf = (l: Layer, k: number, { address, rect: { height, width, x, y } }: Sprite, way: Way): Scene.Mark => {
  const { x: dx, y: dy } = way.way === "moved" ? way.by : { x: 0, y: 0 }
  const by = way.way === "mapped" ? way.by : undefined
  const faded = l.opacity < 1
  return {
    _tag: "Image",
    id: `${PASTES}:${l.id}`,
    role: "node",
    group: PASTES,
    x: (x + dx) / k,
    y: (y + dy) / k,
    width: width / k,
    height: height / k,
    href: address,
    fit: "fill",
    ...(by !== undefined && { transform: [by[0], by[1], by[2], by[3], by[4] / k, by[5] / k] }),
    ...((faded || l.blend !== undefined) && {
      paint: { ...(faded && { opacity: l.opacity }), ...(l.blend !== undefined && { blend: l.blend }) }
    })
  }
}

/** What a frame draws in a layer's place: its paste, or nothing where it does not show. */
interface Paste {
  readonly count: number
  readonly mark: Scene.Mark | undefined
}

/** The scene with each layer's marks replaced by its paste, by where they start, the pastes in the viewport group. */
const pasted = (scene: Scene.Scene, pastes: ReadonlyMap<number, Paste>): Scene.Scene => {
  const marks: Array<Scene.Mark> = []
  for (let i = 0; i < scene.marks.length; i++) {
    const paste = pastes.get(i)
    const mark = paste === undefined ? scene.marks[i] : paste.mark
    if (mark !== undefined) marks.push(mark)
    if (paste !== undefined) i += paste.count - 1
  }
  return { ...scene, marks, groups: [...(scene.groups ?? []), { id: PASTES, space: "viewport" }] }
}

/**
 * What a run is as a layer, but for how far it draws and its key; and the objects that depends on. `k` is the device
 * pixels per scene unit.
 */
const heldBy = (
  scene: Scene.Scene,
  { count, first, node, outer }: Top<GroupNode>,
  byId: ReadonlyMap<string, Group>,
  k: number
): { readonly layer: Omit<Layer, keyof Drawn>; readonly parts: ReadonlyArray<unknown> } | undefined => {
  const root = byId.get(node.id)
  const below = groupsOf(scene.defs, node, byId)
  if (root === undefined || below === undefined) return undefined
  const own = isolates(scene.defs, node) || blends(node.blend)
  const marks = scene.marks.slice(first, first + count)
  const top: Group = own ? { ...root, parent: undefined, space: undefined, parallax: undefined } : { id: root.id }
  const m = own ? outer : Geometry.times(outer, node.transform ?? Geometry.ID)
  return {
    layer: {
      id: root.id,
      content: { ...scene, marks, groups: [top, ...below], camera: undefined },
      map: [k * m[0], k * m[1], k * m[2], k * m[3], k * m[4], k * m[5]],
      opacity: own ? 1 : root.opacity ?? 1,
      blend: own && blends(root.blend) ? root.blend : undefined,
      first,
      count
    },
    parts: [own ? root : root.id, scene.defs, scene.palette, ...below, ...marks]
  }
}

interface Options {
  /** The device pixels a scene unit takes. */
  readonly scale: number
  readonly reuse: Reuse
  /** Writes all of a scene, whatever its canvas shows: scenes it writes alike draw the same. */
  readonly key: (scene: Scene.Scene) => string
}

/** Finds each frame's layers, and keeps what a run was last found to draw while what it holds stays the same objects. */
const reader = ({ key, scale }: Options) => {
  let known: ReadonlyMap<string, Known> = new Map()
  const drawnOf = (content: Scene.Scene): Known["drawn"] => {
    const box = worthOf(content)
    return box && { box, key: key({ ...content, width: 1, height: 1 }) }
  }
  return (scene: Scene.Scene): ReadonlyArray<Layer> => {
    const byId = new Map<string, Group>()
    for (const g of scene.groups ?? []) if (!byId.has(g.id)) byId.set(g.id, g)
    const now = new Map<string, Known>()
    const layers = Array.flatMap(runsOf(Scene.nested(scene)), (run): ReadonlyArray<Layer> => {
      const held = heldBy(scene, run, byId, scale * scene.fit.scale)
      if (held === undefined) return []
      const { layer, parts } = held
      const before = known.get(layer.id)
      const same = before !== undefined && sameParts(before.parts, parts)
      const kept: Known = same ? before : { parts, drawn: drawnOf(layer.content) }
      now.set(layer.id, kept)
      return kept.drawn === undefined ? [] : [{ ...layer, ...kept.drawn }]
    })
    known = now
    return layers
  }
}

/** Decides, frame by frame, what each pastes and which sprites are drawn first for it. */
const paster = ({ reuse, scale }: Options) => {
  let sprites: ReadonlyArray<Sprite> = []
  let clock = 0
  let made = 0
  return (
    scene: Scene.Scene,
    now: ReadonlyArray<Layer>,
    before: ReadonlyArray<Layer> | undefined,
    after: ReadonlyArray<Layer> | undefined
  ): Plan => {
    clock++
    const fresh: Array<Fresh> = []
    /** A new sprite of a layer, none when it is too large. */
    const draw = (l: Layer): Sprite | undefined => {
      const rect = rectOf(l)
      if (rect === undefined) return undefined
      const sprite: Sprite = { address: layerAt(made++), key: l.key, map: l.map, rect, last: clock }
      fresh.push({ address: sprite.address, content: pictured(l, rect, scale) })
      sprites = [...sprites, sprite]
      return sprite
    }
    const k = scale * scene.fit.scale
    const canvas: Box = { x: 0, y: 0, width: scene.width * k, height: scene.height * k }
    const pastes = new Map<number, Paste>()
    for (const l of now) {
      if (!(l.opacity > 0 && Geometry.overlaps(through(l.box, l.map), canvas))) {
        pastes.set(l.first, { count: l.count, mark: undefined })
        continue
      }
      const own = Array.filter(sprites, (s) => s.key === l.key)
      const way = wayOf(l, own, beside(l, before), beside(l, after), reuse)
      const sprite = way?.way === "drawn" ? draw(l) : way?.sprite
      if (way === undefined || sprite === undefined) continue
      sprite.last = clock
      pastes.set(l.first, { count: l.count, mark: pasteOf(l, k, sprite, way) })
    }
    const dropped = Array.map(Array.filter(sprites, (s) => s.last < clock - KEEP), (s) => s.address)
    sprites = Array.filter(sprites, (s) => s.last >= clock - KEEP)
    return { scene: pastes.size === 0 ? scene : pasted(scene, pastes), fresh, dropped }
  }
}

/**
 * A planner over one video: `read` finds a frame's layers, in order, and `plan` decides, frame by frame, what each
 * frame pastes and which sprites it draws first.
 */
export const planner = (options: Options) => ({ read: reader(options), plan: paster(options) })

/**
 * The scene with its camera moved by under half a device pixel to a whole one, so that what the camera pans over
 * moves by whole pixels and keeps its sprites exact. `scale` is the device pixels a scene unit takes.
 */
export const snapped = (scene: Scene.Scene, scale: number): Scene.Scene => {
  const c = scene.camera
  if (c === undefined) return scene
  const k = scale * scene.fit.scale
  const e = Math.round(c[4] * k) / k
  const f = Math.round(c[5] * k) / k
  return e === c[4] && f === c[5] ? scene : { ...scene, camera: [c[0], c[1], c[2], c[3], e, f] }
}
