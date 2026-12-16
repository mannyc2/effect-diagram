/**
 * The plain half of `Scene` for whole scenes: an empty one and one of page boxes; marks found by id or part, the parts
 * and their boxes, a frame around some, and the surfaces things stand on (each where it is drawn: every group, pose
 * and the camera applied); and a scene laid over, moved, filtered, deformed or repainted. No Schema and no Effect.
 */
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Record from "effect/Record"
import type * as Look from "../look/lookTypes.ts"
import * as Palettes from "../look/palettes.ts"
import { bounds, finite, flat, ID, move, rad, times } from "./outline.ts"
import type * as Scene from "./sceneTypes.ts"
import { TypeId } from "./sceneTypes.ts"
import { groupsOf, placed } from "./space.ts"

type Mark = Scene.Mark
type Point = Scene.Point
type Box = Scene.Box
type Matrix = Scene.Matrix

const add = <K, V>(map: Map<K, Array<V>>, key: K, value: V): unknown =>
  map.get(key)?.push(value) ?? map.set(key, [value])

export const find = (scene: Scene.Scene, id: string): Mark | undefined =>
  Option.getOrUndefined(Array.findFirst(scene.marks, (m) => m.id === id))
const shows = (m: Mark, part: string) => m.part === part || (m.parts?.includes(part) ?? false)
export const ofPart = (scene: Scene.Scene, part: string): ReadonlyArray<Mark> =>
  Array.filter(scene.marks, (m) => shows(m, part))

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
  const by = new Map<string, Array<Mark>>()
  for (const m of placed(scene).marks) {
    for (const p of new Set([m.part, ...(m.parts ?? [])])) if (p !== undefined) add(by, p, m)
  }
  const all = Array.flatMap(Array.fromIterable(by), ([part, marks]) => {
    const main = Option.getOrUndefined(Array.findFirst(marks, (m) => m._tag !== "Text")) ?? marks[0]
    const text = Array.findFirst(marks, (m): m is Scene.Text => m._tag === "Text")
    const label = main?.label ?? Option.getOrUndefined(Option.map(text, (t) => Array.join(t.lines, " "))) ?? part
    return main === undefined ? [] : [{ part, role: main.role, label, box: bounds(marks) }]
  })
  return Array.sort(all, READING)
}

/** Reading order: top to bottom, then left to right, by whole pixels; then by part. */
const READING: Order.Order<{ readonly part: string; readonly box: Box }> = /*#__PURE__*/ Order.combineAll([
  /*#__PURE__*/ Order.mapInput(Order.Number, ({ box }) => Math.round(box.y)),
  /*#__PURE__*/ Order.mapInput(Order.Number, ({ box }) => Math.round(box.x)),
  /*#__PURE__*/ Order.mapInput(Order.String, ({ part }) => part)
])

const picks = (m: Mark, ids: ReadonlyArray<string>) => ids.includes(m.id) || Array.some(ids, (id) => shows(m, id))

const pad = (b: Box, by: number): Box => ({
  x: b.x - by,
  y: b.y - by,
  width: b.width + by * 2,
  height: b.height + by * 2
})

export const boundsOf = (scene: Scene.Scene, ids?: ReadonlyArray<string>, padding = 0): Box => {
  // A group id frames all the group holds: the marks whose chain of groups names it.
  if (ids === undefined) return pad(bounds(placed(scene).marks), padding)
  const grouped = scene.groups !== undefined && Array.some(scene.groups, (g) => ids.includes(g.id))
  const held = (i: number) => {
    const m = scene.marks[i]
    return m !== undefined && Array.some(groupsOf(scene, m), (g) => ids.includes(g.id))
  }
  const b = bounds(Array.filter(placed(scene).marks, (m, i) => picks(m, ids) || (grouped && held(i))))
  return pad(b, padding)
}

export const surfaces = (scene: Scene.Scene) =>
  Array.sort(
    Array.map(
      Array.filter(placed(scene).marks, (m) =>
        (m.role === "node" || m.role === "group") && m._tag !== "Text" && finite(flat(m).box)),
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
  return {
    ...scene,
    marks: Array.map(scene.marks, (k) => (picks(k, ids) ? { ...k, transform: times(m, k.transform ?? ID) } : k))
  }
}

/** The colours a scene's defs paint with: their stops, tiles, shadows, outlines and glows. */
const coloursOf = (defs: Scene.Defs): ReadonlyArray<string> => [
  ...Array.flatMap(Record.values(defs.fills ?? {}), (f) =>
    f._tag === "Pattern"
      ? f.background === undefined ? [f.color] : [f.color, f.background]
      : Array.map(f.stops, (s) => s.color)),
  ...Array.flatMap(Record.values(defs.effects ?? {}), (e) =>
    e._tag === "Sticker"
      ? e.shadow === undefined ? [e.color] : [e.color, e.shadow.color]
      : e._tag === "Shadow" || e._tag === "Glow"
      ? [e.color]
      : e._tag === "Grain" && e.color !== undefined
      ? [e.color]
      : [])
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
