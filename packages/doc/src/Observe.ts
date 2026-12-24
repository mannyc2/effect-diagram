/**
 * What the library says of its own work, when asked: the layer-0 contract every package reports into, with no platform
 * code, nothing read from the environment and nothing exported over a network (a host does that).
 *
 * A sink (`Sink`) takes events (`Event`) of the categories its mask holds (`PASS`, `MATCH`, `CACHE`, `KERNEL`,
 * `SOLVER`, `INTERACTIVE`, `FIBER`, `WIDE`, `LOG`). The sink in effect is `Current`, a fiber-scoped reference that is
 * `undefined` unless provided: a draw, a slice loop or a board reads it once where it starts, and its plain code makes
 * an event only for a sink that takes it (`taking(sink, CATEGORY)?.emit(…)`). With no sink the work allocates nothing
 * more and pays one comparison per site. A unit of work an Effect does is told by `told`, which times it.
 *
 * - Record: `ringBuffer` / `make` keep the last events in constant memory (`FlightRecorder`), frozen by a tail trigger
 *   (`TailTriggers`: a failure, a lint error, jank, a clock skew, a slow unit of work) that says why.
 * - Scope it: `withSink`, `withMask`, `without` (no events and no spans for the effect inside), `layer`.
 * - Keep a run: `layerCapture` (its spans and events, the spans still open, and a host's metric readings, as one
 *   `TraceBundle`).
 * - Read it: `slice` (a mark's causes, back to its model and seed), `matchStats`, `geometryDiff`, `openScopes`, `assertTrace`.
 * - Export it: `toPerfetto` (Chrome trace events: a process for each part of the library, a thread for
 *   each fiber, flow arrows and counters), `toSpeedscope`.
 * - Tie the signals together: `correlatedLogger` (W3C trace ids and `subsystem` on every log line), `exemplarHistogram` and
 *   `cardinalityGuard` (metrics that point at the trace behind an outlier), `flightRecorderErrorReporter`, `trackScope`.
 *
 * @since 1.0.0
 */
import * as Array from "effect/Array"
import * as Cache from "effect/Cache"
import * as Clock from "effect/Clock"
import * as Context from "effect/Context"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import type * as Fiber from "effect/Fiber"
import { dual } from "effect/Function"
import * as Layer from "effect/Layer"
import * as Record from "effect/Record"
import * as String from "effect/String"
import { categoryOf } from "./internal/observe/cases.ts"
import { Current, linkIn } from "./internal/observe/current.ts"
import * as Ring from "./internal/observe/ring.ts"
import * as Types from "./internal/observe/types.ts"

export * from "./internal/observe/capture.ts"
export { Current, isNativeTracer, isTraced, linkOf } from "./internal/observe/current.ts"
export * from "./internal/observe/geometry.ts"
export * from "./internal/observe/logger.ts"
export * from "./internal/observe/metrics.ts"
export * from "./internal/observe/perfetto.ts"
export * from "./internal/observe/provenance.ts"
export {
  bind,
  CAPACITY,
  clockOf,
  enabled,
  FlightRecorder,
  narrow,
  nowOf,
  type RecorderStats,
  ringBuffer,
  type RingOptions,
  taking,
  tee
} from "./internal/observe/ring.ts"
export type { Recording } from "./internal/observe/seeds.ts"
export { subsystemOf } from "./internal/observe/subsystem.ts"
export type { TailTriggers } from "./internal/observe/trigger.ts"
export * from "./internal/observe/types.ts"

/** The flight recorder a host made (`layerRecorder`), for reading what it kept. */
export class Recorder extends /*#__PURE__*/ Context.Service<Recorder, Ring.FlightRecorder>()(
  "effect-diagram/Observe/Recorder"
) {}

/**
 * The mask a list of category names asks for (`["pass", "match"]`), the names `CATEGORIES` gives; a name it does not
 * know asks for nothing.
 */
export const maskOf = (names: Iterable<string>): number => {
  let mask = 0
  for (const name of names) {
    const key = String.toLowerCase(String.trim(name))
    if (isCategory(key)) mask |= Types.CATEGORIES[key]
  }
  return mask
}

/** Whether a name is one of `CATEGORIES`. */
const isCategory = (name: string): name is Types.CategoryName =>
  Array.some(Record.keys(Types.CATEGORIES), (key) => key === name)

/** The category names a mask holds, each single category's once (`flight`, `all` and `none` are not named). */
export const namesOf = (mask: number): ReadonlyArray<Types.CategoryName> =>
  Array.filter(Record.keys(Types.CATEGORIES), (name) => {
    const category = Types.CATEGORIES[name]
    return Number.isInteger(Math.log2(category)) && (mask & category) !== 0
  })

/** `self` with `sink` in effect. */
export const withSink: {
  (sink: Types.Sink | undefined): <A, E, R>(self: Effect.Effect<A, E, R>) => Effect.Effect<A, E, R>
  <A, E, R>(self: Effect.Effect<A, E, R>, sink: Types.Sink | undefined): Effect.Effect<A, E, R>
} = /*#__PURE__*/ dual(
  2,
  <A, E, R>(self: Effect.Effect<A, E, R>, sink: Types.Sink | undefined): Effect.Effect<A, E, R> =>
    Effect.provideService(self, Current, sink)
)

/**
 * `self` with the sink in effect narrowed to the categories `mask` holds as well (tinygrad's `Context(...=0)`): the
 * sink itself when it takes no more than `mask`, and no sink (`undefined`) when it takes none of them.
 */
export const withMask: {
  (mask: number): <A, E, R>(self: Effect.Effect<A, E, R>) => Effect.Effect<A, E, R>
  <A, E, R>(self: Effect.Effect<A, E, R>, mask: number): Effect.Effect<A, E, R>
} = /*#__PURE__*/ dual(
  2,
  <A, E, R>(self: Effect.Effect<A, E, R>, mask: number): Effect.Effect<A, E, R> =>
    Effect.withFiber((fiber) => {
      const sink = fiber.getRef(Current)
      if (sink === undefined) return self
      const narrowed = sink.mask & mask
      if (narrowed === 0) return Effect.provideService(self, Current, undefined)
      return narrowed === sink.mask ? self : Effect.provideService(self, Current, Ring.narrow(sink, mask))
    })
)

/**
 * `self` unobserved: no sink, and no spans (the tracer off). For a host's own telemetry work (writing a log,
 * exporting a batch) that must never show in what it records.
 */
export const without = <A, E, R>(self: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
  self.pipe(Effect.provideService(Current, undefined), Effect.withTracerEnabled(false))

/** `sink` in effect for everything the layer is provided to. */
export const layer = (sink: Types.Sink): Layer.Layer<never> => Layer.succeed(Current, sink)

/**
 * The sink in effect, bound to the span the fiber is in (`bind`): what a boundary hands its plain code, so each event
 * is filed under the span it was made in. `undefined` when no sink is in effect or it takes none of `category`.
 */
export const bound = (category: number = Types.ALL): Effect.Effect<Types.Sink | undefined> =>
  Effect.withFiberSucceed((fiber) => boundIn(fiber, category))

/**
 * `bound` read off a fiber a boundary already holds (inside `Effect.withFiber`): the sink in effect bound to the
 * fiber's span, or `undefined` when there is none or it takes none of `category`. One step, where
 * `Effect.flatMap(bound(), …)` takes two.
 */
export const boundIn = (fiber: Fiber.Fiber<unknown, unknown>, category: number = Types.ALL): Types.Sink | undefined => {
  const sink = Ring.taking(fiber.getRef(Current), category)
  const link = sink === undefined ? undefined : linkIn(fiber.context)
  return sink === undefined || link === undefined ? sink : Ring.bind(sink, link)
}

/**
 * `self`, told to `sink` (as `bound` gives it) once it ends, however it ends: `said` makes its events of how it ended
 * and of the ms it took by the fiber's clock, never of a step of the wall clock, and the sink is handed those it
 * takes. With no sink `self` is all there is.
 */
export const told: {
  <A, E>(sink: Types.Sink | undefined, said: Said<A, E>): <R>(self: Effect.Effect<A, E, R>) => Effect.Effect<A, E, R>
  <A, E, R>(self: Effect.Effect<A, E, R>, sink: Types.Sink | undefined, said: Said<A, E>): Effect.Effect<A, E, R>
} = /*#__PURE__*/ dual(
  3,
  <A, E, R>(self: Effect.Effect<A, E, R>, sink: Types.Sink | undefined, said: Said<A, E>): Effect.Effect<A, E, R> =>
    sink === undefined ? self : Effect.clockWith((clock) => {
      const now = Ring.monotonicOf(clock)
      const began = now()
      // In the one step the exit takes: what is interrupted is told too.
      return Effect.onExitPrimitive(self, (exit) => {
        const events = Array.ensure(said(exit, now() - began))
        for (const event of events) Ring.taking(sink, categoryOf(event))?.emit(event)
        return undefined
      })
    })
)

/** What a unit of work says of itself once it has ended (`told`): one event, several, or none. */
export type Said<A, E> = (exit: Exit.Exit<A, E>, ms: number) => Types.Event | ReadonlyArray<Types.Event>

/** Hands `event` to the sink in effect, filed under the fiber's span, when the sink takes its case. */
export const emit = (event: Types.Event): Effect.Effect<void> =>
  Effect.withFiberSucceed((fiber) => {
    Ring.taking(fiber.getRef(Current), categoryOf(event))?.emit(event, linkIn(fiber.context))
  })

/**
 * Hands a wide event to the sink in effect when it takes `WIDE`: one per unit of work, with every field it knows.
 * The fields are made only then.
 */
export const wide = (
  unit: string,
  fields: () => Types.Attrs,
  options?: { readonly ms?: number | undefined; readonly ok?: boolean | undefined }
): Effect.Effect<void> =>
  Effect.withFiberSucceed((fiber) => {
    const { ms, ok = true } = options ?? {}
    Ring.taking(fiber.getRef(Current), Types.WIDE)?.emit(
      { _tag: "WideEvent", unit, ...(ms === undefined ? {} : { ms }), ok, fields: fields() },
      linkIn(fiber.context)
    )
  })

/** What a miss of a told cache calls as its lookup starts; none outside one, and none for the lookup's own work. */
class Missed extends /*#__PURE__*/ Context.Reference<(() => void) | undefined>(
  "effect-diagram/Observe/Missed",
  { defaultValue: () => undefined }
) {}

/**
 * An `effect/Cache` told to the sink in effect when it takes `CACHE`, by `name` and the key as `told` writes it: a miss
 * for the get whose lookup starts, a hit for one that finds its value held or on its way. What succeeds is kept, up to
 * `capacity`; what fails is looked up again, unless `failures` says to keep it too. Gives the cache's `get`.
 */
export const cache = <K, A, E, R>(name: string, options: {
  readonly lookup: (key: K) => Effect.Effect<A, E, R>
  readonly capacity: number
  readonly told: (key: K) => string
  readonly failures?: "kept" | undefined
}): Effect.Effect<(key: K) => Effect.Effect<A, E>, never, R> => {
  const lookup = (key: K) =>
    Effect.withFiber<A, E, R>((fiber) => {
      fiber.getRef(Missed)?.()
      return Effect.provideService(options.lookup(key), Missed, undefined)
    })
  const kept = (exit: Exit.Exit<A, E>) =>
    Exit.isSuccess(exit) || options.failures === "kept" ? Duration.infinity : Duration.zero
  return Effect.map(
    Cache.makeWith(lookup, { capacity: options.capacity, timeToLive: kept }),
    (held) => (key) =>
      Effect.flatMap(bound(Types.CACHE), (sink) => {
        if (sink === undefined) return Cache.get(held, key)
        let op: "hit" | "miss" = "hit"
        const say = () => sink.emit({ _tag: "CacheOp", cache: name, op, key: options.told(key) })
        const missed = () => {
          op = "miss"
          say()
        }
        return Effect.onExitPrimitive(Effect.provideService(Cache.get(held, key), Missed, missed), () => {
          if (op === "hit") say()
          return undefined
        })
      })
  )
}

/** A flight recorder stamped by the fiber's clock (a `TestClock` too), so what it keeps is deterministic in tests. */
export const make = (options?: Ring.RingOptions): Effect.Effect<Ring.FlightRecorder> =>
  Effect.clockWith((clock: Clock.Clock) =>
    Effect.sync(() => Ring.ringBuffer({ ...options, now: options?.now ?? Ring.nowOf(clock) }))
  )

/** A flight recorder in effect as the sink (`Current`), and as `Recorder` to read it from. */
export const layerRecorder = (options?: Ring.RingOptions): Layer.Layer<Recorder> =>
  Layer.unwrap(
    Effect.map(make(options), (recorder) => Layer.merge(Layer.succeed(Recorder, recorder), layer(recorder)))
  )
