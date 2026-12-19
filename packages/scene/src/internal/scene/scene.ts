/**
 * The plain half of `Scene` for whole scenes: an empty one and one of page boxes; marks found by id or part, the parts
 * and their boxes, a frame around some, and the surfaces things stand on (each where it is drawn: every group, pose
 * and the camera applied); and a scene laid over, moved, filtered, deformed or repainted. No Schema and no Effect.
 */
import * as Array from "effect/Array"
import * as Order from "effect/Order"
import * as Record from "effect/Record"
import type * as Look from "../look/lookTypes.ts"
import * as Palettes from "../look/palettes.ts"
import { boxesOf, lookupOf, unionExtents } from "./index.ts"
import { bounds, finite, flat, ID, move, rad, times } from "./outline.ts"
import type * as Scene from "./sceneTypes.ts"
import { TypeId } from "./sceneTypes.ts"
import { placed } from "./space.ts"
import { isPattern, isText, matchEffect } from "./tags.ts"

type Mark = Scene.Mark
type Point = Scene.Point
type Box = Scene.Box
type Matrix = Scene.Matrix

export const find = (scene: Scene.Scene, id: string): Mark | undefined => {
  const first = lookupOf(scene).byId.get(id)?.[0]
  return first === undefined ? undefined : scene.marks[first]
}

export const ofPart = (scene: Scene.Scene, part: string): ReadonlyArray<Mark> => {
  const indices = lookupOf(scene).byPart.get(part)
  if (indices === undefined) return []
  const out: Array<Mark> = []
  for (const i of indices) {
    const m = scene.marks[i]
    if (m !== undefined) out.push(m)
  }
  return out
}

// dprint-ignore: the fields of a scene with nothing drawn
export const empty = (width: number, height: number): Scene.Scene => ({
  [TypeId]: TypeId, type: "empty", width, height, marks: [], title: "", description: "", provisional: false,
  fit: { form: "as-is", tried: [], given: undefined, needed: width, scale: 1, smallestText: 0, changes: [], problems: [] },
  look: "standard", palette: {}, engine: "none", layout: [], points: {}
})

export const fromPage = (boxes: ReadonlyArray<Scene.PageBox>, space: "viewport" | "document"): Scene.Scene => {
  const marks = Array.map(boxes, (b): Mark => ({
    _tag: "Rect",
    id: b.id,
    part: b.id,
    role: "node",
    ...b[space],
    label: b.name ?? b.text
  }))
  const all = bounds(marks)
  return { ...empty(all.x + all.width, all.y + all.height), type: "page", marks }
}

export const parts = (scene: Scene.Scene) => {
  const { drawn, extents } = boxesOf(scene)
  const { byPart } = lookupOf(scene)
  const all: Array<{ readonly part: string; readonly role: Scene.Role; readonly label: string; readonly box: Box }> = []
  for (const [part, indices] of byPart) {
    let main: Mark | undefined
    let first: Mark | undefined
    let text: Scene.Text | undefined
    for (const i of indices) {
      const m = drawn.marks[i]
      if (m === undefined) continue
      first ??= m
      if (!isText(m)) main ??= m
      else text ??= m
    }
    const lead = main ?? first
    if (lead === undefined) continue
    const label = lead.label ?? (text === undefined ? undefined : Array.join(text.lines, " ")) ?? part
    all.push({ part, role: lead.role, label, box: unionExtents(extents, indices) })
  }
  return Array.sort(all, READING)
}

/** Reading order: top to bottom, then left to right, by whole pixels; then by part. */
const READING: Order.Order<{ readonly part: string; readonly box: Box }> = /*#__PURE__*/ Order.combineAll([
  /*#__PURE__*/ Order.mapInput(Order.Number, ({ box }) => Math.round(box.y)),
  /*#__PURE__*/ Order.mapInput(Order.Number, ({ box }) => Math.round(box.x)),
  /*#__PURE__*/ Order.mapInput(Order.String, ({ part }) => part)
])

const pad = (b: Box, by: number): Box => ({
  x: b.x - by,
  y: b.y - by,
  width: b.width + by * 2,
  height: b.height + by * 2
})

const growIndices = (
  extents: Float64Array,
  indices: ReadonlyArray<number> | undefined,
  acc: [number, number, number, number]
): void => {
  if (indices === undefined) return
  for (let k = 0; k < indices.length; k++) {
    const off = (indices[k] ?? 0) * 4
    const mx0 = extents[off] ?? NaN
    if (globalThis.Number.isNaN(mx0)) continue
    const my0 = extents[off + 1] ?? 0
    const mx1 = extents[off + 2] ?? 0
    const my1 = extents[off + 3] ?? 0
    if (mx0 < acc[0]) acc[0] = mx0
    if (my0 < acc[1]) acc[1] = my0
    if (mx1 > acc[2]) acc[2] = mx1
    if (my1 > acc[3]) acc[3] = my1
  }
}

export const boundsOf = (scene: Scene.Scene, ids?: ReadonlyArray<string>, padding = 0): Box => {
  const { allBounds, extents } = boxesOf(scene)
  if (ids === undefined) return pad(allBounds, padding)
  if (ids.length === 0) return pad({ x: 0, y: 0, width: 0, height: 0 }, padding)
  const { byGroup, byId, byPart } = lookupOf(scene)
  const acc: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const id of ids) {
    growIndices(extents, byId.get(id), acc)
    growIndices(extents, byPart.get(id), acc)
    if (byGroup.size > 0) growIndices(extents, byGroup.get(id), acc)
  }
  const b: Box = acc[0] === Infinity
    ? { x: 0, y: 0, width: 0, height: 0 }
    : { x: acc[0], y: acc[1], width: acc[2] - acc[0], height: acc[3] - acc[1] }
  return pad(b, padding)
}

export const surfaces = (scene: Scene.Scene) =>
  Array.sort(
    Array.map(
      Array.filter(placed(scene).marks, (m) =>
        (m.role === "node" || m.role === "group") && !isText(m) && finite(flat(m).box)),
      (m) => {
        const b = flat(m).box
        return { id: m.id, from: { x: b.x, y: b.y }, to: { x: b.x + b.width, y: b.y } }
      }
    ),
    LEFT_FIRST
  )

/** Left to right, by where a surface starts. */
const LEFT_FIRST: Order.Order<{ readonly from: Point }> = /*#__PURE__*/ Order.mapInput(Order.Number, (s) => s.from.x)

export const deform = (scene: Scene.Scene, ids: ReadonlyArray<string>, by: Scene.Deform): Scene.Scene => {
  const skew = by.skew ?? 0
  if (!(by.scale > 0) || !Number.isFinite(by.scale) || !Number.isFinite(skew) || Math.abs(skew % 180) === 90) {
    return scene
  }
  const tan = Math.tan(rad(skew))
  const sy = by.scale ** -by.keep
  if (!Number.isFinite(tan) || !Number.isFinite(sy)) return scene
  const c = Math.cos(rad(by.angle))
  const s = Math.sin(rad(by.angle))
  const o = by.origin
  const steps: ReadonlyArray<Matrix> = [
    [1, 0, 0, 1, o.x, o.y],
    [c, s, -s, c, 0, 0],
    [1, 0, tan, 1, 0, 0],
    [by.scale, 0, 0, sy, 0, 0],
    [c, -s, s, c, 0, 0],
    [1, 0, 0, 1, -o.x, -o.y]
  ]
  const m = Array.reduce(steps, ID, (p, q) => times(p, q))
  const wanted = new Set(ids)
  const hit = (k: Mark) =>
    wanted.has(k.id) || (k.part !== undefined && wanted.has(k.part)) ||
    (k.parts !== undefined && Array.some(k.parts, (p) => wanted.has(p)))
  return {
    ...scene,
    marks: Array.map(scene.marks, (k) => (hit(k) ? { ...k, transform: times(m, k.transform ?? ID) } : k))
  }
}

/** The colours an effect paints with: a shadow's, a glow's, a sticker's outline and its shadow, grain's specks. */
const effectColours: (e: Scene.EffectDef) => ReadonlyArray<string> = /*#__PURE__*/ matchEffect({
  Shadow: (e) => [e.color],
  Sticker: (e) => (e.shadow === undefined ? [e.color] : [e.color, e.shadow.color]),
  Glow: (e) => [e.color],
  Blur: () => [],
  Grain: (e) => (e.color === undefined ? [] : [e.color])
})

/** The colours a scene's defs paint with: their stops, tiles, shadows, outlines and glows. */
const coloursOf = (defs: Scene.Defs): ReadonlyArray<string> => [
  ...Array.flatMap(Record.values(defs.fills ?? {}), (f) =>
    isPattern(f)
      ? f.background === undefined ? [f.color] : [f.color, f.background]
      : Array.map(f.stops, (s) => s.color)),
  ...Array.flatMap(Record.values(defs.effects ?? {}), effectColours)
]

/** Of `names`, those `look` or `own` defines (the look first), by name; none when it defines none of them. */
const named = <D>(
  names: Iterable<string>,
  own: Readonly<Record<string, D>> | undefined,
  look: Readonly<Record<string, D>> | undefined
): Record<string, D> | undefined => {
  let out: Record<string, D> | undefined
  for (const n of names) {
    const d = (look !== undefined && Record.has(look, n) ? look[n] : undefined) ??
      (own !== undefined && Record.has(own, n) ? own[n] : undefined)
    if (d !== undefined) (out ??= {})[n] = d
  }
  return out
}

/**
 * The defs a scene names, the look's over its own: the gradients and patterns its fills name, and the effects its
 * marks and groups name. None when it names none.
 */
const defsFor = (
  scene: Scene.Scene,
  look: Look.Look,
  fills: Iterable<string>,
  effects: ReadonlyArray<string>
): Scene.Defs | undefined => {
  const own = scene.defs
  const theirs = look.defs
  if (own === undefined && theirs === undefined) return undefined
  // Every built-in look defines effects, and most scenes name none: those look up nothing.
  const f = own?.fills === undefined && theirs?.fills === undefined
    ? undefined
    : named(fills, own?.fills, theirs?.fills)
  const groups = scene.groups ?? []
  const all = Array.some(groups, (g) => g.effect !== undefined)
    ? [...effects, ...Array.flatMap(groups, (g) => (g.effect === undefined ? [] : Array.ensure(g.effect)))]
    : effects
  const e = all.length === 0 ? undefined : named(all, own?.effects, theirs?.effects)
  return f === undefined && e === undefined ? undefined : { ...(f && { fills: f }), ...(e && { effects: e }) }
}

export const repaint = (scene: Scene.Scene, look: Look.Look): Scene.Scene => {
  const palette: Record<string, Scene.Swatch> = { ...scene.palette }
  // Every colour a mark names, in order, without a pair of them made per mark (a seventh of repaint's time).
  const tokens = new Set(["canvas", "text", ...Record.keys(scene.palette)])
  const add = (c: string | undefined) => c !== undefined && tokens.add(c)
  const effects: Array<string> = []
  Array.forEach(scene.marks, (m) => {
    add(m.paint?.fill)
    add(m.paint?.stroke)
    if (m.paint?.effect !== undefined) effects.push(...Array.ensure(m.paint.effect))
  })
  const defs = defsFor(scene, look, tokens, effects)
  if (defs !== undefined) Array.forEach(coloursOf(defs), add)
  for (const token of tokens) {
    const swatch = Palettes.swatchOf(look, token)
    if (swatch !== undefined) palette[token] = swatch
  }
  const out = { ...scene, look: look.name, palette }
  return defs === undefined && scene.defs === undefined ? out : { ...out, defs }
}

export const overlay = (scene: Scene.Scene, marks: ReadonlyArray<Mark>): Scene.Scene => ({
  ...scene,
  marks: [...scene.marks, ...marks]
})

export const translate = (scene: Scene.Scene, by: Point): Scene.Scene => {
  const groups = scene.groups ?? []
  const points = Record.map(scene.points, (p) => ({ x: p.x + by.x, y: p.y + by.y }))
  if (groups.length === 0) return { ...scene, marks: Array.map(scene.marks, (m) => move(m, by.x, by.y)), points }
  // A group's marks move with it: each outermost group is moved, and only the marks in no group are.
  const known = new Set(Array.map(groups, (g) => g.id))
  const step: Matrix = [1, 0, 0, 1, by.x, by.y]
  return {
    ...scene,
    points,
    groups: Array.map(
      groups,
      (g) => g.parent !== undefined && known.has(g.parent) ? g : { ...g, transform: times(step, g.transform ?? ID) }
    ),
    marks: Array.map(scene.marks, (m) => (m.group !== undefined && known.has(m.group) ? m : move(m, by.x, by.y)))
  }
}

export const filter = (scene: Scene.Scene, keep: (mark: Mark) => boolean): Scene.Scene => ({
  ...scene,
  marks: Array.filter(scene.marks, (m) => keep(m))
})
