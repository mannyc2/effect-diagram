/**
 * The line form (d4), read and printed from a type's catalog. The first line is the type's name, its title quoted,
 * and its other fields as `key=value` (a collection present but empty as `key=[]`). Then one line per part, in
 * collection order: the first collection without ends bare (`draft "Draft" group=work`), the first collection with
 * ends as `from -> to "label"`, any other after its key (`groups work "Work"`). A value is bare when it reads back as
 * the same string, else JSON with no spaces outside its strings. Lines starting `#` are comments. The form holds the
 * model's encoded side exactly, so it round-trips every model. Plain.
 */
import * as Array from "effect/Array"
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

/** What a line is made of: a string, closed or not, spaces, a bracket, or other text. */
const BITS = /"(?:[^"\\]|\\.?)*"?|\s+|[[\]{}]|[^\s"[\]{}]+/gs

/** Splits one line on whitespace outside double-quoted strings and arbitrary-depth `[]`/`{}` brackets. */
export const tokenize = (s: string): Array<string> => {
  const out: Array<string> = []
  let depth = 0
  let apart = true
  for (const [bit] of String.matchAll(s, BITS)) {
    if (/^[[{]/.test(bit)) depth++
    else if (/^[\]}]/.test(bit)) depth = Math.max(0, depth - 1)
    const gap = depth === 0 && /^\s/.test(bit)
    if (!gap) out.push(apart ? bit : `${out.pop() ?? ""}${bit}`)
    apart = gap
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
export const headerName = (text: string): Option.Option<string> =>
  Option.flatMap(firstLine(text), (line) => Option.fromNullishOr(HEADER.exec(line)?.[1]))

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

/** The collections, and the two whose lines need no key: the first with no ends and the first with some. */
const shape = (catalog: Part.Catalog) => {
  const colls = Keys.collsOf(catalog)
  const labelOf = (c: Keys.Coll) => Array.filter(catalog.collections, (o) => o.key === c.key)[0]?.label
  const first = (ends: boolean) => Array.findFirst(colls, (c) => (c.ends !== undefined) === ends)
  return { colls, labelOf, main: first(false), edge: first(true) }
}
/** The fields a line says by their places, at its start: the ends, `from -> to`, or the id. */
const placed = (c: Keys.Coll): ReadonlyArray<string> => c.ends ?? [c.id]

/** One part's line: its ends or its id, its label quoted, its other fields as `key=value`. */
const partLine = (s: ReturnType<typeof shape>, c: Keys.Coll, e: Keys.Rec): string => {
  const at = Array.map(placed(c), (k) => own(e, k))
  const led = Array.every(at, bare) && (c.ends !== undefined || !Array.some(s.colls, (k) => k.key === at[0]))
  const label = s.labelOf(c)
  const said = led ? [...placed(c)] : []
  const out = led ? [Array.join(Array.map(at, globalThis.String), " -> ")] : []
  // A part labelled by its id (a slice by its label) is written once, as its id, when that is bare.
  if (label !== undefined && !said.includes(label) && typeof own(e, label) === "string") {
    out.push(json(own(e, label)))
    said.push(label)
  }
  for (const [k, v] of Record.toEntries(e)) if (!said.includes(k) && v !== undefined) out.push(`${k}=${token(v)}`)
  const keyless = out.length > 0 && (Option.contains(s.main, c) || (led && Option.contains(s.edge, c)))
  return Array.join(keyless ? out : [c.key, ...out], " ")
}

/** Prints a model's encoded form. */
export const print = (catalog: Part.Catalog, name: string) => (doc: unknown): string => {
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
  return `${Array.join(out, "\n")}\n`
}

/** Reads the line form into a model's encoded form, or the lines it cannot read. */
export const read =
  (catalog: Part.Catalog, name: string) =>
  (text: string): Result.Result<Record<string, unknown>, { readonly message: string }> => {
    const s = shape(catalog)
    const doc: Record<string, unknown> = {}
    const problems: Array<string> = []
    let headed = false
    Array.forEach(String.split(text, /\r\n?|\n/), (raw, i) => {
      const fail = (message: string) => void problems.push(`line ${i + 1}: ${message}`)
      const fields = (e: Record<string, unknown>, label: string | undefined, said: ReadonlyArray<string>) => {
        for (const t of said) {
          const [, named, given = t] = FIELD.exec(t) ?? []
          const key = named ?? (String.startsWith(t, "\"") && label !== undefined && !Record.has(e, label) ? label : "")
          const v = value(given)
          if (key === "") fail(`${t} is not a quoted label or a key=value`)
          else if (Result.isFailure(v)) fail(`${key} does not read: ${v.failure.message}`)
          else set(e, key, v.success)
        }
      }
      const t = tokenize(String.trim(raw))
      const [first, second] = t
      if (first === undefined || String.startsWith(first, "#")) return
      if (!headed) {
        headed = true
        if (first !== name) fail(`the first line names the type, ${name}`)
        return fields(doc, "title", t.slice(1))
      }
      const keyed = second === "->" ? Option.none() : Array.findFirst(s.colls, (c) => c.key === first)
      const found = Option.orElse(keyed, () => second === "->" ? s.edge : s.main)
      if (Option.isNone(found)) return fail(`no collection takes ${String.trim(raw)}`)
      const c = found.value
      const rest = Option.isSome(keyed) ? t.slice(1) : t
      const joined = c.ends !== undefined && rest[1] === "->"
      if (joined && (rest[2] === undefined || String.startsWith(rest[2], "\"") || FIELD.test(rest[2]))) {
        return fail("missing edge target after ->")
      }
      const led = joined || (c.ends === undefined && BARE.test(rest[0] ?? ""))
      const e: Record<string, unknown> = {}
      if (led) Array.forEach(placed(c), (k, n) => set(e, k, rest[2 * n]))
      fields(e, s.labelOf(c), rest.slice(joined ? 3 : led ? 1 : 0))
      const list = own(doc, c.key)
      if (Array.isArray(list)) list.push(e)
      else set(doc, c.key, [e])
    })
    if (!headed) problems.push(`line 1: expected header naming the type, ${name}`)
    return problems.length === 0 ? Result.succeed(doc) : Result.fail({ message: Array.join(problems, "; ") })
  }
