/**
 * Logs that say which trace they belong to, failures the flight recorder keeps, and scopes that say how long they
 * stayed open.
 *
 * - `correlatedLogger` is `Logger.formatStructured` with the W3C trace context of the span the fiber is in
 *   (`trace_id`, `span_id`, `trace_flags`) and the part of the library it is of (`subsystem`): a log line a trace
 *   viewer can jump to. `correlatedJson`, `correlatedLogFmt` and `correlatedPretty` print it as one line.
 * - `recordLogs` hands each log line to the sink in effect, as a `LogLine`, when it takes `LOG`.
 * - `flightRecorderErrorReporter` hands each reported failure to the sink in effect as a `Failure` (and can freeze a
 *   flight recorder there, so what led up to the failure is kept).
 * - `trackScope` reports a scope's opening, and at its close how long it was open, how many finalizers it ran and how
 *   it ended: a scope opened and never closed is a leak `openScopes` finds.
 */
import * as Array from "effect/Array"
import * as Cause from "effect/Cause"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as ErrorReporter from "effect/ErrorReporter"
import * as Formatter from "effect/Formatter"
import * as Logger from "effect/Logger"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as References from "effect/References"
import * as Scope from "effect/Scope"
import { activeSpan, Current, fiberIdOf, isSpan, linkIn } from "./current.ts"
import { clockOf } from "./ring.ts"
import { subsystemOf } from "./subsystem.ts"
import * as Types from "./types.ts"

/** The W3C trace context of the span a line was written in, and the part of the library the line is of. */
type TraceContext = {
  /** The W3C trace id (32 hex digits). */
  readonly trace_id?: string
  /** The W3C span id (16 hex digits). */
  readonly span_id?: string
  /** `01` when the span is sampled, else `00`. */
  readonly trace_flags?: "00" | "01"
  /**
   * The line's `subsystem` annotation, when it has one, else the part its span is of (`subsystemOf`: `drag` for
   * `effect-diagram/drag/render`). Absent where neither says.
   */
  readonly subsystem?: string
}

/** A structured log line, with the trace context of the span it was written in. */
export interface CorrelatedLine extends ReturnType<typeof Logger.formatStructured.log>, TraceContext {}

/** The annotation that names a line's part of the library. */
const SUBSYSTEM = "subsystem"

const contextOf = ({ fiber }: Logger.Options<unknown>): TraceContext => {
  const span = activeSpan(fiber.context)
  const said = fiber.getRef(References.CurrentLogAnnotations)[SUBSYSTEM]
  const subsystem = Predicate.isString(said) ? said : isSpan(span) ? subsystemOf(span.name) : undefined
  return {
    ...(span === undefined
      ? {}
      : { trace_id: span.traceId, span_id: span.spanId, trace_flags: span.sampled ? "01" : "00" }),
    ...(subsystem === undefined ? {} : { subsystem })
  }
}

/** One of Effect's text formats with the trace context after its line, an annotated `subsystem` said once. */
const followed = (format: Logger.Logger<unknown, string>): Logger.Logger<unknown, string> =>
  Logger.make((options) => {
    const context: Readonly<Record<string, string | undefined>> = contextOf(options)
    const annotated = Record.has(options.fiber.getRef(References.CurrentLogAnnotations), SUBSYSTEM)
    const pairs = Array.filter(Record.toEntries(context), ([key]) => key !== SUBSYSTEM || !annotated)
    return Array.join([format.log(options), ...Array.map(pairs, ([key, value]) => `${key}=${value}`)], " ")
  })

/** `Logger.formatStructured`, with the W3C trace context of the span the fiber is in and the part that span is of. */
export const correlatedLogger: Logger.Logger<unknown, CorrelatedLine> = /*#__PURE__*/ Logger.make((options) => ({
  ...Logger.formatStructured.log(options),
  ...contextOf(options)
}))

/** The correlated line as one line of JSON. */
export const correlatedJson: Logger.Logger<unknown, string> = /*#__PURE__*/ Logger.map(
  correlatedLogger,
  (line) => Formatter.formatJson(line)
)

/** Effect's logfmt line, with the trace context after it. */
export const correlatedLogFmt: Logger.Logger<unknown, string> = /*#__PURE__*/ followed(Logger.formatLogFmt)

/** Effect's line for a person, with the trace context after it. */
export const correlatedPretty: Logger.Logger<unknown, string> = /*#__PURE__*/ followed(Logger.formatSimple)

const textOf = (u: unknown): string => (Predicate.isString(u) ? u : Formatter.format(u))

/** An annotation as an event's field holds it: a string, a finite number or a boolean, else its printed form. */
const attrOf = (u: unknown): string | number | boolean =>
  Predicate.isBoolean(u) || (Predicate.isNumber(u) && Number.isFinite(u)) ? u : textOf(u)

/**
 * Hands each log line to the sink in effect, as a `LogLine` filed under the span it was written in: its annotations,
 * and the cause it was logged with (`Effect.logError(cause)`), printed, when it has one.
 */
export const recordLogs: Logger.Logger<unknown, void> = /*#__PURE__*/ Logger.make((options) => {
  const { cause, fiber, logLevel, message } = options
  const sink = fiber.getRef(Current)
  if (sink === undefined || (sink.mask & Types.LOG) === 0) return
  const annotations = fiber.getRef(References.CurrentLogAnnotations)
  sink.emit({
    _tag: "LogLine",
    level: logLevel,
    message: Array.join(Array.map(Array.ensure(message), textOf), " "),
    fiber: fiberIdOf(fiber.id),
    ...(Record.isEmptyReadonlyRecord(annotations) ? {} : { annotations: Record.map(annotations, attrOf) }),
    ...(cause.reasons.length === 0 ? {} : { cause: Cause.pretty(cause) })
  }, linkIn(fiber.context))
})

/**
 * Hands each failure the runtime reports to the sink in effect (or `sink`, when given) as a `Failure`, filed under
 * the span it happened in. With `freeze`, the sink is frozen once it has the failure (`Sink.freeze`: a flight
 * recorder's, through any `withMask`, `bind` or `tee` around it), so what led up to it stays to be read.
 *
 * @stability unstable
 */
export const flightRecorderErrorReporter = (options?: {
  readonly sink?: Types.Sink | undefined
  readonly freeze?: boolean | undefined
}): ErrorReporter.ErrorReporter =>
  ErrorReporter.make(({ cause, error, fiber, severity }) => {
    const sink = options?.sink ?? fiber.getRef(Current)
    if (sink === undefined || (sink.mask & Types.WIDE) === 0) return
    sink.emit(
      {
        _tag: "Failure",
        severity,
        tag: error.name,
        message: error.message,
        defect: Cause.hasDies(cause),
        fiber: fiberIdOf(fiber.id)
      },
      linkIn(fiber.context)
    )
    if (options?.freeze === true) sink.freeze?.(`failure: ${error.name}`)
  })

/** A scope's states, told apart by tag: `Open` holds finalizers. Taken from the proxy once, here. */
const { $is: isScopeState } = /*#__PURE__*/ Data.taggedEnum<Scope.Scope["state"]>()
const isOpen = /*#__PURE__*/ isScopeState("Open")

/** The finalizers an open scope holds. */
const finalizersOf = (scope: Scope.Scope): number => {
  const state = scope.state
  if (!isOpen(state)) return 0
  return (state.finalizer === undefined ? 0 : 1) + (state.finalizers?.size ?? 0)
}

/** The scopes `trackScope` has made in this process: the last one's number, which is the next one's `id` less one. */
const tracked = { made: 0 }

/**
 * `self` in a scope of its own, reported to the sink in effect when it takes `FIBER`: a `ScopeEvent` when it opens,
 * and one when the enclosing scope closes, with how long it was open, the finalizers it ran and the exit it closed
 * with, told however its finalizers end (one that dies too). Both carry the scope's `id`, a number counted up from 1
 * in this process (as decimal text), so scopes of one name open at once are told apart. Its scope finalizes as the
 * enclosing one would (`sequential` or `parallel`, as that one's), and is one finalizer of it; an enclosing scope
 * already closed closes it at once. Making it, telling it open and handing its closing to the enclosing scope cannot
 * be interrupted between, so a scope told open is always told closed. Unobserved, `self` runs as it is.
 */
export const trackScope =
  (name: string) => <A, E, R>(self: Effect.Effect<A, E, R>): Effect.Effect<A, E, R | Scope.Scope> =>
    Effect.withFiber<A, E, R | Scope.Scope>((fiber) => {
      const sink = fiber.getRef(Current)
      if (sink === undefined || (sink.mask & Types.FIBER) === 0) return self
      const link = linkIn(fiber.context)
      const now = clockOf(sink)
      return Effect.uninterruptibleMask((restore) =>
        Effect.flatMap(Effect.scope, (parent) => {
          const child = Scope.makeUnsafe(parent.strategy)
          const id = `${++tracked.made}`
          const opened = now()
          sink.emit({ _tag: "ScopeEvent", scope: name, id, op: "open" }, link)
          const close = Scope.addFinalizerExit(parent, (exit) =>
            Effect.suspend(() => {
              const finalizers = finalizersOf(child)
              return Effect.onExit(Scope.close(child, exit), () =>
                Effect.sync(() =>
                  sink.emit({
                    _tag: "ScopeEvent",
                    scope: name,
                    id,
                    op: "close",
                    ms: now() - opened,
                    finalizers,
                    exit: exit._tag
                  }, link)
                ))
            }))
          return Effect.andThen(close, restore(Scope.provide(self, child)))
        })
      )
    })
