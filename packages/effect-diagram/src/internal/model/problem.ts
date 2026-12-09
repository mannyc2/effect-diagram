/**
 * Problems as plain data: each code's severity, and the one constructor every check, kit and drawing builds a problem
 * with. No Schema, so a page that only draws loads none; `Problem.codes` lists every built-in code with its words.
 */
import * as Schema from "effect/Schema"
import * as PatchSchema from "./patch.ts"

// dprint-ignore: the built-in codes, in the docs' order (a code's severity is `severityOf`'s)
export const CODES = [
  "duplicate-id", "dangling-ref", "wrong-value", "missing-field", "unknown-field", "cycle", "too-large",
  "syntax", "unsupported", "lossy",
  "unhonored", "unmet", "clash", "pin-against-flow", "unknown-engine",
  "form-changed", "wrapped", "too-narrow", "text-floor", "scrolls", "omitted", "overflow", "moved-label", "thinned-ticks",
  "low-contrast", "small-text", "series-too-close", "unknown-shape", "unknown-marker", "overlap", "small-target", "split-group", "outside-safe-area",
  "missing-image", "unknown-effect",
  "unknown-preset"
] as const

/** A range in source text; lines and columns count from 1. */
export const Span = /*#__PURE__*/ Schema.Struct({
  line: Schema.Int,
  column: Schema.Int,
  endLine: Schema.Int,
  endColumn: Schema.Int
}).annotate({ identifier: "Span" })

export type Span = typeof Span.Type

export const Severity = /*#__PURE__*/ Schema.Literals(["error", "warning", "info"])
export type Severity = typeof Severity.Type

/** The built-in codes. Types add their own, namespaced and listed in their `codes`: `sequence/inactive`. */
export type Code = (typeof CODES)[number]

/** The Schema of a code: a built-in one, or a type's own namespaced one. Closed in shape, so agents can rely on it. */
export const CodeSchema = /*#__PURE__*/ Schema.Union([
  /*#__PURE__*/ Schema.Literals(CODES),
  /*#__PURE__*/ Schema.TemplateLiteral([Schema.String, "/", Schema.String])
])

/** A problem. `at` is a JSON Pointer into the model (an id-pointer when the part has an id); `""` is the whole. */
export const Problem = /*#__PURE__*/ Schema.Struct({
  code: CodeSchema,
  severity: Severity,
  at: Schema.String,
  message: Schema.String,
  /** What would fit: a JSON Schema fragment, an engine name, a width; for `scrolls`, `{ room, needs, overflow }` px. */
  expected: /*#__PURE__*/ Schema.optionalKey(Schema.Json),
  fix: /*#__PURE__*/ Schema.optionalKey(PatchSchema.Patch),
  /** Where in source text, when the model came from text. */
  span: /*#__PURE__*/ Schema.optionalKey(Span),
  /** Other places involved: the other rule of a clash, the parts of a cycle. */
  related: /*#__PURE__*/ Schema.optionalKey(/*#__PURE__*/ Schema.Array(Schema.String))
}).annotate({ identifier: "Problem" })

export type Problem = typeof Problem.Type

/** The built-in codes that are errors, and those that are only information: every other code is a warning. */
const ERRORS: ReadonlyArray<string> = [
  "duplicate-id",
  "dangling-ref",
  "wrong-value",
  "missing-field",
  "cycle",
  "too-large",
  "syntax"
] satisfies ReadonlyArray<Code>
const INFOS: ReadonlyArray<string> = [
  "lossy",
  "form-changed",
  "wrapped",
  "text-floor",
  "moved-label",
  "thinned-ticks",
  "small-target"
] satisfies ReadonlyArray<Code>

/** A code's severity: a built-in one's, else a warning (a type's own, `gantt/no-tasks`, too). */
export const severityOf = (code: string): Severity =>
  ERRORS.includes(code) ? "error" : INFOS.includes(code) ? "info" : "warning"

/** A problem at its code's severity; `more` adds a fix, an expected value or related places, or sets the severity. */
export const problem = (
  code: Problem["code"],
  at: string,
  message: string,
  more?: Partial<Problem>
): Problem => ({ code, severity: severityOf(code), at, message, ...more })

/** A problem whose fix removes what it is at (a rule not honoured or not met); at the whole, none. */
export const removable = (code: Problem["code"], at: string, message: string): Problem =>
  problem(code, at, message, at === "" ? {} : { fix: [{ op: "remove", path: at }] })

/** Where a fix removes the layout rule at `index`. */
export const ruleAt = (index: number): string => `/layout/rules/${index}`
