/**
 * Every diagram is an actor (DESIGN-3 §4): `Actor.make` makes a script's actor of any type, as `DragTarget.make`
 * makes a drag target of one. A type with a `motion` that has a manner moves by it, its states mixed by its joins. A
 * type with none moves by the thesis's own blend: each key drawn after the one before (so its layout keeps what it
 * can), and the marks of each two drawings blended by `Transition.between`. Its facts are patches to its model. A drag
 * on a type with a manner plays each change of state as that manner's move (`moveOf`, DESIGN-3 §17).
 */
import * as Patch from "@effect-diagram/doc/Patch"
import type * as Problem from "@effect-diagram/doc/Problem"
import * as Transition from "@effect-diagram/morph/Transition"
import * as Manner from "@effect-diagram/motion/Manner"
import * as Page from "@effect-diagram/motion/Page"
import * as Script from "@effect-diagram/motion/Script"
import type * as Scene from "@effect-diagram/scene/Scene"
import type * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import type { DragTarget, Played } from "../catalog/catalogTypes.ts"
import type { Diagram, DrawOptions } from "./diagramTypes.ts"
import { totalWith } from "./draw.ts"

/**
 * How a type moves on a clock, as its `drag` says how it moves under a pointer: what `Actor.make` makes of it.
 * @stability unstable
 */
export interface Motion<M, F = Script.Fact, R = never> {
  /** The facts it understands: `Script.Fact`, or a union of the shared facts it takes and its own. */
  readonly facts: Schema.Codec<F, unknown>
  /** What a fact makes true; absent: a `Patched` fact's patch, checked by the type's Schema. */
  readonly update?: ((model: M, fact: F) => Effect.Effect<M, Script.ScriptError, Page.Page>) | undefined
  /** How it goes from one state to another, its states mixed by the joins; absent: the thesis's blend, drawn. */
  readonly manner?: Script.Manner<M, R> | undefined
  /** What moves while a state holds. */
  readonly idle?: Script.Actor<M, F, R>["idle"]
  /** How it rides a ground that moves under it while a state holds: `Script.riding` gives it the ground. */
  readonly ride?: Script.Actor<M, F, R>["ride"]
  /** Which moment of its move a fact's time names; the move's end when none. */
  readonly align?: Script.Actor<M, F, R>["align"]
  /** Its named points in the page's space: what a contact touches with, where a prop is held. */
  readonly points?: Script.Actor<M, F, R>["points"]
  /** How long a state holds at least before a fact with no time follows it. */
  readonly hold?: Duration.Duration | undefined
}

/**
 * A type that moves on a clock: the members `Diagram.make` attaches when it is given a `motion`.
 * @stability unstable
 */
export interface Moving<M, F, R> {
  readonly motion: Motion<M, F, R>
}

const isPatched = /*#__PURE__*/ Schema.is(Script.Patched)

/** What a failed patch says: each problem's place and message. */
const reasonOf = (error: Problem.DiagramError): string =>
  Array.join(Array.map(error.problems, (p) => `${p.at === "" ? "/" : p.at}: ${p.message}`), "; ")

/** The tag of a fact, for a Problem. */
const tagOf = (fact: unknown): string =>
  Predicate.hasProperty(fact, "_tag") && typeof fact._tag === "string" ? fact._tag : "?"

/** A plain diagram's answer to a fact: a `Patched` fact's patch, checked by its Schema; nothing else. */
const patched = <M, E, F>(self: Diagram<M, E>) => {
  const apply = Patch.apply(self)
  return (model: M, fact: F): Effect.Effect<M, Script.ScriptError, Page.Page> => {
    const told: unknown = fact
    return isPatched(told)
      ? Result.match(apply(model, told.patch), {
        onFailure: (error): Effect.Effect<M, Script.ScriptError> =>
          Effect.fail(new Script.InvalidState({ reason: reasonOf(error) })),
        onSuccess: (next): Effect.Effect<M, Script.ScriptError> => Effect.succeed(next)
      })
      : Effect.fail(new Script.UnknownFact({ fact: tagOf(told) }))
  }
}

/**
 * The thesis's motion for any type: the shared facts, a `Patched` fact's patch as the update, and the blend.
 * @stability unstable
 */
export const thesis = <M, E>(self: Diagram<M, E>): Motion<M> => ({ facts: Script.Fact, update: patched(self) })

/** The thesis's drawn blend: a key drawn after the one before it, a change's marks blended by `Transition.between`. */
const blended = <M, E>(self: Diagram<M, E>, options: DrawOptions | undefined): Script.Drawn<M, Text.TextMetrics> => ({
  after: (model, previous) =>
    Effect.map(totalWith(self, model, { ...options, previous: Option.getOrUndefined(previous) }), (d) => d.scene),
  between: (from: Scene.Scene, to: Scene.Scene, length: Duration.Duration) => {
    const transition = Transition.between(from, to, { duration: length })
    return (elapsed) => transition.sample(Duration.toMillis(elapsed))
  }
})

/** An actor of a type from a motion: mixed by its manner when it has one, else drawn by the thesis's blend. */
const fromMotion = <M, E, F, R>(
  self: Diagram<M, E>,
  motion: Motion<M, F, R>,
  options: DrawOptions | undefined
): Script.Actor<M, F, R | Text.TextMetrics> => ({
  name: self.name,
  state: self.schema,
  facts: motion.facts,
  update: motion.update ?? patched<M, E, F>(self),
  manner: motion.manner ?? Manner.blend<M, R | Text.TextMetrics>(),
  draw: (model) => Effect.map(totalWith(self, model, options), (d) => d.scene),
  idle: motion.idle,
  ride: motion.ride,
  align: motion.align,
  points: motion.points,
  hold: motion.hold,
  drawn: motion.manner === undefined ? blended(self, options) : undefined
})

/**
 * Any diagram type as a script's actor (`Script.plan`): its Schema, its drawing and its `motion`. A type with no
 * `motion` moves by the thesis's blend: its facts are patches to its model (`Patched`), and each change draws both
 * models once and blends their marks, as `Transition.between` does. `options` are its drawings': a page's look, the
 * width it draws at.
 * @stability unstable
 */
export function make<M, E, F, R>(
  self: Diagram<M, E> & Moving<M, F, R>,
  options?: DrawOptions
): Script.Actor<M, F, R | Text.TextMetrics>
export function make<M, E>(self: Diagram<M, E>, options?: DrawOptions): Script.Actor<M, Script.Fact, Text.TextMetrics>
export function make<M, E, F, R>(self: Diagram<M, E> & Partial<Moving<M, F, R>>, options?: DrawOptions) {
  return self.motion === undefined ? fromMotion(self, thesis(self), options) : fromMotion(self, self.motion, options)
}

/** Whether a value is a function a type may move by: a manner, as far as can be told of it while running. */
const isManner = <M>(u: unknown): u is Script.Manner<M> => Predicate.isFunction(u)

/**
 * A type's manner, where it moves by one as a character does (`Diagram.moving` with a `manner`): what a drag's
 * `between`s join its states by (`Diagram.Generated.join`) and what plays its changes (`Diagram.DragTarget.move`). It
 * is taken to need no service but the page: a board plays a move that can't be had as the cross-fade it plays a plain
 * type's change as.
 */
export const mannerOf = <M>(self: unknown): Script.Manner<M> | undefined =>
  Predicate.hasProperty(self, "motion") && Predicate.hasProperty(self.motion, "manner") &&
    isManner<M>(self.motion.manner)
    ? self.motion.manner
    : undefined

/** The page a drag's move is planned on: nothing on it, so a manner that reads it to move finds no part. */
const EMPTY = /*#__PURE__*/ Page.snapshotOf({}, { x: 0, y: 0, width: 0, height: 0 })
const NOWHERE = /*#__PURE__*/ Page.Page.of({
  now: /*#__PURE__*/ Effect.succeed(EMPTY),
  changes: /*#__PURE__*/ Stream.make(EMPTY)
})

/** The one change a drag's move is: a fact said after the start, which makes the state the move goes to. */
const CHANGE = /*#__PURE__*/ Script.make([/*#__PURE__*/ Script.after(/*#__PURE__*/ Script.Patched.make({ patch: [] }))])

/**
 * A type's change of state as its own move (DESIGN-3 §17), where it moves by a manner: the change planned as a script
 * plans its one fact (`Script.plan`), from one state to the other by the manner and its joins, on an empty page and
 * with no idle; its states on the plan's clock. A type with no manner has none, and a board cross-fades its drawings.
 */
export const moveOf = <M, E>(self: Diagram<M, E>, options: DrawOptions | undefined): DragTarget<M>["move"] => {
  const manner = mannerOf<M>(self)
  if (manner === undefined) return undefined
  const drawing = (model: M) => Effect.map(totalWith(self, model, options), (d) => d.scene)
  return (from, to) =>
    Script.plan(
      CHANGE,
      {
        name: self.name,
        state: self.schema,
        facts: Script.Patched,
        update: () => Effect.succeed(to),
        manner,
        draw: drawing
      },
      from
    ).pipe(
      Effect.map((line): Played<M> => ({ duration: line.duration, at: line.at })),
      Effect.provideService(Page.Page, NOWHERE)
    )
}
