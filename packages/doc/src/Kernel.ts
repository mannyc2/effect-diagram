/**
 * The plain/Effect boundary. Heavy work (layout engines, fitting several forms) is plain code written as a
 * resumable step function, and the runtime drives it in time slices (`run`), so a stale layout is cancelled within
 * one slice and a provisional scene can be shown after any slice. Types whose drawing is quick return
 * `done(scene)`. Inner loops stay plain: Effect.fn costs 0.6-2.1 us a call.
 *
 * @since 1.0.0
 */
import * as Clock from "effect/Clock"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import type * as Fiber from "effect/Fiber"
import { dual } from "effect/Function"
import * as Option from "effect/Option"
import * as Stream from "effect/Stream"
import * as Tracer from "effect/Tracer"
import { linkIn } from "./internal/observe/current.ts"
import * as Plain from "./internal/run/run.ts"
import * as Observe from "./Observe.ts"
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

/**
 * Steps several runs in turn and keeps the finished output with the lowest score. Given a sink that takes
 * `Observe.SOLVER`, each candidate it finishes is an `EngineRound` of `kernel/best` (phase `candidate`): its place in
 * `runs` and its score, an infinite one (or `NaN`) told as `Number.MAX_VALUE`.
 */
export const best: <Out>(
  runs: ReadonlyArray<Plain.Run<Out>>,
  score: (out: Out) => number,
  sink?: Observe.Sink
) => Plain.Run<Out> = Plain.best

/**
 * Runs a run to its end synchronously, within `maxUnits` units: its output, or none when the units run out first. Each
 * step is handed the units left and charged at least 1, so a run that reports no units still stops. For the plain
 * paths that cannot yield (a static page's widths, a placement made elsewhere finished in place).
 */
export const drain: {
  (maxUnits: number): <Out>(run: Plain.Run<Out>) => Option.Option<Out>
  <Out>(run: Plain.Run<Out>, maxUnits: number): Option.Option<Out>
} = /*#__PURE__*/ dual(2, <Out>(run: Plain.Run<Out>, maxUnits: number): Option.Option<Out> => {
  let left = maxUnits
  while (left > 0) {
    const before = run.units
    const out = run.step(left)
    if (out !== undefined) return Option.some(out)
    left -= Math.max(1, run.units - before)
  }
  return Option.none()
})

/**
 * The same run, calling `onPeek` with its best output so far (`Run.peek`) after each step that leaves it unfinished
 * with one: a provisional drawing shown between slices.
 */
export const tap: {
  <Out>(onPeek: (peeked: Out) => void): (self: Plain.Run<Out>) => Plain.Run<Out>
  <Out>(self: Plain.Run<Out>, onPeek: (peeked: Out) => void): Plain.Run<Out>
} = /*#__PURE__*/ dual(2, <Out>(self: Plain.Run<Out>, onPeek: (peeked: Out) => void): Plain.Run<Out> => ({
  get units() {
    return self.units
  },
  step: (budget) => {
    const out = self.step(budget)
    const peeked = out === undefined ? self.peek?.() : undefined
    if (peeked !== undefined) onPeek(peeked)
    return out
  },
  peek: () => self.peek?.()
}))

/**
 * `clock`'s time in milliseconds, by its monotonic reading: as fine as `performance.now` (the live clock reads that
 * in a page, and hrtime, the same source, under Bun and Node), and a `TestClock` sets it. Its wall-clock readings are
 * whole milliseconds (`currentTimeMillisUnsafe`), or jump where the wall clock is corrected (`currentTimeNanosUnsafe`).
 */
const millis = (clock: Clock.Clock) => (): number => Number(clock.monotonicTimeNanosUnsafe()) / 1_000_000

/**
 * The slicer of a loop, read once where it starts: timed by the fiber's `Clock`, and when the sink in effect
 * (`Observe.Current`) takes `Observe.KERNEL`, telling each slice to it, bound to the span the fiber is in, as the run
 * `name` (absent, the span's name, else `kernel/sliced`).
 */
const slicesIn = <Out>(
  fiber: Fiber.Fiber<unknown, unknown>,
  run: Plain.Run<Out>,
  budget: Plain.Limits,
  name: string | undefined
) => {
  const now = millis(fiber.getRef(Clock.Clock))
  const sink = fiber.getRef(Observe.Current)
  if (sink === undefined || (sink.mask & Observe.KERNEL) === 0) return Plain.slices(run, budget, now)
  const span = Context.getOrUndefined(fiber.context, Tracer.ParentSpan)
  const link = linkIn(fiber.context)
  if (span === undefined || link === undefined) return Plain.slices(run, budget, now, sink, name)
  return Plain.slices(
    run,
    budget,
    now,
    Observe.bind(sink, link),
    name ?? (span._tag === "Span" ? span.name : undefined)
  )
}

/** The slice loop `sliced`, `run` and `Diagram.draw` share. */
const slicedLoop = <Out>(run: Plain.Run<Out>, budget: Plain.Limits, name?: string): Effect.Effect<Out, Plain.Over> =>
  Effect.withFiber((fiber) => {
    const next = slicesIn(fiber, run, budget, name)
    const loop: Effect.Effect<Out, Plain.Over> = Effect.suspend(() => {
      const r = next()
      if (r === undefined) return Effect.andThen(Effect.yieldNow, loop)
      return "over" in r ? Effect.fail(r) : Effect.succeed(r.value)
    })
    return loop
  })

/**
 * Runs in slices of about `sliceMs`, yielding between them, and fails with the units it went over as plain data:
 * `run` is this with a `TooLarge` error and a span. A slice is timed by the fiber's `Clock`: under a `TestClock`
 * that no one moves, each slice takes no time, and the units per slice grow to their cap. A sink in effect that takes
 * `Observe.KERNEL` is told each slice (`KernelSlice`), as a run named for the span it runs in.
 */
export const sliced: {
  (limits: Plain.Limits): <Out>(run: Plain.Run<Out>) => Effect.Effect<Out, Plain.Over>
  <Out>(run: Plain.Run<Out>, limits: Plain.Limits): Effect.Effect<Out, Plain.Over>
} = /*#__PURE__*/ dual(2, slicedLoop)

/** The error past the units cap. */
const tooLarge = (o: Plain.Over): Problem.DiagramError =>
  new Problem.DiagramError({ reason: new Problem.TooLarge({ limit: "units", max: o.max, actual: o.over }) })

/**
 * Runs in slices of about `sliceMs` by the fiber's `Clock`, yielding between them: an interrupt lands within one
 * slice. A sink in effect that takes `Observe.KERNEL` is told each slice (`KernelSlice`) of the run `name`.
 */
export const run: {
  (name: string): <Out>(run: Plain.Run<Out>) => Effect.Effect<Out, Problem.DiagramError>
  <Out>(run: Plain.Run<Out>, name: string): Effect.Effect<Out, Problem.DiagramError>
} = /*#__PURE__*/ dual(
  2,
  <Out>(run: Plain.Run<Out>, name: string): Effect.Effect<Out, Problem.DiagramError> =>
    Effect.flatMap(Budget, (budget) => slicedLoop(run, budget, name)).pipe(
      Effect.mapError(tooLarge),
      Effect.withSpan(name)
    )
)

/**
 * Like `run`, and emits the best output after each slice that changed it, then the final one; a sink in effect that
 * takes `Observe.KERNEL` is told each slice as `run` tells it.
 */
export const progress: {
  (name: string): <Out>(run: Plain.Run<Out>) => Stream.Stream<Progress<Out>, Problem.DiagramError>
  <Out>(run: Plain.Run<Out>, name: string): Stream.Stream<Progress<Out>, Problem.DiagramError>
} = /*#__PURE__*/ dual(
  2,
  <Out>(run: Plain.Run<Out>, name: string): Stream.Stream<Progress<Out>, Problem.DiagramError> =>
    Stream.unwrap(Effect.withFiber((fiber) =>
      Effect.map(Budget, (budget) => {
        const next = slicesIn(fiber, run, budget, name)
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
