/**
 * What every gesture of the catalog's drags reads, in one pass over the model and the scene on screen: the grabbed
 * part's collection and element, its siblings the scene draws, every part's box. Also the helpers the gestures share
 * to name a state and place its guess. Moved from v1's drag (B7: the drag imports no `Part` or `Patch`). Plain.
 */
import * as Part from "@effect-diagram/doc/Part"
import * as Drag from "@effect-diagram/drag/Drag"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import type { Choice } from "./catalogTypes.ts"

type Box = Scene.Box
type Point = Scene.Point

export type Rec = { readonly [key: string]: unknown }

/** Where a press fell, told apart by tag: on a part's body, or on a line's end. Taken from the proxy once, here. */
const { $is: isGrab } = /*#__PURE__*/ Data.taggedEnum<Drag.Grab>()
export const isBody = /*#__PURE__*/ isGrab("Body")
export const isEnd = /*#__PURE__*/ isGrab("End")

/** Whether a record the model holds, unchecked (a layout rule as written), has this tag; its fields stay unknowns. */
export const hasTag = (r: Rec, tag: string): boolean => Predicate.isTagged(r, tag)

/** A collection as the gestures read it: its catalog entry, its elements, their keys and each key's first index. */
export interface Coll {
  readonly info: Part.Collection
  readonly elements: ReadonlyArray<unknown>
  readonly keys: ReadonlyArray<string>
  readonly index: ReadonlyMap<string, number>
}

/** A part the scene draws, by its index in its collection, its id and its main mark's box. */
export interface Placed {
  readonly j: number
  readonly id: string
  readonly box: Box
}

/** What every gesture reads: the model, the scene's boxes and the grabbed part, in one pass. */
export interface Context {
  readonly catalog: Part.Catalog
  readonly rec: Rec
  readonly scene: Scene.Scene
  readonly part: Part.Ref
  readonly grab: Drag.Grab
  readonly boxes: ReadonlyMap<string, Box>
  readonly coll: (key: string) => Coll | undefined
  readonly own: Coll
  readonly i: number
  readonly element: Rec
  readonly label: string
  readonly home: Box | undefined
  /** The part's siblings (sharing its parent) that the scene draws, the part among them. */
  readonly placed: ReadonlyArray<Placed>
}

/**
 * One choice, keyed and worded as itself (so a spec reached with no target keys it the same), its target where
 * `guess` says until its state is drawn.
 */
export const fixed = <M>(choice: Choice, guess?: Point): Drag.Spec<M, Choice> =>
  Drag.fixed<M, Choice>(choice, { key: choice.key, label: choice.label, guess })

export const center = (b: Box): Point => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 })

export const boxSize = (b: Box, axis: "x" | "y") => (axis === "x" ? b.width : b.height)

export const boxMid = (b: Box, axis: "x" | "y") => b[axis] + boxSize(b, axis) / 2

/** A part's name: its label, else its key. */
export const nameOf = (c: Coll, j: number): string => {
  const e = c.elements[j]
  const v = c.info.label !== undefined && Predicate.isObject(e) ? e[c.info.label] : undefined
  return typeof v === "string" && v !== "" ? v : (c.keys[j] ?? "")
}

/** Where a slot between two placed parts sits along `axis`: between them, `pad` past the one there is, or `fallback`. */
export const slotPos = (
  prev: Placed | undefined,
  nxt: Placed | undefined,
  axis: "x" | "y",
  pad: number,
  fallback: number
) =>
  prev === undefined
    ? (nxt === undefined ? fallback : nxt.box[axis] - pad)
    : nxt === undefined
    ? prev.box[axis] + boxSize(prev.box, axis) + pad
    : (prev.box[axis] + boxSize(prev.box, axis) + nxt.box[axis]) / 2

/** A slot in words: before the next part, after the one before it, or alone. */
export const slotWhere = (cx: Context, prev: Placed | undefined, nxt: Placed | undefined): string =>
  nxt !== undefined
    ? `before ${nameOf(cx.own, nxt.j)}`
    : prev !== undefined
    ? `after ${nameOf(cx.own, prev.j)}`
    : "alone"

/** The id-pointer to one of the grabbed part's fields. */
export const at = (cx: Context, field: string) => Part.pointer([cx.part.collection, cx.part.id, field])

/** The grabbed point when the part's box is centred on `c`. */
export const grabAt = (cx: Context, home: Box, c: Point): Point =>
  isBody(cx.grab)
    ? { x: c.x + (cx.grab.u - 0.5) * home.width, y: c.y + (cx.grab.v - 0.5) * home.height }
    : c

const drawnBoxes = /*#__PURE__*/ new WeakMap<Scene.Scene, ReadonlyMap<string, Box>>()

/** Each part's main mark box, one pass per scene: every press on the scene shares it. */
const boxesOf = (scene: Scene.Scene): ReadonlyMap<string, Box> => {
  const known = drawnBoxes.get(scene)
  if (known !== undefined) return known
  const boxes = new Map<string, Box>()
  for (const [p, m] of Drag.mainMarks(scene)) boxes.set(p, Scene.bounds([m]))
  drawnBoxes.set(scene, boxes)
  return boxes
}

/** Each key's first index: first-wins on duplicate keys, as `Part.indexOf`. */
const firstIndex = (keys: ReadonlyArray<string>): ReadonlyMap<string, number> => {
  const index = new Map<string, number>()
  for (let j = 0; j < keys.length; j++) {
    const k = keys[j]
    if (k !== undefined && !index.has(k)) index.set(k, j)
  }
  return index
}

/** The model's collections as the gestures read them, each read once. */
const collsOf = (catalog: Part.Catalog, rec: Rec): (key: string) => Coll | undefined => {
  const shapes = Part.keyings(catalog)
  const cache = new Map<string, Coll>()
  return (key) => {
    const known = cache.get(key)
    if (known !== undefined) return known
    const info = Array.findFirst(catalog.collections, (c) => c.key === key)
    const shape = Array.findFirst(shapes, (c) => c.key === key)
    const elements = rec[key]
    if (Option.isNone(info) || Option.isNone(shape) || !Array.isArray(elements)) return undefined
    const keys = Part.keysOf(elements, shape.value)
    const c: Coll = { info: info.value, elements, keys, index: firstIndex(keys) }
    cache.set(key, c)
    return c
  }
}

/** What the gestures read for a press on `part`; undefined where the model has no such part. */
export const contextOf = (
  catalog: Part.Catalog,
  model: unknown,
  scene: Scene.Scene,
  part: Part.Ref,
  grab: Drag.Grab
): Context | undefined => {
  const rec: Rec = Predicate.isObject(model) ? model : {}
  const coll = collsOf(catalog, rec)
  const own = coll(part.collection)
  const i = own?.index.get(part.id)
  if (own === undefined || i === undefined) return undefined
  const boxes = boxesOf(scene)
  const e = own.elements[i]
  const element: Rec = Predicate.isObject(e) ? e : {}
  const parentField = Option.map(Part.parentRef(catalog, part.collection), (r) => r.field)
  const parentOf = (x: unknown) =>
    Option.isSome(parentField) && Predicate.isObject(x) ? x[parentField.value] : undefined
  const placed: Array<Placed> = []
  for (let j = 0; j < own.elements.length; j++) {
    const id = own.keys[j]
    const box = id === undefined ? undefined : boxes.get(Part.key({ collection: part.collection, id }))
    if (id !== undefined && box !== undefined && parentOf(own.elements[j]) === parentOf(e)) placed.push({ j, id, box })
  }
  const home = boxes.get(Part.key(part))
  return { catalog, rec, scene, part, grab, boxes, coll, own, i, element, label: nameOf(own, i), home, placed }
}
