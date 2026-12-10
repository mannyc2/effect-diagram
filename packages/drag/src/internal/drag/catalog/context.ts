/**
 * What every gesture of the catalog's drags reads, in one pass over the model and the scene on screen: the grabbed
 * part's collection and element, its siblings the scene draws, every part's box. Also the helpers the gestures share
 * to name a state and place its guess. Plain.
 */
import * as Part from "@effect-diagram/doc/Part"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import type { Choice } from "../dragTypes.ts"
import { type Grab, mainMarks } from "../memory.ts"
import type { Node } from "../nodes.ts"

type Box = Scene.Box
type Point = Scene.Point

export type Rec = { readonly [key: string]: unknown }

interface Coll {
  readonly info: Part.Collection
  readonly elements: ReadonlyArray<unknown>
  readonly keys: ReadonlyArray<string>
  readonly index: ReadonlyMap<string, number>
}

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
  readonly grab: Grab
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

export const fixed = <M>(state: Choice, guess?: Point): Node<M> => ({ _tag: "Fixed", state, guess })

export const closest = <M>(nodes: ReadonlyArray<Node<M>>): Node<M> => ({ _tag: "Closest", nodes, stickiness: 8 })

export const center = (b: Box): Point => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 })

export const boxSize = (b: Box, axis: "x" | "y") => (axis === "x" ? b.width : b.height)

export const boxMid = (b: Box, axis: "x" | "y") => b[axis] + boxSize(b, axis) / 2

export const nameOf = (c: Coll, j: number): string => {
  const e = c.elements[j]
  const v = c.info.label !== undefined && Predicate.isObject(e) ? e[c.info.label] : undefined
  return typeof v === "string" && v !== "" ? v : (c.keys[j] ?? "")
}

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

export const slotWhere = (cx: Context, prev: Placed | undefined, nxt: Placed | undefined): string =>
  nxt !== undefined
    ? `before ${nameOf(cx.own, nxt.j)}`
    : prev !== undefined
    ? `after ${nameOf(cx.own, prev.j)}`
    : "alone"

export const at = (cx: Context, field: string) => Part.pointer([cx.part.collection, cx.part.id, field])

/** The grabbed point when the part's box is centred on `c`. */
export const grabAt = (cx: Context, home: Box, c: Point): Point =>
  cx.grab._tag === "Body"
    ? { x: c.x + (cx.grab.u - 0.5) * home.width, y: c.y + (cx.grab.v - 0.5) * home.height }
    : c

const drawnBoxes = /*#__PURE__*/ new WeakMap<Scene.Scene, ReadonlyMap<string, Box>>()

/** Each part's main mark box, one pass per scene: the board's walk of the keys and each drag on it share it. */
const boxesOf = (scene: Scene.Scene): ReadonlyMap<string, Box> => {
  const known = drawnBoxes.get(scene)
  if (known !== undefined) return known
  const boxes = new Map<string, Box>()
  for (const [p, m] of mainMarks(scene)) boxes.set(p, Scene.bounds([m]))
  drawnBoxes.set(scene, boxes)
  return boxes
}

export const contextOf = (
  catalog: Part.Catalog,
  model: unknown,
  scene: Scene.Scene,
  part: Part.Ref,
  grab: Grab
): Context | undefined => {
  const rec: Rec = Predicate.isObject(model) ? model : {}
  const colls = Part.keyings(catalog)
  const cache = new Map<string, Coll>()
  const coll = (key: string): Coll | undefined => {
    const known = cache.get(key)
    if (known !== undefined) return known
    const info = Array.findFirst(catalog.collections, (c) => c.key === key)
    const shape = Array.findFirst(colls, (c) => c.key === key)
    const elements = rec[key]
    if (Option.isNone(info) || Option.isNone(shape) || !Array.isArray(elements)) return undefined
    const keys = Part.keysOf(elements, shape.value)
    // First-wins duplicate keys (matching `Part.indexOf`).
    const index = new Map<string, number>()
    // pattern-exception: PAT-04 — per element of a collection, every press (bench: start-windows-ab.ts, a node's press over 2,000 presses, p50 1.044 through Array.forEach, 1.022 native)
    // oxlint-disable-next-line effecttsgo/prefer-effect-array
    keys.forEach((k, idx) => {
      if (!index.has(k)) index.set(k, idx)
    })
    const c: Coll = { info: info.value, elements, keys, index }
    cache.set(key, c)
    return c
  }
  const own = coll(part.collection)
  const i = own?.index.get(part.id)
  if (own === undefined || i === undefined) return undefined
  const boxes = boxesOf(scene)
  const e = own.elements[i]
  const element: Rec = Predicate.isObject(e) ? e : {}
  const parentRef = Option.flatMap(
    Array.findFirst(catalog.refs, (r) => r.from === part.collection && r.parent && r.at.length === 1),
    (r) => Array.head(r.at)
  )
  const parentOf = (x: unknown) => Option.isSome(parentRef) && Predicate.isObject(x) ? x[parentRef.value] : undefined
  const placed: Array<Placed> = []
  // pattern-exception: PAT-04 — per element of a collection, every press (bench: start-windows-ab.ts, a node's press over 2,000 presses, p50 1.044 through Array.forEach, 1.022 native)
  // oxlint-disable-next-line effecttsgo/prefer-effect-array
  own.elements.forEach((x, j) => {
    const id = own.keys[j]
    const box = id === undefined ? undefined : boxes.get(`${part.collection}/${id}`)
    if (id !== undefined && box !== undefined && parentOf(x) === parentOf(e)) placed.push({ j, id, box })
  })
  const home = boxes.get(`${part.collection}/${part.id}`)
  return { catalog, rec, scene, part, grab, boxes, coll, own, i, element, label: nameOf(own, i), home, placed }
}
