/**
 * What a check says is wrong with a diagram: a problem, with what is wrong, why it matters, its fix and where it is,
 * and `InvalidDiagram`, the error a diagram fails with when its problems keep it from being drawn. `fromIssue` gives
 * the problems of a value a Schema doesn't decode, a key it doesn't name with the keys it does.
 *
 * @since 0.1.0
 */
import { Array, JsonPointer, Option, Order, Predicate, Schema, SchemaIssue } from "effect"

export { messageOf } from "../internal/Thrown.ts"

/**
 * How bad a problem is: an error keeps the diagram from being drawn, a warning doesn't.
 *
 * @stability stable
 * @category schemas
 * @since 0.1.0
 */
export const Severity = Schema.Literals(["error", "warning"])
export type Severity = typeof Severity.Type

/**
 * A fix that is one edit, as a JSON Patch operation (RFC 6902) of the three Effect's `JsonPatch` applies: add a
 * value at a JSON pointer, such as `/columns/0/cards/2/priority`, remove the value there, or replace it. An op
 * outside the three, such as `move`, fails to decode with the three listed.
 *
 * @stability stable
 * @category schemas
 * @since 0.1.0
 */
export const Edit = Schema.Union([
  Schema.Struct({ op: Schema.Literal("add"), path: Schema.String, value: Schema.Json }),
  Schema.Struct({ op: Schema.Literal("remove"), path: Schema.String }),
  Schema.Struct({ op: Schema.Literal("replace"), path: Schema.String, value: Schema.Json })
]).annotate({
  description: "One edit to the model as a JSON Patch operation: add, remove or replace, at a JSON pointer",
  expected: `an edit whose op is "add", "remove" or "replace"`
})
export type Edit = typeof Edit.Type

/**
 * Where in a text a problem is: its line and column, counting from 1, and the line itself.
 *
 * @stability stable
 * @category schemas
 * @since 0.1.0
 */
export const At = Schema.Struct({
  line: Schema.Int,
  column: Schema.Int,
  source: Schema.String.annotate({ description: "The text of the line the problem is on" })
})
export type At = typeof At.Type

/**
 * One thing a check finds wrong with a diagram: its code, how bad it is, the path of the part it's about, what is
 * wrong, why it matters and the fix, with the edit that makes it and where it is in the text, where it has them.
 *
 * @stability stable
 * @category schemas
 * @since 0.1.0
 */
export const Problem = Schema.Struct({
  code: Schema.String,
  severity: Severity,
  path: Schema.String,
  what: Schema.String,
  why: Schema.String,
  fix: Schema.String,
  change: Schema.optional(Edit),
  at: Schema.optional(At.annotate({ description: "Where the problem is in the text the diagram was read from" }))
})
export type Problem = typeof Problem.Type

/**
 * A problem from its fields: an error unless it says it's a warning, about the whole diagram unless it names a path,
 * and with the edit that makes its fix and where it is in the text, where it has them.
 *
 * @stability stable
 * @category constructors
 * @since 0.1.0
 */
export const make = (fields: Readonly<{
  code: string
  severity?: Severity | undefined
  path?: string | undefined
  what: string
  why: string
  fix: string
  change?: Edit | undefined
  at?: At | undefined
}>): Problem => ({
  code: fields.code,
  severity: fields.severity ?? "error",
  path: fields.path ?? "",
  what: fields.what,
  why: fields.why,
  fix: fields.fix,
  ...(fields.change === undefined ? {} : { change: fields.change }),
  ...(fields.at === undefined ? {} : { at: fields.at })
})

/**
 * The problem a `Format.LoadError` is, for a caller that answers with problems: what didn't load, and to try again. The
 * command line, the contract's handlers and a page that loads its kinds or types on first use word it so.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const notLoaded = (error: Readonly<{ message: string }>): Problem => make({
  code: "not-loaded",
  what: error.message,
  why: "The text can't be read as a diagram until it's fixed",
  fix: "Try again, or load it before reading"
})

const atOf = (at: At | undefined): string => (at === undefined ? "" : ` (line ${at.line}, column ${at.column})`)

/**
 * A problem as one line: its path, where it is in the text, what is wrong, why, and the fix.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const format = (problem: Problem): string =>
  `${problem.path}${atOf(problem.at)}: ${problem.what}. ${problem.why}. Fix: ${problem.fix}`

/**
 * The problem with the line it's on written under it and a caret under its column, as a terminal shows it.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const formatWithSource = (problem: Problem): string => {
  const at = problem.at
  if (at === undefined) return format(problem)
  const gutter = `${at.line} | `
  return `${format(problem)}\n${gutter}${at.source}\n${" ".repeat(gutter.length + Math.max(0, at.column - 1))}^`
}

/**
 * Where an offset into a text falls: its line and column, counting from 1, and that line.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const atOffset = (text: string, offset: number): At => {
  const before = text.slice(0, Math.max(0, offset))
  const line = before.split("\n").length
  const start = before.lastIndexOf("\n") + 1
  const end = text.indexOf("\n", start)
  return { line, column: offset - start + 1, source: text.slice(start, end === -1 ? text.length : end) }
}

/**
 * Where a line falls, counting from 1, at its first column that isn't a space.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const atLine = (text: string, line: number): At => {
  const source = text.split("\n")[line - 1] ?? ""
  return { line, column: source.length - source.trimStart().length + 1, source }
}

/**
 * The problems that keep a diagram from being drawn.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const errors = (problems: ReadonlyArray<Problem>): ReadonlyArray<Problem> =>
  problems.filter((problem) => problem.severity === "error")

/**
 * The problems a diagram can be drawn with.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const warnings = (problems: ReadonlyArray<Problem>): ReadonlyArray<Problem> =>
  problems.filter((problem) => problem.severity === "warning")

/**
 * The error a diagram fails with when its problems keep it from being drawn, its message each problem on a line.
 *
 * @stability stable
 * @category errors
 * @since 0.1.0
 */
export class InvalidDiagram extends Schema.TaggedError<InvalidDiagram, { readonly brand: unique symbol }>()("InvalidDiagram", {
  problems: Schema.Array(Problem)
}) {
  override get message(): string {
    return this.problems.map(format).join("\n")
  }
}

const distance = (a: string, b: string): number => {
  const row = Array.makeBy(b.length + 1, (index) => index)
  for (let i = 1; i <= a.length; i++) {
    let diagonal = row[0] ?? 0
    row[0] = i
    for (let j = 1; j <= b.length; j++) {
      const above = row[j] ?? 0
      row[j] = Math.min(above + 1, (row[j - 1] ?? 0) + 1, diagonal + (a[i - 1] === b[j - 1] ? 0 : 1))
      diagonal = above
    }
  }
  return row[b.length] ?? 0
}

type Near = Readonly<{ choice: string; edits: number; written: number }>

/** Fewer edits ignoring case first, then fewer as written. */
const nearer: Order.Order<Near> = Order.combine(
  Order.mapInput(Order.Number, (near: Near) => near.edits),
  Order.mapInput(Order.Number, (near: Near) => near.written)
)

/**
 * The name a name that names nothing was most likely meant to be: the choice fewest edits from it, ignoring case,
 * where that is at most a third of its letters, or two, and fewer than the longer of the two has, so it keeps a
 * letter of it. Of two as near ignoring case, the one nearer as written is nearer. None where none is near, or
 * where two names are as near as each other: then the spelling doesn't say which was meant.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const closest = (wanted: string, choices: ReadonlyArray<string>): Option.Option<string> => {
  const most = Math.max(2, Math.floor(wanted.length / 3))
  const near = Array.dedupe(choices).flatMap((choice): ReadonlyArray<Near> => {
    const edits = distance(wanted.toLowerCase(), choice.toLowerCase())
    return edits <= most && edits < Math.max(wanted.length, choice.length) ? [{ choice, edits, written: distance(wanted, choice) }] : []
  })
  const [first, second] = Array.sort(near, nearer)
  return first === undefined || (second !== undefined && nearer(first, second) === 0) ? Option.none() : Option.some(first.choice)
}

/**
 * Names as a fix lists them, each in quotes and backticks, such as `"a"`, `"b"`, or none yet where there are none.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const quoted = (values: ReadonlyArray<string>): string =>
  values.length === 0 ? "none yet" : values.map((value) => `\`"${value}"\``).join(", ")

/**
 * A path into a value: its keys, and the places of its items in lists.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Path = ReadonlyArray<string | number>

/**
 * A path as a problem names it: `["columns", 0, "cards"]` is `columns[0].cards`.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const pathOf = (path: Path): string =>
  path.reduce<string>((text, key) => (typeof key === "number" ? `${text}[${key}]` : text === "" ? key : `${text}.${key}`), "")

/**
 * The steps of a path a problem names: `columns[0].cards` is columns, 0 and cards.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const stepsOf = (path: string): Path =>
  Array.fromIterable(path.matchAll(/([^.[\]]+)|\[(\d+)\]/g)).map((match) => (match[2] === undefined ? (match[1] ?? "") : Number(match[2])))

const pointerOf = (path: string | Path): string =>
  (typeof path === "string" ? stepsOf(path) : path).map((step) => `/${JsonPointer.escapeToken(String(step))}`).join("")

/**
 * A value as JSON writes it, which an edit holds: a key set to undefined is left out, and undefined is null.
 *
 * @stability stable
 * @category constructors
 * @since 0.1.0
 */
export const json = (value: unknown): Schema.Json => JSON.parse(JSON.stringify(value ?? null))

/**
 * The edit that sets the value at a path, its steps or a problem's text: an `add`, which takes a key a record has
 * or lacks, at a record's key, and a `replace` at a list's place. The value is a part of a model, written as JSON
 * writes it, so a key set to undefined is left out.
 *
 * @stability stable
 * @category constructors
 * @since 0.1.0
 */
export const set = (path: string | Path, value: unknown): Edit => {
  const steps = typeof path === "string" ? stepsOf(path) : path
  return { op: typeof steps.at(-1) === "number" ? "replace" : "add", path: pointerOf(steps), value: json(value) }
}

/**
 * The edit that removes the value at a path, its steps or a problem's text.
 *
 * @stability stable
 * @category constructors
 * @since 0.1.0
 */
export const remove = (path: string | Path): Edit => ({ op: "remove", path: pointerOf(path) })

// A Standard Schema issue's path may write a segment as `{ key }`.
const segmentsOf = (path: ReadonlyArray<unknown>): Path =>
  path.map((segment) => {
    const key = Predicate.hasProperty(segment, "key") ? segment.key : segment
    return typeof key === "number" ? key : String(key)
  })

/** The keys of the record a key it doesn't name was written in. */
const keysOf = (issue: SchemaIssue.UnexpectedKey): ReadonlyArray<string> =>
  issue.ast._tag === "Objects" ? issue.ast.propertySignatures.map((signature) => String(signature.name)) : []

// One formatter for every decode: an issue's message is Schema's own but a key the Schema doesn't name, whose message
// lists the keys of the record it was written in.
const formatter = SchemaIssue.makeFormatterStandardSchemaV1({
  leafHook: (issue) => {
    const keys = issue._tag === "UnexpectedKey" ? keysOf(issue) : []
    return keys.length === 0 ? SchemaIssue.defaultLeafHook(issue) : `The record has no such key: its keys are ${quoted(keys)}`
  }
})

/** What an issue that carries problems holds: their words as its message, and the problems themselves. */
type Carrying = Readonly<{ message: string; problems: ReadonlyArray<Problem> }>

/**
 * The annotations of an issue that carries problems, as a codec's reader or writer fails with its own, so
 * `fromIssue` gives them back as they were, each with its line and column.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const carrying = (problems: ReadonlyArray<Problem>): Carrying => ({ message: problems.map(format).join("\n"), problems })

const isProblems = Schema.is(Schema.Array(Problem))

/** Walks a Schema issue tree with its current path, passing each leaf issue to `visit`. */
const walkIssue = (issue: SchemaIssue.Issue, path: Path, visit: (leaf: SchemaIssue.Issue, path: Path) => void): void => {
  switch (issue._tag) {
    case "Pointer":
      walkIssue(issue.issue, [...path, ...segmentsOf(issue.path)], visit)
      return
    case "Filter":
    case "Encoding":
      walkIssue(issue.issue, path, visit)
      return
    case "Composite":
    case "AnyOf":
      for (const each of issue.issues) walkIssue(each, path, visit)
      return
    default:
      visit(issue, path)
  }
}

/**
 * The problems of a value a Schema doesn't decode, one at each issue's path. A key the Schema doesn't name is the
 * problem `unknown-key`, its words listing the keys of the record it was written in and its fix the nearest of them;
 * an issue that carries problems, as a Mermaid codec's reader and writer fail with theirs (`carrying`), gives those
 * back as they were; any other is `shape`, with the why and the fix a caller gives. `at` says where a path is in the text the value was
 * read from. Decode with `onExcessProperty: "error"`, or Schema drops a key it doesn't name, and `errors: "all"` for
 * every problem at once.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const fromIssue = (
  issue: SchemaIssue.Issue,
  about?: Readonly<{ why?: string | undefined; fix?: string | undefined; at?: ((path: Path) => At | undefined) | undefined }>
): ReadonlyArray<Problem> => {
  const keys = new Map<string, ReadonlyArray<string>>()
  const own = new Map<string, ReadonlyArray<Problem>>()
  walkIssue(issue, [], (leaf, path) => {
    if (leaf._tag === "UnexpectedKey") {
      const names = keysOf(leaf)
      if (names.length > 0) keys.set(pathOf(path), names)
    } else if (leaf._tag === "InvalidValue" || leaf._tag === "Forbidden") {
      const problems = leaf.annotations?.["problems"]
      if (isProblems(problems)) own.set(pathOf(path), problems)
    }
  })
  return formatter(issue).issues.flatMap((each): ReadonlyArray<Problem> => {
    const segments = segmentsOf(each.path ?? [])
    const path = pathOf(segments)
    const problems = own.get(path)
    if (problems !== undefined) return problems
    const at = about?.at?.(segments)
    const names = keys.get(path)
    const key = segments.at(-1)
    const fix = names === undefined
      ? about?.fix ?? "Compare it with the Schema"
      : Option.match(closest(String(key), names), { onNone: () => `Name one of ${quoted(names)}`, onSome: (near) => `Change the key to \`"${near}"\`` })
    return [make({
      code: names === undefined ? "shape" : "unknown-key",
      path,
      what: each.message,
      why: about?.why ?? "The value doesn't match its Schema",
      fix,
      ...(at === undefined ? {} : { at })
    })]
  })
}
