/**
 * The line form (d4), read and printed from a type's catalog. The first line is the type's name, its title quoted,
 * and its other fields as `key=value` (a collection present but empty as `key=[]`). Then one line per part, in
 * collection order: the first collection without ends bare (`draft "Draft" group=work`), the first collection with
 * ends as `from -> to "label"`, any other after its key (`groups work "Work"`). A value is bare when it reads back as
 * the same string, else JSON with no spaces outside its strings. Lines starting `#` are comments. The form holds the
 * model's encoded side exactly, so it round-trips every model. Plain.
 */
import * as Array from "effect/Array"
import { pipe } from "effect/Function"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as String from "effect/String"
import type * as Part from "../../Part.ts"
import * as Keys from "../model/keys.ts"

const BARE = /^[A-Za-z_][\w.-]*$/
const FIELD = /^([A-Za-z_$][\w$-]*)=([\s\S]*)$/
const HEADER = /^([\w-]+)(?:\s*$|\s+(?:"|[A-Za-z_$][\w$-]*=))/
const NUMBER = /^-?(?:\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|Infinity)$|^NaN$/
const ESCAPES: Readonly<Record<string, string>> = { "\\": "\\\\", "\"": "\\\"", "\n": "\\n", "\r": "\\r", "\t": "\\t" }
// The characters `quote` escapes, captured, so a split keeps each at an odd index. Control chars and DEL are
// escaped as JSON and TOML need; lone surrogates are dropped.
// oxlint-disable-next-line no-control-regex -- the control characters are what it finds
const CTRL = /([\uD800-\uDBFF][\uDC00-\uDFFF]|[\\"\x00-\x1f\x7f\uD800-\uDFFF\u2028\u2029])/

const set = (o: Record<string, unknown>, k: string, v: unknown): void => {
  if (k === "__proto__") Object.defineProperty(o, k, { value: v, writable: true, enumerable: true, configurable: true })
  else o[k] = v
}
const own = (o: Keys.Rec, k: string): unknown => (Record.has(o, k) ? o[k] : undefined)

/** What `quote` writes for one match of `CTRL`: a surrogate pair as it is, a lone surrogate as nothing, else escaped. */
const escaped = (c: string): string => {
  if (c.length === 2) return c
  const k = Option.getOrElse(String.charCodeAt(c, 0), () => 0)
  if (Number.between(k, { minimum: 55296, maximum: 57343 })) return ""
  return Option.getOrElse(Record.get(ESCAPES, c), () => `\\u${String.padStart(k.toString(16), 4, "0")}`)
}

/** A JSON string; also a TOML basic string (`Data`'s writer quotes with it). Strips lone UTF-16 surrogates. */
export const quote = (s: string): string =>
  `"${Array.join(Array.map(String.split(s, CTRL), (part, i) => (i % 2 === 0 ? part : escaped(part))), "")}"`

/** Splits one line on whitespace outside double-quoted strings and arbitrary-depth `[]`/`{}` brackets. */
export const tokenize = (s: string): Array<string> => {
  const out: Array<string> = []
  let i = 0
  while (i < s.length) {
    while (i < s.length && /\s/.test(s[i] ?? "")) i++
    if (i >= s.length) break
    const start = i
    let quoted = false
    let escaped = false
    let depth = 0
    while (i < s.length) {
      const c = s[i] ?? ""
      if (quoted) {
        if (escaped) escaped = false
        else if (c === "\\") escaped = true
        else if (c === "\"") quoted = false
      } else if (c === "\"") quoted = true
      else if (c === "[" || c === "{") depth++
      else if ((c === "]" || c === "}") && depth > 0) depth--
      else if (depth === 0 && /\s/.test(c)) break
      i++
    }
    out.push(String.slice(s, start, i))
  }
  return out
}

/** The first line that is neither blank nor a `#` comment, trimmed. */
export const firstLine = (text: string): Option.Option<string> =>
  Array.findFirst(String.split(text, /\r\n?|\n/), (raw) => {
    const line = String.trim(raw)
    return line === "" || String.startsWith(line, "#") ? Option.none() : Option.some(line)
  })

/** First non-blank, non-`#` line's type name when it matches a line-form header (name, optional title or `k=v`). */
export const headerName = (text: string): string | undefined =>
  pipe(firstLine(text), Option.flatMap((line) => Option.fromNullishOr(HEADER.exec(line)?.[1])), Option.getOrUndefined)

const bare = (v: unknown): v is string =>
  typeof v === "string" && BARE.test(v) && !/^(?:true|false|null|NaN|Infinity)$/.test(v)

/** JSON with no spaces outside its strings; a number JSON cannot hold is null there. */
const json = (v: unknown): string => {
  if (typeof v === "string") return quote(v)
  if (typeof v === "boolean" || globalThis.Number.isFinite(v)) return globalThis.String(v)
  if (Array.isArray(v)) return `[${Array.join(Array.map(v, json), ",")}]`
  if (!Keys.isRec(v)) return "null"
  const fields = Array.flatMap(Record.toEntries(v), ([k, x]) => (x === undefined ? [] : [`${quote(k)}:${json(x)}`]))
  return `{${Array.join(fields, ",")}}`
}

const token = (v: unknown): string => (bare(v) ? v : typeof v === "number" ? globalThis.String(v) : json(v))

const value = (t: string): Result.Result<unknown, { readonly message: string }> =>
  /^["[{]/.test(t)
    ? Result.try({
      // @effect-diagnostics-next-line globalJson:off -- plain module wrapped in Result.try (avoids 4.1 KB Jsonc)
      try: () => JSON.parse(t),
      catch: (e) => ({ message: Keys.errorMessage(e) })
    })
    : Result.succeed(
      NUMBER.test(t) ? globalThis.Number(t) : t === "true" ? true : t === "false" ? false : t === "null" ? null : t
    )

const shape = (catalog: Part.Catalog) => {
  const colls = Keys.collsOf(catalog)
  const labels = new Map(Array.map(catalog.collections, (c): readonly [string, string | undefined] => [c.key, c.label]))
  return {
    colls,
    labels,
    main: Array.findFirst(colls, (c) => c.ends === undefined),
    edge: Array.findFirst(colls, (c) => c.ends !== undefined)
  }
}

/** One part's line: its ends or its id, its label quoted, its other fields as `key=value`. */
const partLine = (s: ReturnType<typeof shape>, c: Keys.Coll, e: Keys.Rec): string => {
  const [from, to] = c.ends ?? ["", ""]
  const a = own(e, from)
  const b = own(e, to)
  const ends = Boolean(c.ends && bare(a) && bare(b))
  const id = own(e, c.id)
  const named = !c.ends && bare(id) && !Array.some(s.colls, (k) => k.key === id)
  const [out, used] = ends
    ? [[globalThis.String(a), "->", globalThis.String(b)], [from, to]]
    : named
    ? [[globalThis.String(id)], [c.id]]
    : [[], []]
  const label = s.labels.get(c.key)
  const labelVal = label ? own(e, label) : undefined
  if (label && typeof labelVal === "string") {
    // A part labelled by its id (a slice by its label) is written once, as its id, when that is bare.
    if (!named || label !== c.id) out.push(quote(labelVal))
    used.push(label)
  }
  for (const [k, v] of Record.toEntries(e)) if (!used.includes(k) && v !== undefined) out.push(`${k}=${token(v)}`)
  const bareLine = Option.contains(s.main, c) || (ends && Option.contains(s.edge, c))
  return Array.join(out.length > 0 && bareLine ? out : [c.key, ...out], " ")
}

/** Prints a model's encoded form. */
export const print = (catalog: Part.Catalog, name: string) => (doc: unknown): Result.Result<string, never> => {
  const s = shape(catalog)
  const rec = Keys.isRec(doc) ? doc : {}
  const title = own(rec, "title")
  const head = [name, ...(typeof title === "string" ? [quote(title)] : [])]
  for (const [k, v] of Record.toEntries(rec)) {
    const listed = Array.some(s.colls, (c) => c.key === k) && Array.isArray(v) && v.length > 0
    if (v !== undefined && !listed && !(k === "title" && typeof v === "string")) head.push(`${k}=${token(v)}`)
  }
  const out = [Array.join(head, " ")]
  for (const c of s.colls) for (const e of Keys.elementsOf(rec, c.key)) out.push(partLine(s, c, Keys.isRec(e) ? e : {}))
  return Result.succeed(`${Array.join(out, "\n")}\n`)
}

/** Reads the line form into a model's encoded form, or the lines it cannot read. */
export const read =
  (catalog: Part.Catalog, name: string, options?: { readonly maxSource?: number | undefined }) =>
  (text: string): Result.Result<Record<string, unknown>, { readonly message: string }> => {
    const cap = options?.maxSource
    if (cap !== undefined && globalThis.Number.isFinite(cap)) {
      const max = Math.round(Math.max(0, cap))
      if (text.length > max) return Result.fail({ message: `${text.length} source, past the budget of ${max}` })
    }
    const s = shape(catalog)
    const doc: Record<string, unknown> = {}
    const problems: Array<string> = []
    let header = true
    const fields = (toks: Array<string>, label: string | undefined, line: number, e: Record<string, unknown>) => {
      for (const tok of toks) {
        const field = FIELD.exec(tok)
        const key = field?.[1] ?? (String.startsWith(tok, "\"") && label !== undefined && !Record.has(e, label)
          ? label
          : undefined)
        const v = value(field?.[2] ?? tok)
        if (!key) problems.push(`line ${line}: ${tok} is not a quoted label or a key=value`)
        else if (Result.isFailure(v)) problems.push(`line ${line}: ${key} does not read: ${v.failure.message}`)
        else set(e, key, v.success)
      }
    }
    Array.forEach(String.split(text, /\r\n?|\n/), (raw, i) => {
      const t = tokenize(String.trim(raw))
      const first = t[0]
      if (first === undefined || String.startsWith(first, "#")) return
      if (header) {
        header = false
        if (first !== name) problems.push(`line ${i + 1}: the first line names the type, ${name}`)
        return fields(t.slice(1), "title", i + 1, doc)
      }
      const keyed = t[1] !== "->" ? Array.findFirst(s.colls, (c) => c.key === first) : Option.none()
      const found = t[1] === "->" ? s.edge : Option.orElse(keyed, () => s.main)
      if (Option.isNone(found)) return void problems.push(`line ${i + 1}: no collection takes ${String.trim(raw)}`)
      const c = found.value
      const rest = Option.isSome(keyed) ? t.slice(1) : t
      const e: Record<string, unknown> = {}
      let k = 0
      if (c.ends && rest[1] === "->") {
        const target = rest[2]
        if (target === undefined || String.startsWith(target, "\"") || FIELD.test(target)) {
          return void problems.push(`line ${i + 1}: missing edge target after ->`)
        }
        set(e, c.ends[0], rest[0])
        set(e, c.ends[1], target)
        k = 3
      } else if (!c.ends && BARE.test(rest[0] ?? "")) {
        set(e, c.id, rest[0])
        k = 1
      }
      fields(rest.slice(k), s.labels.get(c.key), i + 1, e)
      const list = own(doc, c.key)
      if (Array.isArray(list)) list.push(e)
      else set(doc, c.key, [e])
    })
    if (header) problems.push(`line 1: expected header naming the type, ${name}`)
    return problems.length === 0 ? Result.succeed(doc) : Result.fail({ message: Array.join(problems, "; ") })
  }
