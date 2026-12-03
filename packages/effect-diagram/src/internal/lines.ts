/**
 * The line form (d4), read and printed from a type's catalog. The first line is the type's name, its title quoted,
 * and its other fields as `key=value` (a collection present but empty as `key=[]`). Then one line per part, in
 * collection order: the first collection without ends bare (`draft "Draft" group=work`), the first collection with
 * ends as `from -> to "label"`, any other after its key (`groups work "Work"`). A value is bare when it reads back as
 * the same string, else JSON with no spaces outside its strings. Lines starting `#` are comments. The form holds the
 * model's encoded side exactly, so it round-trips every model. Plain.
 */
import * as Jsonc from "effect/encoding/Jsonc"
import * as Result from "effect/Result"
import type * as Part from "../Part.ts"
import * as Keys from "./keys.ts"

const BARE = /^[A-Za-z_][\w.-]*$/
const NUMBER = /^-?(?:\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|Infinity)$|^NaN$/
const FIELD = /^([A-Za-z_$][\w$-]*)=([\s\S]*)$/
const RESERVED: ReadonlyArray<string> = ["true", "false", "null", "NaN", "Infinity"]
const ESCAPES: Readonly<Record<string, string>> = { "\\": "\\\\", "\"": "\\\"", "\n": "\\n", "\r": "\\r", "\t": "\\t" }

/** A JSON string; also a TOML basic string (`Data`'s writer quotes with it). */
export const quote = (s: string): string => {
  let out = "\""
  for (const c of s) {
    const code = c.charCodeAt(0)
    const control = code < 0x20 || code === 0x2028 || code === 0x2029
    out += ESCAPES[c] ?? (control ? `\\u${code.toString(16).padStart(4, "0")}` : c)
  }
  return `${out}"`
}

const bare = (v: unknown): v is string => typeof v === "string" && BARE.test(v) && !RESERVED.includes(v)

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
    ? Jsonc.parse(t)
    : Result.succeed(NUMBER.test(t) ? Number(t) : t === "true" ? true : t === "false" ? false : t === "null" ? null : t)

/** A line's tokens: spaces split it, except inside quotes and brackets (one level deep, then inside quotes only). */
const tokens = (line: string): Array<string> =>
  line.match(/(?:"(?:[^"\\]|\\.)*"|\[(?:"(?:[^"\\]|\\.)*"|[^\]"])*\]|\{(?:"(?:[^"\\]|\\.)*"|[^}"])*\}|\S)+/g) ?? []

const shape = (catalog: Part.Catalog) => {
  const colls = Keys.collsOf(catalog)
  const labels = new Map(catalog.collections.map((c) => [c.key, c.label]))
  return { colls, labels, main: colls.find((c) => c.ends === undefined), edge: colls.find((c) => c.ends !== undefined) }
}

/** One part's line: its ends or its id, its label quoted, its other fields as `key=value`. */
const partLine = (s: ReturnType<typeof shape>, c: Keys.Coll, e: Keys.Rec): string => {
  const [from = "", to = "", label] = [...(c.ends ?? ["", ""]), s.labels.get(c.key)]
  const ends = c.ends !== undefined && bare(e[from]) && bare(e[to])
  const named = c.ends === undefined && bare(e[c.id]) && !s.colls.some((k) => k.key === e[c.id])
  const text = label === undefined ? undefined : e[label]
  const out = ends ? [String(e[from]), "->", String(e[to])] : named ? [String(e[c.id])] : []
  // A part labelled by its id (a slice by its label) is written once, as its id, when that is bare.
  if (typeof text === "string" && !(named && label === c.id)) out.push(quote(text))
  const used = new Set([...(ends ? [from, to] : named ? [c.id] : []), typeof text === "string" ? label : undefined])
  for (const [k, v] of Object.entries(e)) if (!used.has(k) && v !== undefined) out.push(`${k}=${token(v)}`)
  return (out.length > 0 && (c === s.main || (c === s.edge && ends)) ? out : [c.key, ...out]).join(" ")
}

/** Prints a model's encoded form. */
export const print = (catalog: Part.Catalog, name: string) => (doc: unknown): Result.Result<string, never> => {
  const s = shape(catalog)
  const rec = Keys.isRec(doc) ? doc : {}
  const head = [name, ...(typeof rec["title"] === "string" ? [quote(rec["title"])] : [])]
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
  (catalog: Part.Catalog, name: string) => (text: string): Result.Result<unknown, { readonly message: string }> => {
    const s = shape(catalog)
    const doc: Record<string, unknown> = {}
    const problems: Array<string> = []
    let header = true
    text.split(/\r?\n/).forEach((raw, i) => {
      const t = tokens(raw.trim())
      if (t.length === 0 || t[0]?.startsWith("#") === true) return
      const keyed = t[1] !== "->" ? s.colls.find((c) => c.key === t[0]) : undefined
      const c = header ? undefined : t[1] === "->" ? s.edge : keyed ?? s.main
      const rest = header || keyed !== undefined ? t.slice(1) : t
      if (header && t[0] !== name) problems.push(`line ${i + 1}: the first line names the type, ${name}`)
      if (!header && c === undefined) return void problems.push(`line ${i + 1}: no collection takes ${raw.trim()}`)
      const e: Record<string, unknown> = {}
      const [from = "", to = ""] = c?.ends ?? []
      let k = 0
      if (c?.ends !== undefined && rest[1] === "->") [e[from], e[to], k] = [rest[0], rest[2], 3]
      else if (c !== undefined && c.ends === undefined && BARE.test(rest[0] ?? "")) [e[c.id], k] = [rest[0], 1]
      const label = header ? "title" : s.labels.get(c?.key ?? "")
      for (const tok of rest.slice(k)) {
        const field = FIELD.exec(tok)
        const key = field?.[1] ?? (tok.startsWith("\"") && label !== undefined && !(label in e) ? label : undefined)
        const v = value(field?.[2] ?? tok)
        if (key === undefined) problems.push(`line ${i + 1}: ${tok} is not a quoted label or a key=value`)
        else if (Result.isFailure(v)) problems.push(`line ${i + 1}: ${key} does not read: ${v.failure.message}`)
        else e[key] = v.success
      }
      const list = c === undefined ? undefined : doc[c.key]
      if (c === undefined) Object.assign(doc, e)
      else if (Array.isArray(list)) list.push(e)
      else doc[c.key] = [e]
      header = false
    })
    return problems.length === 0 ? Result.succeed(doc) : Result.fail({ message: problems.join("; ") })
  }
