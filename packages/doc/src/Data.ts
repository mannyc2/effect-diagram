/**
 * Data files in and out: JSON, JSON5, JSONC, YAML and TOML models through Effect's own parsers
 * (`effect/encoding`), CSV rows for charts, and the line form, a compact text form any type gets from its
 * catalog. The line form costs 1.11x Mermaid's tokens (265 against 239; JSON 552) and an inserted step is 28
 * tokens of line edits against 75 of JSON Patch and 273 to resend Mermaid (d4, measured).
 *
 * Effect 4.2.0 parses all four (`effect/encoding/Json5`, `Jsonc`, `Yaml`, `Toml`; each `parse` returns a `Result`)
 * and writes only YAML (`Yaml.stringify`, a `Result` too), so JSON5 and JSONC are written as JSON and TOML by a
 * writer here. Every format codes the model's encoded side, so the Schema checks what was read.
 *
 * Sources: d3 (`effect/encoding` replaces hand-written parsers), d4 (the line form, from roles in the catalog).
 *
 * @since 1.0.0
 */
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Csv from "effect/encoding/Csv"
import * as Json5 from "effect/encoding/Json5"
import * as Jsonc from "effect/encoding/Jsonc"
import * as Toml from "effect/encoding/Toml"
import * as Yaml from "effect/encoding/Yaml"
import { pipe } from "effect/Function"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as SchemaGetter from "effect/SchemaGetter"
import * as SchemaIssue from "effect/SchemaIssue"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import * as Lines from "./internal/formats/lines.ts"
import * as Prefix from "./internal/formats/prefix.ts"
import * as Check from "./internal/model/check.ts"
import * as Keys from "./internal/model/keys.ts"
import type * as Kernel from "./Kernel.ts"
import * as Part from "./Part.ts"
import type * as Patch from "./Patch.ts"
import * as Problem from "./Problem.ts"

export type Format = "json" | "json5" | "jsonc" | "yaml" | "toml" | "lines"

/** A type's reading of a table (`csv`): header and rows as text in, a model input out, which the Schema checks. */
export interface Table {
  (header: ReadonlyArray<string>, rows: ReadonlyArray<ReadonlyArray<string>>): unknown
}

type Op<A, B> = (a: A) => Result.Result<B, { readonly message: string }>

const stripBom = (s: string): string => (String.startsWith(s, "\uFEFF") ? String.slice(s, 1) : s)
const decodeJson = /*#__PURE__*/ Schema.decodeUnknownResult(/*#__PURE__*/ Schema.fromJsonString(Schema.Unknown))
const readJson: Op<string, unknown> = (s) => decodeJson(stripBom(s))

/**
 * A reader of the first object in JSON text as it streams in: fed each chunk, it answers the value the object so far
 * reads as, when that changed, and nothing for a list, a text or a number that is in no object. An object half written
 * in a list is left for a later chunk, a text still open is given by its whole lines, and what is still open (`open` of
 * them: lists, objects and a text) is closed. An `omitted` warning says that some of the text lies outside the value,
 * be it before the object or after it. Text that does not read gives a `syntax` error with the last value that did, and
 * nothing after it is read.
 *
 * @stability unstable
 */
export const partialJson = () => Prefix.reader(readJson)

const tooLong = (text: string, maxSource = Infinity): Result.Result<never, Problem.DiagramError> | undefined => {
  const max = Math.round(Math.max(0, maxSource))
  if (text.length <= max || Number.isNaN(max)) return undefined
  const reason = new Problem.TooLarge({ limit: "source", max, actual: text.length })
  return Result.fail(new Problem.DiagramError({ reason }))
}

/** A Schema getter from a function that returns a `Result`; a failure is a `syntax` issue. */
const getter = <A, B>(f: Op<A, B>) =>
  SchemaGetter.transformEffect((a: A) => {
    const r = f(a)
    if (Result.isSuccess(r)) return Effect.succeed(r.success)
    return Effect.fail(new SchemaIssue.InvalidValue({ message: r.failure.message, "diagram/code": "syntax" }, a))
  })

const tomlKey = (k: string): string => (/^[A-Za-z0-9_-]+$/.test(k) ? k : Lines.quote(k))

/** A TOML value, inline; TOML has no null. */
const tomlValue = (v: unknown, at: string): Result.Result<string, string> => {
  if (typeof v === "string") return Result.succeed(Lines.quote(v))
  if (typeof v === "boolean") return Result.succeed(globalThis.String(v))
  if (typeof v === "number") {
    const fin = Number.isInteger(v) && !Number.isSafeInteger(v) ? v.toExponential() : globalThis.String(v)
    return Result.succeed(Number.isFinite(v) ? fin : Number.isNaN(v) ? "nan" : v > 0 ? "inf" : "-inf")
  }
  if (Array.isArray(v)) {
    return Result.map(
      Result.all(Array.map(v, (x, i) => tomlValue(x, `${at}/${i}`))),
      (xs) => `[${Array.join(xs, ", ")}]`
    )
  }
  if (Keys.isRec(v)) return Result.map(fields(v, at), (xs) => `{ ${Array.join(xs, ", ")} }`)
  return Result.fail(`TOML has no null (at ${at})`)
}

const fields = (r: Keys.Rec, at: string) =>
  Result.all(
    Array.flatMap(Record.toEntries(r), ([k, v]) =>
      v === undefined ? [] : [Result.map(tomlValue(v, `${at}/${k}`), (s) => `${tomlKey(k)} = ${s}`)])
  )

/** TOML: the plain fields first, then each list of records as an array of tables. */
const toml: Op<unknown, string> = (doc) => {
  type Lines = Result.Result<Array<string>, string>
  const head: Array<Lines> = []
  const tables: Array<Lines> = []
  for (const [k, v] of Record.toEntries(Keys.isRec(doc) ? doc : {})) {
    if (!Array.isArray(v) || v.length === 0 || !Array.every(v, Keys.isRec)) head.push(fields({ [k]: v }, ""))
    else {
      Array.forEach(
        v,
        (e, i) => tables.push(Result.map(fields(e, `/${k}/${i}`), (fs) => ["", `[[${tomlKey(k)}]]`, ...fs]))
      )
    }
  }
  return Result.all([...head, ...tables]).pipe(
    Result.map((xs) => `${String.trimStart(Array.join(Array.flatten(xs), "\n"))}\n`),
    Result.mapError((message) => ({ message }))
  )
}

const PARSE = { json5: Json5.parse, jsonc: Jsonc.parse, yaml: Yaml.parse, toml: Toml.parse }
const PRINT: Partial<Record<Format, Op<unknown, string>>> = { yaml: Yaml.stringify, toml }

const parserOf = <M, E>(diagram: Part.Cataloged<M, E>, format: Format): Op<string, unknown> =>
  format === "json"
    ? readJson
    : format === "lines"
    ? Lines.read(diagram.catalog, diagram.name)
    : (s) => PARSE[format](stripBom(s))

/** A model codec for one text format. */
export const codec = <M, E>(diagram: Part.Cataloged<M, E>, format: Format): Schema.Codec<M, string> => {
  if (format === "json") return Schema.fromJsonString(diagram.schema, { space: 2 })
  const to: Schema.Codec<M, unknown> = diagram.schema
  const print = PRINT[format]
  const encode = format === "lines"
    ? SchemaGetter.transform(printLines(diagram))
    : print
    ? getter(print)
    : SchemaGetter.stringifyJson({ space: 2 })
  return Schema.String.pipe(Schema.decodeTo(to, { decode: getter(parserOf(diagram, format)), encode }))
}

const FORMATS: ReadonlyArray<Format> = ["json", "json5", "jsonc", "yaml", "toml", "lines"]
const isFormat = (s: string): s is Format => Array.some(FORMATS, (f) => f === s)

const LEAD_JS_COMMENT = /^(?:\s+|\/\/[^\r\n]*(?:\r\n?|\n|$)|\/\*[\s\S]*?\*\/)+/
/** A double- or single-quoted string, captured, so a split keeps each at an odd index. */
const STRINGS = /("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')/

/** The format a file name or a text's first characters suggest. */
export const detect = (name: string | undefined, text: string): Format => {
  const named = pipe(
    Option.fromNullishOr(/\.([^./\\]+)$/.exec(name ?? "")?.[1]),
    Option.map((ext) => String.replace(String.toLowerCase(ext), /^yml$/, "yaml")),
    Option.getOrElse(() => "")
  )
  if (isFormat(named)) return named
  const t = String.trimStart(stripBom(text))
  const body = String.replace(t, LEAD_JS_COMMENT, "")
  if (String.startsWith(body, "{")) {
    // Strip string interiors so apostrophes (e.g. "Alice's") or URLs ("http://...") never misclassify JSON.
    const bare = Array.join(
      Array.map(String.split(body, STRINGS), (part, i) => (i % 2 === 0 ? part : part[0] === "'" ? "''" : "\"\"")),
      ""
    )
    if (/'|[{,]\s*[A-Za-z_$][\w$]*\s*:|,\s*[}\]]/.test(bare)) return "json5"
    return body.length !== t.length || /\/[/*]/.test(bare) ? "jsonc" : "json"
  }
  const first = Option.getOrElse(Lines.firstLine(t), () => "")
  if (first === "---" || String.startsWith(first, "--- ") || /^[\w"'-]+\s*:(\s|$)/.test(first)) return "yaml"
  return /^\[\[?[^\]]+\]\]?\s*(?:#.*)?$|^[\w"'-]+\s*=/.test(first) ? "toml" : "lines"
}

const CSV = { ignoreEmptyLines: true, maxRecordSize: Infinity } as const

const csvProblem = (error: Csv.CsvError): Problem.Problem => {
  const line = error.line
  const span = { line, column: 1, endLine: line, endColumn: 1 }
  const message = error.message === "Unterminated quoted field"
    ? `the quote opened on line ${line} is never closed`
    : `line ${line}: ${error.message}`
  return Check.error("syntax", "", message, { span })
}

/**
 * RFC 4180 rows, read by Effect's CSV reader: commas, quotes with `""` inside, CRLF, LF or CR; UTF-8 BOM stripped;
 * rows whose cells are all blank skipped (s4).
 */
const rowsOf = (raw: string): Effect.Effect<Array<Csv.Row>, Problem.Problem> =>
  pipe(
    Stream.succeed(stripBom(raw)),
    Stream.pipeThroughChannel(Csv.decodeString(CSV)),
    Stream.filter((row) => Array.some(row, (x) => String.trim(x) !== "")),
    Stream.runCollect,
    Effect.mapError(csvProblem)
  )

const NUMBER = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i
const THOUSANDS = /^[+-]?\d{1,3}(?:,\d{3})+(?:\.\d+)?$/

const parseCell = (s: string): number | string => {
  const raw = THOUSANDS.test(s) ? String.replace(s, /,/g, "") : NUMBER.test(s) ? s : undefined
  if (raw === undefined) return s
  const n = Number(raw)
  return Number.isFinite(n) ? n : s
}

const unreadable = (problem: Problem.Problem) =>
  new Problem.DiagramError({ reason: new Problem.Unreadable({ problems: [problem] }) })

/**
 * A text in a format read to the document it holds, not checked: what `JSON.parse` is to JSON, so each format's
 * document goes through `Diagram.check`, `problems` or `salvage` as JSON's does, each field's issue at its pointer,
 * where `codec` fails on the whole text at once. A text the format does not read is `Unreadable`, a `syntax` problem.
 */
export const parse = <M, E>(
  diagram: Part.Cataloged<M, E>,
  format: Format,
  options?: { readonly maxSource?: number | undefined }
) =>
(text: string): Result.Result<unknown, Problem.DiagramError> => {
  const over = tooLong(text, options?.maxSource)
  if (over !== undefined) return over
  const r = parserOf(diagram, format)(text)
  if (Result.isSuccess(r)) return Result.succeed(r.success)
  const name = format === "lines" ? "line form" : String.toUpperCase(format)
  return Result.fail(unreadable(Check.error("syntax", "", `the ${name} does not read: ${r.failure.message}`)))
}

/**
 * CSV rows to a chart model: the type's `table` maps them when its rows are not the table's (an XY chart's series
 * are its columns); otherwise columns map to the first collection's fields by header or by `columns`.
 *
 * Needs no service and never waits (one string through Effect's CSV reader), so a host may run it with
 * `Effect.runSync`. A text past `maxSource` fails `TooLarge`, one that is no CSV `Unreadable`, and rows the model's
 * Schema refuses `Invalid`.
 */
export const csv = <M, E>(
  diagram: Part.Cataloged<M, E> & { readonly table?: Option.Option<Table> | undefined },
  options?: {
    readonly columns?: Readonly<Record<string, string>> | undefined
    readonly maxSource?: number | undefined
  }
): (text: string) => Effect.Effect<M, Problem.DiagramError> =>
  Effect.fn("effect-diagram/Data/csv", { captureStackTrace: false })(function*(text: string) {
    const over = tooLong(text, options?.maxSource)
    if (over !== undefined) return yield* Effect.fromResult(over)
    const [head = [], ...rows] = yield* Effect.mapError(rowsOf(text), unreadable)
    const cols = options?.columns
    const header = Array.map(head, (raw) => {
      const h = String.trim(raw)
      return cols === undefined ? h : Option.getOrElse(Record.get(cols, h), () => h)
    })
    const table = diagram.table === undefined ? undefined : Option.getOrUndefined(diagram.table)
    if (table !== undefined) return yield* Effect.fromResult(Check.check(diagram.schema, table(header, rows)))
    const coll = diagram.catalog.collections[0]
    if (!coll) {
      return yield* unreadable(Check.error("unsupported", "", `a ${diagram.name} has no collection for table rows`))
    }
    // Text has no types: a cell that reads as a finite number is one, except in the id and label columns.
    const texts = new Set([coll.id, coll.label])
    const read = Array.map(
      rows,
      (r) =>
        Record.fromEntries(Array.flatMap(header, (h, i): Array<readonly [string, string | number]> => {
          const s = String.trim(r[i] ?? "")
          return h === "" || s === "" ? [] : [[h, texts.has(h) ? s : parseCell(s)]]
        }))
    )
    return yield* Effect.fromResult(Check.check(diagram.schema, { [coll.key]: read }))
  })

/** What a check reads besides the document. */
export interface Checking {
  /** The limits; `maxParts` caps the parts a document may hold. */
  readonly budget?: Partial<Kernel.Limits> | undefined
}

/**
 * Checks a document against a model Schema: the model, or every error at once (`Invalid`), each problem at its
 * id-pointer with a fix where one is safe; past the budget's `maxParts`, `TooLarge`. `Diagram.check` is this.
 */
export const check = <M, E>(
  schema: Schema.Codec<M, E>,
  input: unknown,
  options?: Checking
): Result.Result<M, Problem.DiagramError> => Check.check(schema, input, options?.budget)

/** What `problems` and `inspect` find: every problem, and the model when none is an error. */
export interface Inspected<M> {
  /** The model, when no problem is an error. */
  readonly model: M | undefined
  /** Every problem found, warnings included. */
  readonly problems: ReadonlyArray<Problem.Problem>
}

/**
 * Every problem in a document, warnings included, and the model when none is an error; past `maxParts`, only
 * `too-large`. `reach` is how many edits from a misspelt id a fix looks for the part it meant: by default a third of
 * the id's length.
 */
export const problems = <M, E>(
  schema: Schema.Codec<M, E>,
  input: unknown,
  options?: Checking & { readonly reach?: number | undefined }
): Inspected<M> => Check.problems(schema, input, options?.budget, options?.reach)

/** `problems` for a reader that stops at the part cap: past `maxParts` it fails `TooLarge` and checks no further. */
export const inspect = <M, E>(
  schema: Schema.Codec<M, E>,
  input: unknown,
  options?: Checking & { readonly reach?: number | undefined }
): Result.Result<Inspected<M>, Problem.DiagramError> =>
  Option.match(Check.overParts(Part.catalog(schema), input, options?.budget), {
    onSome: (e) => Result.fail(e),
    onNone: () => Result.succeed(Check.inspect(schema, input, options?.reach))
  })

/**
 * The largest model in a document that decodes: past `maxParts` its first parts in document order, duplicate ids
 * renamed, references that name nothing unset or their holders removed, then each value that still fails dropped, with
 * what holds it only where it must be there; `example` when nothing is left. Every problem found is kept, and `applied`
 * is the patch that made the model. `Diagram.salvage` is this with the type's guide example.
 */
export const salvage = <M, E>(
  schema: Schema.Codec<M, E>,
  input: unknown,
  example: M,
  options?: Checking
): {
  readonly model: M
  readonly applied: Patch.Patch
  readonly problems: ReadonlyArray<Problem.Problem>
} => Check.salvage(schema, input, options?.budget, example)

/** A string as a JSON string, which is also a TOML basic string: control characters escaped, lone surrogates dropped. */
export const quote: (s: string) => string = Lines.quote

/**
 * A document in the line form, not checked: what `codec(diagram, "lines")` writes for a model, written for a document
 * that need not decode (a broken model shown back to its author, a fix written to its file). `parse(diagram, "lines")`
 * reads it back.
 *
 * @stability unstable
 */
export const printLines = <M, E>(diagram: Part.Cataloged<M, E>): (doc: unknown) => string =>
  Lines.print(diagram.catalog, diagram.name)

/**
 * The type a text in the line form names: the first word of its first line that is neither blank nor a `#` comment,
 * when that line reads as the form's header (the word alone, or before a quoted title or a `key=value`). None for a
 * text whose first line is no header, such as Mermaid's `flowchart LR`.
 *
 * @stability unstable
 */
export const linesType: (text: string) => Option.Option<string> = Lines.headerName

/**
 * One line of the line form as its tokens: split at whitespace outside double-quoted strings and outside `[]` and `{}`
 * brackets however deep, so `a "A b" tags=[1, 2]` is three tokens.
 *
 * @stability unstable
 */
export const lineTokens: (line: string) => Array<string> = Lines.tokenize
