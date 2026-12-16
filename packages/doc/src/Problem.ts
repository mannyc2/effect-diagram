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
import * as ErrorReporter from "effect/ErrorReporter"
import type * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as Keys from "./internal/model/keys.ts"
import * as PatchSchema from "./internal/model/patch.ts"
import * as Plain from "./internal/model/problem.ts"
import { type Code, CODES, Problem, type Severity } from "./internal/model/problem.ts"

export { CodeSchema, Problem, Severity, Span } from "./internal/model/problem.ts"
export type { Code } from "./internal/model/problem.ts"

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
  const severity = Plain.severityOf(code)
  return fix === undefined ? { code, severity, summary } : { code, severity, summary, fix }
})

/** A built-in code's severity, as `codes` lists it. */
export const severityOf: (code: Code) => Severity = Plain.severityOf

/**
 * Builds a problem: a built-in code at the severity `codes` gives it, a type's own namespaced code
 * (`gantt/no-tasks`) as a warning. `more` adds a fix, the expected value, a span or related places, or sets
 * another severity.
 */
export const make: (
  code: Problem["code"],
  at: string,
  message: string,
  more?: Omit<Partial<Problem>, "code" | "at" | "message">
) => Problem = Plain.problem

/** A problem whose fix removes what it is at (a rule not honoured or not met); at the whole document, no fix. */
export const removable: (code: Problem["code"], at: string, message: string) => Problem = Plain.removable

/**
 * The candidate nearest `name` within `most` edits, by default its reach (a third of its length, at least one, and
 * fewer than its letters, so none for a one-letter name), for a fix that names what was meant: a far name is a guess,
 * not a fix. Ties go to the first candidate; `avoid` loses them.
 */
export const suggest: (
  name: string,
  candidates: Iterable<string>,
  options?: { readonly avoid?: string | undefined; readonly most?: number | undefined }
) => Option.Option<string> = Keys.suggest

export const isError = (problem: Problem): boolean => problem.severity === "error"

/** The problems' fixes, concatenated in order. */
export const fixes = (problems: Iterable<Problem>): PatchSchema.Patch =>
  Array.flatMap(Array.fromIterable(problems), (p) => p.fix ?? [])

// Unbranded `TaggedClass`/`TaggedError` keeps direct `new Invalid(...)` construction and public `.d.ts` shapes clean.
/** The model failed its checks. */
export class Invalid
  extends /*#__PURE__*/ Schema.TaggedClass<Invalid, { readonly "~effect-diagram/doc/Invalid": unique symbol }>()(
    "Invalid",
    {
      problems: /*#__PURE__*/ Schema.NonEmptyArray(Problem)
    }
  )
{}

/** Text could not be read (syntax, an unknown keyword). */
export class Unreadable
  extends /*#__PURE__*/ Schema.TaggedClass<Unreadable, { readonly "~effect-diagram/doc/Unreadable": unique symbol }>()(
    "Unreadable",
    {
      problems: /*#__PURE__*/ Schema.NonEmptyArray(Problem)
    }
  )
{}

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
{}

/**
 * A failure, with a tagged `reason` so `Effect.catchReason("DiagramError", "Invalid", ...)` works and no problem
 * is hidden behind another. Input mistakes are expected, so the error reporter ignores it. Nothing throws.
 */
export class DiagramError extends /*#__PURE__*/ Schema.TaggedError<
  DiagramError,
  { readonly "~effect-diagram/doc/DiagramError": unique symbol }
>()("DiagramError", {
  reason: /*#__PURE__*/ Schema.Union([Invalid, Unreadable, TooLarge])
}) {
  override readonly [ErrorReporter.ignore] = true
}
