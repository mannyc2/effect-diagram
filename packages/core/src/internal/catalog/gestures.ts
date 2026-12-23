/**
 * The catalog's gestures that edit the model's own fields: into a parent (each part a parent reference may name, or
 * out of it), a place in an ordered collection, a line's end moved to another part. Each state is a `fixed` with its
 * guess, but a move into a container, a drop zone over it (`intoOne`). Plain.
 */
import * as Part from "@effect-diagram/doc/Part"
import * as Patch from "@effect-diagram/doc/Patch"
import * as Drag from "@effect-diagram/drag/Drag"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Record from "effect/Record"
import type { Choice } from "./catalogTypes.ts"
import {
  at,
  type Axis,
  boxMid,
  center,
  type Context,
  fixed,
  isEnd,
  named,
  type Placed,
  type Rec,
  recOf,
  slots
} from "./context.ts"

type Spec<M> = Drag.Spec<M, Choice>

/** The part of its own collection an element names by `field`, if any. */
const parentIn = (element: unknown, field: string): string | undefined => {
  const v = recOf(element)[field]
  return typeof v === "string" ? v : undefined
}

/** Whether part `id` of the grabbed part's collection is that part, or held by it by the parent reference `field`. */
const holds = (cx: Context, field: string, id: string): boolean => {
  const seen = new Set<string>()
  for (let at: string | undefined = id; at !== undefined && !seen.has(at);) {
    if (at === cx.part.id) return true
    seen.add(at)
    at = parentIn(cx.own.elements[cx.own.index.get(at) ?? -1], field)
  }
  return false
}

/**
 * How many parts from index `j` on the part there holds as a run: itself and every part right after it that it
 * holds, however deep (a sequence's block and the steps that name it). One in a collection not kept in runs.
 */
const runAt = ({ own, runs }: Context, j: number): number => {
  if (runs === undefined) return 1
  const held = new Set([own.keys[j]])
  let end = j + 1
  for (; end < own.keys.length; end++) {
    const parent = parentIn(own.elements[end], runs)
    if (parent === undefined || !held.has(parent)) break
    held.add(own.keys[end])
  }
  return end - j
}

/**
 * Where a run may be put to sit in `to` (in none, where `to` is undefined), in a list kept in runs by `field`: before
 * each part `to` holds itself and after the last it holds, so it closes no part whose run goes on after it. Nowhere
 * where a part names one not open there: the list is not kept in runs.
 */
const placesIn = (
  keys: ReadonlyArray<string>,
  elements: ReadonlyArray<unknown>,
  field: string,
  to: string | undefined
): ReadonlyArray<number> => {
  const places: Array<number> = []
  // The parts open before each place, outermost first: a part closes those opened after the one it names.
  let open: ReadonlyArray<string> = []
  for (let q = 0; q <= elements.length; q++) {
    const parent = parentIn(elements[q], field)
    const under = parent === undefined ? -1 : open.indexOf(parent)
    if (parent !== undefined && under < 0) return []
    const within = to === undefined ? -1 : open.indexOf(to)
    if ((to === undefined || within >= 0) && under <= within) places.push(q)
    open = [...open.slice(0, under + 1), keys[q] ?? ""]
  }
  return places
}

/**
 * An index as a token no key takes: the index, `#`-prefixed while a part's key is that text (the fallback a pointer
 * resolves as the index). `keys` are the list's keys before the move: a removal takes none away that the add's token
 * must step round, and a part keyed by its place (`#3`) names that place, so stepping round it is safe too.
 */
const indexToken = (keys: ReadonlyArray<string>, index: number): string | number => {
  let token: string | number = index
  while (keys.includes(`${token}`)) token = `#${token}`
  return token
}

/**
 * The part and its run taken out of its collection and put back from `to` (the index once they are out; the length, at
 * the end), all by index tokens, so the patch says where the part goes: what `heldAfter` reads for a part known by its
 * place. `element` is the part as it goes back: with another parent, for a move into one.
 */
const reorder = (cx: Context, to: number, element: unknown = cx.own.elements[cx.i]): Patch.Patch => {
  const path = (index: number) => Part.pointer([cx.part.collection, indexToken(cx.own.keys, index)])
  const run = [element, ...cx.own.elements.slice(cx.i + 1, cx.i + runAt(cx, cx.i))]
  return [
    ...Array.map(run, (): Patch.Operation => ({ op: "remove", path: path(cx.i) })),
    ...Array.map(run, (e, k): Patch.Operation => ({ op: "add", path: path(to + k), value: Patch.toJson(e) }))
  ]
}

/**
 * The part put in `to` by its parent reference `field` (out of any, where `to` is undefined): the field written where
 * the part stands, if `to` holds it there; else, in a collection kept in runs by it (`runs`), the part and its run put
 * where `to` holds them nearest (the later of two as near), so a block keeps the steps right after it.
 */
const putIn = (cx: Context, field: string, to: string | undefined, runs: boolean): Patch.Patch => {
  const written: Patch.Patch = [
    to === undefined
      ? { op: "remove", path: at(cx, field) }
      : { op: cx.element[field] === undefined ? "add" : "replace", path: at(cx, field), value: to }
  ]
  if (!runs) return written
  const past = cx.i + runAt(cx, cx.i)
  const rest = <A>(xs: ReadonlyArray<A>) => [...xs.slice(0, cx.i), ...xs.slice(past)]
  const places = Array.reverse(placesIn(rest(cx.own.keys), rest(cx.own.elements), field, to))
  const near = Array.sortWith(places, (q) => Math.abs(q - cx.i), Order.Number)[0]
  if (near === undefined || near === cx.i) return written
  return reorder(cx, near, to === undefined ? Record.remove(cx.element, field) : { ...cx.element, [field]: to })
}

/** Whether a point is inside a box, its edges too. */
const inside = (b: Scene.Box, p: Scene.Point): boolean =>
  Number.between(p.x, { minimum: b.x, maximum: b.x + b.width }) &&
  Number.between(p.y, { minimum: b.y, maximum: b.y + b.height })

/**
 * A move into a container: a drop zone over the container as the press found it, every mark that draws it
 * (`Drag.dropTarget`), so the part lands in it let go anywhere over it, or where the move draws the part. But a
 * container whose zone holds the grabbed point where pressed, a block round the part's own, keeps a state guessed at
 * its middle: the part is in it already, so its zone would take the pointer from the start as the pointer left the
 * press.
 */
const intoOne = <M>(cx: Context, zone: string, choice: Choice, pressed: Scene.Point | undefined): Spec<M> => {
  const drawn = Scene.ofPart(cx.scene, zone).length > 0 ? Scene.boundsOf(cx.scene, [zone]) : undefined
  if (drawn === undefined || pressed === undefined || !inside(drawn, pressed)) {
    return Drag.dropTarget<M, Choice>(zone, choice, { in: "start", key: choice.key, label: choice.label })
  }
  const box = cx.boxes.get(zone)
  return fixed(choice, box && center(box))
}

/**
 * Into: a parent reference takes each part it may name (never the part itself or what it holds), each a drop zone
 * (`intoOne`), or none, guessed just under the parent's box. In a collection kept in runs (a sequence's steps, each
 * block's right after it), a move into one of its own parts, or out of one, carries the part and its run (`putIn`).
 */
export const intoSpecs = <M>(cx: Context): ReadonlyArray<Spec<M>> => {
  if (isEnd(cx.grab)) return []
  const own = cx.part.collection
  const pressed = Drag.grabPoint(cx.scene, Part.key(cx.part), cx.grab)
  return Array.flatMap(Part.parentRefs(cx.catalog, own), ({ field, optional, to }) => {
    const parents = named(cx, to)
    const current = cx.element[field]
    const choice = (key: string, where: string, collection?: string, id?: string): Choice => ({
      key: `into:${field}:${key}`,
      gesture: "into",
      label: `Move ${cx.label} ${where}`,
      patch: putIn(cx, field, id, cx.runs === field && collection === own),
      layout: []
    })
    const into = Array.flatMap(
      parents,
      ({ collection, id, key, name }) =>
        id === current || (collection === own && holds(cx, field, id))
          ? []
          : [intoOne<M>(cx, key, choice(key, `into ${name}`, collection, id), pressed)]
    )
    if (!optional || typeof current !== "string") return into
    const parent = Option.getOrUndefined(Array.findFirst(parents, (p) => p.id === current))
    const box = cx.boxes.get(parent?.key ?? "")
    const under = box && cx.home && { x: center(cx.home).x, y: box.y + box.height + cx.home.height / 2 + 16 }
    return [...into, fixed<M>(choice("-", `out of ${parent?.name ?? current}`, parent?.collection), under)]
  })
}

/** Whether the part is a line in the model: its element names a part by a reference its collection marks an end. */
const isLine = (cx: Context): boolean =>
  Array.some(
    Part.fieldRefs(cx.catalog, cx.part.collection),
    (r) => r.end !== undefined && cx.element[r.field] !== undefined
  )

/**
 * Order: an ordered collection puts the part before each sibling, or after the last, with the parts after it that it
 * holds (a sequence's block moves with its steps, which must follow it): before a sibling is where the sibling
 * stands, after the last is past the parts that one holds. A slot is guessed across from the sibling it goes by,
 * but a line's across from itself: its ends keep it there (a sequence's message, between its lifelines; D7).
 */
export const orderSpecs = <M>(cx: Context): ReadonlyArray<Spec<M>> => {
  if (!cx.own.info.order || isEnd(cx.grab)) return []
  const spread = (axis: Axis) => {
    const v = Array.map(cx.placed, (s) => boxMid(s.box, axis))
    return Number.ReducerMax.combineAll(v) - Number.ReducerMin.combineAll(v)
  }
  const along: Axis = spread("x") >= spread("y") ? "x" : "y"
  const others = Array.sortWith(
    Array.filter(cx.placed, (s) => s.j !== cx.i),
    ({ box }: Placed) => box[along],
    Order.Number
  )
  const across = cx.home !== undefined && isLine(cx) ? center(cx.home) : undefined
  return Array.flatMap(slots(cx, others), ({ at, by, next, s, where }) => {
    const before = next?.j ?? by.j + runAt(cx, by.j)
    const to = before > cx.i ? before - runAt(cx, cx.i) : before
    if (to === cx.i) return []
    const choice: Choice = {
      key: `order:${s}`,
      gesture: "order",
      label: `Put ${cx.label} ${where}`,
      patch: reorder(cx, to),
      layout: []
    }
    return [fixed<M>(choice, { ...(across ?? center(by.box)), [along]: at(along, 8) })]
  })
}

/**
 * End: the grabbed end of a line goes to each other part its reference may name, but where the line would only
 * repeat one already drawn (the same ends, words and look). A repeat is legal, as Mermaid's `A --> B` twice is, and
 * drawn bowed apart; a drag that makes one adds nothing a reader sees but a second copy.
 */
export const endSpecs = <M>(cx: Context): ReadonlyArray<Spec<M>> => {
  const { grab } = cx
  if (!isEnd(grab)) return []
  return Array.flatMap(Part.fieldRefs(cx.catalog, cx.part.collection), ({ end, field, to }) => {
    // Only an end the element has: a step among lines (a sequence's else) has none to move.
    if (end !== grab.end || cx.element[field] === undefined) return []
    // The parts taken: its own, and those a line alike but for this end goes to.
    const bare = (e: Rec) => ({ ...e, [cx.own.info.id]: undefined, [field]: undefined })
    const mine = bare(cx.element)
    const alike = Array.filter(cx.own.elements, (e, j) => j === cx.i || Patch.same(bare(recOf(e)), mine))
    const taken = new Set(Array.map(alike, (e) => recOf(e)[field]))
    return Array.flatMap(named(cx, to), ({ id, key, name }) => {
      if (taken.has(id)) return []
      const box = cx.boxes.get(key)
      const choice: Choice = {
        key: `end:${field}:${key}`,
        gesture: "end",
        label: `Connect ${cx.label} ${end} ${name}`,
        patch: [{ op: "replace", path: at(cx, field), value: id }],
        layout: []
      }
      return [fixed<M>(choice, box && center(box))]
    })
  })
}
