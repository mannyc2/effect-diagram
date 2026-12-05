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
import type * as Diagram from "./Diagram.ts"
import * as Check from "./internal/check.ts"
import * as Keys from "./internal/keys.ts"
import * as Lines from "./internal/lines.ts"
import * as Problem from "./Problem.ts"

export type Format = "json" | "json5" | "jsonc" | "yaml" | "toml" | "lines"

type Parse = (text: string) => Result.Result<unknown, { readonly message: string }>

/** A Schema getter from a function that returns a `Result`; a failure is a `syntax` issue. */
const getter = <A, B>(f: (a: A) => Result.Result<B, { readonly message: string }>) =>
  SchemaGetter.transformEffect((a: A) => {
    const r = f(a)
    if (Result.isSuccess(r)) return Effect.succeed(r.success)
    return Effect.fail(new SchemaIssue.InvalidValue({ message: r.failure.message, "diagram/code": "syntax" }, a))
  })

const tomlKey = (k: string): string => (/^[A-Za-z0-9_-]+$/.test(k) ? k : Lines.quote(k))

/** A TOML value, inline; TOML has no null. */
const tomlValue = (v: unknown, at: string): string => {
  if (typeof v === "string") return Lines.quote(v)
  if (typeof v === "boolean") return String(v)
  if (typeof v === "number" && !Number.isFinite(v)) return Number.isNaN(v) ? "nan" : v > 0 ? "inf" : "-inf"
  if (typeof v === "number") return Number.isInteger(v) && !Number.isSafeInteger(v) ? v.toExponential() : String(v)
  if (Array.isArray(v)) return `[${v.map((x, i) => tomlValue(x, `${at}/${i}`)).join(", ")}]`
  if (Keys.isRec(v)) return `{ ${fields(v, at).join(", ")} }`
  throw new Error(`TOML has no null (at ${at})`)
}

const fields = (r: Keys.Rec, at: string): Array<string> =>
  Object.entries(r).flatMap(([k, v]) => (v === undefined ? [] : [`${tomlKey(k)} = ${tomlValue(v, `${at}/${k}`)}`]))

/** TOML: the plain fields first, then each list of records as an array of tables. */
const toml = (doc: unknown): Result.Result<string, { readonly message: string }> => {
  const [head, tables]: [Array<string>, Array<string>] = [[], []]
  try {
    for (const [k, v] of Object.entries(Keys.isRec(doc) ? doc : {})) {
      if (!Array.isArray(v) || v.length === 0 || !v.every(Keys.isRec)) head.push(...fields({ [k]: v }, ""))
      else v.forEach((e, i) => tables.push("", `[[${tomlKey(k)}]]`, ...fields(e, `/${k}/${i}`)))
    }
  } catch (e) {
    return Result.fail({ message: e instanceof Error ? e.message : String(e) })
  }
  return Result.succeed(`${[...head, ...tables].join("\n").trimStart()}\n`)
}

const PARSE: Readonly<Record<"json5" | "jsonc" | "yaml" | "toml", Parse>> = {
  json5: Json5.parse,
  jsonc: Jsonc.parse,
  yaml: Yaml.parse,
  toml: Toml.parse
}

/** A model codec for one text format. */
export const codec = <M, E>(diagram: Diagram.Diagram<M, E>, format: Format): Schema.Codec<M, string> => {
  if (format === "json") return Schema.fromJsonString(diagram, { space: 2 })
  const to: Schema.Codec<M, unknown> = diagram
  const parse = format === "lines" ? Lines.read(diagram.catalog, diagram.name) : PARSE[format]
  const print = format === "lines" ? Lines.print(diagram.catalog, diagram.name) : format === "toml" ? toml : undefined
  const encode = format === "yaml" ? getter((doc: unknown) => Yaml.stringify(doc)) : print && getter(print)
  return Schema.String.pipe(
    Schema.decodeTo(to, { decode: getter(parse), encode: encode ?? SchemaGetter.stringifyJson({ space: 2 }) })
  )
}

const FORMATS: ReadonlyArray<string> = ["json", "json5", "jsonc", "yaml", "toml", "lines"]
const isFormat = (s: string): s is Format => FORMATS.includes(s)

/** The format a file name or a text's first characters suggest. */
export const detect = (name: string | undefined, text: string): Format => {
  const named = /\.([^./\\]+)$/.exec(name ?? "")?.[1]?.toLowerCase().replace(/^yml$/, "yaml") ?? ""
  if (isFormat(named)) return named
  const t = text.trimStart()
  const first = t.split("\n", 1)[0] ?? ""
  if (t.startsWith("{") && /'|[{,]\s*[A-Za-z_$][\w$]*\s*:|,\s*[}\]]/.test(t)) return "json5"
  if (t.startsWith("{")) return /^\s*\/[/*]/m.test(t) ? "jsonc" : "json"
  if (t.startsWith("---") || /^[\w"'-]+\s*:(\s|$)/.test(first)) return "yaml"
  return /^\[\[?[^\]]+\]\]?\s*$|^[\w"'-]+\s*=/.test(first) ? "toml" : "lines"
}

const CELL = /[ \t]*(?:"((?:[^"]|"")*)"[ \t]*|([^,\r\n]*))(,|\r\n|\n|\r|$)/y

/** RFC 4180 rows: commas, quotes with `""` inside, CRLF or LF; blank lines skipped (s4). */
const rowsOf = (text: string): Result.Result<Array<Array<string>>, Problem.Problem> => {
  const rows: Array<Array<string>> = []
  let row: Array<string> = []
  for (let at = 0; at < text.length;) {
    CELL.lastIndex = at
    const m = CELL.exec(text)
    if (m === null || m[2]?.trimStart().startsWith("\"") === true) {
      const line = text.slice(0, at).split("\n").length
      const span = { line, column: 1, endLine: line, endColumn: 1 }
      return Result.fail(Check.error("syntax", "", `the quote opened on line ${line} is never closed`, { span }))
    }
    row.push(m[1] === undefined ? m[2] ?? "" : m[1].replace(/""/g, "\""))
    at = m[3] === "" ? text.length : CELL.lastIndex
    if (m[3] === ",") continue
    if (row.some((x) => x.trim() !== "")) rows.push(row)
    row = []
  }
  return Result.succeed(rows)
}

const NUMBER = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i

const unreadable = (problem: Problem.Problem) =>
  Result.fail(new Problem.DiagramError({ reason: new Problem.Unreadable({ problems: [problem] }) }))

/**
 * A text in a format read to the document it holds, not checked: what `JSON.parse` is to JSON, so each format's
 * document goes through `Diagram.check`, `problems` or `salvage` as JSON's does, each field's issue at its pointer,
 * where `codec` fails on the whole text at once. A text the format does not read is `Unreadable`, a `syntax` problem.
 */
export const parse =
  <M, E>(diagram: Diagram.Diagram<M, E>, format: Format) =>
  (text: string): Result.Result<unknown, Problem.DiagramError> => {
    const read: Parse = format === "json"
      ? Schema.decodeUnknownResult(Schema.fromJsonString(Schema.Unknown))
      : format === "lines"
      ? Lines.read(diagram.catalog, diagram.name)
      : PARSE[format]
    const r = read(text)
    if (Result.isSuccess(r)) return Result.succeed(r.success)
    const name = format === "lines" ? "line form" : format.toUpperCase()
    return unreadable(Check.error("syntax", "", `the ${name} does not read: ${r.failure.message}`))
  }

/**
 * CSV rows to a chart model: the type's `table` maps them when its rows are not the table's (an XY chart's series
 * are its columns); otherwise columns map to the first collection's fields by header or by `columns`.
 */
export const csv = <M, E>(
  diagram: Diagram.Diagram<M, E>,
  options?: { readonly columns?: Readonly<Record<string, string>> | undefined }
) =>
(text: string): Result.Result<M, Problem.DiagramError> => {
  const parsed = rowsOf(text)
  if (Result.isFailure(parsed)) return unreadable(parsed.failure)
  const [head = [], ...rows] = parsed.success
  const header = head.map((h) => options?.columns?.[h.trim()] ?? h.trim())
  if (diagram.table !== undefined) return Check.check(diagram, diagram.table(header, rows))
  const coll = diagram.catalog.collections[0]
  if (coll === undefined) {
    return unreadable(Check.error("unsupported", "", `a ${diagram.name} has no collection for table rows`))
  }
  // Text has no types: a cell that reads as a number is one, except in the id and label columns.
  const texts = new Set([coll.id, coll.label])
  const cellOf = (h: string, raw: string): unknown => {
    const cell = raw.trim().replace(/,/g, "")
    return !texts.has(h) && NUMBER.test(cell) ? Number(cell) : raw.trim()
  }
  return Check.check(diagram, {
    [coll.key]: rows.map((r) =>
      Object.fromEntries(
        header.flatMap((h, i) => (h === "" || (r[i] ?? "").trim() === "" ? [] : [[h, cellOf(h, r[i] ?? "")]]))
      )
    )
  })
}
