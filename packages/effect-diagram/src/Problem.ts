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

/** The built-in codes. Types add their own, namespaced and listed in their `codes`: `sequence/inactive`. */
// dprint-ignore: the declared grouping, one line per family
export type Code =
  // model
  | "duplicate-id" | "dangling-ref" | "wrong-value" | "missing-field" | "unknown-field" | "cycle" | "too-large"
  // text in and out
  | "syntax" | "unsupported" | "lossy"
  // layout
  | "unhonored" | "unmet" | "clash" | "pin-against-flow" | "unknown-engine"
  // fit: what the drawing changed or gave up to fit its width
  | "form-changed" | "wrapped" | "too-narrow" | "text-floor" | "scrolls" | "omitted" | "overflow" | "moved-label"
  | "thinned-ticks"
  // look and scene
  | "low-contrast" | "small-text" | "series-too-close" | "unknown-shape" | "unknown-marker" | "overlap"
  | "small-target"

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

// dprint-ignore: a table, one row per code
const table: ReadonlyArray<readonly [code: Code, severity: Severity, summary: string, fix?: string]> = [
  ["duplicate-id", "error", "Two parts of one collection share an id.", "renames the later one"],
  ["dangling-ref", "error", "A reference names no part.", "retargets it to the nearest id within a third of its length in edits (at least one), else unsets it or removes the part that must name it"],
  ["wrong-value", "error", "A field holds a value its Schema refuses.", "replaces a misspelt choice with the nearest one"],
  ["missing-field", "error", "A required field is absent."],
  ["unknown-field", "warning", "A field the Schema does not know.", "moves it to the field it was likely meant for"],
  ["cycle", "error", "Following a containment field loops.", "clears the field that closes the loop"],
  ["too-large", "error", "Input past the budget: parts, source text or layout effort."],
  ["syntax", "error", "Text that does not read."],
  ["unsupported", "warning", "Text that reads but asks for something this library does not do."],
  ["lossy", "info", "Something the target format or the model cannot hold, kept out."],
  ["unhonored", "warning", "A layout rule the chosen engine does not honour.", "names an engine that does"],
  ["unmet", "warning", "A layout rule the engine honours but could not meet."],
  ["clash", "warning", "Two rules own one dimension of one part; the later wins."],
  ["pin-against-flow", "warning", "A pin that places a part against the flow of its lines."],
  ["unknown-engine", "warning", "Settings name an engine that is not available.", "names an available engine"],
  ["form-changed", "info", "The drawing took another form to fit its width."],
  ["wrapped", "info", "Labels wrapped narrower to fit the width."],
  ["too-narrow", "warning", "An author's setting keeps the drawing from fitting.", "removes the setting"],
  ["text-floor", "info", "Text held at the legible floor rather than scaled further."],
  ["scrolls", "warning", "The drawing is wider than its room at the floor: the box must scroll."],
  ["omitted", "warning", "A part left out of the drawing."],
  ["overflow", "warning", "A label cut short with an ellipsis."],
  ["moved-label", "info", "A label moved off its part, such as edge labels as numbered notes."],
  ["thinned-ticks", "info", "Axis ticks thinned to fit, or an authored tick dropped."],
  ["low-contrast", "warning", "A colour pair under 4.5:1 for text or 3:1 for marks."],
  ["small-text", "warning", "Text under the look's floor."],
  ["series-too-close", "warning", "Two series colours too alike to tell apart."],
  ["unknown-shape", "warning", "A shape the look does not define; drawn as a box."],
  ["unknown-marker", "warning", "A line end the look does not define; drawn as an arrow."],
  ["overlap", "warning", "Text over text, or over a line."],
  ["small-target", "info", "A press target under 24 px."]
]

/** Every built-in code, its severity and its fix. The docs page, the agent guide and `guide` read this. */
export const codes: ReadonlyArray<CodeInfo> = /*#__PURE__*/ table.map(([code, severity, summary, fix]) =>
  fix === undefined ? { code, severity, summary } : { code, severity, summary, fix }
)

/** The Schema of a code: a built-in one, or a type's own namespaced one. Closed in shape, so agents can rely on it. */
// dprint-ignore: the declared grouping, as `Code`
export const CodeSchema = /*#__PURE__*/ Schema.Union([
  /*#__PURE__*/ Schema.Literals([
    "duplicate-id", "dangling-ref", "wrong-value", "missing-field", "unknown-field", "cycle", "too-large",
    "syntax", "unsupported", "lossy",
    "unhonored", "unmet", "clash", "pin-against-flow", "unknown-engine",
    "form-changed", "wrapped", "too-narrow", "text-floor", "scrolls", "omitted", "overflow", "moved-label",
    "thinned-ticks",
    "low-contrast", "small-text", "series-too-close", "unknown-shape", "unknown-marker", "overlap", "small-target"
  ]),
  /*#__PURE__*/ Schema.TemplateLiteral([Schema.String, "/", Schema.String])
])

export const Severity = /*#__PURE__*/ Schema.Literals(["error", "warning", "info"])
export type Severity = typeof Severity.Type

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

export const isError = (problem: Problem): boolean => problem.severity === "error"

/** The problems' fixes, concatenated in order. */
export const fixes = (problems: Iterable<Problem>): PatchSchema.Patch => {
  const out: Array<PatchSchema.Operation> = []
  for (const problem of problems) if (problem.fix !== undefined) out.push(...problem.fix)
  return out
}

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
