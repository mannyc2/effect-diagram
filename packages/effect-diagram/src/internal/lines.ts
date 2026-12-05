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
const ESCAPES: Readonly<Record<string, string>> = { "\\": "\\\\", "\"": "\\\"", "\n": "\\n", "\r": "\\r", "\t": "\\t" }
// oxlint-disable-next-line no-control-regex -- JSON/TOML control chars must be escaped
const CTRL = /[\\"\x00-\x1f\u2028\u2029]/g

/** A JSON string; also a TOML basic string (`Data`'s writer quotes with it). */
export const quote = (s: string): string =>
  `"${s.replace(CTRL, (c) => ESCAPES[c] ?? `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`)}"`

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

const partHead = (s: ReturnType<typeof shape>, c: Keys.Coll, e: Keys.Rec): [Array<string>, Array<string>] => {
  if (c.ends !== undefined) {
    const [a, b] = [e[c.ends[0]], e[c.ends[1]]]
    return bare(a) && bare(b) ? [[a, "->", b], [...c.ends]] : [[], []]
  }
  const id = e[c.id]
  return bare(id) && !s.colls.some((k) => k.key === id) ? [[id], [c.id]] : [[], []]
}

/** One part's line: its ends or its id, its label quoted, its other fields as `key=value`. */
const partLine = (s: ReturnType<typeof shape>, c: Keys.Coll, e: Keys.Rec): string => {
  const [out, used] = partHead(s, c, e)
  const ends = used.length === 2
  const label = s.labels.get(c.key)
  if (label !== undefined && typeof e[label] === "string") {
    // A part labelled by its id (a slice by its label) is written once, as its id, when that is bare.
    if (used.length !== 1 || label !== c.id) out.push(quote(e[label]))
    used.push(label)
  }
  for (const [k, v] of Object.entries(e)) if (!used.includes(k) && v !== undefined) out.push(`${k}=${token(v)}`)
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
    const fields = (toks: Array<string>, label: string | undefined, line: number, e: Record<string, unknown>) => {
      for (const tok of toks) {
        const field = FIELD.exec(tok)
        const key = field?.[1] ?? (tok.startsWith("\"") && label !== undefined && !(label in e) ? label : undefined)
        const v = value(field?.[2] ?? tok)
        if (key === undefined) problems.push(`line ${line}: ${tok} is not a quoted label or a key=value`)
        else if (Result.isFailure(v)) problems.push(`line ${line}: ${key} does not read: ${v.failure.message}`)
        else e[key] = v.success
      }
    }
    text.split(/\r?\n/).forEach((raw, i) => {
      const t = tokens(raw.trim())
      if (t.length === 0 || t[0]?.startsWith("#") === true) return
      if (header) {
        header = false
        if (t[0] !== name) problems.push(`line ${i + 1}: the first line names the type, ${name}`)
        return fields(t.slice(1), "title", i + 1, doc)
      }
      const keyed = t[1] !== "->" ? s.colls.find((c) => c.key === t[0]) : undefined
      const c = t[1] === "->" ? s.edge : keyed ?? s.main
      if (c === undefined) return void problems.push(`line ${i + 1}: no collection takes ${raw.trim()}`)
      const rest = keyed !== undefined ? t.slice(1) : t
      const e: Record<string, unknown> = {}
      let k = 0
      if (c.ends !== undefined && rest[1] === "->") [e[c.ends[0]], e[c.ends[1]], k] = [rest[0], rest[2], 3]
      else if (c.ends === undefined && BARE.test(rest[0] ?? "")) [e[c.id], k] = [rest[0], 1]
      fields(rest.slice(k), s.labels.get(c.key), i + 1, e)
      const list = doc[c.key]
      if (Array.isArray(list)) list.push(e)
      else doc[c.key] = [e]
    })
    return problems.length === 0 ? Result.succeed(doc) : Result.fail({ message: problems.join("; ") })
  }
