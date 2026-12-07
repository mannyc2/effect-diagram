/**
 * The line form (d4), read and printed from a type's catalog. The first line is the type's name, its title quoted,
 * and its other fields as `key=value` (a collection present but empty as `key=[]`). Then one line per part, in
 * collection order: the first collection without ends bare (`draft "Draft" group=work`), the first collection with
 * ends as `from -> to "label"`, any other after its key (`groups work "Work"`). A value is bare when it reads back as
 * the same string, else JSON with no spaces outside its strings. Lines starting `#` are comments. The form holds the
 * model's encoded side exactly, so it round-trips every model. Plain.
 */
import * as Result from "effect/Result"
import type * as Part from "../../Part.ts"
import * as Keys from "../model/keys.ts"

const BARE = /^[A-Za-z_][\w.-]*$/
const FIELD = /^([A-Za-z_$][\w$-]*)=([\s\S]*)$/
const HEADER = /^([\w-]+)(?:\s*$|\s+(?:"|[A-Za-z_$][\w$-]*=))/
const NUMBER = /^-?(?:\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|Infinity)$|^NaN$/
const ESCAPES: Readonly<Record<string, string>> = { "\\": "\\\\", "\"": "\\\"", "\n": "\\n", "\r": "\\r", "\t": "\\t" }
// oxlint-disable-next-line no-control-regex -- JSON/TOML control chars and DEL must be escaped; lone surrogates stripped
const CTRL = /[\uD800-\uDBFF][\uDC00-\uDFFF]|[\\"\x00-\x1f\x7f\uD800-\uDFFF\u2028\u2029]/g

const set = (o: Record<string, unknown>, k: string, v: unknown): void => {
  if (k === "__proto__") Object.defineProperty(o, k, { value: v, writable: true, enumerable: true, configurable: true })
  else o[k] = v
}
const own = (o: Keys.Rec, k: string): unknown => (Object.hasOwn(o, k) ? o[k] : undefined)

/** A JSON string; also a TOML basic string (`Data`'s writer quotes with it). Strips lone UTF-16 surrogates. */
export const quote = (s: string): string =>
  `"${
    s.replace(CTRL, (c) => {
      if (c.length === 2) return c
      const k = c.charCodeAt(0)
      if (k >= 0xd800 && k <= 0xdfff) return ""
      return (Object.hasOwn(ESCAPES, c) ? ESCAPES[c] : undefined) ?? `\\u${k.toString(16).padStart(4, "0")}`
    })
  }"`

/** Splits one line on whitespace outside double-quoted strings and arbitrary-depth `[]`/`{}` brackets. */
export const tokenize = (s: string): Array<string> => {
  const out: Array<string> = []
  let i = 0
  while (i < s.length) {
    while (i < s.length && /\s/.test(s[i] ?? "")) i++
    if (i >= s.length) break
    const start = i
    let quoted = false, escaped = false, depth = 0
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
    out.push(s.slice(start, i))
  }
  return out
}

/** First non-blank, non-`#` line's type name when it matches a line-form header (name, optional title or `k=v`). */
export const headerName = (text: string): string | undefined => {
  for (const raw of text.split(/\r\n?|\n/)) {
    const line = raw.trim()
    if (line === "" || line.startsWith("#")) continue
    return HEADER.exec(line)?.[1]
  }
  return undefined
}

const bare = (v: unknown): v is string =>
  typeof v === "string" && BARE.test(v) && !/^(?:true|false|null|NaN|Infinity)$/.test(v)

/** JSON with no spaces outside its strings; a number JSON cannot hold is null there. */
const json = (v: unknown): string => {
  if (typeof v === "string") return quote(v)
  if (typeof v === "boolean" || Number.isFinite(v)) return String(v)
  if (Array.isArray(v)) return `[${v.map(json).join(",")}]`
  if (!Keys.isRec(v)) return "null"
  return `{${Object.entries(v).flatMap(([k, x]) => (x === undefined ? [] : [`${quote(k)}:${json(x)}`])).join(",")}}`
}

const token = (v: unknown): string => (bare(v) ? v : typeof v === "number" ? String(v) : json(v))

const value = (t: string): Result.Result<unknown, { readonly message: string }> =>
  /^["[{]/.test(t)
    ? Result.try({
      // @effect-diagnostics-next-line globalJson:off -- plain module wrapped in Result.try (avoids 4.1 KB Jsonc)
      try: () => JSON.parse(t),
      catch: (e) => ({ message: e instanceof Error ? e.message : String(e) })
    })
    : Result.succeed(NUMBER.test(t) ? Number(t) : t === "true" ? true : t === "false" ? false : t === "null" ? null : t)

const shape = (catalog: Part.Catalog) => {
  const colls = Keys.collsOf(catalog)
  const labels = new Map(catalog.collections.map((c) => [c.key, c.label]))
  return { colls, labels, main: colls.find((c) => !c.ends), edge: colls.find((c) => c.ends) }
}

/** One part's line: its ends or its id, its label quoted, its other fields as `key=value`. */
const partLine = (s: ReturnType<typeof shape>, c: Keys.Coll, e: Keys.Rec): string => {
  const [from, to] = c.ends ?? ["", ""]
  const [a, b] = [own(e, from), own(e, to)]
  const ends = Boolean(c.ends && bare(a) && bare(b))
  const id = own(e, c.id)
  const named = !c.ends && bare(id) && !s.colls.some((k) => k.key === id)
  const [out, used] = ends ? [[String(a), "->", String(b)], [from, to]] : named ? [[String(id)], [c.id]] : [[], []]
  const label = s.labels.get(c.key)
  const labelVal = label ? own(e, label) : undefined
  if (label && typeof labelVal === "string") {
    // A part labelled by its id (a slice by its label) is written once, as its id, when that is bare.
    if (!named || label !== c.id) out.push(quote(labelVal))
    used.push(label)
  }
  for (const [k, v] of Object.entries(e)) if (!used.includes(k) && v !== undefined) out.push(`${k}=${token(v)}`)
  return (out.length > 0 && (c === s.main || (c === s.edge && ends)) ? out : [c.key, ...out]).join(" ")
}

/** Prints a model's encoded form. */
export const print = (catalog: Part.Catalog, name: string) => (doc: unknown): Result.Result<string, never> => {
  const s = shape(catalog)
  const rec = Keys.isRec(doc) ? doc : {}
  const title = own(rec, "title")
  const head = [name, ...(typeof title === "string" ? [quote(title)] : [])]
  for (const [k, v] of Object.entries(rec)) {
    const listed = s.colls.some((c) => c.key === k) && Array.isArray(v) && v.length > 0
    if (v !== undefined && !listed && !(k === "title" && typeof v === "string")) head.push(`${k}=${token(v)}`)
  }
  const out = [head.join(" ")]
  for (const c of s.colls) for (const e of Keys.elementsOf(rec, c.key)) out.push(partLine(s, c, Keys.isRec(e) ? e : {}))
  return Result.succeed(`${out.join("\n")}\n`)
}

/** Reads the line form into a model's encoded form, or the lines it cannot read. */
export const read =
  (catalog: Part.Catalog, name: string, options?: { readonly maxSource?: number | undefined }) =>
  (text: string): Result.Result<Record<string, unknown>, { readonly message: string }> => {
    const cap = options?.maxSource
    if (cap !== undefined && Number.isFinite(cap)) {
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
        const key = field?.[1] ?? (tok.startsWith("\"") && label !== undefined && !Object.hasOwn(e, label)
          ? label
          : undefined)
        const v = value(field?.[2] ?? tok)
        if (!key) problems.push(`line ${line}: ${tok} is not a quoted label or a key=value`)
        else if (Result.isFailure(v)) problems.push(`line ${line}: ${key} does not read: ${v.failure.message}`)
        else set(e, key, v.success)
      }
    }
    text.split(/\r\n?|\n/).forEach((raw, i) => {
      const t = tokenize(raw.trim())
      if (t.length === 0 || t[0]?.startsWith("#")) return
      if (header) {
        header = false
        if (t[0] !== name) problems.push(`line ${i + 1}: the first line names the type, ${name}`)
        return fields(t.slice(1), "title", i + 1, doc)
      }
      const keyed = t[1] !== "->" ? s.colls.find((c) => c.key === t[0]) : undefined
      const c = t[1] === "->" ? s.edge : keyed ?? s.main
      if (!c) return void problems.push(`line ${i + 1}: no collection takes ${raw.trim()}`)
      const rest = keyed ? t.slice(1) : t
      const e: Record<string, unknown> = {}
      let k = 0
      if (c.ends && rest[1] === "->") {
        const target = rest[2]
        if (target === undefined || target.startsWith("\"") || FIELD.test(target)) {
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
    return problems.length === 0 ? Result.succeed(doc) : Result.fail({ message: problems.join("; ") })
  }
