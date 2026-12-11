/**
 * Scripts as data: facts on times, on narrated words, or after the fact before. A script decodes from JSON against an
 * actor's facts, each issue a Problem at its path, and plans into a line. The public `Script` re-exports these.
 */
import * as Data from "@effect-diagram/doc/Data"
import type * as Problem from "@effect-diagram/doc/Problem"
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Hash from "effect/Hash"
import * as Metric from "effect/Metric"
import * as Pipeable from "effect/Pipeable"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as Lines from "./line.ts"
import { fold, type PlanOptions } from "./plan.ts"
import type { Actor, Entry, Line, Script } from "./scriptTypes.ts"

export { codes } from "./codes.ts"

class ScriptImpl<F> extends Pipeable.Class implements Script<F> {
  readonly entries: ReadonlyArray<Entry<F>>
  constructor(entries: ReadonlyArray<Entry<F>>) {
    super()
    this.entries = entries
  }
}

/** A script of these entries, in order: its facts are any of theirs. */
export const make = <E extends Entry<unknown>>(entries: Iterable<E>): Script<E["fact"]> =>
  new ScriptImpl<E["fact"]>(Array.fromIterable(entries))

/** A fact on a time: a number is milliseconds. */
export const at = <F>(time: Duration.Input, fact: F): Entry<F> => ({ at: Duration.fromInputUnsafe(time), fact })

/** A fact after the one before it, once that change is done and its state has held for the actor's least hold. */
export const after = <F>(fact: F): Entry<F> => ({ fact })

/** A fact on a word of the narration: the time the narration says the word. */
export const onWord = <F>(word: string, fact: F): Entry<F> => ({ word, fact })

/** One entry as JSON: `at` in ms, or `word`, or neither. */
export const entrySchema = <F>(facts: Schema.Codec<F, unknown>) =>
  Schema.Struct({
    at: Schema.optionalKey(Schema.DurationFromMillis),
    word: Schema.optionalKey(Schema.String),
    fact: facts
  })

/** A script as JSON: its entries. */
export const schema = <F>(facts: Schema.Codec<F, unknown>) =>
  Schema.Struct({ entries: Schema.Array(entrySchema(facts)) })

/** A script read from JSON against the facts an actor understands, or every Problem in it, each at its path. */
export const decode = <F>(facts: Schema.Codec<F, unknown>) => {
  const whole = schema(facts)
  return (json: unknown): Result.Result<Script<F>, ReadonlyArray<Problem.Problem>> => {
    const found = Data.problems(whole, json)
    return found.model === undefined
      ? Result.fail(found.problems)
      : Result.succeed(make(found.model.entries))
  }
}

/** How many Problems plans have found, by code. */
export const problemCount = /*#__PURE__*/ Metric.frequency("effect-diagram/Script/problems", {
  description: "Problems found planning scripts, by code"
})

/** How long plans take. */
export const planTime = /*#__PURE__*/ Metric.timer("effect-diagram/Script/plan", {
  description: "Time taken to plan a script into a line"
})

/**
 * Plans a script for an actor from its first state, against one reading of the stage, at the frame rate provided:
 * every moment a fact pins on its frame, every mistake a Problem.
 */
export const plan = /*#__PURE__*/ Effect.fn("effect-diagram/Script/plan")(function*<S, F, R>(
  script: Script<NoInfer<F>>,
  actor: Actor<S, F, R>,
  first: S,
  options?: PlanOptions
) {
  const line = Hash.string(`${actor.name}\u0000${options?.seed ?? ""}`)
  const [took, made] = yield* Effect.timed(
    Effect.flatMap(
      fold(actor, script.entries, first, line, options),
      (st): Effect.Effect<Line<S, R>, never, R> => Lines.make(st, actor, script.entries, first)
    )
  )
  yield* Metric.update(planTime, took)
  yield* Effect.forEach(made.problems, (p) => Metric.update(problemCount, p.code), { concurrency: 1, discard: true })
  yield* Effect.annotateCurrentSpan({ facts: script.entries.length, problems: made.problems.length })
  return made
})
