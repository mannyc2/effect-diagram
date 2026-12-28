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
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as ErrorReporter from "effect/ErrorReporter"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as PatchSchema from "./internal/model/patch.ts"

export { suggest } from "./internal/model/keys.ts"

// dprint-ignore: the built-in codes, in the docs' order (a code's severity is `severityOf`'s)
const CODES = [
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
  /**
   * What would fit: a JSON Schema fragment, the choices there are, the ids nearest a name that is none (twenty at most),
   * an engine name, a width; for `scrolls`, `{ room, needs, overflow }` px.
   */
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
const severityOfCode = (code: string): Severity =>
  ERRORS.includes(code) ? "error" : INFOS.includes(code) ? "info" : "warning"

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
// dprint-ignore: parallel to `CODES`; exact length enforced by homomorphic tuple type, referenced only by `codes`
const DOCS: SameLen<typeof CODES, readonly [summary: string, fix?: string]> = [
  ["Two parts of one collection share an id.", "renames the later one"], ["A reference names no part.", "retargets it to the nearest id within a third of its length in edits (at least one, and fewer than its letters), else unsets it or removes the part that must name it"],
  ["A field holds a value its Schema refuses.", "replaces a misspelt choice with the nearest one"], ["A required field is absent."],
  ["A field the Schema does not know.", "moves it to the field it was likely meant for"], ["Following a containment field loops.", "clears the field that closes the loop"],
  ["Input past the budget: parts, source text or layout effort."], ["Text that does not read."], ["Text that reads but asks for something this library does not do."], ["Something the target format or the model cannot hold, kept out."],
  ["A layout rule the chosen engine does not honour.", "names an engine that does, else removes the rule"], ["A layout rule the engine honours but could not meet.", "removes the rule"], ["Two rules own one dimension of one part; the later wins."],
  ["A pin that places a part against the flow of its lines."], ["Settings name an engine that is not available.", "names an available engine"],
  ["The drawing took another form to fit its width."], ["Labels wrapped narrower to fit the width."], ["An author's setting keeps the drawing from fitting.", "removes the setting"],
  ["Text held at the legible floor rather than scaled further."], ["The drawing is wider than its room at the floor: the box must scroll."], ["A part left out of the drawing."],
  ["A label cut short with an ellipsis."], ["A label moved off its part, such as edge labels as numbered notes."], ["Axis ticks thinned to fit, or an authored tick dropped."],
  ["A colour pair under 4.5:1 for text or 3:1 for marks."], ["Text under the look's floor."], ["Two series colours too alike to tell apart."],
  ["A shape the look does not define; drawn as a box."], ["A line end the look does not define; drawn as an arrow."], ["Text over text, or over a line."], ["A press target under 24 px."],
  ["A see-through group drawn in more than one run: where the runs overlap, each shows through the other."], ["Text outside the frame's safe area, where a player's controls can cover it."],
  ["An image whose address is refused or could not be loaded; drawn as a dashed placeholder."],
  ["An effect the look or the scene does not define; drawn without it."],
  ["A motion preset no timeline knows; the target enters by the default instead."]
]

/** Every built-in code, its severity and its fix. The docs page, the agent guide and `guide` read this. */
export const codes: ReadonlyArray<CodeInfo> = /*#__PURE__*/ Array.map(CODES, (code, i) => {
  const [summary, fix] = DOCS[i] ?? [""]
  const severity = severityOfCode(code)
  return fix === undefined ? { code, severity, summary } : { code, severity, summary, fix }
})

/** A built-in code's severity, as `codes` lists it. */
export const severityOf: (code: Code) => Severity = severityOfCode

/**
 * Builds a problem: a built-in code at the severity `codes` gives it, a type's own namespaced code
 * (`gantt/no-tasks`) as a warning. `more` adds a fix, the expected value, a span or related places, or sets
 * another severity.
 */
export const make = (
  code: Problem["code"],
  at: string,
  message: string,
  more?: Omit<Partial<Problem>, "code" | "at" | "message">
): Problem => ({ code, severity: severityOfCode(code), at, message, ...more })

/** A problem whose fix removes what it is at (a rule not honoured or not met); at the whole document, no fix. */
export const removable = (code: Problem["code"], at: string, message: string): Problem =>
  make(code, at, message, at === "" ? {} : { fix: [{ op: "remove", path: at }] })

export const isError = (problem: Problem): boolean => problem.severity === "error"

/** The problems' fixes, concatenated in order. */
export const fixes = (problems: Iterable<Problem>): PatchSchema.Patch =>
  Array.flatMap(Array.fromIterable(problems), (p) => p.fix ?? [])

/** A problem on one line: its code, where it is (`/` for the whole), and its message, line breaks as `; `. */
export const oneLine = (problem: Problem): string => {
  const at = problem.at === "" ? "/" : problem.at
  return `${problem.code} at ${at}: ${String.replace(String.trim(problem.message), /\s*\n\s*/g, "; ")}`
}

const counted = (n: number, word: string): string => `${n} ${word}${n === 1 ? "" : "s"}`

/**
 * Problems on one line: how many errors and warnings, and the first error, else the first warning (`oneLine`);
 * `no problems` when there are neither. Information is not counted.
 */
export const summary = (problems: Iterable<Problem>): string => {
  const all = Array.fromIterable(problems)
  const errors = Array.filter(all, isError)
  const warnings = Array.filter(all, (p) => p.severity === "warning")
  const first = errors[0] ?? warnings[0]
  if (first === undefined) return "no problems"
  return `${counted(errors.length, "error")}, ${counted(warnings.length, "warning")} (first: ${oneLine(first)})`
}

/** Every problem, each on a line of its own (`oneLine`). */
const listed = (problems: ReadonlyArray<Problem>): string => Array.join(Array.map(problems, oneLine), "\n")

// Unbranded `TaggedClass`/`TaggedError` keeps direct `new Invalid(...)` construction and public `.d.ts` shapes clean.
/** The model failed its checks. */
export class Invalid
  extends /*#__PURE__*/ Schema.TaggedClass<Invalid, { readonly "~effect-diagram/doc/Invalid": unique symbol }>()(
    "Invalid",
    {
      problems: /*#__PURE__*/ Schema.NonEmptyArray(Problem)
    }
  )
{
  get message(): string {
    return listed(this.problems)
  }
}

/** Text could not be read (syntax, an unknown keyword). */
export class Unreadable
  extends /*#__PURE__*/ Schema.TaggedClass<Unreadable, { readonly "~effect-diagram/doc/Unreadable": unique symbol }>()(
    "Unreadable",
    {
      problems: /*#__PURE__*/ Schema.NonEmptyArray(Problem)
    }
  )
{
  get message(): string {
    return listed(this.problems)
  }
}

/** Input past `Kernel.Budget`: too many parts, too much text, a layout over its effort cap. */
export class TooLarge
  extends /*#__PURE__*/ Schema.TaggedClass<TooLarge, { readonly "~effect-diagram/doc/TooLarge": unique symbol }>()(
    "TooLarge",
    {
      limit: /*#__PURE__*/ Schema.Literals(["parts", "source", "units"]),
      max: Schema.Int,
      actual: Schema.Int
    }
  )
{
  get message(): string {
    return `${this.actual} ${this.limit}, past the budget of ${this.max}`
  }
}

/**
 * A failure, with a tagged `reason` so `Effect.catchReason("DiagramError", "Invalid", ...)` works and no problem
 * is hidden behind another: its message is its reason's, each problem on a line. Input mistakes are expected, so the
 * error reporter ignores it. Nothing throws.
 */
export class DiagramError extends /*#__PURE__*/ Schema.TaggedError<
  DiagramError,
  { readonly "~effect-diagram/doc/DiagramError": unique symbol }
>()("DiagramError", {
  reason: /*#__PURE__*/ Schema.Union([Invalid, Unreadable, TooLarge])
}) {
  override readonly [ErrorReporter.ignore] = true
  override get message(): string {
    return this.reason.message
  }
  /** What went wrong as problems, whatever the reason: those found, or the one that says which limit was passed. */
  get problems(): Array.NonEmptyReadonlyArray<Problem> {
    const { reason } = this
    return isTooLarge(reason) ? [make("too-large", "", reason.message, { expected: reason.max })] : reason.problems
  }
}

/** Whether a failure's reason is a limit passed, rather than problems found. */
const isTooLarge = /*#__PURE__*/ Data.taggedEnum<DiagramError["reason"]>().$is("TooLarge")

/** The failure that says `problems` (`Invalid`), its reason the first of them first. */
export const invalid = (problems: ReadonlyArray<Problem>): DiagramError => {
  const [first = make("wrong-value", "", "it does not read"), ...rest] = problems
  return new DiagramError({ reason: new Invalid({ problems: [first, ...rest] }) })
}
