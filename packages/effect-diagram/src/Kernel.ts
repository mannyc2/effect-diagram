/**
 * The plain/Effect boundary. Heavy work (layout engines, fitting several forms) is plain code written as a
 * resumable step function, and the runtime drives it in time slices (`run`), so a stale layout is cancelled within
 * one slice and a provisional scene can be shown after any slice. Types whose drawing is quick return
 * `done(scene)`. Inner loops stay plain: Effect.fn costs 0.6-2.1 us a call.
 *
 * @since 1.0.0
 */
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import { dual } from "effect/Function"
import * as Stream from "effect/Stream"
import * as Plain from "./internal/run/run.ts"
import * as Sliced from "./internal/run/sliced.ts"
import * as Problem from "./Problem.ts"

export type { Limits, Over, Run } from "./internal/run/run.ts"

export class Budget extends /*#__PURE__*/ Context.Reference<Plain.Limits>("effect-diagram/Kernel/Budget", {
  defaultValue: () => Plain.defaults
}) {}

/**
 * A budget with every limit filled in and made finite and non-negative, `maxUnits` a whole number: absent, it is
 * `maxParts * (5_000 + 10 * maxParts)`, so a model within `maxParts` never runs out of units.
 */
export const limits: (budget?: Partial<Plain.Limits>) => Plain.Limits & { readonly maxUnits: number } = Plain.limits

export type Progress<Out> =
  | { readonly _tag: "Partial"; readonly value: Out; readonly units: number }
  | { readonly _tag: "Done"; readonly value: Out; readonly units: number }

/** A finished run. */
export const done: <Out>(value: Out) => Plain.Run<Out> = Plain.done

/** A run from a step function over state (helper for engine authors). */
export const make: <S, Out>(options: {
  readonly init: () => S
  readonly step: (state: S, budget: number) => { readonly units: number; readonly done?: Out | undefined }
  readonly peek?: ((state: S) => Out | undefined) | undefined
}) => Plain.Run<Out> = Plain.make

/** Runs `self`, then feeds its output to `f` (fitting chains form attempts this way). */
export const flatMap: {
  <A, B>(f: (a: A) => Plain.Run<B>): (self: Plain.Run<A>) => Plain.Run<B>
  <A, B>(self: Plain.Run<A>, f: (a: A) => Plain.Run<B>): Plain.Run<B>
} = Plain.flatMap

export const map: {
  <A, B>(f: (a: A) => B): (self: Plain.Run<A>) => Plain.Run<B>
  <A, B>(self: Plain.Run<A>, f: (a: A) => B): Plain.Run<B>
} = Plain.map

/** Steps several runs in turn and keeps the finished output with the lowest score. */
export const best: <Out>(runs: ReadonlyArray<Plain.Run<Out>>, score: (out: Out) => number) => Plain.Run<Out> =
  Plain.best

/**
 * Runs in slices of about `sliceMs`, yielding between them, and fails with the units it went over as plain data: no
 * Schema class, so a page that only draws loads none. `run` is this with a `TooLarge` error and a span. A slice is
 * timed by the fiber's `Clock`: under a `TestClock` that no one moves, each slice takes no time, and the units per
 * slice grow to their cap.
 */
export const sliced: {
  (limits: Plain.Limits): <Out>(run: Plain.Run<Out>) => Effect.Effect<Out, Plain.Over>
  <Out>(run: Plain.Run<Out>, limits: Plain.Limits): Effect.Effect<Out, Plain.Over>
} = /*#__PURE__*/ dual(2, Sliced.sliced)

/** The error past the units cap. */
const tooLarge = (o: Plain.Over): Problem.DiagramError =>
  new Problem.DiagramError({ reason: new Problem.TooLarge({ limit: "units", max: o.max, actual: o.over }) })

/**
 * Runs in slices of about `sliceMs` by the fiber's `Clock`, yielding between them: an interrupt lands within one
 * slice.
 */
export const run: {
  (name: string): <Out>(run: Plain.Run<Out>) => Effect.Effect<Out, Problem.DiagramError>
  <Out>(run: Plain.Run<Out>, name: string): Effect.Effect<Out, Problem.DiagramError>
} = /*#__PURE__*/ dual(
  2,
  <Out>(run: Plain.Run<Out>, name: string): Effect.Effect<Out, Problem.DiagramError> =>
    Effect.flatMap(Budget, (budget) => Sliced.sliced(run, budget)).pipe(
      Effect.mapError(tooLarge),
      Effect.withSpan(name)
    )
)

/** Like `run`, and emits the best output after each slice that changed it, then the final one. */
export const progress: {
  (name: string): <Out>(run: Plain.Run<Out>) => Stream.Stream<Progress<Out>, Problem.DiagramError>
  <Out>(run: Plain.Run<Out>, name: string): Stream.Stream<Progress<Out>, Problem.DiagramError>
} = /*#__PURE__*/ dual(
  2,
  <Out>(run: Plain.Run<Out>, name: string): Stream.Stream<Progress<Out>, Problem.DiagramError> =>
    Stream.unwrap(Effect.clockWith((clock) =>
      Effect.map(Budget, (budget) => {
        const next = Plain.slices(run, budget, Sliced.millis(clock))
        let last: Out | undefined
        let finished = false
        const pull: Effect.Effect<readonly [Progress<Out>, void] | undefined, Problem.DiagramError> = Effect.suspend(
          () => {
            if (finished) return Effect.undefined
            const r = next()
            if (r !== undefined) {
              if ("over" in r) return Effect.fail(tooLarge(r))
              finished = true
              return Effect.succeed([{ _tag: "Done", value: r.value, units: run.units }, undefined] as const)
            }
            const peeked = run.peek?.()
            if (peeked === undefined || peeked === last) return Effect.andThen(Effect.yieldNow, pull)
            last = peeked
            return Effect.as(
              Effect.yieldNow,
              [{ _tag: "Partial", value: peeked, units: run.units }, undefined] as const
            )
          }
        )
        return Stream.unfold(undefined, () => pull)
      })
    )).pipe(Stream.withSpan(name))
)
