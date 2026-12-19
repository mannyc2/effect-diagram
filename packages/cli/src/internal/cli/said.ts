/**
 * A failure as the one line the command says on stderr. Each subcommand maps its errors at its edge to a
 * `CliError.UserError` whose message is that line, and `Command.runWith` prints it through the formatter
 * (`effect-diagram: <line>`), marks it reported and fails, so the bin exits 1.
 */
import * as Problem from "@effect-diagram/doc/Problem"
import * as Array from "effect/Array"
import * as CliError from "effect/cli/CliError"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as PlatformError from "effect/PlatformError"
import * as Predicate from "effect/Predicate"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { messageOf, oneLine } from "./cliTypes.ts"

/** A refusal: the problems, the first error first, as the failure that exits 1. */
export const invalid = (problems: ReadonlyArray<Problem.Problem>): Problem.DiagramError => {
  const [first = Problem.make("wrong-value", "", "invalid input", { severity: "error" }), ...rest] = problems
  return new Problem.DiagramError({ reason: new Problem.Invalid({ problems: [first, ...rest] }) })
}

/** A flag or a path the command can't use, as an error problem. */
export const wrongValue = (message: string): Problem.Problem =>
  Problem.make("wrong-value", "", message, { severity: "error" })

/** Fails, so the command exits 1, when problems hold errors. */
export const refuse = (
  problems: ReadonlyArray<Problem.Problem> | undefined
): Effect.Effect<void, Problem.DiagramError> => {
  const errs = Array.filter(problems ?? [], Problem.isError)
  return errs.length === 0 ? Effect.void : Effect.fail(invalid(errs))
}

const isDiagramError = /*#__PURE__*/ Schema.is(Problem.DiagramError)
const isUserError = /*#__PURE__*/ Schema.is(CliError.UserError)

const { $is: isReason } = /*#__PURE__*/ Data.taggedEnum<PlatformError.PlatformError["reason"]>()
/** Whether a platform failure is an argument it refused, rather than the system's own failure on a path. */
export const isBadArgument = /*#__PURE__*/ isReason("BadArgument")
const isNotFound = /*#__PURE__*/ isReason("NotFound")
const isPermissionDenied = /*#__PURE__*/ isReason("PermissionDenied")

/** Why the system failed on a path: in words where its tag has some, else its own description, else its tag. */
const whyOf = (r: PlatformError.SystemError): string =>
  isNotFound(r) ? "no such file or folder" : isPermissionDenied(r) ? "permission denied" : r.description ?? r._tag
/** Whether a diagram failed for going past its budget, rather than for its problems. */
const isTooLarge = /*#__PURE__*/ Data.taggedEnum<Problem.DiagramError["reason"]>().$is("TooLarge")

/**
 * A failure as one line: its own message when it has one (the config's, render's), what can't be read or written and
 * why, else the file or flag in hand (`at`) and what went wrong.
 */
export const said = (e: unknown, at: string | undefined): string => {
  const own = Predicate.isObjectKeyword(e) ? CliError.getUserMessage(e) : undefined
  if (own !== undefined) return own
  if (PlatformError.isPlatformError(e)) {
    const r = e.reason
    if (isBadArgument(r) || r.pathOrDescriptor === undefined) return r.message
    return `cannot ${String.startsWith(r.method, "read") ? "read" : "write"} ${r.pathOrDescriptor}: ${whyOf(r)}`
  }
  const where = at === undefined ? "" : `${at}: `
  if (isDiagramError(e)) {
    const r = e.reason
    if (isTooLarge(r)) return `${where}${r.actual} ${r.limit}, past the budget of ${r.max}`
    const first = r.problems[0]
    const n = r.problems.length
    return `${where}${n} ${n === 1 ? "error" : "errors"}, the first ${Problem.oneLine(first)}`
  }
  return where + oneLine(messageOf(e))
}

/** Errors as the line the command says, with `at` the file or flag in hand; a line already said passes through. */
export const sayAt = (at: string | undefined) => <A, E, R>(self: Effect.Effect<A, E, R>) =>
  Effect.mapError(
    self,
    (e): CliError.UserError => isUserError(e) ? e : new CliError.UserError({ cause: e, userMessage: said(e, at) })
  )
