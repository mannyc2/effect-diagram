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
import * as Effect from "effect/Effect"
import * as Json5 from "effect/encoding/Json5"
import * as Jsonc from "effect/encoding/Jsonc"
import * as Toml from "effect/encoding/Toml"
import * as Yaml from "effect/encoding/Yaml"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as SchemaGetter from "effect/SchemaGetter"
import * as SchemaIssue from "effect/SchemaIssue"
import * as Lines from "./internal/formats/lines.ts"
import * as Check from "./internal/model/check.ts"
import * as Keys from "./internal/model/keys.ts"
import type * as Part from "./Part.ts"
import * as Problem from "./Problem.ts"

export type Format = "json" | "json5" | "jsonc" | "yaml" | "toml" | "lines"

/** A type's reading of a table (`csv`): header and rows as text in, a model input out, which the Schema checks. */
export interface Table {
  (header: ReadonlyArray<string>, rows: ReadonlyArray<ReadonlyArray<string>>): unknown
}

type Op<A, B> = (a: A) => Result.Result<B, { readonly message: string }>

const stripBom = (s: string): string => (s.startsWith("\uFEFF") ? s.slice(1) : s)
const decodeJson = /*#__PURE__*/ Schema.decodeUnknownResult(/*#__PURE__*/ Schema.fromJsonString(Schema.Unknown))
const readJson: Op<string, unknown> = (s) => decodeJson(stripBom(s))

const tooLong = (
  text: string,
  maxSource: number | undefined
): Result.Result<never, Problem.DiagramError> | undefined => {
  if (maxSource === undefined || !Number.isFinite(maxSource)) return undefined
  const max = Math.round(Math.max(0, maxSource))
  return text.length > max
    ? Result.fail(
      new Problem.DiagramError({ reason: new Problem.TooLarge({ limit: "source", max, actual: text.length }) })
    )
    : undefined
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
  if (typeof v === "boolean") return Result.succeed(String(v))
  if (typeof v === "number") {
    const fin = Number.isInteger(v) && !Number.isSafeInteger(v) ? v.toExponential() : String(v)
    return Result.succeed(Number.isFinite(v) ? fin : Number.isNaN(v) ? "nan" : v > 0 ? "inf" : "-inf")
  }
  if (Array.isArray(v)) {
    return Result.map(Result.all(v.map((x, i) => tomlValue(x, `${at}/${i}`))), (xs) => `[${xs.join(", ")}]`)
  }
  if (Keys.isRec(v)) return Result.map(fields(v, at), (xs) => `{ ${xs.join(", ")} }`)
  return Result.fail(`TOML has no null (at ${at})`)
}

const fields = (r: Keys.Rec, at: string) =>
  Result.all(
    Object.entries(r).flatMap(([k, v]) =>
      v === undefined ? [] : [Result.map(tomlValue(v, `${at}/${k}`), (s) => `${tomlKey(k)} = ${s}`)]
    )
  )

/** TOML: the plain fields first, then each list of records as an array of tables. */
const toml: Op<unknown, string> = (doc) => {
  type Lines = Result.Result<Array<string>, string>
  const head: Array<Lines> = []
  const tables: Array<Lines> = []
  for (const [k, v] of Object.entries(Keys.isRec(doc) ? doc : {})) {
    if (!Array.isArray(v) || v.length === 0 || !v.every(Keys.isRec)) head.push(fields({ [k]: v }, ""))
    else v.forEach((e, i) => tables.push(Result.map(fields(e, `/${k}/${i}`), (fs) => ["", `[[${tomlKey(k)}]]`, ...fs])))
  }
  return Result.all([...head, ...tables]).pipe(
    Result.map((xs) => `${xs.flat().join("\n").trimStart()}\n`),
    Result.mapError((message) => ({ message }))
  )
}

const PARSE = { json5: Json5.parse, jsonc: Jsonc.parse, yaml: Yaml.parse, toml: Toml.parse }
const PRINT: Partial<Record<Format, Op<unknown, string>>> = { yaml: Yaml.stringify, toml }

const parserOf = <M, E>(
  diagram: Part.Cataloged<M, E>,
  format: Format,
  maxSource?: number | undefined
): Op<string, unknown> =>
  format === "json"
    ? readJson
    : format === "lines"
    ? Lines.read(diagram.catalog, diagram.name, { maxSource })
    : (s) => PARSE[format](stripBom(s))

/** A model codec for one text format. */
export const codec = <M, E>(diagram: Part.Cataloged<M, E>, format: Format): Schema.Codec<M, string> => {
  if (format === "json") return Schema.fromJsonString(diagram, { space: 2 })
  const to: Schema.Codec<M, unknown> = diagram
  const print = format === "lines" ? Lines.print(diagram.catalog, diagram.name) : PRINT[format]
  const encode = print ? getter(print) : SchemaGetter.stringifyJson({ space: 2 })
  return Schema.String.pipe(Schema.decodeTo(to, { decode: getter(parserOf(diagram, format)), encode }))
}

const isFormat = (s: string): s is Format => s === "json" || s === "lines" || Object.hasOwn(PARSE, s)

const LEAD_JS_COMMENT = /^(?:\s+|\/\/[^\r\n]*(?:\r\n?|\n|$)|\/\*[\s\S]*?\*\/)+/
const STRINGS = /"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g

/** The format a file name or a text's first characters suggest. */
export const detect = (name: string | undefined, text: string): Format => {
  const named = /\.([^./\\]+)$/.exec(name ?? "")?.[1]?.toLowerCase().replace(/^yml$/, "yaml") ?? ""
  if (isFormat(named)) return named
  const t = stripBom(text).trimStart()
  const body = t.replace(LEAD_JS_COMMENT, "")
  if (body.startsWith("{")) {
    // Strip string interiors so apostrophes (e.g. "Alice's") or URLs ("http://...") never misclassify JSON.
    const bare = body.replace(STRINGS, (m) => (m[0] === "'" ? "''" : "\"\""))
    if (/'|[{,]\s*[A-Za-z_$][\w$]*\s*:|,\s*[}\]]/.test(bare)) return "json5"
    return body.length !== t.length || /\/[/*]/.test(bare) ? "jsonc" : "json"
  }
  const first = t.split(/\r\n?|\n/).map((l) => l.trim()).find((l) => l !== "" && !l.startsWith("#")) ?? ""
  if (first === "---" || first.startsWith("--- ") || /^[\w"'-]+\s*:(\s|$)/.test(first)) return "yaml"
  return /^\[\[?[^\]]+\]\]?\s*(?:#.*)?$|^[\w"'-]+\s*=/.test(first) ? "toml" : "lines"
}

const CELL = /[ \t]*(?:"((?:[^"]|"")*)"[ \t]*|([^,\r\n]*))(,|\r\n|\n|\r|$)/y

/** RFC 4180 rows: commas, quotes with `""` inside, CRLF, LF or CR; UTF-8 BOM stripped; blank lines skipped (s4). */
const rowsOf = (raw: string): Result.Result<Array<Array<string>>, Problem.Problem> => {
  const text = stripBom(raw)
  const rows: Array<Array<string>> = []
  let row: Array<string> = []
  for (let at = 0; at < text.length;) {
    CELL.lastIndex = at
    const m = CELL.exec(text)
    if (m === null || m[2]?.trimStart().startsWith("\"") === true) {
      const line = text.slice(0, at).split(/\r\n?|\n/).length
      const span = { line, column: 1, endLine: line, endColumn: 1 }
      return Result.fail(Check.error("syntax", "", `the quote opened on line ${line} is never closed`, { span }))
    }
    row.push(m[1] === undefined ? m[2] ?? "" : m[1].replace(/""/g, "\""))
    at = m[3] === "" ? text.length : CELL.lastIndex
    if (m[3] === ",") {
      if (at === text.length) row.push("")
      else continue
    }
    if (row.some((x) => x.trim() !== "")) rows.push(row)
    row = []
  }
  return Result.succeed(rows)
}

const NUMBER = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i
const THOUSANDS = /^[+-]?\d{1,3}(?:,\d{3})+(?:\.\d+)?$/

const parseCell = (s: string): number | string => {
  const raw = THOUSANDS.test(s) ? s.replace(/,/g, "") : NUMBER.test(s) ? s : undefined
  if (raw === undefined) return s
  const n = Number(raw)
  return Number.isFinite(n) ? n : s
}

const unreadable = (problem: Problem.Problem) =>
  Result.fail(new Problem.DiagramError({ reason: new Problem.Unreadable({ problems: [problem] }) }))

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
  const r = parserOf(diagram, format, options?.maxSource)(text)
  if (Result.isSuccess(r)) return Result.succeed(r.success)
  const name = format === "lines" ? "line form" : format.toUpperCase()
  return unreadable(Check.error("syntax", "", `the ${name} does not read: ${r.failure.message}`))
}

/**
 * CSV rows to a chart model: the type's `table` maps them when its rows are not the table's (an XY chart's series
 * are its columns); otherwise columns map to the first collection's fields by header or by `columns`.
 */
export const csv = <M, E>(
  diagram: Part.Cataloged<M, E> & { readonly table?: Table | undefined },
  options?: {
    readonly columns?: Readonly<Record<string, string>> | undefined
    readonly maxSource?: number | undefined
  }
) =>
(text: string): Result.Result<M, Problem.DiagramError> => {
  const over = tooLong(text, options?.maxSource)
  if (over !== undefined) return over
  const parsed = rowsOf(text)
  if (Result.isFailure(parsed)) return unreadable(parsed.failure)
  const [head = [], ...rows] = parsed.success
  const cols = options?.columns
  const header = head.map((raw) => {
    const h = raw.trim()
    return cols !== undefined && Object.hasOwn(cols, h) ? cols[h] ?? h : h
  })
  if (diagram.table !== undefined) return Check.check(diagram, diagram.table(header, rows))
  const coll = diagram.catalog.collections[0]
  if (!coll) return unreadable(Check.error("unsupported", "", `a ${diagram.name} has no collection for table rows`))
  // Text has no types: a cell that reads as a finite number is one, except in the id and label columns.
  const texts = new Set([coll.id, coll.label])
  return Check.check(diagram, {
    [coll.key]: rows.map((r) =>
      Object.fromEntries(header.flatMap((h, i) => {
        const s = (r[i] ?? "").trim()
        return h === "" || s === "" ? [] : [[h, texts.has(h) ? s : parseCell(s)]]
      }))
    )
  })
}
