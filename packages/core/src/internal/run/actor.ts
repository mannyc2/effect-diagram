/**
 * Every diagram is an actor (DESIGN-3 §4): `Diagram.actor` makes a script's actor of any type, as `Diagram.draggable`
 * makes a drag target of one. A type with a `motion` that has a manner moves by it, its states mixed by its joins. A
 * type with none moves by the thesis's own blend: each key drawn after the one before (so its layout keeps what it
 * can), and the marks of each two drawings blended by `Motion.between`. Its facts are patches to its model.
 */
import * as Patch from "@effect-diagram/doc/Patch"
import type * as Problem from "@effect-diagram/doc/Problem"
import * as Manner from "@effect-diagram/motion/Manner"
import { between as blendScenes } from "@effect-diagram/motion/Motion"
import * as Script from "@effect-diagram/motion/Script"
import type * as Stage from "@effect-diagram/motion/Stage"
import type * as Scene from "@effect-diagram/scene/Scene"
import type * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import type { Diagram, DrawOptions } from "./diagramTypes.ts"
import { draw } from "./draw.ts"

/**
 * How a type moves on a clock, as its `drag` says how it moves under a pointer: what `Diagram.actor` makes of it.
 * @stability unstable
 */
export interface Motion<M, F = Script.Fact, R = never> {
  /** The facts it understands: `Script.Fact`, or a union of the shared facts it takes and its own. */
  readonly facts: Schema.Codec<F, unknown>
  /** What a fact makes true; absent: a `Patched` fact's patch, checked by the type's Schema. */
  readonly update?: ((model: M, fact: F) => Effect.Effect<M, Script.ScriptError, Stage.Stage>) | undefined
  /** How it goes from one state to another, its states mixed by the joins; absent: the thesis's blend, drawn. */
  readonly manner?: Script.Manner<M, R> | undefined
  /** What moves while a state holds. */
  readonly idle?: Script.Actor<M, F, R>["idle"]
  /** How it rides a ground that moves under it while a state holds: `Script.riding` gives it the ground. */
  readonly ride?: Script.Actor<M, F, R>["ride"]
  /** Which moment of its move a fact's time names; the move's end when none. */
  readonly align?: Script.Actor<M, F, R>["align"]
  /** Its named points in the stage's space: what a contact touches with, where a prop is held. */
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
  error.reason._tag === "TooLarge"
    ? `past the ${error.reason.limit} limit`
    : Array.join(Array.map(error.reason.problems, (p) => `${p.at === "" ? "/" : p.at}: ${p.message}`), "; ")

/** The tag of a fact, for a Problem. */
const tagOf = (fact: unknown): string =>
  Predicate.hasProperty(fact, "_tag") && typeof fact._tag === "string" ? fact._tag : "?"

/** A plain diagram's answer to a fact: a `Patched` fact's patch, checked by its Schema; nothing else. */
const patched = <M, E, F>(self: Diagram<M, E>) => {
  const apply = Patch.apply(self)
  return (model: M, fact: F): Effect.Effect<M, Script.ScriptError, Stage.Stage> => {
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

/** The thesis's drawn blend: a key drawn after the one before it, a change's marks blended by `Motion.between`. */
const blended = <M, E>(self: Diagram<M, E>, options: DrawOptions | undefined): Script.Drawn<M, Text.TextMetrics> => ({
  after: (model, previous) =>
    Effect.map(draw(self)(model, { ...options, previous: Option.getOrUndefined(previous) }), (d) => d.scene),
  between: (from: Scene.Scene, to: Scene.Scene, length: Duration.Duration) => {
    const transition = blendScenes(from, to, { duration: Duration.toMillis(length) })
    return (elapsed) => transition.at(Duration.toMillis(elapsed))
  }
})

/** An actor of a type from a motion: mixed by its manner when it has one, else drawn by the thesis's blend. */
export const fromMotion = <M, E, F, R>(
  self: Diagram<M, E>,
  motion: Motion<M, F, R>,
  options: DrawOptions | undefined
): Script.Actor<M, F, R | Text.TextMetrics> => ({
  name: self.name,
  state: self,
  facts: motion.facts,
  update: motion.update ?? patched<M, E, F>(self),
  manner: motion.manner ?? Manner.blend<M, R | Text.TextMetrics>(),
  draw: (model) => Effect.map(draw(self)(model, options), (d) => d.scene),
  idle: motion.idle,
  ride: motion.ride,
  align: motion.align,
  points: motion.points,
  hold: motion.hold,
  drawn: motion.manner === undefined ? blended(self, options) : undefined
})
