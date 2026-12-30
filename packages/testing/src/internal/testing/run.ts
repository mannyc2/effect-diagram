/**
 * What the laws share, and no user calls: a law run as a property (`Arbitrary.checkEffect`, so a failure shrinks to
 * the smallest model that still fails and comes with a token that replays it), and the checks every drawing law makes
 * (a drawing that threw, a problem whose code its type does not list). A law that does not hold fails with a
 * `LawError`, so a test of one is the law itself.
 *
 * A sink that takes `Observe.WIDE` is told of every model a law checks, one wide event each (`law/model`: the law, the
 * type, the seed, which check it was, the draws it made, and whether it held, in how long by the fiber's clock).
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Observe from "@effect-diagram/doc/Observe"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Layout from "@effect-diagram/layout/Layout"
import * as Arbitrary from "effect/Arbitrary"
import * as Array from "effect/Array"
import * as Cause from "effect/Cause"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import { identity } from "effect/Function"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as References from "effect/References"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { arbitrary, type CheckOptions, LawError, type ModelOptions } from "../../testing/models.ts"
import { isWideEvent } from "./tags.ts"

/** The models a law checks before any it draws: those given, salvaged, else the type's guide example if it decodes. */
export const given = <M, E>(
  diagram: Diagram.Diagram<M, E>,
  options: ModelOptions | undefined
): ReadonlyArray<M> => {
  if (options?.models !== undefined) return Array.map(options.models, (m) => Diagram.salvage(diagram, m).model)
  const example = diagram.guide.example
  return Schema.is(diagram.schema)(example) ? [example] : []
}

/**
 * The guide example and `runs` models drawn at size 8, for the drag fuzzer, which plays them in turn rather than
 * checking each on its own: the models given in their place.
 */
export const samples = <M, E>(
  diagram: Diagram.Diagram<M, E>,
  options: ModelOptions | undefined
): Effect.Effect<ReadonlyArray<M>, Arbitrary.SampleError> => {
  const first = given(diagram, options)
  if (options?.models !== undefined) return Effect.succeed(first)
  return Effect.map(
    Arbitrary.sampleEffect(arbitrary(diagram), { count: options?.runs ?? 50, seed: options?.seed ?? 1, size: 8 }),
    (models) => [...first, ...models]
  )
}

/** Why a model breaks a law: the counterexample to report (the model, and where in it), and why. */
export interface Broken {
  readonly at: unknown
  readonly message: string
}

/** A law on one model: it holds, or it fails with why. */
export type Holds<A, R> = (model: A) => Effect.Effect<void, Broken, R>

/** Breaks a law at `at`, for `message`. */
export const broken = (at: unknown, message: string): Effect.Effect<never, Broken> => Effect.fail({ at, message })

/** Breaks a law at `at` where `why` says why, else holds. */
export const brokenIf = (at: unknown, why: Option.Option<string>): Effect.Effect<void, Broken> =>
  Option.match(why, { onNone: () => Effect.void, onSome: (message) => broken(at, message) })

/** A law run once, not on models: it holds, or fails with the first thing that broke it and what it saw. */
export const outcome = (law: string, broke: string | undefined, counterexample?: unknown) =>
  broke === undefined ? Effect.void : Effect.fail(new LawError({ law, message: broke, counterexample }))

/** A law's failure, with what it saw. */
export const failed = (law: string, counterexample: unknown, message: string): Effect.Effect<never, LawError> =>
  Effect.fail(new LawError({ law, message, counterexample }))

/** What a law claims, whether that holds, and what was found where that says more than the claim. */
export type Claim = readonly [claim: string, holds: boolean, found?: string]

/** The first of `claims` that does not hold, and what was found in its place. */
export const refuted = (claims: ReadonlyArray<Claim>): Option.Option<string> =>
  Option.map(
    Array.findFirst(claims, ([, holds]) => !holds),
    ([claim, , found]) => `does not hold: ${claim}${found === undefined ? "" : ` (${found})`}`
  )

/** A law of plain claims: it fails with the first that does not hold. */
export const checklist = (law: string, claims: ReadonlyArray<Claim>) =>
  outcome(law, Option.getOrUndefined(refuted(claims)))

const isLawError = /*#__PURE__*/ Schema.is(LawError)

/** A law that could not run: whatever stopped it is the law's failure. */
export const guarded = <E, R>(law: string, run: Effect.Effect<void, E, R>): Effect.Effect<void, LawError, R> =>
  Effect.catchCause(
    run,
    (cause) =>
      Option.match(Option.filter(Cause.findErrorOption(cause), isLawError), {
        onNone: () => outcome(law, `it failed: ${Cause.pretty(cause)}`),
        onSome: Effect.fail
      })
  )

/** Every law run, one after another: those that do not hold fail together, a reason each, so a test prints them all. */
export const every = <R>(laws: ReadonlyArray<Effect.Effect<void, LawError, R>>): Effect.Effect<void, LawError, R> =>
  Effect.catch(
    Effect.validate(laws, identity, { concurrency: 1, discard: true }),
    (broke) => Effect.failCause(Cause.fromReasons(Array.map(broke, Cause.makeFailReason)))
  )

/** How many cases of each kind a law reached; `checked` where it counts one kind. */
export type Tally<K extends string = "checked"> = Record<K, number>

/**
 * A law that counts the cases it reaches, on a tally made afresh each run: a pass that reached no case of a kind
 * checked nothing, so it fails, saying that kind's `why` (the first such, in the order `whys` gives them).
 */
export const countedBy = <K extends string, R>(
  law: string,
  whys: Readonly<Record<K, string>>,
  run: (tally: Tally<K>) => Effect.Effect<void, LawError, R>
): Effect.Effect<void, LawError, R> =>
  Effect.suspend(() => {
    const tally: Tally<K> = Record.map(whys, () => 0)
    return Effect.andThen(
      run(tally),
      Effect.suspend(() => {
        const none = Array.findFirst(Record.keys(whys), (k) => tally[k] === 0)
        return outcome(law, Option.getOrUndefined(Option.map(none, (k) => `checked nothing: ${whys[k]}`)))
      })
    )
  })

/** A law that counts the cases it reaches (`tally.checked`): one that reached none checked nothing, saying `why`. */
export const counted = <R>(law: string, why: string, run: (tally: Tally) => Effect.Effect<void, LawError, R>) =>
  countedBy(law, { checked: why }, run)

/**
 * As `counted`, for a law over a type's models that needs more of a model than that it draws: two parts to give a rule,
 * an edit that shows. It answers for the models it draws itself. Those given, or named by a replay, are its caller's,
 * and a type with no collection has no parts to ask for.
 */
export const countedOver = <M, E, R>(
  law: string,
  diagram: Diagram.Diagram<M, E>,
  options: ModelOptions | undefined,
  why: string,
  run: (tally: Tally) => Effect.Effect<void, LawError, R>
): Effect.Effect<void, LawError, R> =>
  options?.models === undefined && options?.replay === undefined && diagram.collections.length > 0
    ? counted(law, why, run)
    : Effect.suspend(() => run({ checked: 0 }))

/** A thrown value in one line: what a Schema's own code threw, not the error its parser wraps that in. */
export const thrown = (e: unknown): string => {
  const from = e instanceof Error && Cause.isCause(e.cause) ? Cause.squash(e.cause) : e
  return from instanceof Error ? `${from.name}: ${from.message}` : globalThis.String(from)
}

/** Spans without a captured stack: each would cost an Error a check, and point only into this library. */
const SPAN = { captureStackTrace: false } as const

/** What a check's event says of its law run, besides the check: `type` is the one it checks, if it is one type's law. */
interface Run {
  readonly law: string
  readonly seed: number
  readonly type: string | undefined
}

/**
 * One check told as it ends, where the sink in effect takes `Observe.WIDE`: timed by the fiber's clock, filed under the
 * check's own span, its draws counted by the wide event each hands the sink it runs under. The tracer is left alone: one
 * wrapped to count the draws' spans would no longer be Effect's native one, which a drag reads as a host that keeps
 * spans, and traces. A law with no type of its own takes the `type` its spans are annotated with (`laws`).
 */
const told = <R>(
  { law, seed, type }: Run,
  run: number,
  check: Effect.Effect<boolean, Broken, R>
): Effect.Effect<boolean, Broken, R> =>
  Effect.withFiber((fiber) => {
    const sink = Observe.boundIn(fiber, Observe.WIDE)
    if (sink === undefined) return check
    const named = type ?? fiber.getRef(References.TracerSpanAnnotations)["type"]
    let draws = 0
    const counter: Observe.Sink = {
      mask: Observe.WIDE,
      emit: (event) => {
        if (isWideEvent(event) && event.unit === "draw") draws += 1
      }
    }
    return Observe.told(
      Effect.provideService(check, Observe.Current, Observe.tee([sink, counter])),
      sink,
      (exit, ms) => {
        const why = Exit.isSuccess(exit) ? undefined : Option.match(Cause.findErrorOption(exit.cause), {
          onNone: () => Cause.pretty(exit.cause),
          onSome: (broke) => broke.message
        })
        const fields = {
          law,
          ...(Predicate.isString(named) && { type: named }),
          seed,
          run,
          draws,
          ...(why !== undefined && { message: why })
        }
        return { _tag: "WideEvent", unit: "law/model", ms, ok: why === undefined, fields }
      }
    )
  })

const { $is: isResult } = /*#__PURE__*/ Data.taggedEnum<Arbitrary.CheckResult<unknown, Broken>>()
const isFalsified = /*#__PURE__*/ isResult("Falsified")
const { $is: isPropertyFailure } = /*#__PURE__*/ Data.taggedEnum<Arbitrary.PropertyFailure<Broken>>()
const isPropertyError = /*#__PURE__*/ isPropertyFailure("PropertyError")

/**
 * A law as a property: `first` checked in order, then `runs` models from `models` (50 unless given, from `seed`, 1
 * unless given, growing to size 8) through `Arbitrary.checkEffect`. A `replay` token checks only the model it names;
 * with no `models` to draw it names none, and `first` is checked as without it. A law with no model to check, none given
 * and none drawn, fails: it would prove nothing. A draw that does not check is drawn again, up to 40 for each run (the
 * checker's own 10 runs out on a law that draws a model and its edits' donors together), and a law that cannot draw its
 * `runs` models in those fails. A throw fails the model it was thrown on, so it shrinks as any failure does.
 *
 * The law is a span (`effect-diagram/law`) and each model checked one under it (`effect-diagram/law/model`); every span
 * inside names the law, its seed, and which check it was (`run`, counted from 0 over the models given, those drawn, and
 * those a failure shrinks to). `type`, the type it checks where it is one type's law, names it in each check's event.
 */
export const check = <A, R>(
  law: string,
  models: Arbitrary.Arbitrary<A> | undefined,
  first: ReadonlyArray<A>,
  holds: Holds<A, R>,
  options: CheckOptions | undefined,
  type?: string
): Effect.Effect<void, LawError, R> => {
  const { replay, runs = 50, seed = 1 } = options ?? {}
  return Effect.gen(function*() {
    let checks = 0
    const property = (model: A) =>
      Effect.suspend(() => {
        const run = checks++
        const checked = Effect.suspend(() => holds(model)).pipe(
          Effect.catchDefect((e) => broken(model, `threw ${thrown(e)}`)),
          Effect.as(true)
        )
        return Effect.annotateSpans(
          Effect.withSpan(told({ law, seed, type }, run, checked), "effect-diagram/law/model", SPAN),
          { run }
        )
      })
    if (replay === undefined || models === undefined) {
      yield* Effect.mapError(
        Effect.forEach(first, property, { concurrency: 1, discard: true }),
        ({ at, message }) => new LawError({ law, message, counterexample: at })
      )
    }
    if (models === undefined || (runs <= 0 && replay === undefined)) {
      return yield* outcome(
        law,
        first.length > 0 ? undefined : "checked nothing: no model was given or decoded, and none was drawn"
      )
    }
    const result = yield* Arbitrary.checkEffect(models, property, {
      runs,
      seed,
      size: 8,
      maxDiscards: runs * 40,
      replay
    })
    if (isFalsified(result) && isPropertyError(result.failure)) {
      const { at, message } = result.failure.error
      return yield* new LawError({ law, message, counterexample: at, replay: result.replay })
    }
    yield* outcome(law, Arbitrary.formatCheckFailure(result))
  }).pipe(
    (checked) => Effect.withSpan(checked, "effect-diagram/law", SPAN),
    Effect.annotateSpans({ law, seed })
  )
}

/**
 * A law over a type's models: those given (`ModelOptions.models`), salvaged; else its guide example, then the models
 * `arbitrary` draws.
 */
export const overModels = <M, E, R>(
  law: string,
  diagram: Diagram.Diagram<M, E>,
  holds: Holds<M, R>,
  options: ModelOptions | undefined
): Effect.Effect<void, LawError, R> =>
  check(
    law,
    options?.models === undefined ? arbitrary(diagram) : undefined,
    given(diagram, options),
    holds,
    options,
    diagram.name
  )

/**
 * A law over a type's models, each with a value `extra` draws (a look, a zoom, a group): the models `overModels`
 * checks first, each with `first`, then the pairs drawn.
 */
export const overModelsWith = <M, E, A, R>(
  law: string,
  diagram: Diagram.Diagram<M, E>,
  extra: Arbitrary.Arbitrary<A>,
  first: A,
  holds: Holds<readonly [M, A], R>,
  options: ModelOptions | undefined
): Effect.Effect<void, LawError, R> =>
  check<readonly [M, A], R>(
    law,
    options?.models === undefined ? Arbitrary.all([arbitrary(diagram), extra]) : undefined,
    Array.map(given(diagram, options), (model) => [model, first] as const),
    holds,
    options,
    diagram.name
  )

/** A failure's problems in one line. */
export const explain = (e: Problem.DiagramError): string =>
  Array.join(Array.map(e.problems, (p) => `${p.code} at ${p.at || "/"}: ${p.message}`), "; ")

/** What a door reports for a drawing that threw. */
export const threw = (p: Problem.Problem): boolean => p.code === "omitted" && p.severity === "error"
/** A name in a layout rule that is no part, where the rule is kept for the others it names: the drawing lacks nothing. */
const ruleName = (p: Problem.Problem) =>
  p.code === "dangling-ref" && p.severity === "warning" && String.startsWith(p.at, Layout.RULES)
const allowed = (p: Problem.Problem, writing: boolean) =>
  threw(p) || ruleName(p) || (writing && p.code === "unsupported" && p.severity === "error")

/**
 * The first problem whose code is neither one of the built-in codes nor one the type declares in its `codes`, or that
 * comes at another severity than its code's row: a type raises only codes the docs, the agent guide and `guide` can
 * list, each at its row's severity. Exempts only the two declared refusals that carry a warning code at `error`,
 * `unsupported` from a write refusal (`writing: true`, e.g. `Mermaid.write`) and `omitted` from a drawing that threw,
 * and `dangling-ref` at `warning` for a layout rule's name (`ruleName`).
 */
export const undeclared = <M, E>(diagram: Diagram.Diagram<M, E>) => {
  const rows = new Map(Array.map([...Problem.codes, ...diagram.codes], (c) => [c.code, c.severity] as const))
  return (problems: ReadonlyArray<Problem.Problem>, writing = false): Option.Option<string> =>
    Option.map(
      Array.findFirst(problems, (q) => !allowed(q, writing) && rows.get(q.code) !== q.severity),
      (p) => {
        const row = rows.get(p.code)
        const why = row === undefined
          ? `is no built-in code and not in ${diagram.name}'s codes`
          : `is at ${p.severity}, not its code's ${row}: ${p.message}`
        return `${p.code} at ${p.at || "/"} ${why}`
      }
    )
}

/** Why a drawing is no drawing: it threw, or its size is not finite. */
export const verdict = ({ problems, scene }: Diagram.Drawn): Option.Option<string> =>
  Option.orElse(
    Option.map(Array.findFirst(problems, threw), (p) => p.message),
    () =>
      Number.isFinite(scene.width) && Number.isFinite(scene.height)
        ? Option.none()
        : Option.some("no scene with a finite size")
  )
