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

/** The built-in codes. Types add their own, namespaced: `sequence/unbalanced-activation`. */
export type Code =
  // model
  | "duplicate-id"
  | "dangling-ref"
  | "wrong-value"
  | "missing-field"
  | "unknown-field"
  | "cycle"
  | "too-large"
  // text in and out
  | "syntax"
  | "unsupported"
  | "lossy"
  // layout
  | "unhonored"
  | "unmet"
  | "clash"
  | "pin-against-flow"
  | "unknown-engine"
  // fit: what the drawing changed or gave up to fit its width
  | "form-changed"
  | "wrapped"
  | "too-narrow"
  | "text-floor"
  | "scrolls"
  | "omitted"
  | "overflow"
  | "moved-label"
  | "thinned-ticks"
  // look and scene
  | "low-contrast"
  | "small-text"
  | "series-too-close"
  | "unknown-shape"
  | "unknown-marker"
  | "overlap"
  | "small-target"

/** One row of the codes table. */
export interface CodeInfo {
  readonly code: Code
  readonly severity: Severity
  readonly summary: string
  /** What the fix does, when problems with this code carry one. */
  readonly fix?: string | undefined
}

/** Every built-in code, its severity and its fix. The docs page, the agent guide and `guide` read this. */
export const codes: ReadonlyArray<CodeInfo> = [
  {
    code: "duplicate-id",
    severity: "error",
    summary: "Two parts of one collection share an id.",
    fix: "renames the later one"
  },
  {
    code: "dangling-ref",
    severity: "error",
    summary: "A reference names no part.",
    fix: "retargets it to the nearest id, unsets it, or removes the part that must name it"
  },
  {
    code: "wrong-value",
    severity: "error",
    summary: "A field holds a value its Schema refuses.",
    fix: "replaces a misspelt choice with the nearest one"
  },
  { code: "missing-field", severity: "error", summary: "A required field is absent." },
  {
    code: "unknown-field",
    severity: "warning",
    summary: "A field the Schema does not know.",
    fix: "moves it to the field it was likely meant for"
  },
  {
    code: "cycle",
    severity: "error",
    summary: "Following a containment field loops.",
    fix: "clears the field that closes the loop"
  },
  { code: "too-large", severity: "error", summary: "Input past the budget: parts, source text or layout effort." },
  { code: "syntax", severity: "error", summary: "Text that does not read." },
  {
    code: "unsupported",
    severity: "warning",
    summary: "Text that reads but asks for something this library does not do."
  },
  { code: "lossy", severity: "info", summary: "Something the target format or the model cannot hold, kept out." },
  {
    code: "unhonored",
    severity: "warning",
    summary: "A layout rule the chosen engine does not honour.",
    fix: "names an engine that does"
  },
  { code: "unmet", severity: "warning", summary: "A layout rule the engine honours but could not meet." },
  { code: "clash", severity: "warning", summary: "Two rules own one dimension of one part; the later wins." },
  { code: "pin-against-flow", severity: "warning", summary: "A pin that places a part against the flow of its lines." },
  {
    code: "unknown-engine",
    severity: "warning",
    summary: "Settings name an engine that is not available.",
    fix: "names an available engine"
  },
  { code: "form-changed", severity: "info", summary: "The drawing took another form to fit its width." },
  { code: "wrapped", severity: "info", summary: "Labels wrapped narrower to fit the width." },
  {
    code: "too-narrow",
    severity: "warning",
    summary: "An author's setting keeps the drawing from fitting.",
    fix: "removes the setting"
  },
  { code: "text-floor", severity: "info", summary: "Text held at the legible floor rather than scaled further." },
  {
    code: "scrolls",
    severity: "warning",
    summary: "The drawing is wider than its room at the floor: the box must scroll."
  },
  { code: "omitted", severity: "warning", summary: "A part left out of the drawing." },
  { code: "overflow", severity: "warning", summary: "A label cut short with an ellipsis." },
  {
    code: "moved-label",
    severity: "info",
    summary: "A label moved off its part, such as edge labels as numbered notes."
  },
  { code: "thinned-ticks", severity: "info", summary: "Axis ticks thinned to fit, or an authored tick dropped." },
  { code: "low-contrast", severity: "warning", summary: "A colour pair under 4.5:1 for text or 3:1 for marks." },
  { code: "small-text", severity: "warning", summary: "Text under the look's floor." },
  { code: "series-too-close", severity: "warning", summary: "Two series colours too alike to tell apart." },
  { code: "unknown-shape", severity: "warning", summary: "A shape the look does not define; drawn as a box." },
  { code: "unknown-marker", severity: "warning", summary: "A line end the look does not define; drawn as an arrow." },
  { code: "overlap", severity: "warning", summary: "Text over text, or over a line." },
  { code: "small-target", severity: "info", summary: "A press target under 24 px." }
]

/** The Schema of a code: a built-in one, or a type's own namespaced one. Closed in shape, so agents can rely on it. */
export const CodeSchema = /*#__PURE__*/ Schema.Union([
  /*#__PURE__*/ Schema.Literals([
    "duplicate-id",
    "dangling-ref",
    "wrong-value",
    "missing-field",
    "unknown-field",
    "cycle",
    "too-large",
    "syntax",
    "unsupported",
    "lossy",
    "unhonored",
    "unmet",
    "clash",
    "pin-against-flow",
    "unknown-engine",
    "form-changed",
    "wrapped",
    "too-narrow",
    "text-floor",
    "scrolls",
    "omitted",
    "overflow",
    "moved-label",
    "thinned-ticks",
    "low-contrast",
    "small-text",
    "series-too-close",
    "unknown-shape",
    "unknown-marker",
    "overlap",
    "small-target"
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
