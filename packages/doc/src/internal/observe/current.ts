/**
 * The sink in effect, and the span a fiber is in: what every boundary reads to decide whether to observe at all, and
 * what it files events under.
 */
import * as Context from "effect/Context"
import * as Data from "effect/Data"
import type * as Fiber from "effect/Fiber"
import * as References from "effect/References"
import * as Tracer from "effect/Tracer"
import type { Link, Sink } from "./types.ts"

/**
 * The sink in effect: `undefined` (nothing observed) unless a host provides one. Read once where work starts; a value
 * of the fiber's, so concurrent draws and tests each see their own.
 */
export class Current extends /*#__PURE__*/ Context.Reference<Sink | undefined>(
  "effect-diagram/Observe/Current",
  { defaultValue: () => undefined }
) {}

/** A fiber's id as logs, events and spans print it: `#12`. */
export const fiberIdOf = (id: number): string => `#${id}`

/**
 * Whether `tracer` is Effect's own default, which keeps its spans nowhere: no host has installed one that does
 * (`layerCapture`, an OTLP exporter, the DevTools), so work only a tracer could see can be left out.
 */
export const isNativeTracer = (tracer: Tracer.Tracer): boolean => tracer === Tracer.nativeTracer

/**
 * Whether the spans `fiber` makes are kept anywhere: tracing is on (not inside `Observe.without`), and the tracer in
 * effect is a host's (`isNativeTracer`). A boundary that makes spans or attributes of its own for a trace alone reads
 * it once as it starts.
 */
export const isTraced = (fiber: Fiber.Fiber<unknown, unknown>): boolean =>
  fiber.getRef(References.TracerEnabled) && !isNativeTracer(fiber.getRef(Tracer.Tracer))

/** A span's kinds and a span's states, told apart by tag; each guard taken from the proxy once, here. */
const { $is: isAnySpan } = /*#__PURE__*/ Data.taggedEnum<Tracer.AnySpan>()
const { $is: isStatus } = /*#__PURE__*/ Data.taggedEnum<Tracer.SpanStatus>()

/** Whether a span is one of Effect's (`Span`), with a name and a status, not an `ExternalSpan` known only by its ids. */
export const isSpan = /*#__PURE__*/ isAnySpan("Span")

/** Whether a span's status says it has ended, with its exit. */
export const isEnded = /*#__PURE__*/ isStatus("Ended")

/**
 * `span`, when it is one a trace holds: not a `NoopSpan`, which the runtime makes where the tracer is off
 * (`Effect.withTracerEnabled(false)`, `Observe.without`) and whose trace and span ids are both `"noop"`.
 */
export const traced = (span: Tracer.AnySpan | undefined): Tracer.AnySpan | undefined =>
  span === undefined || span.traceId === "noop" || span.spanId === "noop" ? undefined : span

/** The span a fiber is in, when a trace holds it (`traced`): none outside one, or inside a span the tracer made off. */
export const activeSpan = (context: Context.Context<never>): Tracer.AnySpan | undefined =>
  traced(Context.getOrUndefined(context, Tracer.ParentSpan))

/**
 * `span` as a link, when a trace holds it (`traced`). Its ids are read now, though a native span makes them only when
 * first read: a link that kept the span to read them later would keep all it ended with (its exit, a draw's scene)
 * for as long as a recorder keeps the event.
 */
export const linkOf = (span: Tracer.AnySpan | undefined): Link | undefined => {
  const kept = traced(span)
  return kept === undefined ? undefined : { trace: kept.traceId, span: kept.spanId }
}

/** The span a fiber is in, as a link (`linkOf`): none outside one, or inside a span the tracer made off. */
export const linkIn = (context: Context.Context<never>): Link | undefined =>
  linkOf(Context.getOrUndefined(context, Tracer.ParentSpan))
