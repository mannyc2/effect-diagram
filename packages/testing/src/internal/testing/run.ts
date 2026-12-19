/**
 * What the laws share, and no user calls: a law run as a property (`Arbitrary.checkEffect`, so a failure shrinks to
 * the smallest model that still fails and comes with a token that replays it), a failure's result, and the checks
 * every drawing law makes (a drawing that threw, a problem whose code its type does not list).
 *
 * A law run reads the sink in effect once, as it starts: one that takes `Observe.WIDE` is told of every model the law
 * checks, one wide event each (`law/model`: the law, the type, the seed, which check it was, the draws it made, and
 * whether it held, in how long by the fiber's clock). With none, a check runs as it would.
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Kernel from "@effect-diagram/doc/Kernel"
import * as Observe from "@effect-diagram/doc/Observe"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Layout from "@effect-diagram/layout/Layout"
import * as Look from "@effect-diagram/scene/Look"
import * as Solver from "@effect-diagram/scene/Solver"
import * as Text from "@effect-diagram/text/Text"
import * as Arbitrary from "effect/Arbitrary"
import * as Array from "effect/Array"
import * as Cache from "effect/Cache"
import * as Cause from "effect/Cause"
import * as Clock from "effect/Clock"
import * as Context from "effect/Context"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Equal from "effect/Equal"
import * as Exit from "effect/Exit"
import * as Hash from "effect/Hash"
import * as Match from "effect/Match"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as References from "effect/References"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as Tracer from "effect/Tracer"
import { arbitrary, type LawOptions, type LawResult } from "../../testing/models.ts"
import { encodeResult } from "./doc.ts"
import { isTooLarge, isWideEvent } from "./tags.ts"

/** The models a law checks before any it draws: those given, salvaged, else the type's guide example if it decodes. */
export const given = <M, E>(diagram: Diagram.Diagram<M, E>, options: LawOptions | undefined): ReadonlyArray<M> => {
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
  options: LawOptions | undefined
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

/** A law holding. */
export const passed = (law: string): LawResult => ({ law, ok: true })

/** A law's failure, as its result reports it. */
export const failed = (law: string, counterexample: unknown, message: string): LawResult => ({
  law,
  ok: false,
  counterexample,
  message
})

/** Breaks a law at `at`, for `message`. */
export const broken = (at: unknown, message: string): Effect.Effect<never, Broken> => Effect.fail({ at, message })

/** Breaks a law at `at` where `why` says why, else holds. */
export const brokenIf = (at: unknown, why: Option.Option<string>): Effect.Effect<void, Broken> =>
  Option.match(why, { onNone: () => Effect.void, onSome: (message) => broken(at, message) })

/** A law's outcome: it holds, or the first thing that broke it, with what it saw where given. */
export const outcome = (law: string, broke: string | undefined, counterexample?: unknown): LawResult =>
  broke === undefined
    ? passed(law)
    : { law, ok: false, message: broke, ...(counterexample !== undefined && { counterexample }) }

/** A law that could not run: its failure is the law's. */
export const guarded = <E, R>(law: string, run: Effect.Effect<LawResult, E, R>): Effect.Effect<LawResult, never, R> =>
  Effect.catchCause(run, (cause) => Effect.succeed(outcome(law, `it failed: ${Cause.pretty(cause)}`)))

/** A law of plain checks: the first of `checks` that does not hold, as its failure, else the law holding. */
export const checklist = (law: string, checks: ReadonlyArray<readonly [string, boolean]>): LawResult =>
  Option.match(Array.findFirst(checks, ([, ok]) => !ok), {
    onNone: () => passed(law),
    onSome: ([message]): LawResult => ({ law, ok: false, message })
  })

/** How many cases of each kind a law reached; `checked` where it counts one kind. */
export type Tally<K extends string = "checked"> = Record<K, number>

/**
 * A law that counts the cases it reaches, on a tally made afresh each run: a pass that reached no case of a kind
 * checked nothing, so it fails, saying that kind's `why` (the first such, in the order `whys` gives them).
 */
export const countedBy = <K extends string, R>(
  whys: Readonly<Record<K, string>>,
  law: (tally: Tally<K>) => Effect.Effect<LawResult, never, R>
): Effect.Effect<LawResult, never, R> =>
  Effect.suspend(() => {
    const kinds = Record.keys(whys)
    const tally: Tally<K> = Record.map(whys, () => 0)
    return Effect.map(law(tally), (result) =>
      Option.match(Array.findFirst(kinds, (k) => result.ok && tally[k] === 0), {
        onNone: () => result,
        onSome: (k) => failed(result.law, undefined, `checked nothing: ${whys[k]}`)
      }))
  })

/** A law that counts the cases it reaches (`tally.checked`): one that reached none checked nothing, saying `why`. */
export const counted = <R>(
  why: string,
  law: (tally: Tally) => Effect.Effect<LawResult, never, R>
): Effect.Effect<LawResult, never, R> => countedBy({ checked: why }, law)

/** A thrown value in one line. */
export const thrown = (e: unknown): string => (e instanceof Error ? `${e.name}: ${e.message}` : globalThis.String(e))

/** Spans without a captured stack: each would cost an Error a check, and point only into this library. */
const SPAN = { captureStackTrace: false } as const

/** A draw's wide event's unit (`Diagram.draw`'s): what a law's check is said to cost in draws. */
const DRAW = "draw"

/** What a law run tells of each model it checks, where the sink in effect as it starts takes `Observe.WIDE`. */
interface Telling {
  readonly sink: Observe.Sink
  readonly law: string
  readonly seed: number
  /** The type it checks: its diagram's name, else the `type` its spans are annotated with (`laws`); none for neither. */
  readonly type: string | undefined
}

/** A law run's `Telling`, read once as it starts: none where no sink in effect takes `Observe.WIDE`. */
const tellingOf = (law: string, seed: number, type: string | undefined): Effect.Effect<Telling | undefined> =>
  Effect.withFiber((fiber) => {
    const sink = fiber.getRef(Observe.Current)
    if (sink === undefined || (sink.mask & Observe.WIDE) === 0) return Effect.undefined
    const named = fiber.getRef(References.TracerSpanAnnotations)["type"]
    return Effect.succeed({ sink, law, seed, type: type ?? (Predicate.isString(named) ? named : undefined) })
  })

/**
 * The sink in effect, counting the draws made under it into `seen`: each draw's own wide event (`DRAW`), which every
 * draw hands a sink that takes `Observe.WIDE` as it ends, as a telling's does. The inner sink is handed every event as
 * it came, and keeps its mask and its clock (`Observe.tee`, the inner one first). The tracer is left alone: a tracer
 * wrapped to count the draws' spans would no longer be Effect's native one, which a drag reads as a host that keeps
 * spans, and traces.
 */
const counting = (inner: Observe.Sink, seen: { draws: number }): Observe.Sink => {
  const draws: Observe.Sink = {
    mask: inner.mask & Observe.WIDE,
    emit: (event) => {
      if (isWideEvent(event) && event.unit === DRAW) seen.draws += 1
    }
  }
  return Observe.tee([inner, draws]) ?? inner
}

/** One check's wide event (`law/model`): which check, its draws, whether it held and why not, in how long. */
const toldModel = (
  telling: Telling,
  run: number,
  draws: number,
  exit: Exit.Exit<boolean, Broken>,
  ms: number
): Observe.Event => {
  const why = Exit.isSuccess(exit)
    ? {}
    : Option.match(Cause.findErrorOption(exit.cause), {
      onNone: () => ({ message: Cause.pretty(exit.cause) }),
      onSome: (broke) => ({ message: broke.message })
    })
  return {
    _tag: "WideEvent",
    unit: "law/model",
    ms,
    ok: Exit.isSuccess(exit),
    fields: {
      law: telling.law,
      ...(telling.type === undefined ? {} : { type: telling.type }),
      seed: telling.seed,
      run,
      draws,
      ...why
    }
  }
}

/**
 * One check told (`toldModel`), as it ends: timed by the fiber's clock, its draws counted by the sink it runs under
 * (`counting`), its event filed under the check's own span (`effect-diagram/law/model`).
 */
const told = <R>(
  telling: Telling,
  run: number,
  check: Effect.Effect<boolean, Broken, R>
): Effect.Effect<boolean, Broken, R> =>
  Effect.withFiber((fiber) => {
    const clock = fiber.getRef(Clock.Clock)
    const start = clock.currentTimeNanosUnsafe()
    const seen = { draws: 0 }
    // A span the tracer made off (`NoopSpan`, ids `"noop"`) files nothing: no link, as `Observe.emit` has it.
    const span = Context.getOrUndefined(fiber.context, Tracer.ParentSpan)
    const link = span === undefined || span.traceId === "noop" || span.spanId === "noop"
      ? undefined
      : { trace: span.traceId, span: span.spanId }
    const sink = fiber.getRef(Observe.Current)
    return Effect.onExit(
      sink === undefined ? check : Effect.provideService(check, Observe.Current, counting(sink, seen)),
      (exit) =>
        Effect.sync(() => {
          const ms = Number(clock.currentTimeNanosUnsafe() - start) / 1_000_000
          telling.sink.emit(toldModel(telling, run, seen.draws, exit, ms), link)
        })
    )
  })

/**
 * A law that throws on a model fails on it, so a throw shrinks as any failure does (as `@effect/vitest`'s do). Each
 * model checked is a span (`effect-diagram/law/model`), and every span under it says which check of the law it was
 * (`run`, counted from 0 over the models given, those drawn, and those a failure shrinks to), so a trace says how many
 * draws one check makes and what each cost. Where the law run tells of its checks (`telling`), each is told (`told`).
 */
const total = <A, R>(
  holds: Holds<A, R>,
  telling: Telling | undefined
): (model: A) => Effect.Effect<boolean, Broken, R> => {
  let run = 0
  return (model) =>
    Effect.suspend(() => {
      const n = run++
      const check = Effect.as(
        Effect.catchDefect(Effect.suspend(() => holds(model)), (e) => broken(model, `threw ${thrown(e)}`)),
        true
      )
      return Effect.annotateSpans(
        Effect.withSpan(telling === undefined ? check : told(telling, n, check), "effect-diagram/law/model", SPAN),
        { run: n }
      )
    })
}

/** Why a property failed, told apart by tag: it threw a `Broken` (`PropertyError`), or returned false. Taken once, here. */
const { $is: isPropertyFailure } = /*#__PURE__*/ Data.taggedEnum<Arbitrary.PropertyFailure<Broken>>()
const isPropertyError = /*#__PURE__*/ isPropertyFailure("PropertyError")

/** A check's outcome as a law's result: its shrunk counterexample, why, and the token that replays it. */
const resultOf = <A>(law: string, r: Arbitrary.CheckResult<A, Broken>): LawResult =>
  Match.valueTags(r, {
    Passed: (): LawResult => passed(law),
    Falsified: (f): LawResult => {
      const why = isPropertyError(f.failure)
        ? f.failure.error
        : { at: f.shrunkInput, message: "returned false" }
      return { ...failed(law, why.at, why.message), replay: f.replay }
    },
    Exhausted: (e): LawResult => failed(law, undefined, Arbitrary.formatCheckFailure(e) ?? "exhausted"),
    ReplayMismatch: (m): LawResult => failed(law, undefined, Arbitrary.formatCheckFailure(m) ?? "replay failed")
  })

/**
 * A law as a property: `first` checked in order, then `runs` models from `models` (50 unless given, from `seed`, 1
 * unless given, growing to size 8) through `Arbitrary.checkEffect`. A `replay` token checks only the model it names. A
 * law with no model to check, none given and none drawn, fails: it would prove nothing. A draw that does not check is
 * drawn again, up to 40 for each run (the checker's own 10 runs out on a law that draws a model and its edits'
 * donors together), and a law that cannot draw its `runs` models in those fails. The check is a span
 * (`effect-diagram/law`), and every span under it names the law and its seed. `type`, the type it checks where it is
 * one type's law, names it in what each check is told as (`told`).
 */
export const check = <A, R>(
  law: string,
  models: Arbitrary.Arbitrary<A> | undefined,
  first: ReadonlyArray<A>,
  holds: Holds<A, R>,
  options: LawOptions | undefined,
  type?: string
): Effect.Effect<LawResult, never, R> =>
  Effect.gen(function*() {
    const property = total(holds, yield* tellingOf(law, options?.seed ?? 1, type))
    if (options?.replay === undefined) {
      for (const model of first) {
        const r = yield* Effect.result(property(model))
        if (Result.isFailure(r)) return failed(law, r.failure.at, r.failure.message)
      }
    }
    // A law that checked no model proves nothing, so it fails rather than pass.
    const checkedFirst: LawResult = first.length > 0
      ? passed(law)
      : failed(law, undefined, "checked nothing: no model was given or decoded, and none was drawn")
    if (models === undefined) return checkedFirst
    const runs = options?.runs ?? 50
    if (runs <= 0 && options?.replay === undefined) return checkedFirst
    return resultOf(
      law,
      yield* Arbitrary.checkEffect(models, property, {
        runs,
        seed: options?.seed ?? 1,
        size: 8,
        maxDiscards: runs * 40,
        replay: options?.replay
      })
    )
  }).pipe(
    (checked) => Effect.withSpan(checked, "effect-diagram/law", SPAN),
    Effect.annotateSpans({ law, seed: options?.seed ?? 1 })
  )

/**
 * A law over a type's models: those given (`LawOptions.models`), salvaged; else its guide example, then the models
 * `arbitrary` draws.
 */
export const overModels = <M, E, R>(
  law: string,
  diagram: Diagram.Diagram<M, E>,
  holds: Holds<M, R>,
  options: LawOptions | undefined
): Effect.Effect<LawResult, never, R> =>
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
  options: LawOptions | undefined
): Effect.Effect<LawResult, never, R> =>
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
  isTooLarge(e.reason)
    ? `${e.reason.actual} ${e.reason.limit}, past ${e.reason.max}`
    : Array.join(Array.map(e.reason.problems, (p) => `${p.code} at ${p.at || "/"}: ${p.message}`), "; ")

/** What a door reports for a drawing that threw. */
export const threw = (p: Problem.Problem): boolean => p.code === "omitted" && p.severity === "error"
const allowed = (p: Problem.Problem, writing: boolean) =>
  threw(p) || (writing && p.code === "unsupported" && p.severity === "error")

/**
 * The first problem whose code is neither one of the built-in codes nor one the type declares in its `codes`, or that
 * comes at another severity than its code's row: a type raises only codes the docs, the agent guide and `guide` can
 * list, each at its row's severity. Exempts only the two declared refusals that carry a warning code at `error`:
 * `unsupported` from a write refusal (`writing: true`, e.g. `Mermaid.write`) and `omitted` from a drawing that threw.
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

/** A default draw as a cache key (`sharedDraw`): equal by what it draws, carrying the draw that makes it. */
class DrawKey implements Equal.Equal {
  readonly id: string
  readonly draw: Effect.Effect<Diagram.Drawn, never, Text.TextMetrics>
  constructor(id: string, draw: Effect.Effect<Diagram.Drawn, never, Text.TextMetrics>) {
    this.id = id
    this.draw = draw
  }
  [Equal.symbol](that: Equal.Equal): boolean {
    return that instanceof DrawKey && that.id === this.id
  }
  [Hash.symbol](): number {
    return Hash.string(this.id)
  }
}

type DrawCache = Cache.Cache<DrawKey, Diagram.Drawn, never, Text.TextMetrics>

/**
 * The default draws the laws of one `Testing.laws` run share (`sharingDraws`): several laws draw the guide example
 * and the models a seed draws in the same look at the same widths. None around a law run alone, which draws afresh.
 */
export class SharedDraws extends /*#__PURE__*/ Context.Reference<DrawCache | undefined>(
  "~effect-diagram/testing/SharedDraws",
  { defaultValue: () => undefined }
) {}

/** How many drawings a laws run keeps: a type's guide example and runs of models, at the widths the laws share. */
const DRAWS_KEPT = 1024

/** `effect` with its default draws shared (`sharedDraw`), for as long as it runs: the cache goes with it. */
export const sharingDraws = <A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
  Effect.provideServiceEffect(
    effect,
    SharedDraws,
    Cache.make({ capacity: DRAWS_KEPT, lookup: (key: DrawKey) => key.draw, requireServicesAt: "lookup" })
  )

/** A number for each object, by identity: what a draw is keyed by where its value is a service or a look. */
const ids = /*#__PURE__*/ new WeakMap<object, number>()
const counter = { next: 0 }
const idOf = (o: object): number => {
  const known = ids.get(o)
  if (known !== undefined) return known
  const id = counter.next++
  ids.set(o, id)
  return id
}

/** Each diagram's models, by identity, as their encoded JSON: equal models draw the same, wherever drawn from. */
const modelKeys = /*#__PURE__*/ new WeakMap<object, WeakMap<object, string>>()

const writeJson = /*#__PURE__*/ Schema.encodeUnknownResult(/*#__PURE__*/ Schema.fromJsonString(Schema.Unknown))

/** A model's key: its encoded JSON text, none when it does not encode as JSON. */
const modelKey = <M, E>(diagram: Diagram.Diagram<M, E>, model: M): string | undefined => {
  const memo = Predicate.isObject(model) ? modelKeys.get(diagram)?.get(model) : undefined
  if (memo !== undefined) return memo
  const encoded = encodeResult(diagram, model)
  if (Result.isFailure(encoded)) return undefined
  const text = Result.getOrUndefined(writeJson(encoded.success))
  if (text === undefined || !Predicate.isObject(model)) return text
  const known = modelKeys.get(diagram) ?? new WeakMap<object, string>()
  modelKeys.set(diagram, known)
  known.set(model, text)
  return text
}

/**
 * A default draw (`Diagram.drawTotal` with a look and a width, and no `previous` or layout): shared within a
 * `sharingDraws` run, so a law that draws what another drew takes its drawing. A drawing is keyed by the diagram, the
 * model's encoded JSON, the width, and the look and services it is drawn with (the look around it, the budget, the
 * engines, the text metrics, a solver), so only a draw that would be the same is shared. The drawing is the caller's
 * model's own; the laws read drawings and never change them. Outside `sharingDraws`, a draw as `Diagram.drawTotal`.
 */
export const sharedDraw = <M, E>(
  diagram: Diagram.Diagram<M, E>,
  model: M,
  options?: { readonly look?: Look.Look | undefined; readonly width?: number | undefined }
): Effect.Effect<Diagram.Drawn<M>, never, Text.TextMetrics> =>
  Effect.gen(function*() {
    const draw = Diagram.drawTotal(diagram, model, { look: options?.look, width: options?.width })
    const cache = yield* SharedDraws
    const key = cache === undefined ? undefined : modelKey(diagram, model)
    if (cache === undefined || key === undefined) return yield* draw
    const look = options?.look ?? (yield* Look.Current)
    const solver = yield* Effect.serviceOption(Solver.Solver)
    const services = Array.map([
      idOf(diagram),
      idOf(look),
      idOf(yield* Kernel.Budget),
      idOf(yield* Layout.Engines),
      idOf(yield* Text.TextMetrics),
      Option.match(solver, { onNone: () => -1, onSome: idOf })
    ], globalThis.String)
    const shared = yield* Cache.get(cache, new DrawKey(`${Array.join(services, ",")}|${options?.width}|${key}`, draw))
    return { ...shared, model }
  })
