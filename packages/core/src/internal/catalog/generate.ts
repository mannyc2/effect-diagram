/**
 * The catalog's drags as specs (s1's generator, on the new drag's algebra): every state is a `fixed` with a guess read
 * from the scene on screen in one pass, or a `vary`. A part gets one spec per gesture it has, and `all`, the default.
 * Also what the target reads off the catalog for a drag's ends: whether a part is grabbed by its ends, and which part
 * is held once an end has moved. Moved from v1's drag (B7). Plain.
 */
import * as Part from "@effect-diagram/doc/Part"
import type * as Patch from "@effect-diagram/doc/Patch"
import * as Drag from "@effect-diagram/drag/Drag"
import type * as Layout from "@effect-diagram/layout/Layout"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import type { Form } from "../run/diagramTypes.ts"
import type { Choice, Generated, Join, Placeless } from "./catalogTypes.ts"
import { contextOf, fixed } from "./context.ts"
import { endSpecs, intoSpecs, orderSpecs } from "./gestures.ts"
import { moveSpecs } from "./moves.ts"
import { valueOf } from "./values.ts"

/** A press at the middle of a part's main mark: what `generate` reads with no press. */
export const CENTER: Drag.Grab = { _tag: "Body", u: 0.5, v: 0.5 }

/** The part where it is: no edit. */
export const STAY: Choice = { key: "stay", gesture: "custom", label: "Put it back", patch: [], layout: [] }

/**
 * The engines a move's drawing may be laid out by. The fit draws the first of the type's forms that fits the room
 * (`Fit.run`), and which form a model fits is known only once it is laid out, so a move from the scene may come out in
 * any of them: each lays out with the engine the author names, else its own, else the type's first (what `Layout.pick`
 * falls back on). The author's settings are the model's with `layer` over them, the settings a host lays every state
 * out with (`DrawOptions.layout`: later settings win). Where the author draws the model as written, the author's
 * settings alone are drawn. The scene's own engine is among them.
 */
export const drawnBy = <M>(
  forms: ReadonlyArray<Form<M>>,
  engines: ReadonlyArray<Layout.Engine>,
  model: M,
  scene: Scene.Scene,
  layer?: Layout.Settings
): ReadonlyArray<string> => {
  const layout = Predicate.isObject(model) ? model["layout"] : undefined
  const authored = Predicate.isObject(layout) ? layout : {}
  const named = layer?.engine ?? (Predicate.isString(authored["engine"]) ? authored["engine"] : undefined)
  const asked = layer?.forms ?? authored["forms"]
  const asWritten = Array.isArray(asked) && Array.contains(asked, "as-written")
  const own = Array.map(asWritten ? [] : forms, (f) => f.settings?.(model, scene.fit.given ?? 0).engine)
  const fallback = engines[0]?.name ?? "layered"
  return Array.dedupe([scene.engine, ...Array.map(own.length === 0 ? [undefined] : own, (e) => named ?? e ?? fallback)])
}

/**
 * The catalog's drags for a press on `part`, grabbed at `grab`: one spec per gesture it has, `all` the default. `stay`
 * is guessed where the press grabbed the part on the scene pressed, its exact target, so the start's own state is known
 * from the press: a board's first move, matched before any render lands, finds it as it finds every other state. A
 * line's end is judged by every form the fit may draw a move in (`forms`, `drawnBy`), under the host's `layer`. A move
 * into a parent or of a line's end that the type's drawing gives the part no place in (`placeless`) is left out.
 */
export const generate = <M>(
  catalog: Part.Catalog,
  engines: ReadonlyArray<Layout.Engine>,
  forms: ReadonlyArray<Form<M>>,
  join: Join<M> | undefined,
  model: M,
  scene: Scene.Scene,
  part: Part.Ref,
  grab: Drag.Grab,
  layer?: Layout.Settings,
  placeless?: Placeless<M>
): Generated<M> => {
  const stay = fixed<M>(STAY, Drag.grabPoint(scene, Part.key(part), grab))
  const cx = contextOf(catalog, model, scene, part, grab)
  if (cx === undefined) {
    return {
      stay,
      into: undefined,
      order: undefined,
      move: undefined,
      value: undefined,
      end: undefined,
      all: stay,
      join
    }
  }
  // A move the type's drawing gives the part no place in is never offered (`Diagram.Options.placeless`).
  const placed = (specs: ReadonlyArray<Drag.Spec<M, Choice>>) =>
    placeless === undefined
      ? specs
      : Array.filter(specs, (s) => !Array.some(Drag.reach(s), (c) => placeless(model, part, c)))
  const { free, places } = moveSpecs<M>(cx, engines)
  const into = placed(intoSpecs<M>(cx))
  const order = orderSpecs<M>(cx)
  const end = placed(endSpecs<M>(cx, engines, drawnBy(forms, engines, model, scene, layer)))
  const value = valueOf<M>(cx)
  const some = (specs: ReadonlyArray<Drag.Spec<M, Choice>>) => (specs.length === 0 ? undefined : Drag.closest(specs))
  // One flat closest over every discrete state, so its stickiness is the only boundary between two of them; far from
  // all of them the part floats where it was, or moves freely (a pin, a value). Far is the feel's: past its `farPx`,
  // back inside that less its stickiness, read from the feel in effect at the press, as `whenFar` reads a gap left out
  // (D6), so a host's `Drag.layerFeel` reaches it.
  const discrete = [...into, ...order, ...places, ...end]
  const roaming = free ?? value
  const near = Drag.withFloating(Drag.closest([stay, ...discrete]))
  const all = discrete.length === 0 && roaming !== undefined
    ? roaming
    : Drag.whenFar(near, roaming ?? Drag.withFloating(stay), {})
  return { stay, into: some(into), order: some(order), move: free ?? some(places), value, end: some(end), all, join }
}

/** A part known by its place: a list's element with no id and no ends, keyed by its index (`#3`). */
const PLACED = /^#(0|[1-9]\d*)$/

/**
 * Whether a part has ends a drag can move (a line's `from` and `to`): its collection's parts may, and it is not known
 * by its place. A part keyed by its place has no id and not both ends (`Part.keysOf`): in a collection that holds
 * lines and other steps, as a sequence's does, an else or a note is a step, pressed by its body.
 */
export const hasEnds = (catalog: Part.Catalog, part: Part.Ref): boolean =>
  Array.some(Part.refsFrom(catalog, part.collection), (r) => r.end !== undefined) && !PLACED.test(part.id)

/**
 * Whether the part has ends in `model`, what a press on it is read by: its collection's parts may (`hasEnds`), and its
 * element holds its collection's end fields. A key says nothing of ends where a collection holds lines and other parts
 * with ids alike: in a sequence's steps a message with an id is a line, an else or a note with one is not.
 */
export const endsIn = (catalog: Part.Catalog, part: Part.Ref, model: unknown): boolean => {
  const keyings = Part.keyings(catalog)
  const ends = Option.getOrUndefined(Array.findFirst(keyings, (k) => k.key === part.collection))?.ends ?? []
  const element = Part.elementsOf(model, part.collection)[Part.indexOf(keyings, model, part.collection, part.id)]
  return hasEnds(catalog, part) && ends.length > 0 && Predicate.isObject(element) &&
    Array.every(ends, (field) => element[field] !== undefined)
}

/**
 * Whether a line in `model` has a body a press moves (D7): it has ends there (`endsIn`), and its collection gives its
 * parts places, kept in order or held by a part of their own (a sequence's steps, by their block), and holds another
 * part. A flowchart's lines keep no order and nothing holds them: a press anywhere on one takes an end.
 */
export const bodyIn = (catalog: Part.Catalog, part: Part.Ref, model: unknown): boolean =>
  endsIn(catalog, part, model) && Part.elementsOf(model, part.collection).length > 1 &&
  (Array.some(catalog.collections, (c) => c.key === part.collection && c.order) ||
    Option.isSome(Part.parentRef(catalog, part.collection)))

/** An element's index token: the index, `#`-prefixed while a part's key is that number (as an order move writes it). */
const INDEX = /^#*(0|[1-9]\d*)$/

const isPlainRecord = (u: unknown): u is Readonly<Record<string, unknown>> => {
  if (typeof u !== "object" || u === null) return false
  const p: unknown = Object.getPrototypeOf(u)
  return p === Object.prototype || p === null
}

/** An element's own id string, its `from->to` base when end-keyed, or neither when index-keyed (matches `Part.keysOf`). */
const keyParts = (e: unknown, keying: Part.Keying): { readonly id?: string; readonly base?: string } => {
  if (!isPlainRecord(e)) return {}
  const id = e[keying.id ?? "id"]
  if (typeof id === "string") return { id }
  if (keying.ends === undefined) return {}
  const from = e[keying.ends[0]]
  const to = e[keying.ends[1]]
  return typeof from === "string" && typeof to === "string" ? { base: `${from}->${to}` } : {}
}

interface KeyIndex {
  readonly keys: ReadonlyArray<string>
  readonly first: ReadonlyMap<string, number>
  readonly bases: ReadonlyArray<string | undefined>
  readonly byBase: ReadonlyMap<string, ReadonlyArray<number>>
}

const keyIndexCache = /*#__PURE__*/ new WeakMap<ReadonlyArray<unknown>, WeakMap<Part.Keying, KeyIndex>>()

/**
 * Per-list key index, cached weakly on `(elements, keying)` so a press over hundreds of candidates scans the list
 * once instead of once per choice.
 */
const keyIndexOf = (elements: ReadonlyArray<unknown>, keying: Part.Keying): KeyIndex => {
  let byKeying = keyIndexCache.get(elements)
  if (byKeying === undefined) {
    byKeying = new WeakMap()
    keyIndexCache.set(elements, byKeying)
  }
  const hit = byKeying.get(keying)
  if (hit !== undefined) return hit
  const keys = Part.keysOf(elements, keying)
  const first = new Map<string, number>()
  const bases: Array<string | undefined> = []
  const byBase = new Map<string, Array<number>>()
  Array.forEach(elements, (e, i) => {
    const k = keys[i]
    if (k !== undefined && !first.has(k)) first.set(k, i)
    const { base } = keyParts(e, keying)
    bases.push(base)
    if (base !== undefined) {
      const list = byBase.get(base)
      if (list === undefined) byBase.set(base, [i])
      else list.push(i)
    }
  })
  const built: KeyIndex = { keys, first, bases, byBase }
  byKeying.set(keying, built)
  return built
}

const indexInIndexed = (length: number, idx: KeyIndex, token: string): Option.Option<number> => {
  const i = idx.first.get(token)
  if (i !== undefined) return Option.some(i)
  if (token === "-") return Option.some(length)
  return Option.map(Option.fromNullishOr(INDEX.exec(token)?.[1]), (n) => globalThis.Number(n))
}

/** Count of entries strictly below `limit` in a sorted index list. */
const countBefore = (indices: ReadonlyArray<number> | undefined, limit: number): number => {
  if (indices === undefined || indices.length === 0) return 0
  let lo = 0
  let hi = indices.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if ((indices[mid] ?? limit) < limit) lo = mid + 1
    else hi = mid
  }
  return lo
}

/** Key of element `at` when index `j` alone becomes `written`, matching `Part.keysOf` without rescanning `elements`. */
const keyAtAfterReplace = (
  elements: ReadonlyArray<unknown>,
  idx: KeyIndex,
  keying: Part.Keying,
  at: number,
  j: number,
  written: unknown
): string => {
  const target = at === j ? written : elements[at]
  const own = keyParts(target, keying)
  if (own.id !== undefined) return own.id
  if (own.base === undefined) return `#${at}`
  let prior = countBefore(idx.byBase.get(own.base), at)
  if (j < at) {
    if (idx.bases[j] === own.base) prior -= 1
    if (keyParts(written, keying).base === own.base) prior += 1
  }
  const n = prior + 1
  return n === 1 ? own.base : `${own.base}#${n}`
}

/**
 * Fast path for a one-operation patch that leaves list length unchanged (e.g. moving a line's end): resolves `j` and
 * the held element's new key in O(log k) against the cached `KeyIndex` with no list copy. Returns `undefined` when
 * the op inserts/removes an element so the caller falls through to `step`.
 */
const singleStepKey = (
  elements: ReadonlyArray<unknown>,
  idx: KeyIndex,
  keying: Part.Keying,
  collection: string,
  start: number,
  op: Patch.Operation
): Option.Option<string> | undefined => {
  const [head, token, field, ...deeper] = Option.getOrElse(Part.tokens(op.path), (): Array<string> => [])
  if (head === undefined) return Option.none()
  if (head !== collection || deeper.length > 0) return Array.get(idx.keys, start)
  if (field === undefined && op.op !== "replace") return undefined
  const j = token === undefined ? Option.none() : indexInIndexed(elements.length, idx, token)
  if (Option.isNone(j)) return Option.none()
  const pos = j.value
  if (pos < 0 || pos >= elements.length) return Option.none()
  if (field !== undefined) {
    const element = elements[pos]
    if (!Predicate.isObject(element)) return Option.none()
    const written = { ...element, [field]: op.op === "remove" ? undefined : op.value }
    return Option.some(keyAtAfterReplace(elements, idx, keying, start, pos, written))
  }
  return op.op === "replace" ? Option.some(keyAtAfterReplace(elements, idx, keying, start, pos, op.value)) : undefined
}

/**
 * The index an element token names in a list, as a patch resolves it against the list each operation finds: a part's
 * key wins, then `-`, the end (where an add appends), then an index token.
 */
const indexIn = (elements: ReadonlyArray<unknown>, keying: Part.Keying, token: string): Option.Option<number> => {
  const i = Part.keysOf(elements, keying).indexOf(token)
  if (i >= 0) return Option.some(i)
  if (token === "-") return Option.some(elements.length)
  return Option.map(Option.fromNullishOr(INDEX.exec(token)?.[1]), (n) => globalThis.Number(n))
}

/**
 * The element's place once an operation on the element at `j` lands: one added or removed before it shifts it, one
 * removing it takes it out (undefined), and while it is out the next one added puts it back at `j`.
 */
const shifted = (at: number | undefined, op: Patch.Operation["op"], j: number): number | undefined => {
  if (at === undefined) return op === "add" ? j : undefined
  if (op === "add") return j <= at ? at + 1 : at
  if (op !== "remove" || j > at) return at
  return j === at ? undefined : at - 1
}

/** The held part's list as a patch goes through it: its elements, and the held one's place (undefined while out). */
interface Walk {
  readonly elements: ReadonlyArray<unknown>
  readonly at: number | undefined
}

/**
 * One operation on the held part's list: an element added or removed moves the list, and the held element with it
 * (`shifted`); one replaced keeps its place; a field written changes its element, and so may change its key (its id,
 * an end); anything deeper changes no key, nor does an operation on another list. None where the operation writes the
 * whole list, or the whole model, or names no element of the list.
 */
const step = (
  keying: Part.Keying,
  collection: string,
  initial?: { readonly elements: ReadonlyArray<unknown>; readonly idx: KeyIndex }
) =>
(walk: Walk, op: Patch.Operation): Option.Option<Walk> => {
  const [head, token, field, ...deeper] = Option.getOrElse(Part.tokens(op.path), (): Array<string> => [])
  if (head === undefined) return Option.none()
  if (head !== collection || deeper.length > 0) return Option.some(walk)
  const { elements, at } = walk
  const j = token === undefined
    ? Option.none()
    : initial !== undefined && elements === initial.elements
    ? indexInIndexed(elements.length, initial.idx, token)
    : indexIn(elements, keying, token)
  if (field !== undefined) {
    return Option.flatMap(
      j,
      (j) =>
        Option.flatMap(Option.filter(Array.get(elements, j), Predicate.isObject), (element) =>
          Option.map(
            Array.replace(elements, j, { ...element, [field]: op.op === "remove" ? undefined : op.value }),
            (written) => ({ elements: written, at })
          ))
    )
  }
  return Option.flatMap(j, (j): Option.Option<Walk> => {
    switch (op.op) {
      case "add":
        return Option.map(Array.insertAt(elements, j, op.value), (added) => ({
          elements: added,
          at: shifted(at, "add", j)
        }))
      case "remove":
        return j < elements.length
          ? Option.some({ elements: Array.remove(elements, j), at: shifted(at, "remove", j) })
          : Option.none()
      case "replace":
        return Option.map(Array.replace(elements, j, op.value), (replaced) => ({ elements: replaced, at }))
    }
  })
}

/**
 * The held part's key once `choice` is drawn from `state`, the model it applies to: the key the drawing gives the
 * held element (`Part.keysOf`) once the choice's whole patch lands, each operation in turn as the patch applies it,
 * so two moves chained as one (a switch's, from the start) and an operation on another part first are read as they
 * land. A part known by its place takes the key of its new place (an order move puts `cards/#1` first: `cards/#0`); a
 * line keyed by its ends takes `from->to` once an end moves, or `from->to#n` where it is the nth line to join those
 * ends with no id of its own, a repeat counted among the lines before it (as an order move past another such line
 * swaps their `#n`); a part with an id keeps it. Where the patch writes the part's whole list, or takes the part out
 * and puts nothing back, or names an element its list does not hold, it keeps its key.
 */
export const heldAfter = (catalog: Part.Catalog, part: string, choice: Choice, state: unknown): string =>
  Option.getOrElse(
    Option.gen(function*() {
      const ref = yield* Part.fromKey(part)
      const keying = yield* Array.findFirst(Part.keyings(catalog), (k) => k.key === ref.collection)
      const elements = Part.elementsOf(state, ref.collection)
      const idx = keyIndexOf(elements, keying)
      const start = yield* Option.fromUndefinedOr(idx.first.get(ref.id))
      if (choice.patch.length === 0) return part
      if (choice.patch.length === 1 && choice.patch[0] !== undefined) {
        const fast = singleStepKey(elements, idx, keying, ref.collection, start, choice.patch[0])
        if (fast !== undefined) {
          const id = yield* fast
          return Part.key({ collection: ref.collection, id })
        }
      }
      const walk = yield* Array.reduce(
        choice.patch,
        Option.some<Walk>({ elements, at: start }),
        (w, op) => Option.flatMap(w, (w) => step(keying, ref.collection, { elements, idx })(w, op))
      )
      const at = yield* Option.fromUndefinedOr(walk.at)
      const id = yield* Array.get(Part.keysOf(walk.elements, keying), at)
      return Part.key({ collection: ref.collection, id })
    }),
    () => part
  )
