/**
 * Logs that say which trace they belong to, failures the flight recorder keeps, and scopes that say how long they
 * stayed open.
 *
 * - `correlatedLogger` is `Logger.formatStructured` with the W3C trace context of the span the fiber is in
 *   (`trace_id`, `span_id`, `trace_flags`), the part of the library it is of (`subsystem`) and its `fiber_id`: a log
 *   line a trace viewer can jump to.
 *   `correlatedJson`, `correlatedLogFmt` and `correlatedPretty` print it as one line.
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
import * as String from "effect/String"
import { activeSpan, Current, fiberIdOf, isSpan, linkIn } from "./current.ts"
import { clockOf } from "./ring.ts"
import { subsystemOf } from "./subsystem.ts"
import * as Types from "./types.ts"

/** A structured log line, with the trace context of the span it was written in. */
export interface CorrelatedLine {
  readonly level: string
  readonly timestamp: string
  readonly message: unknown
  readonly cause: string | undefined
  readonly annotations: Record<string, unknown>
  readonly spans: Record<string, number>
  readonly fiber_id: string
  /** The W3C trace id (32 hex digits) of the span the line was written in. */
  readonly trace_id?: string
  /** The W3C span id (16 hex digits). */
  readonly span_id?: string
  /** `01` when the span is sampled, else `00`. */
  readonly trace_flags?: "00" | "01"
  /**
   * The part of the library the line is of: its `subsystem` annotation, when it has one, else the part the span it was
   * written in is of (`subsystemOf`: `drag` for `effect-diagram/drag/render`). Absent where neither says.
   */
  readonly subsystem?: string | undefined
}

/** The annotation that names a line's part of the library. */
const SUBSYSTEM = "subsystem"

/** `Logger.formatStructured`, with the W3C trace context of the span the fiber is in and the part that span is of. */
export const correlatedLogger: Logger.Logger<unknown, CorrelatedLine> = /*#__PURE__*/ Logger.make((options) => {
  const base = Logger.formatStructured.log(options)
  const line = {
    level: base.level,
    timestamp: base.timestamp,
    message: base.message,
    cause: base.cause,
    annotations: base.annotations,
    spans: base.spans,
    fiber_id: fiberIdOf(options.fiber.id)
  }
  const span = activeSpan(options.fiber.context)
  const said = base.annotations[SUBSYSTEM]
  const subsystem = Predicate.isString(said) ? said : isSpan(span) ? subsystemOf(span.name) : undefined
  const named = subsystem === undefined ? line : { ...line, subsystem }
  return span === undefined
    ? named
    : { ...named, trace_id: span.traceId, span_id: span.spanId, trace_flags: span.sampled ? "01" : "00" }
})

/** The correlated line as one line of JSON. */
export const correlatedJson: Logger.Logger<unknown, string> = /*#__PURE__*/ Logger.map(
  correlatedLogger,
  (line) => Formatter.formatJson(line)
)

/** A logfmt value: bare when it can be, else quoted, its backslashes, quotes and line breaks escaped. */
const logfmtValue = (u: unknown): string => {
  const text = Predicate.isString(u) ? u : Formatter.format(u)
  if (/^[^\s"=]+$/.test(text)) return text
  const escaped = String.replaceAll(String.replaceAll(text, "\\", "\\\\"), "\"", "\\\"")
  return `"${String.replaceAll(String.replaceAll(escaped, "\n", "\\n"), "\r", "\\r")}"`
}

/**
 * A logfmt key: an annotation's or a span's name with each space, control character, `=` and `"` made `_` (none, `_`),
 * so a name of any text cannot end its pair early or start another.
 */
const logfmtKey = (name: string): string => name === "" ? "_" : String.replaceAll(name, /[\s"=\p{Cc}]/gu, "_")

/**
 * The correlated line as logfmt: `level=INFO … trace_id=… span_id=… message="…"`, annotations and spans after, the
 * `subsystem` annotation once, as the line's own.
 */
export const correlatedLogFmt: Logger.Logger<unknown, string> = /*#__PURE__*/ Logger.map(correlatedLogger, (line) => {
  const pairs: Array<readonly [string, unknown]> = [
    ["timestamp", line.timestamp],
    ["level", line.level],
    ["fiber_id", line.fiber_id],
    ...(line.trace_id === undefined ? [] : [["trace_id", line.trace_id] as const]),
    ...(line.span_id === undefined ? [] : [["span_id", line.span_id] as const]),
    ...(line.trace_flags === undefined ? [] : [["trace_flags", line.trace_flags] as const]),
    ...(line.subsystem === undefined ? [] : [["subsystem", line.subsystem] as const]),
    ["message", line.message],
    ...(line.cause === undefined ? [] : [["cause", line.cause] as const]),
    ...Array.map(
      Array.filter(Record.toEntries(line.annotations), ([key, value]) => key !== SUBSYSTEM || value !== line.subsystem),
      ([key, value]) => [logfmtKey(key), value] as const
    ),
    ...Array.map(Record.toEntries(line.spans), ([label, ms]) => [logfmtKey(label), `${ms}ms`] as const)
  ]
  return Array.join(Array.map(pairs, ([key, value]) => `${key}=${logfmtValue(value)}`), " ")
})

/** The correlated line for a person: time, level, fiber, the trace and span it is in, the message. */
export const correlatedPretty: Logger.Logger<unknown, string> = /*#__PURE__*/ Logger.map(correlatedLogger, (line) => {
  const where = line.trace_id === undefined ? "" : ` [${String.slice(0, 8)(line.trace_id)}/${line.span_id ?? ""}]`
  const message = Predicate.isString(line.message) ? line.message : Formatter.format(line.message)
  const annotations = Array.map(Record.toEntries(line.annotations), ([k, v]) => ` ${logfmtKey(k)}=${logfmtValue(v)}`)
  const cause = line.cause === undefined ? "" : `\n${line.cause}`
  return `${line.timestamp} ${line.level} (${line.fiber_id})${where} ${message}${Array.join(annotations, "")}${cause}`
})

/** An annotation as an event's field holds it: a string, a finite number or a boolean, else its printed form. */
const attrOf = (u: unknown): string | number | boolean =>
  Predicate.isString(u) || Predicate.isBoolean(u) || (Predicate.isNumber(u) && Number.isFinite(u))
    ? u
    : Formatter.format(u)

/**
 * Hands each log line to the sink in effect, as a `LogLine` filed under the span it was written in: its annotations,
 * and the cause it was logged with (`Effect.logError(cause)`), printed, when it has one.
 */
export const recordLogs: Logger.Logger<unknown, void> = /*#__PURE__*/ Logger.make((options) => {
  const sink = options.fiber.getRef(Current)
  if (sink === undefined || (sink.mask & Types.LOG) === 0) return
  const messages = Array.ensure(options.message)
  const message = Array.join(
    Array.map(messages, (m) => Predicate.isString(m) ? m : Formatter.format(m)),
    " "
  )
  const annotations = options.fiber.getRef(References.CurrentLogAnnotations)
  const line: LogLine = Record.keys(annotations).length === 0
    ? { _tag: "LogLine", level: options.logLevel, message, fiber: fiberIdOf(options.fiber.id) }
    : {
      _tag: "LogLine",
      level: options.logLevel,
      message,
      fiber: fiberIdOf(options.fiber.id),
      annotations: Record.map(annotations, attrOf)
    }
  const event: LogLine = options.cause.reasons.length === 0 ? line : { ...line, cause: Cause.pretty(options.cause) }
  sink.emit(event, linkIn(options.fiber.context))
})

/** The `LogLine` case of `Event`. */
type LogLine = Extract<Types.Event, { readonly _tag: "LogLine" }>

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
