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
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import { drawnBy, effectsOf, reach, strokeOf } from "../svg/defs.ts"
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
  /** The objects that content is made of: when each is the one a frame before held, so is the content. */
  readonly parts: ReadonlyArray<unknown>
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

/** A sprite to draw: its address, its SVG, and its size in device pixels. */
export interface Fresh {
  readonly address: string
  readonly svg: string
  readonly width: number
  readonly height: number
  /** The pictures its marks name, by the scene's addresses: read off its marks, never off its SVG. */
  readonly hrefs: ReadonlyArray<string>
}

/** The addresses a scene's pictures are named by, once each, read off its marks. */
export const hrefsOf = (scene: Scene.Scene): ReadonlyArray<string> => {
  const out = new Set<string>()
  for (const m of scene.marks) if (m._tag === "Image") out.add(m.href)
  return [...out]
}

/** A frame as planned: its scene with each layer pasted, the sprites it pastes, those first drawn for it, and those no frame pastes again. */
interface Plan {
  readonly scene: Scene.Scene
  readonly pastes: ReadonlyArray<string>
  readonly fresh: ReadonlyArray<Fresh>
  readonly dropped: ReadonlyArray<string>
}

/** A sprite as drawn: its content's map, its rect in device pixels at that map, and the last frame that pasted it. */
interface Sprite {
  readonly address: string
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

const ID: Matrix = [1, 0, 0, 1, 0, 0]

/** The map that applies `q`, then `p`. */
// dprint-ignore: the six products
const times = (p: Matrix, q: Matrix): Matrix => [
  p[0] * q[0] + p[2] * q[1], p[1] * q[0] + p[3] * q[1], p[0] * q[2] + p[2] * q[3], p[1] * q[2] + p[3] * q[3],
  p[0] * q[4] + p[2] * q[5] + p[4], p[1] * q[4] + p[3] * q[5] + p[5]
]

const near = (a: number, b: number) => Math.abs(a - b) <= 1e-9

const sameMap = (p: Matrix, q: Matrix): boolean =>
  near(p[0], q[0]) && near(p[1], q[1]) && near(p[2], q[2]) && near(p[3], q[3]) && near(p[4], q[4]) &&
  near(p[5], q[5])

const inverse = (m: Matrix): Matrix | undefined => {
  const det = m[0] * m[3] - m[1] * m[2]
  if (!(Math.abs(det) > 1e-12)) return undefined
  return [
    m[3] / det,
    -m[1] / det,
    -m[2] / det,
    m[0] / det,
    (m[2] * m[5] - m[3] * m[4]) / det,
    (m[1] * m[4] - m[0] * m[5]) / det
  ]
}

/** A box through a map: the box around its four corners. */
const through = (b: Box, m: Matrix): Box => {
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (const [x, y] of [[b.x, b.y], [b.x + b.width, b.y], [b.x, b.y + b.height], [b.x + b.width, b.y + b.height]]) {
    const px = m[0] * (x ?? 0) + m[2] * (y ?? 0) + m[4]
    const py = m[1] * (x ?? 0) + m[3] * (y ?? 0) + m[5]
    x0 = Math.min(x0, px)
    y0 = Math.min(y0, py)
    x1 = Math.max(x1, px)
    y1 = Math.max(y1, py)
  }
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }
}

const grow = (b: Box, by: number): Box => ({
  x: b.x - by,
  y: b.y - by,
  width: b.width + 2 * by,
  height: b.height + 2 * by
})

const union = (boxes: ReadonlyArray<Box>): Box => {
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (const b of boxes) {
    if (
      !(globalThis.Number.isFinite(b.x) && globalThis.Number.isFinite(b.y) && globalThis.Number.isFinite(b.width) &&
        globalThis.Number.isFinite(b.height))
    ) {
      continue
    }
    x0 = Math.min(x0, b.x)
    y0 = Math.min(y0, b.y)
    x1 = Math.max(x1, b.x + b.width)
    y1 = Math.max(y1, b.y + b.height)
  }
  return x1 < x0 ? { x: 0, y: 0, width: 0, height: 0 } : { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }
}

/** What a layer's content draws: how far (its boxes) and the area that costs to draw (effects and pictures). */
interface Extent {
  readonly boxes: Array<Box>
  costly: number
}

const area = (b: Box): number => Math.max(0, b.width) * Math.max(0, b.height)

/**
 * How far nodes draw, through `t`: each mark's box with half its line, its effects' reach and, for text, half its
 * size (glyphs reach past their line's box), and each group's filter region; each filter region and picture is costly.
 */
const extentOf = (defs: Scene.Defs | undefined, all: ReadonlyArray<Node>, t: Matrix, out: Extent): void => {
  for (const n of all) {
    switch (n._tag) {
      case "Camera":
        extentOf(defs, n.children, times(t, n.transform), out)
        break
      case "Group": {
        extentOf(defs, n.children, n.transform === undefined ? t : times(t, n.transform), out)
        const effects = effectsOf(defs, n.effect)
        if (effects.length > 0) {
          const drawn = drawnBy(n.children, n.transform)
          const region = through(grow(drawn.box, reach(effects) + drawn.stroke / 2 + 1), t)
          out.boxes.push(region)
          out.costly += area(region)
        }
        break
      }
      case "Layer":
        extentOf(defs, n.children, t, out)
        break
      default: {
        const m = n._tag === "Posed" ? { ...n.mark, transform: n.transform } : n
        const text = m._tag === "Text" ? m.font.size / 2 : 0
        const effects = effectsOf(defs, m.paint?.effect)
        const box = through(grow(Scene.bounds([m]), strokeOf(m) / 2 + reach(effects) + text + 1), t)
        out.boxes.push(box)
        if (m._tag === "Image" || effects.length > 0) out.costly += area(box)
      }
    }
  }
}

const hasEffect = (defs: Scene.Defs | undefined, names: string | ReadonlyArray<string> | undefined): boolean =>
  effectsOf(defs, names).length > 0

const blends = (b: Scene.BlendMode | undefined): boolean => b !== undefined && b !== "normal"

/** Whether a group draws what it holds into a picture of its own first: its effects or its clip. */
const isolates = (defs: Scene.Defs | undefined, g: GroupNode): boolean =>
  hasEffect(defs, g.effect) || g.clip !== undefined

/** A top-level group drawn in one run: its node, the camera it sits in, and its marks, `count` in a row from `first`. */
interface Run {
  readonly node: GroupNode
  readonly outer: Matrix
  readonly first: number
  readonly count: number
}

/** How many marks nodes hold. */
const marksIn = (nodes: ReadonlyArray<Node>): number =>
  Number.sumAll(Array.map(nodes, (n) => ("children" in n ? marksIn(n.children) : 1)))

/** Each top-level group drawn in one run; a group drawn in more than one run (its marks apart) is none. */
const runsOf = (nodes: ReadonlyArray<Node>): ReadonlyArray<Run> => {
  const runs = new Map<string, Run>()
  const split = new Set<string>()
  let at = 0
  const visit = (all: ReadonlyArray<Node>, outer: Matrix): void => {
    for (const n of all) {
      if (n._tag === "Camera") {
        visit(n.children, n.transform)
        continue
      }
      const count = "children" in n ? marksIn(n.children) : 1
      if (n._tag === "Group" && runs.has(n.id)) split.add(n.id)
      else if (n._tag === "Group") runs.set(n.id, { node: n, outer, first: at, count })
      at += count
    }
  }
  visit(nodes, ID)
  return Array.filter(Array.fromIterable(runs.values()), (r) => !split.has(r.node.id))
}

/**
 * Whether each blend in nodes falls inside a group that isolates (`isolated`: one around them does), noting in `seen`
 * whether they hold an effect or a picture.
 */
const composes = (
  defs: Scene.Defs | undefined,
  nodes: ReadonlyArray<Node>,
  isolated: boolean,
  seen: { pays: boolean }
): boolean =>
  Array.every(nodes, (n) => {
    switch (n._tag) {
      case "Camera":
      case "Layer":
        return composes(defs, n.children, isolated, seen)
      case "Group":
        if (hasEffect(defs, n.effect)) seen.pays = true
        return (isolated || !blends(n.blend)) && composes(defs, n.children, isolated || isolates(defs, n), seen)
      default: {
        const m = n._tag === "Posed" ? n.mark : n
        if (m._tag === "Image" || hasEffect(defs, m.paint?.effect)) seen.pays = true
        return isolated || !blends(m.paint?.blend)
      }
    }
  })

/**
 * Whether a run is worth a sprite and composes as one: it holds an effect or a picture, and each blend inside it falls
 * inside a group that isolates, the root among them (whose own blend the paste takes).
 */
const fits = (defs: Scene.Defs | undefined, root: GroupNode): boolean => {
  const seen = { pays: hasEffect(defs, root.effect) }
  return composes(defs, root.children, isolates(defs, root), seen) && seen.pays
}

/** The groups nodes open, as the scene gives them, each once, outermost first. */
const groupsIn = (nodes: ReadonlyArray<Node>, byId: ReadonlyMap<string, Group>, out: Set<Group>): Set<Group> => {
  for (const n of nodes) {
    const g = n._tag === "Group" ? byId.get(n.id) : undefined
    if (g !== undefined) out.add(g)
    if ("children" in n) groupsIn(n.children, byId, out)
  }
  return out
}

/**
 * What a frame's layers are made of, kept by root id from one reading to the next, and dropped with the sprites once
 * no frame has read it in the last `KEEP` planned (a stream whose group ids come and go keeps none of the gone).
 */
interface Known {
  readonly parts: ReadonlyArray<unknown>
  /** Its key; none when it is not worth a sprite (what costs to draw covers too little of it). */
  readonly key: string | undefined
  readonly box: Box
  /** The clock when a frame last read it. */
  last: number
}

const sameParts = (a: ReadonlyArray<unknown>, b: ReadonlyArray<unknown>): boolean =>
  a.length === b.length && Array.every(a, (p, i) => p === b[i])

/** A layer in another frame drawn the same, at the same map. */
const restsBeside = (l: Layer, other: ReadonlyArray<Layer> | undefined): boolean =>
  other !== undefined && Array.some(other, (o) => o.id === l.id && o.key === l.key && sameMap(o.map, l.map))

/** The whole-pixel move from one map to another, when that is all that differs. */
const whole = (to: Matrix, from: Matrix): readonly [number, number] | undefined => {
  if (!(near(to[0], from[0]) && near(to[1], from[1]) && near(to[2], from[2]) && near(to[3], from[3]))) {
    return undefined
  }
  const dx = to[4] - from[4]
  const dy = to[5] - from[5]
  const rx = Math.round(dx)
  const ry = Math.round(dy)
  return Math.abs(dx - rx) <= 1e-6 && Math.abs(dy - ry) <= 1e-6 ? [rx, ry] : undefined
}

/** Whether the next frame draws this layer's content again, so that a sprite made now is pasted there too. */
const again = (reuse: Reuse, l: Layer, after: ReadonlyArray<Layer> | undefined): boolean =>
  Option.match(Array.findFirst(after ?? [], (o) => o.id === l.id && o.key === l.key), {
    onNone: () => false,
    onSome: (next) => reuse === "moving" || whole(next.map, l.map) !== undefined
  })

/** The sprite a moving layer pastes scaled and turned: the one whose scale is nearest, if any is near enough. */
const nearest = (
  l: Layer,
  list: ReadonlyArray<Sprite>
): { readonly sprite: Sprite; readonly by: Matrix } | undefined => {
  let best: { readonly sprite: Sprite; readonly by: Matrix; readonly off: number } | undefined
  for (const sprite of list) {
    const back = inverse(sprite.map)
    if (back === undefined) continue
    const by = times(l.map, back)
    // The paste's two scales: the square roots of the eigenvalues of its linear part times its transpose.
    const a = by[0]
    const b = by[1]
    const c = by[2]
    const d = by[3]
    const p = a * a + b * b + c * c + d * d
    const q = Math.abs(a * d - b * c)
    const root = Math.sqrt(Math.max(0, p * p / 4 - q * q))
    const most = Math.sqrt(p / 2 + root)
    const least = Math.sqrt(Math.max(0, p / 2 - root))
    if (most > LARGEST || least < SMALLEST) continue
    const off = Math.max(Math.abs(Math.log(most)), Math.abs(Math.log(least)))
    if (best === undefined || off < best.off) best = { sprite, by, off }
  }
  return best
}

/** Whether a layer shows: some of it on a canvas of this many device pixels, and not faded out. */
const shows = (l: Layer, width: number, height: number): boolean => {
  const at = through(l.box, l.map)
  return l.opacity > 0 && at.x < width && at.y < height && at.x + at.width > 0 && at.y + at.height > 0
}

/** The scene with each layer's marks replaced by its paste (none for one not drawn), pastes in the viewport group. */
const pasted = (
  scene: Scene.Scene,
  now: ReadonlyArray<Layer>,
  pastes: ReadonlyMap<string, Scene.Mark | undefined>
): Scene.Scene => {
  const byFirst = new Map(Array.map(now, (l): readonly [number, Layer] => [l.first, l]))
  const marks: Array<Scene.Mark> = []
  for (let i = 0; i < scene.marks.length; i++) {
    const l = byFirst.get(i)
    const m = scene.marks[i]
    if (l === undefined || !pastes.has(l.id)) {
      if (m !== undefined) marks.push(m)
      continue
    }
    const mark = pastes.get(l.id)
    if (mark !== undefined) marks.push(mark)
    i += l.count - 1
  }
  return { ...scene, marks, groups: [...(scene.groups ?? []), { id: PASTES, space: "viewport" }] }
}

/** What one frame's plan gathers: its device pixels per scene unit, the sprites it pastes, and those drawn for it. */
interface Planning {
  readonly k: number
  readonly used: Array<string>
  readonly fresh: Array<Fresh>
}

/**
 * A planner over one video: `read` finds a frame's layers (in order: it keeps each layer's key and box while what it
 * holds stays the same objects), and `plan` decides, frame by frame, what each frame pastes and which sprites it draws
 * first. `scale` is the device pixels a scene unit takes; `write` writes a scene as the frames are written.
 */
export const planner = (options: {
  readonly scale: number
  readonly reuse: Reuse
  readonly write: (scene: Scene.Scene) => string
}) => {
  const known = new Map<string, Known>()
  const sprites = new Map<string, Array<Sprite>>()
  let clock = 0
  let made = 0

  /** A layer's extent and key, kept by its root's id for the frames after while its parts stay the same objects. */
  const measured = (id: string, content: Scene.Scene, parts: ReadonlyArray<unknown>): Known => {
    const extent: Extent = { boxes: [], costly: 0 }
    extentOf(content.defs, Scene.nested(content), ID, extent)
    const box = union(extent.boxes)
    const key = extent.costly >= DENSE * area(box) ? options.write({ ...content, width: 1, height: 1 }) : undefined
    const out: Known = { parts, key, box, last: clock }
    known.set(id, out)
    return out
  }

  /** A run as a layer, when it composes as one and is worth a sprite. */
  const layerOf = (scene: Scene.Scene, byId: ReadonlyMap<string, Group>, run: Run): ReadonlyArray<Layer> => {
    const node = run.node
    const root = byId.get(node.id)
    if (root === undefined || !fits(scene.defs, node)) return []
    const own = isolates(scene.defs, node) || blends(node.blend)
    const below = groupsIn(node.children, byId, new Set())
    const marks = scene.marks.slice(run.first, run.first + run.count)
    const parts = [own ? root : root.id, scene.defs, scene.palette, ...below, ...marks]
    const top: Group = own ? { ...root, parent: undefined, space: undefined, parallax: undefined } : { id: root.id }
    const content: Scene.Scene = { ...scene, marks, groups: [top, ...below], camera: undefined }
    const seen = known.get(root.id)
    const kept = seen !== undefined && sameParts(seen.parts, parts) ? seen : measured(root.id, content, parts)
    kept.last = clock
    const { box, key } = kept
    if (key === undefined) return []
    const k = options.scale * scene.fit.scale
    const m = own ? run.outer : times(run.outer, node.transform ?? ID)
    return [{
      id: root.id,
      content,
      parts,
      key,
      map: [k * m[0], k * m[1], k * m[2], k * m[3], k * m[4], k * m[5]],
      box,
      opacity: own ? 1 : root.opacity ?? 1,
      blend: own && blends(root.blend) ? root.blend : undefined,
      first: run.first,
      count: run.count
    }]
  }

  const read = (scene: Scene.Scene): ReadonlyArray<Layer> => {
    if (scene.groups === undefined || scene.groups.length === 0) return []
    const byId = new Map<string, Group>()
    for (const g of scene.groups) if (!byId.has(g.id)) byId.set(g.id, g)
    return Array.flatMap(runsOf(Scene.nested(scene)), (run) => layerOf(scene, byId, run))
  }

  /** A sprite pasted for a layer: in place at a whole-pixel move, else through the map `by`. */
  const paste = (frame: Planning, l: Layer, sprite: Sprite, by: Matrix | readonly [number, number]): Scene.Mark => {
    sprite.last = clock
    frame.used.push(sprite.address)
    const r = sprite.rect
    const k = frame.k
    const moved = by.length === 2
    const [x, y] = moved ? [r.x + by[0], r.y + by[1]] : [r.x, r.y]
    return {
      _tag: "Image",
      id: `${PASTES}:${l.id}`,
      role: "node",
      group: PASTES,
      x: x / k,
      y: y / k,
      width: r.width / k,
      height: r.height / k,
      href: sprite.address,
      fit: "fill",
      ...(!moved && { transform: [by[0], by[1], by[2], by[3], by[4] / k, by[5] / k] }),
      ...((l.opacity < 1 || l.blend !== undefined) && {
        paint: { ...(l.opacity < 1 && { opacity: l.opacity }), ...(l.blend !== undefined && { blend: l.blend }) }
      })
    }
  }

  /** A new sprite of a layer at its map, cut to whole device pixels around it; none when it is too large. */
  const draw = (frame: Planning, l: Layer): Sprite | undefined => {
    const at = through(l.box, l.map)
    const x0 = Math.floor(at.x) - 1
    const y0 = Math.floor(at.y) - 1
    const rect = {
      x: x0,
      y: y0,
      width: Math.ceil(at.x + at.width) + 1 - x0,
      height: Math.ceil(at.y + at.height) + 1 - y0
    }
    if (!(rect.width > 0 && rect.height > 0) || rect.width * rect.height > MOST) return undefined
    const s = options.scale
    const m = l.map
    const camera: Matrix = [m[0] / s, m[1] / s, m[2] / s, m[3] / s, (m[4] - rect.x) / s, (m[5] - rect.y) / s]
    const content = {
      ...l.content,
      width: rect.width / s,
      height: rect.height / s,
      camera,
      fit: { ...l.content.fit, scale: 1 }
    }
    const sprite: Sprite = { address: layerAt(made++), map: l.map, rect, last: clock }
    frame.fresh.push({
      address: sprite.address,
      svg: options.write(content),
      width: rect.width,
      height: rect.height,
      hrefs: hrefsOf(content)
    })
    const list = sprites.get(l.key)
    if (list === undefined) sprites.set(l.key, [sprite])
    else list.push(sprite)
    return sprite
  }

  /**
   * What a showing layer pastes: a sprite at a whole-pixel move; else, while it moves, one scaled and turned; else
   * one drawn now, if it rests or the next frame pastes it too. None draws the layer in the frame.
   */
  const choose = (
    frame: Planning,
    l: Layer,
    before: ReadonlyArray<Layer> | undefined,
    after: ReadonlyArray<Layer> | undefined
  ): Scene.Mark | undefined => {
    const list = sprites.get(l.key) ?? []
    for (const sprite of list) {
      const by = whole(l.map, sprite.map)
      if (by !== undefined) return paste(frame, l, sprite, by)
    }
    const rests = restsBeside(l, before) || restsBeside(l, after)
    const found = options.reuse === "moving" && !rests ? nearest(l, list) : undefined
    if (found !== undefined) return paste(frame, l, found.sprite, found.by)
    if (!(rests || again(options.reuse, l, after))) return undefined
    const sprite = draw(frame, l)
    return sprite === undefined ? undefined : paste(frame, l, sprite, [0, 0])
  }

  /** Drops the sprites no frame has pasted, and the layers no frame has read, in the last `KEEP` planned. */
  const evict = (): ReadonlyArray<string> => {
    for (const [id, k] of known) if (k.last < clock - KEEP) known.delete(id)
    const dropped: Array<string> = []
    for (const [key, list] of sprites) {
      const kept = Array.filter(list, (s) => s.last >= clock - KEEP)
      for (const s of list) if (s.last < clock - KEEP) dropped.push(s.address)
      if (kept.length === 0) sprites.delete(key)
      else sprites.set(key, kept)
    }
    return dropped
  }

  const plan = (
    scene: Scene.Scene,
    now: ReadonlyArray<Layer>,
    before: ReadonlyArray<Layer> | undefined,
    after: ReadonlyArray<Layer> | undefined
  ): Plan => {
    clock++
    const frame: Planning = { k: options.scale * scene.fit.scale, used: [], fresh: [] }
    // A layer that shows takes its paste, if it has one; one that doesn't is left out (none).
    const pastes = new Map<string, Scene.Mark | undefined>()
    for (const l of now) {
      if (!shows(l, scene.width * frame.k, scene.height * frame.k)) {
        pastes.set(l.id, undefined)
        continue
      }
      const mark = choose(frame, l, before, after)
      if (mark !== undefined) pastes.set(l.id, mark)
    }
    const dropped = evict()
    return {
      scene: pastes.size === 0 ? scene : pasted(scene, now, pastes),
      pastes: frame.used,
      fresh: frame.fresh,
      dropped
    }
  }

  return { read, plan }
}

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
