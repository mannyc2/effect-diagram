/**
 * Problems as plain data: each code's severity, and the one constructor every check, kit and drawing builds a problem
 * with. No Schema, so a page that only draws loads none; `Problem.codes` lists every built-in code with its words.
 */
import type * as Problem from "../../Problem.ts"

/** The built-in codes that are errors, and those that are only information: every other code is a warning. */
const ERRORS: ReadonlyArray<string> = [
  "duplicate-id",
  "dangling-ref",
  "wrong-value",
  "missing-field",
  "cycle",
  "too-large",
  "syntax"
] satisfies ReadonlyArray<Problem.Code>
const INFOS: ReadonlyArray<string> = [
  "lossy",
  "form-changed",
  "wrapped",
  "text-floor",
  "moved-label",
  "thinned-ticks",
  "small-target"
] satisfies ReadonlyArray<Problem.Code>

/** A code's severity: a built-in one's, else a warning (a type's own, `gantt/no-tasks`, too). */
export const severityOf = (code: string): Problem.Severity =>
  ERRORS.includes(code) ? "error" : INFOS.includes(code) ? "info" : "warning"

/** A problem at its code's severity; `more` adds a fix, an expected value or related places, or sets the severity. */
export const problem = (
  code: Problem.Problem["code"],
  at: string,
  message: string,
  more?: Partial<Problem.Problem>
): Problem.Problem => ({ code, severity: severityOf(code), at, message, ...more })

/** A problem whose fix removes what it is at (a rule not honoured or not met); at the whole, none. */
export const removable = (code: Problem.Problem["code"], at: string, message: string): Problem.Problem =>
  problem(code, at, message, at === "" ? {} : { fix: [{ op: "remove", path: at }] })

/** Where a fix removes the layout rule at `index`. */
export const ruleAt = (index: number): string => `/layout/rules/${index}`
