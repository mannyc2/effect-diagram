/**
 * The catalog's drags as specs (s1's generator, on the new drag's algebra): every state is a `fixed` with a guess read
 * from the scene on screen in one pass, or a `vary`. A part gets one spec per gesture it has, and `all`, the default.
 * Also what the target reads off the catalog for a drag's ends: whether a part is grabbed by its ends, and which part
 * is held once an end has moved. Moved from v1's drag (B7). Plain.
 */
import * as Part from "@effect-diagram/doc/Part"
import * as Drag from "@effect-diagram/drag/Drag"
import type * as Layout from "@effect-diagram/layout/Layout"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Units from "@effect-diagram/scene/Units"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as String from "effect/String"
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
 * The catalog's drags for a press on `part`, grabbed at `grab`: one spec per gesture it has, `all` the default. `stay`
 * is guessed where the press grabbed the part on the scene pressed, its exact target, so the start's own state is known
 * from the press: a board's first move, matched before any render lands, finds it as it finds every other state.
 */
export const generate = <M>(
  catalog: Part.Catalog,
  engines: ReadonlyArray<Layout.Engine>,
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
  const end = endSpecs<M>(cx)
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

/** Whether a collection's parts have ends a drag can move (a line's `from` and `to`). */
export const hasEnds = (catalog: Part.Catalog, collection: string): boolean =>
  Array.some(catalog.refs, (r) => r.from === collection && r.end !== undefined)

const ARROW = "->"

/**
 * The held part's key once `choice` is drawn: a line keyed by its ends (`edges/a->b`, a repeat's `#2` dropped) follows
 * the end it moved to the part it names now; any other part, and a line with an id of its own, keeps its key.
 */
export const heldAfter = (part: string, choice: Choice, grab: Drag.Grab): string => {
  const op = choice.patch[0]
  if (choice.gesture !== "end" || op === undefined || op.op === "remove") return part
  const moved = op.value
  if (!Predicate.isString(moved) && !Predicate.isNumber(moved)) return part
  const isFrom = grab._tag === "End"
    ? grab.end === "from"
    : String.endsWith(op.path, "/from") || String.endsWith(op.path, "/source")
  const after = Option.flatMap(String.indexOf(part, "/"), (slash) => {
    const prefix = String.slice(part, 0, slash + 1)
    const id = String.replace(String.slice(part, slash + 1), /#\d+$/, "")
    return Option.map(String.indexOf(id, ARROW), (arrow) =>
      isFrom
        ? `${prefix}${moved}${ARROW}${String.slice(id, arrow + ARROW.length)}`
        : `${prefix}${String.slice(id, 0, arrow)}${ARROW}${moved}`)
  })
  return Option.getOrElse(after, () => part)
}
