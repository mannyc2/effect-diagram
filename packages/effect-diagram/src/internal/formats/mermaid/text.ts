/**
 * Shared text, safe entity decoding (S4), quoting, decimal formatting, slugging, grouping and diagnostic helpers.
 */
import type * as Grammar from "../../../Grammar.ts"
import * as Problem from "../../../Problem.ts"

/** `T` with its fields writable: a grammar's state while it reads. */
export type Mut<T> = { -readonly [K in keyof T]: T[K] }
/** An unset field of type `T`, for a state's initializer: `{ title: opt<string>() }`. */
export const opt = <T>(): T | undefined => undefined
/** A writable array of `T`, for a state's initializer. */
export const arr = <T>(...xs: Array<T>): Array<T> => xs

const ENTITIES: Readonly<Record<string, string>> = { quot: "\"", amp: "&", lt: "<", gt: ">", nbsp: " ", apos: "'" }
const PLAIN = /^[\p{L}\p{N}_.][\p{L}\p{N}_.-]*$/u
const entity = (all: string, e: string) => (Object.hasOwn(ENTITIES, e) ? (ENTITIES[e] ?? all) : all)

/** Decodes a Unicode scalar code point, returning `fallback` for out-of-range or surrogate values (S4). */
export const safeCodePoint = (cp: number, fallback: string): string =>
  Number.isInteger(cp) && cp >= 0 && cp <= 0x10FFFF && !(cp >= 0xD800 && cp <= 0xDFFF)
    ? String.fromCodePoint(cp)
    : fallback

/** Strips outer quotes and markdown backticks, turns `<br>` into `\n`, and decodes `#entity;` safely (S4). */
export const clean = (raw: string): string => {
  let t = raw.trim()
  if (t.length > 1 && t.startsWith("\"") && t.endsWith("\"")) t = t.slice(1, -1)
  if (t.length > 1 && t.startsWith("`") && t.endsWith("`")) t = t.slice(1, -1)
  return t.replace(/<br\s*\/?>/gi, "\n").replace(
    /#(\w+);/g,
    (all, e: string) => /^\d+$/.test(e) ? safeCodePoint(Number(e), all) : entity(all, e)
  )
}

/** `clean` plus HTML/XML `&nbsp;` / `&#123;` entities (used by `block`). */
export const cleanXml = (raw: string): string =>
  clean(raw).replace(
    /&(#\d+|nbsp|amp|lt|gt|quot|apos);/g,
    (all, e: string) => e.startsWith("#") ? safeCodePoint(Number(e.slice(1)), all) : entity(all, e)
  )

/** Quotes a label for Mermaid: markdown backticks on emphasis, quotes and `#` as entities. */
export const quote = (s: string): string => {
  const t = s.replace(/#(?=\w+;)/g, "#35;").replace(/"/g, "#quot;")
  return /\*\*|(^|\s)_\S/.test(s) ? `"\`${t}\`"` : `"${t.replace(/\n/g, "<br>")}"`
}

/** A label quoted as the chart grammars write it: backslashes and quotes escaped with `\`. */
export const chartQuote = (s: string): string => `"${s.replace(/\\/g, "\\\\").replace(/"/g, "\\\"")}"`
/** `chartQuote` with line breaks written as `\n`. */
export const escapeQuote = (s: string): string =>
  `"${s.replace(/\\/g, "\\\\").replace(/"/g, "\\\"").replace(/\n/g, "\\n")}"`
/** The text inside double quotes, its `\` escapes undone; text without quotes as it is. */
export const unquote = (s: string): string =>
  s.length >= 2 && s.startsWith("\"") && s.endsWith("\"") ? s.slice(1, -1).replace(/\\(.)/g, "$1") : s

/** A number written without scientific notation. */
export const written = (v: number): string => {
  const s = String(v)
  return !s.includes("e") ? s : Math.abs(v) >= 1e21 ? BigInt(v).toString() : v.toFixed(20).replace(/\.?0+$/, "")
}

/** `<br>` tags, and the spaces round them, as line breaks; trimmed. */
export const brs = (t: string): string => t.replace(/\s*<br\s*\/?>\s*/gi, "\n").trim()

/**
 * A writer's label cleaner: text matching `bad`, which Mermaid's line cannot hold (`what` names it), is reported
 * `lossy` and becomes a space; line breaks are written as `<br>`.
 */
export const cleaner = (report: Grammar.Report) => (t: string, bad: RegExp, what: string): string => {
  if (bad.test(t)) lossy({ report }, `Mermaid holds no ${what} in ${t}`)
  return t.replace(bad, " ").replace(/\s*\n\s*/g, "<br>").trim()
}

/** A non-empty string without a line break: what fits on one Mermaid line. */
export const oneLine = (s: string | undefined): s is string => s !== undefined && s !== "" && !s.includes("\n")
/**
 * An id from text: each run of characters an id cannot hold becomes `_`, and a leading `-` too; `_` when nothing is
 * left.
 */
export const slug = (s: string): string => s.trim().replace(/[^\p{L}\p{N}_.-]+/gu, "_").replace(/^-/, "_") || "_"
/** An id from text: each run of other characters becomes `-`, none at either end; `fallback` when nothing is left. */
export const dashSlug = (s: string, fallback = "x"): string =>
  s.trim().replace(/[^\p{L}\p{N}_.-]+/gu, "-").replace(/^-+|-+$/g, "") || fallback

/** `slug(raw)`, numbered `_2`, `_3`… past the ids already taken, and added to them. */
export const uniqueId = (ids: Set<string>, raw: string): string => {
  let id = slug(raw)
  for (let k = 2, first = id; ids.has(id); k++) id = `${first}_${k}`
  ids.add(id)
  return id
}

/**
 * A part's id from a word that may be quoted: the word itself when it is a plain id, else a slug of it with the text
 * kept as its label (`fallback` when the slug is empty).
 */
export const idOf = (raw: string, fallback: string): { readonly id: string; readonly label?: string } => {
  const text = raw.startsWith("\"") ? raw.slice(1, -1) : raw
  if (PLAIN.test(text)) return { id: text }
  return { id: text.replace(/[^\p{L}\p{N}_.-]+/gu, "_").replace(/^[_.-]+|_+$/g, "") || fallback, label: text }
}

/** `o` without its undefined values, or undefined when none is left. */
export const defined = (o: Record<string, unknown>): Record<string, unknown> | undefined => {
  const given = Object.entries(o).filter(([, v]) => v !== undefined)
  return given.length === 0 ? undefined : Object.fromEntries(given)
}

/** `list`'s items grouped by `key`, in order. */
export const groupBy = <A>(list: ReadonlyArray<A>, key: (a: A) => string): Map<string, Array<A>> =>
  list.reduce((out, a) => (out.get(key(a))?.push(a) ?? out.set(key(a), [a]), out), new Map<string, Array<A>>())

/** Where the trailing run of items that `held` holds for starts: `list.length` when the last item is not held. */
export const tail = <A>(list: ReadonlyArray<A>, held: (a: A) => boolean): number => {
  let cut = list.length
  for (let a = list[cut - 1]; cut > 0 && a !== undefined && held(a); a = list[cut - 1]) cut--
  return cut
}

/**
 * Reports that the text loses something on the way (`lossy`, a warning), at the pointer `at` and the span when given.
 */
export const lossy = (cx: { readonly report: Grammar.Report }, message: string, at = "", span?: Problem.Span): void =>
  cx.report(Problem.make("lossy", at, message, span ? { span } : {}))
/** Reports what the reader cannot take (`unsupported`, an error), at the pointer `at`. */
export const unsupported = (report: Grammar.Report, message: string, at = ""): void =>
  report(Problem.make("unsupported", at, message, { severity: "error" }))
/** Reports what the reader drops (`unsupported`, a warning), at the pointer `at`. */
export const warn = (cx: { readonly report: Grammar.Report }, message: string, at = ""): void =>
  cx.report(Problem.make("unsupported", at, message))
/** Fails the line being read: `expected <what>`. */
export const expected = <S>(cx: Pick<Grammar.Context<S>, "fail">, what: string): undefined =>
  void cx.fail(`expected ${what}`)
