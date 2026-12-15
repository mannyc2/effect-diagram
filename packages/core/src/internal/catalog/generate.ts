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
import * as Units from "@effect-diagram/scene/Units"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import type { Form } from "../run/diagramTypes.ts"
import type { Choice, Generated, Join } from "./catalogTypes.ts"
import { contextOf, fixed } from "./context.ts"
import { endSpecs, intoSpecs, orderSpecs } from "./gestures.ts"
import { moveSpecs } from "./moves.ts"
import { valueOf } from "./values.ts"

/** A press at the middle of a part's main mark: what `generate` reads with no press. */
export const CENTER: Drag.Grab = { _tag: "Body", u: 0.5, v: 0.5 }

/** The part where it is: no edit. */
export const STAY: Choice = { key: "stay", gesture: "custom", label: "Put it back", patch: [], layout: [] }

/**
 * Where `all`'s background takes over: past the feel's `farPx` from every state (48 screen px), and off again inside
 * it less the feel's stickiness (40), so a pointer on the boundary never chatters. The defaults: a spec is plain, so a
 * `Drag.layerFeel` of one's own reaches the engine's distances but not these.
 */
const gaps = (): Drag.Gaps => {
  const feel = Drag.Feel.defaultValue()
  const far = Units.ScreenPx.get(feel.farPx)
  return { gapIn: far - Units.ScreenPx.get(feel.stickinessPx), gapOut: far }
}

/**
 * The engines a move's drawing may be laid out by. The fit draws the first of the type's forms that fits the room
 * (`Fit.run`), and which form a model fits is known only once it is laid out, so a move from the scene may come out in
 * any of them: each lays out with the engine the author names, else its own, else the type's first (what `Layout.pick`
 * falls back on). Where the author draws the model as written, the author's settings alone are drawn. The scene's own
 * engine is among them.
 */
export const drawnBy = <M>(
  forms: ReadonlyArray<Form<M>>,
  engines: ReadonlyArray<Layout.Engine>,
  model: M,
  scene: Scene.Scene
): ReadonlyArray<string> => {
  const layout = Predicate.isObject(model) ? model["layout"] : undefined
  const authored = Predicate.isObject(layout) ? layout : {}
  const named = Predicate.isString(authored["engine"]) ? authored["engine"] : undefined
  const asked = authored["forms"]
  const asWritten = Array.isArray(asked) && Array.contains(asked, "as-written")
  const own = Array.map(asWritten ? [] : forms, (f) => f.settings?.(model, scene.fit.given ?? 0).engine)
  const fallback = engines[0]?.name ?? "layered"
  return Array.dedupe([scene.engine, ...Array.map(own.length === 0 ? [undefined] : own, (e) => named ?? e ?? fallback)])
}

/**
 * The catalog's drags for a press on `part`, grabbed at `grab`: one spec per gesture it has, `all` the default. `stay`
 * is guessed where the press grabbed the part on the scene pressed, its exact target, so the start's own state is known
 * from the press: a board's first move, matched before any render lands, finds it as it finds every other state. A
 * line's end is judged by every form the fit may draw a move in (`forms`, `drawnBy`).
 */
export const generate = <M>(
  catalog: Part.Catalog,
  engines: ReadonlyArray<Layout.Engine>,
  forms: ReadonlyArray<Form<M>>,
  join: Join<M> | undefined,
  model: M,
  scene: Scene.Scene,
  part: Part.Ref,
  grab: Drag.Grab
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
  const { free, places } = moveSpecs<M>(cx, engines)
  const into = intoSpecs<M>(cx)
  const order = orderSpecs<M>(cx)
  const end = endSpecs<M>(cx, engines, drawnBy(forms, engines, model, scene))
  const value = valueOf<M>(cx)
  const some = (specs: ReadonlyArray<Drag.Spec<M, Choice>>) => (specs.length === 0 ? undefined : Drag.closest(specs))
  // One flat closest over every discrete state, so its stickiness is the only boundary between two of them; far from
  // all of them the part floats where it was, or moves freely (a pin, a value).
  const discrete = [...into, ...order, ...places, ...end]
  const roaming = free ?? value
  const near = Drag.withFloating(Drag.closest([stay, ...discrete]))
  const all = discrete.length === 0 && roaming !== undefined
    ? roaming
    : Drag.whenFar(near, roaming ?? Drag.withFloating(stay), gaps())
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
  Array.some(catalog.refs, (r) => r.from === part.collection && r.end !== undefined) && !PLACED.test(part.id)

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

/** An element's index token: the index, `#`-prefixed while a part's key is that number (as an order move writes it). */
const INDEX = /^#*(0|[1-9]\d*)$/

/**
 * Where a patch leaves the element at `index` of `collection`: each operation on the list's elements moves it as it
 * moves the list (one removed or added before it), and one that takes it out puts it back at the index of the next
 * element added. Unknown where an operation names an element by id or by `-`, or writes the whole list, or replaces
 * the element itself, or where it is taken out and not put back.
 */
const placeAfter = (collection: string, index: number, patch: Patch.Patch): Option.Option<number> => {
  let at: number | undefined = index
  for (const op of patch) {
    const tokens = Option.getOrElse(Part.tokens(op.path), (): Array<string> => [])
    if (tokens[0] !== collection || tokens.length > 2) continue
    const i = Option.flatMap(Option.fromUndefinedOr(tokens[1]), (t) => Option.fromNullishOr(INDEX.exec(t)?.[1]))
    const j = Option.map(i, (s) => globalThis.Number(s))
    if (Option.isNone(j) || (op.op === "replace" && j.value === at)) return Option.none()
    at = shifted(at, op.op, j.value)
  }
  return Option.fromUndefinedOr(at)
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

/**
 * The held part's key once `choice` is drawn from `state`, the model it applies to. A part known by its place takes the
 * key of the place the choice leaves it in (an order move puts `cards/#1` first: `cards/#0`). A line keyed by its ends
 * takes the key the drawing gives it once the end its patch writes is moved (`Part.keysOf`): `from->to`, or
 * `from->to#n` where it is the nth line in `state` to join those ends with no id of its own, a repeat counted among
 * the lines before it. Any other part, and a line with an id of its own, keeps its key.
 */
export const heldAfter = (catalog: Part.Catalog, part: string, choice: Choice, state: unknown): string =>
  choice.gesture === "end" ? endAfter(catalog, part, choice, state) : placedAfter(part, choice)

/** A part known by its place, at the place the choice's patch leaves it; any other part as it was. */
const placedAfter = (part: string, choice: Choice): string =>
  Option.getOrElse(
    Option.flatMap(Part.fromKey(part), (ref) =>
      Option.flatMap(
        Option.fromNullishOr(PLACED.exec(ref.id)?.[1]),
        (index) =>
          Option.map(
            placeAfter(ref.collection, globalThis.Number(index), choice.patch),
            (at) => Part.key({ collection: ref.collection, id: `#${at}` })
          )
      )),
    () => part
  )

/**
 * A line keyed by its ends, under the key its element takes in `state` once the end the patch's first operation
 * writes holds the part it names: the element's own end field, at its place in the list (an end move moves none).
 */
const endAfter = (catalog: Part.Catalog, part: string, choice: Choice, state: unknown): string =>
  Option.getOrElse(
    Option.gen(function*() {
      const op = yield* Array.head(choice.patch)
      const ref = yield* Part.fromKey(part)
      const keying = yield* Array.findFirst(Part.keyings(catalog), (k) => k.key === ref.collection)
      const tokens = yield* Part.tokens(op.path)
      const field = tokens[2]
      const ends = keying.ends ?? []
      if (op.op === "remove" || tokens.length !== 3 || tokens[0] !== ref.collection || field === undefined) {
        return yield* Option.none()
      }
      if (!Array.contains(ends, field)) return yield* Option.none()
      const elements = Part.elementsOf(state, ref.collection)
      const i = yield* Array.findFirstIndex(Part.keysOf(elements, keying), (k) => k === ref.id)
      const line = yield* Option.filter(Array.get(elements, i), Predicate.isObject)
      const moved = yield* Array.replace(elements, i, { ...line, [field]: op.value })
      const id = yield* Array.get(Part.keysOf(moved, keying), i)
      return Part.key({ collection: ref.collection, id })
    }),
    () => part
  )
