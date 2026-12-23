/**
 * What every gesture of the catalog's drags reads, in one pass over the model and the scene on screen: the grabbed
 * part's collection and element, its siblings the scene draws, every part's box. Also the two lists the gestures walk:
 * the parts a reference may name (`named`) and the places among some siblings (`slots`). Plain.
 */
import * as Part from "@effect-diagram/doc/Part"
import * as Drag from "@effect-diagram/drag/Drag"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import { memoize } from "effect/Function"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import type { Choice } from "./catalogTypes.ts"

type Point = Scene.Point

export type Rec = { readonly [key: string]: unknown }

/** An axis of the drawing. */
export type Axis = "x" | "y"

/** A value as a record: itself, or an empty one where it is none. */
export const recOf = (u: unknown): Rec => (Predicate.isObject(u) ? u : {})

/** The guard for a press on a line's end, taken from the proxy once, here. */
const { $is: isGrab } = /*#__PURE__*/ Data.taggedEnum<Drag.Grab>()
export const isEnd = /*#__PURE__*/ isGrab("End")

/** A collection as the gestures read it: its catalog entry, its elements, their keys and each key's first index. */
interface Coll {
  readonly info: Part.Collection
  readonly elements: ReadonlyArray<unknown>
  readonly keys: ReadonlyArray<string>
  readonly index: ReadonlyMap<string, number>
}

/** A part the scene draws, by its index in its collection, its id and its main mark's box. */
export interface Placed {
  readonly j: number
  readonly id: string
  readonly box: Scene.Box
}

/** What every gesture reads: the model, the scene's boxes and the grabbed part. */
export interface Context extends Extract<ReturnType<typeof contextOf>, object> {}

/**
 * One choice, keyed and worded as itself (so a spec reached with no target keys it the same), its target where
 * `guess` says until its state is drawn.
 */
export const fixed = <M>(choice: Choice, guess?: Point): Drag.Spec<M, Choice> =>
  Drag.fixed<M, Choice>(choice, { key: choice.key, label: choice.label, guess })

export const center = (b: Scene.Box): Point => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 })

export const boxSize = (b: Scene.Box, axis: Axis) => (axis === "x" ? b.width : b.height)

export const boxMid = (b: Scene.Box, axis: Axis) => b[axis] + boxSize(b, axis) / 2

/** A part's name: its label, else its key. */
export const nameOf = (c: Coll, j: number): string => {
  const v = c.info.label === undefined ? undefined : recOf(c.elements[j])[c.info.label]
  return typeof v === "string" && v !== "" ? v : (c.keys[j] ?? "")
}

/** Every part of the collections `to` names, in their order: what a reference may name. */
export const named = (cx: Context, to: ReadonlyArray<string>) =>
  Array.flatMap(to, (collection) => {
    const c = cx.coll(collection)
    return c === undefined
      ? []
      : Array.map(c.keys, (id, j) => ({ collection, id, key: Part.key({ collection, id }), name: nameOf(c, j) }))
  })

/** A place for the part among other parts: before `next`, or after the last of them. */
export interface Slot {
  /** How many of the others come before it. */
  readonly s: number
  readonly next: Placed | undefined
  /** The part it is next to: the one after it, else the last. */
  readonly by: Placed
  /** Everyone's ids in order, the part's own in this place. */
  readonly order: ReadonlyArray<string>
  /** The place in words. */
  readonly where: string
  /** Where it is along an axis: between the parts either side, or `pad` past the only one. */
  readonly at: (axis: Axis, pad: number) => number
}

/** Each place among `others`, but the part's own (`now` of them before it). */
export const slots = (cx: Context, others: ReadonlyArray<Placed>, now?: number): ReadonlyArray<Slot> => {
  const ids = Array.map(others, (o) => o.id)
  const end = (p: Placed, axis: Axis) => p.box[axis] + boxSize(p.box, axis)
  return Array.flatMap([...others, undefined], (next, s) => {
    const prev = others[s - 1]
    const by = next ?? prev
    if (by === undefined || s === now) return []
    return [{
      s,
      next,
      by,
      order: [...ids.slice(0, s), cx.part.id, ...ids.slice(s)],
      where: `${next === undefined ? "after" : "before"} ${nameOf(cx.own, by.j)}`,
      at: (axis, pad) =>
        next === undefined
          ? end(by, axis) + pad
          : prev === undefined
          ? next.box[axis] - pad
          : (end(prev, axis) + next.box[axis]) / 2
    }]
  })
}

/** The id-pointer to one of the grabbed part's fields. */
export const at = (cx: Context, field: string) => Part.pointer([cx.part.collection, cx.part.id, field])

/** The grabbed point when the part's box is centred on `c`. */
export const grabAt = ({ grab }: Context, home: Scene.Box, c: Point): Point =>
  isEnd(grab) ? c : { x: c.x + (grab.u - 0.5) * home.width, y: c.y + (grab.v - 0.5) * home.height }

/** Each part's main mark box, one pass per scene: every press on the scene shares it. */
const boxesOf: (scene: Scene.Scene) => ReadonlyMap<string, Scene.Box> = /*#__PURE__*/ memoize((scene: Scene.Scene) =>
  new Map(Array.map(Array.fromIterable(Drag.mainMarks(scene)), ([part, mark]) => [part, Scene.bounds([mark])] as const))
)

/** A collection of the model as the gestures read it; undefined where the model holds no such list. */
const collOf = (catalog: Part.Catalog, rec: Rec, key: string): Coll | undefined => {
  const info = Array.findFirst(catalog.collections, (c) => c.key === key)
  const keying = Array.findFirst(Part.keyings(catalog), (c) => c.key === key)
  const elements = rec[key]
  if (Option.isNone(info) || Option.isNone(keying) || !Array.isArray(elements)) return undefined
  const keys = Part.keysOf(elements, keying.value)
  // The first of equal keys is the part, as `Part.indexOf` has it.
  const index = new Map(Array.reverse(Array.map(keys, (k, j) => [k, j] as const)))
  return { info: info.value, elements, keys, index }
}

/** What the gestures read for a press on `part`; undefined where the model has no such part. */
export const contextOf = (
  catalog: Part.Catalog,
  model: unknown,
  scene: Scene.Scene,
  part: Part.Ref,
  grab: Drag.Grab
) => {
  const rec = recOf(model)
  const coll = (key: string) => collOf(catalog, rec, key)
  const own = coll(part.collection)
  const i = own?.index.get(part.id)
  if (own === undefined || i === undefined) return undefined
  const boxes = boxesOf(scene)
  const element = recOf(own.elements[i])
  const parentIn = (to?: string) => Option.getOrUndefined(Part.parentRef(catalog, part.collection, to))?.field
  const parent = parentIn()
  const parentOf = (e: Rec) => (parent === undefined ? undefined : e[parent])
  return {
    catalog,
    rec,
    scene,
    part,
    grab,
    boxes,
    coll,
    own,
    i,
    element,
    label: nameOf(own, i),
    home: boxes.get(Part.key(part)),
    /** The part's siblings (sharing its parent) that the scene draws, the part among them. */
    placed: Array.flatMap(own.keys, (id, j): ReadonlyArray<Placed> => {
      const box = boxes.get(Part.key({ collection: part.collection, id }))
      return box !== undefined && parentOf(recOf(own.elements[j])) === parentOf(element) ? [{ j, id, box }] : []
    }),
    /**
     * The field by which an ordered collection's parts hold its own (a sequence's step's `in`), if any: the collection
     * is then kept in runs, each part right before every part it holds, so a part's place says what holds it.
     */
    runs: own.info.order ? parentIn(part.collection) : undefined
  }
}
