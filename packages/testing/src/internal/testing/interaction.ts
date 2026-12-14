/**
 * What the interaction laws share (`testing/interaction/`): how a law makes a board for a model (`BoardMaker`), a bound
 * on a wait that needs no clock (`within`), a law over models each with a value drawn for it (`overModelsDrawn`), and
 * how a law that met nothing to check says so (`reached`).
 */
import type * as Board from "@effect-diagram/board/Board"
import type * as Diagram from "@effect-diagram/core/Diagram"
import * as Arbitrary from "effect/Arbitrary"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import type * as Scope from "effect/Scope"
import type { LawResult } from "../../testing/law.ts"
import { arbitrary, type LawOptions } from "../../testing/models.ts"
import { check, failed, given, type Holds } from "./run.ts"

/**
 * What a law reads of a board it makes: the board, a wait until it is idle (every input handled, a drag's renders
 * landed), and every event it told so far, oldest first. `Board.makeRecorded` gives all three.
 */
export interface Tested<M> {
  readonly board: Board.Board<M>
  readonly settle: Effect.Effect<void>
  readonly events: Effect.Effect<ReadonlyArray<Board.Event>>
}

/**
 * A board for each model a law checks, made in the scope the law gives it, with the options the law needs (its
 * `bindings`, its `accept`) over the maker's own: `(model, options) => Board.makeRecorded(diagram)(model, options)` is
 * the library's board. `R` is what the maker needs; `A` what the law's options need (an `accept`'s services).
 */
export interface BoardMaker<M, R = never> {
  <A = never>(model: M, options: Board.Options<M, A>): Effect.Effect<Tested<M>, never, Scope.Scope | R | A>
}

/**
 * Whether `wait` ends (in any way) within `turns` turns of the scheduler: a bound with no clock on what the fibers that
 * can run get done meanwhile. A fiber that cannot run, held on a lock, never ends.
 */
export const within = <A, E, R>(wait: Effect.Effect<A, E, R>, turns = 10_000): Effect.Effect<boolean, never, R> =>
  Effect.raceFirst(
    Effect.as(Effect.exit(wait), true),
    Effect.as(Effect.repeat(Effect.yieldNow, { times: turns }), false)
  )

/** How many cases a law reached: one that reached none checked nothing. */
export interface Tally {
  checked: number
}

/** A law's result once its cases are run: a pass that reached no case checked nothing, so it fails, saying `why`. */
export const reached = (result: LawResult, tally: Tally, why: string): LawResult =>
  result.ok && tally.checked === 0 ? failed(result.law, undefined, `checked nothing: ${why}`) : result

/**
 * A law over a type's models, each with a value drawn for it (its edits, a gesture on it): the models `given` returns,
 * each with the first value `extra` draws for it from the seed, then `runs` pairs drawn, the value from the model.
 */
export const overModelsDrawn = <M, E, A, R>(
  law: string,
  diagram: Diagram.Diagram<M, E>,
  extra: (model: M) => Arbitrary.Arbitrary<A>,
  holds: Holds<readonly [M, A], R>,
  options: LawOptions | undefined
): Effect.Effect<LawResult, never, R> =>
  Effect.gen(function*() {
    const draw = (model: M) =>
      Effect.map(
        Effect.option(Arbitrary.sampleEffect(extra(model), { count: 1, seed: options?.seed ?? 1, size: 8 })),
        (drawn) => Option.map(Option.flatMap(drawn, Array.head), (a) => [model, a] as const)
      )
    const first = Array.getSomes(yield* Effect.forEach(given(diagram, options), draw, { concurrency: 1 }))
    const models = options?.models === undefined
      ? Arbitrary.flatMap(arbitrary(diagram), (model) => Arbitrary.map(extra(model), (a) => [model, a] as const))
      : undefined
    return yield* check(law, models, first, holds, options)
  })
