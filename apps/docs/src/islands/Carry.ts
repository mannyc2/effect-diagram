/**
 * A live board's answers to the docs character's asks (`dropAsk.ts`, DESIGN-3 §11). Before a drop, where a part held
 * at a point goes when it drops into another part, in the board's scene: the state is the one a press there reaches
 * that puts the part into the other (an `into` gesture), and the point is read off that state drawn (`Drag.targetOf`).
 * After it, where the board's model puts the part: in the part its parent field names. The board island answers
 * with them; the tests stage and check them as the island does.
 */
import type * as Board from "effect-diagram/Board"
import type * as Diagram from "effect-diagram/Diagram"
import * as Drag from "effect-diagram/Drag"
import * as Part from "effect-diagram/Part"
import type * as Scene from "effect-diagram/Scene"
import * as Script from "effect-diagram/Script"
import type * as Text from "effect-diagram/Text"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import * as SubscriptionRef from "effect/SubscriptionRef"
import type { Landed } from "./dropAsk.ts"

export const dropPlace = <M>(
  target: Drag.Target<M>,
  model: M,
  scene: Scene.Scene,
  drop: { readonly part: string; readonly into: string; readonly at: Scene.Point },
  drag?: Drag.Override<M>
): Effect.Effect<Scene.Point, Script.ScriptError, Text.TextMetrics> =>
  Effect.gen(function*() {
    const ref = yield* Effect.fromOption(Part.fromKey(drop.part), () => new Script.UnknownPart({ part: drop.part }))
    const states = Drag.reach(Drag.specAt(target)(model, scene, ref, drop.at, { drag }))
    const state = yield* Effect.fromOption(
      Array.findFirst(states, (c) => c.gesture === "into" && String.endsWith(c.key, `:${drop.into}`)),
      () => new Script.Unreachable({ reason: `${drop.part} can't be dropped into ${drop.into}.` })
    )
    return yield* Drag.targetOf(target)(model, scene, ref, drop.at, state)
  })

/** A part's record in a model, found by its collection's id field. */
const elementOf = (
  diagram: Diagram.Any,
  model: unknown,
  part: Part.Ref
): Option.Option<{ readonly [k: string]: unknown }> =>
  Option.flatMap(Array.findFirst(Part.keyings(diagram.catalog), (k) => k.key === part.collection), (k) => {
    const all: unknown = Predicate.isObject(model) ? model[part.collection] : undefined
    return Array.isArray(all)
      ? Array.findFirst(
        all,
        (e): e is { readonly [k: string]: unknown } => Predicate.isObject(e) && e[k.id] === part.id
      )
      : Option.none()
  })

/**
 * Where a model puts a part, against the part its drop named: the part its parent field names (a reference marked
 * `parent`, which a drop into a part writes). None where the part's collection has no such field into the named
 * part's collection, or the model has no such part: the model doesn't say.
 */
export const landedIn = (
  diagram: Diagram.Any,
  model: unknown,
  drop: { readonly part: string; readonly into: string }
): Option.Option<Landed> =>
  Option.flatMap(Option.all([Part.fromKey(drop.part), Part.fromKey(drop.into)]), ([part, into]) => {
    const field = Array.findFirst(
      diagram.catalog.refs,
      (r) => r.from === part.collection && r.parent && r.at.length === 1 && Array.contains(r.to, into.collection)
    ).pipe(Option.flatMap((r) => Array.head(r.at)))
    return Option.map(Option.all([field, elementOf(diagram, model, part)]), ([f, e]) => {
      const value: unknown = e[f]
      return { inside: value === into.id, where: typeof value === "string" ? `${into.collection}/${value}` : "no part" }
    })
  })

/**
 * Where a drop left a part, the board's model read back once the drop has landed: the first state after version
 * `since` (the board's version before the release), or the board as it is after `wait` ms with none (the drop
 * refused, or nothing held). None where the model doesn't say.
 */
export const landed = <M>(
  diagram: Diagram.Any,
  board: Board.Board<M>,
  drop: { readonly part: string; readonly into: string },
  since: number,
  wait = 400
): Effect.Effect<Option.Option<Landed>> =>
  SubscriptionRef.changes(board.state).pipe(
    Stream.filter((s) => s.version > since),
    Stream.runHead,
    Effect.timeoutOption(wait),
    Effect.andThen(SubscriptionRef.get(board.state)),
    Effect.map((s) => landedIn(diagram, s.model, drop))
  )
