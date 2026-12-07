/**
 * Everything the library finds wrong, or changed on your behalf, is a `Problem`: one flat record with a code, a
 * severity, a JSON Pointer, a sentence, and a fix as a JSON Patch when one is safe. Problems are data, never
 * exceptions: agents read them back and fix in the next call, editors underline them, the docs list them.
 *
 * Nothing is silent. A constraint an engine cannot honour, a form change, an omitted part, a label cut short, text
 * held at the legible floor and a drawing that must scroll are all problems on the drawing, at the place they are
 * about. The `codes` table is the single source for the docs, the agent guide and the MCP server.
 *
 * @since 1.0.0
 */
import * as ErrorReporter from "effect/ErrorReporter"
import * as Schema from "effect/Schema"
import * as PatchSchema from "./internal/patch.ts"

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

// dprint-ignore: runtime codes + severities (kept separate from prose `codes` so bundles tree-shake descriptions)
const table = [
  ["duplicate-id", "error"], ["dangling-ref", "error"], ["wrong-value", "error"], ["missing-field", "error"], ["unknown-field", "warning"], ["cycle", "error"], ["too-large", "error"],
  ["syntax", "error"], ["unsupported", "warning"], ["lossy", "info"],
  ["unhonored", "warning"], ["unmet", "warning"], ["clash", "warning"], ["pin-against-flow", "warning"], ["unknown-engine", "warning"],
  ["form-changed", "info"], ["wrapped", "info"], ["too-narrow", "warning"], ["text-floor", "info"], ["scrolls", "warning"], ["omitted", "warning"], ["overflow", "warning"], ["moved-label", "info"], ["thinned-ticks", "info"],
  ["low-contrast", "warning"], ["small-text", "warning"], ["series-too-close", "warning"], ["unknown-shape", "warning"], ["unknown-marker", "warning"], ["overlap", "warning"], ["small-target", "info"]
] as const satisfies ReadonlyArray<readonly [code: string, severity: Severity]>

/** The built-in codes. Types add their own, namespaced and listed in their `codes`: `sequence/inactive`. */
export type Code = (typeof table)[number][0]

/** One row of the codes table. */
export interface CodeInfo {
  readonly code: Code
  readonly severity: Severity
  readonly summary: string
  /** What the fix does, when problems with this code carry one. */
  readonly fix?: string | undefined
}

/** One of a type's own codes, namespaced by its name (`sankey/cycle`): the type lists each in `codes`. */
export interface TypeCodeInfo extends Omit<CodeInfo, "code"> {
  readonly code: `${string}/${string}`
}

type SameLen<T extends ReadonlyArray<unknown>, V> = { readonly [K in keyof T]: V }
// dprint-ignore: parallel to `table`; exact length enforced by homomorphic tuple type, referenced only by `codes`
const DOCS: SameLen<typeof table, readonly [summary: string, fix?: string]> = [
  ["Two parts of one collection share an id.", "renames the later one"], ["A reference names no part.", "retargets it to the nearest id within a third of its length in edits (at least one), else unsets it or removes the part that must name it"],
  ["A field holds a value its Schema refuses.", "replaces a misspelt choice with the nearest one"], ["A required field is absent."],
  ["A field the Schema does not know.", "moves it to the field it was likely meant for"], ["Following a containment field loops.", "clears the field that closes the loop"],
  ["Input past the budget: parts, source text or layout effort."], ["Text that does not read."], ["Text that reads but asks for something this library does not do."], ["Something the target format or the model cannot hold, kept out."],
  ["A layout rule the chosen engine does not honour.", "names an engine that does"], ["A layout rule the engine honours but could not meet."], ["Two rules own one dimension of one part; the later wins."],
  ["A pin that places a part against the flow of its lines."], ["Settings name an engine that is not available.", "names an available engine"],
  ["The drawing took another form to fit its width."], ["Labels wrapped narrower to fit the width."], ["An author's setting keeps the drawing from fitting.", "removes the setting"],
  ["Text held at the legible floor rather than scaled further."], ["The drawing is wider than its room at the floor: the box must scroll."], ["A part left out of the drawing."],
  ["A label cut short with an ellipsis."], ["A label moved off its part, such as edge labels as numbered notes."], ["Axis ticks thinned to fit, or an authored tick dropped."],
  ["A colour pair under 4.5:1 for text or 3:1 for marks."], ["Text under the look's floor."], ["Two series colours too alike to tell apart."],
  ["A shape the look does not define; drawn as a box."], ["A line end the look does not define; drawn as an arrow."], ["Text over text, or over a line."], ["A press target under 24 px."]
]

/** Every built-in code, its severity and its fix. The docs page, the agent guide and `guide` read this. */
export const codes: ReadonlyArray<CodeInfo> = /*#__PURE__*/ table.map(([code, severity], i) => {
  const [summary, fix] = DOCS[i] ?? [""]
  return fix === undefined ? { code, severity, summary } : { code, severity, summary, fix }
})

/** Default severity for a built-in code, from `codes`. */
export const severityOf = (code: Code): Severity => table.find((row) => row[0] === code)?.[1] ?? "error"

/** The Schema of a code: a built-in one, or a type's own namespaced one. Closed in shape, so agents can rely on it. */
export const CodeSchema = /*#__PURE__*/ Schema.Union([
  /*#__PURE__*/ Schema.Literals(/*#__PURE__*/ table.map((row) => row[0])),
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

/** Builds a built-in problem at its declared default severity. */
export const make = (
  code: Code,
  at: string,
  message: string,
  more?: Omit<Partial<Problem>, "code" | "severity" | "at" | "message">
): Problem => ({ code, severity: severityOf(code), at, message, ...more })

export const isError = (problem: Problem): boolean => problem.severity === "error"

/** The problems' fixes, concatenated in order. */
export const fixes = (problems: Iterable<Problem>): PatchSchema.Patch => Array.from(problems, (p) => p.fix ?? []).flat()

// Unbranded `TaggedClass`/`TaggedError` keeps direct `new Invalid(...)` construction and public `.d.ts` shapes clean.
/** The model failed its checks. */
// @effect-diagnostics-next-line schemaClassMissingBrand:off
export class Invalid extends /*#__PURE__*/ Schema.TaggedClass<Invalid>()("Invalid", {
  problems: /*#__PURE__*/ Schema.NonEmptyArray(Problem)
}) {}

/** Text could not be read (syntax, an unknown keyword). */
// @effect-diagnostics-next-line schemaClassMissingBrand:off
export class Unreadable extends /*#__PURE__*/ Schema.TaggedClass<Unreadable>()("Unreadable", {
  problems: /*#__PURE__*/ Schema.NonEmptyArray(Problem)
}) {}

/** Input past `Kernel.Budget`: too many parts, too much text, a layout over its effort cap. */
// @effect-diagnostics-next-line schemaClassMissingBrand:off
export class TooLarge extends /*#__PURE__*/ Schema.TaggedClass<TooLarge>()("TooLarge", {
  limit: /*#__PURE__*/ Schema.Literals(["parts", "source", "units"]),
  max: Schema.Int,
  actual: Schema.Int
}) {}

/**
 * A failure, with a tagged `reason` so `Effect.catchReason("DiagramError", "Invalid", ...)` works and no problem
 * is hidden behind another. Input mistakes are expected, so the error reporter ignores it. Nothing throws.
 */
// @effect-diagnostics-next-line schemaClassMissingBrand:off
export class DiagramError extends /*#__PURE__*/ Schema.TaggedError<DiagramError>()("DiagramError", {
  reason: /*#__PURE__*/ Schema.Union([Invalid, Unreadable, TooLarge])
}) {
  override readonly [ErrorReporter.ignore] = true
}
