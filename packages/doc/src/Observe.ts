/**
 * What the library says of its own work, when asked: the layer-0 contract every package reports into, with no platform
 * code, nothing read from the environment and nothing exported over a network (a host does that).
 *
 * A sink (`Sink`) takes events (`Event`) of the categories its mask holds (`PASS`, `MATCH`, `CACHE`, `KERNEL`,
 * `SOLVER`, `INTERACTIVE`, `FIBER`, `WIDE`, `LOG`). The sink in effect is `Current`, a fiber-scoped reference that is
 * `undefined` unless provided: a draw, a slice loop or a board reads it once where it starts, and its plain code makes
 * an event only behind `sink !== undefined && (sink.mask & CATEGORY) !== 0`. With no sink the work allocates nothing
 * more and pays one comparison per site.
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
import type * as Clock from "effect/Clock"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import type * as Fiber from "effect/Fiber"
import { dual } from "effect/Function"
import * as Layer from "effect/Layer"
import * as Record from "effect/Record"
import * as String from "effect/String"
import { Current, linkIn } from "./internal/observe/current.ts"
import * as Ring from "./internal/observe/ring.ts"
import * as Types from "./internal/observe/types.ts"

export {
  ALL,
  Attrs,
  Box,
  BreadcrumbRecord,
  BundleLine,
  BundleLineJson,
  bundleOfLines,
  CACHE,
  CATEGORIES,
  CATEGORY_OF,
  type CategoryName,
  Entry,
  EntryJson,
  Event,
  FIBER,
  FLIGHT,
  fromSpanEvent,
  INTERACTIVE,
  KERNEL,
  linesOf,
  type Link,
  LOG,
  MATCH,
  MetricRecord,
  NONE,
  PASS,
  PatchOp,
  Route,
  type Sink,
  SOLVER,
  SPAN_EVENT_PREFIX,
  SpanData,
  SpanEvent,
  type SpanEventForm,
  type Tag,
  toSpanEvent,
  TraceBundle,
  TraceBundleJson,
  WIDE
} from "./internal/observe/types.ts"

export {
  BREADCRUMBS,
  Capture,
  captureClock,
  type CaptureOptions,
  Captures,
  ENTRIES,
  layerCapture,
  makeCapture,
  METRICS,
  spanDataOf,
  SPANS
} from "./internal/observe/capture.ts"

export { Current, isNativeTracer, isTraced } from "./internal/observe/current.ts"

export {
  correlatedJson,
  type CorrelatedLine,
  correlatedLogFmt,
  correlatedLogger,
  correlatedPretty,
  flightRecorderErrorReporter,
  recordLogs,
  trackScope
} from "./internal/observe/logger.ts"

export {
  bucketOf,
  CARDINALITY,
  type CardinalityGuard,
  cardinalityGuard,
  type Exemplar,
  type ExemplarHistogram,
  exemplarHistogram,
  type ExemplarRow,
  labelKey,
  type Labels,
  metricName,
  openMetrics,
  OTHER,
  type OtlpAttribute,
  otlpJson,
  type RecordOptions
} from "./internal/observe/metrics.ts"

export {
  GeometryDiff,
  geometryDiff,
  type GeometrySource,
  Moved,
  MovedBox,
  PassFrame,
  passFrames
} from "./internal/observe/geometry.ts"

export {
  type ExportOptions,
  lanesOf,
  PerfettoEvent,
  PerfettoTrace,
  SpeedscopeFile,
  toPerfetto,
  toSpeedscope
} from "./internal/observe/perfetto.ts"

export {
  assertTrace,
  CacheRow,
  type CausalIndex,
  causalIndex,
  CausalSlice,
  count,
  MatchStats,
  matchStats,
  OpenScope,
  openScopes,
  RuleRow,
  select,
  slice,
  SLICE_STEPS,
  SliceEdge,
  Step,
  StepKind,
  type TraceRule
} from "./internal/observe/provenance.ts"

export {
  bind,
  CAPACITY,
  clockOf,
  enabled,
  FlightRecorder,
  narrow,
  type RecorderStats,
  ringBuffer,
  type RingOptions,
  tee
} from "./internal/observe/ring.ts"

export type { Recording } from "./internal/observe/seeds.ts"

export { subsystemOf } from "./internal/observe/subsystem.ts"

export type { TailTriggers } from "./internal/observe/trigger.ts"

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
export const namesOf = (mask: number): ReadonlyArray<Types.CategoryName> => {
  const single: ReadonlyArray<Types.CategoryName> = [
    "pass",
    "match",
    "cache",
    "kernel",
    "solver",
    "interactive",
    "fiber",
    "wide",
    "log"
  ]
  return Array.filter(single, (name) => (mask & Types.CATEGORIES[name]) !== 0)
}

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
  const sink = fiber.getRef(Current)
  if (sink === undefined || (sink.mask & category) === 0) return undefined
  const link = linkIn(fiber.context)
  return link === undefined ? sink : Ring.bind(sink, link)
}

/** Hands `event` to the sink in effect, filed under the fiber's span, when the sink takes its case. */
export const emit = (event: Types.Event): Effect.Effect<void> =>
  Effect.withFiberSucceed((fiber) => {
    const sink = fiber.getRef(Current)
    if (sink === undefined || (sink.mask & Types.CATEGORY_OF[event._tag]) === 0) return
    sink.emit(event, linkIn(fiber.context))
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
    const sink = fiber.getRef(Current)
    if (sink === undefined || (sink.mask & Types.WIDE) === 0) return
    const ok = options?.ok ?? true
    const event: Types.Event = options?.ms === undefined
      ? { _tag: "WideEvent", unit, ok, fields: fields() }
      : { _tag: "WideEvent", unit, ms: options.ms, ok, fields: fields() }
    sink.emit(event, linkIn(fiber.context))
  })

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
