/**
 * What the interaction laws share (`testing/interaction/`): how a law makes a board for a model (`BoardMaker`) and
 * drives it as a hand would (`hands`, `middleOf`, `pressOn`), a bound on a wait that needs no clock (`within`), a law over models each with a
 * value drawn for it (`overModelsDrawn`), and how a law that met nothing to check says so (`reached`).
 */
import * as Board from "@effect-diagram/board/Board"
import type * as Diagram from "@effect-diagram/core/Diagram"
import * as Drag from "@effect-diagram/drag/Drag"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Arbitrary from "effect/Arbitrary"
import * as Array from "effect/Array"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Schema from "effect/Schema"
import type * as Scope from "effect/Scope"
import * as SubscriptionRef from "effect/SubscriptionRef"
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

/** A key a hand presses on a board. */
export type Key = Extract<Board.Input, { readonly _tag: "Key" }>["key"]

/** A board driven as `TestSession` drives one: each input sent, then the board settled. */
export interface Hands<M> {
  readonly state: Effect.Effect<Board.State<M>>
  /** A pointer event at a scene point, sampled where the board's view shows it, numbered, at the Clock's time. */
  readonly pointer: (tag: "Down" | "Move" | "Up" | "Cancel", at: Scene.Point) => Effect.Effect<void>
  readonly key: (key: Key, shift?: boolean) => Effect.Effect<void>
}

/** Hands on a board a law made. */
export const hands = <M>(tested: Tested<M>): Hands<M> => {
  let seq = 0
  const state = SubscriptionRef.get(tested.board.state)
  const send = (input: Board.Input) => Effect.andThen(tested.board.input(input), tested.settle)
  return {
    state,
    pointer: (tag, at) =>
      Effect.gen(function*() {
        const s = yield* state
        const sample = Drag.sample(Board.toScreen(s, at), ++seq, yield* Clock.currentTimeMillis)
        yield* send({ _tag: tag, sample, pointer: 1 })
      }),
    key: (key, shift) => send({ _tag: "Key", key, shift })
  }
}

/** The middle of a part's main mark on a scene: where the keys pick it up. None where the scene draws no such part. */
export const middleOf = (scene: Scene.Scene, part: string): Option.Option<Scene.Point> =>
  Option.map(Option.fromUndefinedOr(Drag.mainMarks(scene).get(part)), (m) => {
    const b = Scene.bounds([m])
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
  })

/**
 * Where a pointer presses `part`: its middle where the part is what a press there hits, else of the 81 points of a
 * 9 × 9 grid over its main mark the nearest the middle that hits it. None where no point does (a part under others).
 */
export const pressOn = (scene: Scene.Scene, part: string): Option.Option<Scene.Point> =>
  Option.flatMap(Option.fromUndefinedOr(Drag.mainMarks(scene).get(part)), (m) => {
    const b = Scene.bounds([m])
    const mid = { x: b.x + b.width / 2, y: b.y + b.height / 2 }
    const grid = Array.flatMap(
      Array.range(0, 8),
      (i) =>
        Array.map(
          Array.range(0, 8),
          (j) => ({ x: b.x + (b.width * (i + 0.5)) / 9, y: b.y + (b.height * (j + 0.5)) / 9 })
        )
    )
    const byNearness = Order.mapInput(Order.Number, (p: Scene.Point) => Math.hypot(p.x - mid.x, p.y - mid.y))
    return Array.findFirst(
      [mid, ...Array.sort(grid, byNearness)],
      (p) => Option.exists(Scene.hit(scene, p), (hit) => hit.part === part)
    )
  })

/** The events told after the first `from`, of those `tested` told so far. */
export const toldSince = <M>(tested: Tested<M>, from: number): Effect.Effect<ReadonlyArray<Board.Event>> =>
  Effect.map(tested.events, Array.drop(from))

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

/** A law that counts the cases it reaches, on a tally made afresh each run: `law` run on it, then `reached`. */
export const counted = <R>(
  why: string,
  law: (tally: Tally) => Effect.Effect<LawResult, never, R>
): Effect.Effect<LawResult, never, R> =>
  Effect.suspend(() => {
    const tally: Tally = { checked: 0 }
    return Effect.map(law(tally), (result) => reached(result, tally, why))
  })

/**
 * A law over a type's models, each with a value drawn for it (its edits, a gesture on it): the models `given` returns,
 * the `i`-th with the first value `extra` draws for it from seed `seed + i`, then `runs` pairs drawn, the value from
 * the model: the model one of those given (`LawOptions.models`), else one `arbitrary` draws.
 */
export const overModelsDrawn = <M, E, A, R>(
  law: string,
  diagram: Diagram.Diagram<M, E>,
  extra: (model: M) => Arbitrary.Arbitrary<A>,
  holds: Holds<readonly [M, A], R>,
  options: LawOptions | undefined
): Effect.Effect<LawResult, never, R> =>
  Effect.gen(function*() {
    const seed = options?.seed ?? 1
    const draw = (model: M, i: number) =>
      Effect.map(
        Effect.option(Arbitrary.sampleEffect(extra(model), { count: 1, seed: seed + i, size: 8 })),
        (drawn) => Option.map(Option.flatMap(drawn, Array.head), (a) => [model, a] as const)
      )
    const listed = given(diagram, options)
    const first = Array.getSomes(yield* Effect.forEach(listed, draw, { concurrency: 1 }))
    const which = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: listed.length - 1 }))
    const model = options?.models === undefined
      ? arbitrary(diagram)
      : listed.length === 0
      ? undefined
      : Arbitrary.map(Arbitrary.schema(which), (i) => Array.getUnsafe(listed, i))
    const pairs = model === undefined
      ? undefined
      : Arbitrary.flatMap(model, (m) => Arbitrary.map(extra(m), (a) => [m, a] as const))
    return yield* check(law, pairs, first, holds, options)
  })
