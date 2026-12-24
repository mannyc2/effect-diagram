/**
 * The catalog's drags as specs (s1's generator, on the new drag's algebra): every state is a `fixed` with a guess read
 * from the scene on screen in one pass, or a `vary`. A part gets one spec per gesture it has, and `all`, the default.
 * Also what the target reads off the catalog for a drag's ends: whether a part is grabbed by its ends, and which part
 * is held once an end has moved. Plain.
 */
import * as Part from "@effect-diagram/doc/Part"
import * as Drag from "@effect-diagram/drag/Drag"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import type { Members } from "../run/diagramTypes.ts"
import type { Choice, Generated, Join } from "./catalogTypes.ts"
import { contextOf, fixed, recOf } from "./context.ts"
import { endSpecs, intoSpecs, orderSpecs } from "./gestures.ts"
import { moveSpecs } from "./moves.ts"
import { valueOf, valueSpec } from "./values.ts"

/** A press at the middle of a part's main mark: what `generate` reads with no press. */
export const CENTER: Drag.Grab = { _tag: "Body", u: 0.5, v: 0.5 }

/** The part where it is: no edit. */
export const STAY: Choice = { key: "stay", gesture: "custom", label: "Put it back", patch: [], layout: [] }

/**
 * The catalog's drags for a press on `part`, grabbed at `grab`: one spec per gesture it has, `all` the default. `stay`
 * is guessed where the press grabbed the part on the scene pressed, its exact target, so the start's own state is known
 * from the press: a board's first move, matched before any render lands, finds it as it finds every other state. A
 * move into a parent or of a line's end that the type's drawing gives the part no place in (`Options.placeless`) is
 * never offered.
 */
export const generate = <M>(
  { catalog, engines, placeless }: Pick<Members<M>, "catalog" | "engines" | "placeless">,
  join: Join<M> | undefined,
  model: M,
  scene: Scene.Scene,
  part: Part.Ref,
  grab: Drag.Grab
): Generated<M> => {
  type Specs = ReadonlyArray<Drag.Spec<M, Choice>>
  const stay = fixed<M>(STAY, Drag.grabPoint(scene, Part.key(part), grab))
  const cx = contextOf(catalog, model, scene, part, grab)
  const placed = (specs: Specs) =>
    placeless ? Array.filter(specs, (s) => !Array.some(Drag.reach(s), (c) => placeless(model, part, c))) : specs
  const into = cx ? placed(intoSpecs<M>(cx)) : []
  const order = cx ? orderSpecs<M>(cx) : []
  const { free, places } = cx ? moveSpecs<M>(cx, engines) : { places: [] }
  const end = cx ? placed(endSpecs<M>(cx)) : []
  const value = cx && valueOf<M>(cx)
  const some = (specs: Specs) => (specs.length === 0 ? undefined : Drag.closest(specs))
  // One flat closest over every discrete state, so its stickiness is the only boundary between two of them; far from
  // all of them the part is where it was, or moves freely (a pin, a value), floating either way. Far is the feel's:
  // past its `farPx`, back inside that less its stickiness, read from the feel in effect at the press, as `whenFar`
  // reads a gap left out (D6), so a host's `Drag.layerFeel` reaches it.
  const discrete = [...into, ...order, ...places, ...end]
  const roaming = free ?? value
  const all = cx === undefined
    ? stay
    : discrete.length === 0 && roaming !== undefined
    ? roaming
    : Drag.withFloating(Drag.whenFar(Drag.closest([stay, ...discrete]), roaming ?? stay, {}))
  return {
    stay,
    into: some(into),
    order: some(order),
    move: free ?? some(places),
    value,
    end: some(end),
    all,
    join,
    valueSpec
  }
}

/**
 * Whether the part has ends in `model`, what a press on it is read by: its element holds both of its collection's end
 * fields. A key says nothing of ends where a collection holds lines and other parts with ids alike: in a sequence's
 * steps a message with an id is a line, an else or a note with one is not.
 */
export const endsIn = (catalog: Part.Catalog, part: Part.Ref, model: unknown): boolean => {
  const keyings = Part.keyings(catalog)
  const ends = Option.getOrUndefined(Array.findFirst(keyings, (k) => k.key === part.collection))?.ends ?? []
  const element = Part.elementsOf(model, part.collection)[Part.indexOf(keyings, model, part.collection, part.id)]
  return ends.length > 0 && Array.every(ends, (field) => recOf(element)[field] !== undefined)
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

/** The index an element's token names, as a patch resolves it: a part's key first, `-` the end, else `3` or `##3`. */
const placeOf = (keys: ReadonlyArray<string>, token: string): Option.Option<number> => {
  const i = keys.indexOf(token)
  if (i >= 0) return Option.some(i)
  const index = /^#*(0|[1-9]\d*)$/.exec(token)?.[1]
  return token === "-" ? Option.some(keys.length) : Option.map(Option.fromNullishOr(index), globalThis.Number)
}

/**
 * The held part's key once `choice` is drawn from `state`, the model it applies to: its element followed through the
 * whole patch as each operation lands, then keyed as the drawing keys it there. The next element added while it is out
 * is it, put back. Where the patch writes the whole list, takes the part out for good or names an element the list does
 * not hold, the part keeps its key.
 */
export const heldAfter = (catalog: Part.Catalog, part: string, choice: Choice, state: unknown): string =>
  Option.getOrElse(
    Option.gen(function*() {
      const { collection, id } = yield* Part.fromKey(part)
      const keying = yield* Array.findFirst(Part.keyings(catalog), (k) => k.key === collection)
      const keysOf = (list: ReadonlyArray<{ readonly element: unknown }>) =>
        Part.keysOf(Array.map(list, (e) => e.element), keying)
      const elements = Part.elementsOf(state, collection)
      const at = Part.keysOf(elements, keying).indexOf(id)
      let list = Array.map(elements, (element, i) => ({ element, held: i === at }))
      for (const op of choice.patch) {
        const [head, token, field, ...deeper] = yield* Part.tokens(op.path)
        if (head !== undefined && (head !== collection || deeper.length > 0)) continue
        const j = yield* placeOf(keysOf(list), yield* Option.fromUndefinedOr(token))
        const value = "value" in op ? op.value : undefined
        if (field === undefined && op.op === "add") {
          list = yield* Array.insertAt(list, j, { element: value, held: !Array.some(list, (e) => e.held) })
          continue
        }
        const { element, held } = yield* Array.get(list, j)
        if (field === undefined && op.op === "remove") list = Array.remove(list, j)
        else {
          const next = field === undefined
            ? value
            : { ...yield* Option.liftPredicate(Predicate.isObject)(element), [field]: value }
          list = yield* Array.replace(list, j, { element: next, held })
        }
      }
      const last = yield* Array.findFirstIndex(list, (e) => e.held)
      return Part.key({ collection, id: yield* Array.get(keysOf(list), last) })
    }),
    () => part
  )
