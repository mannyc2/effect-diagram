/**
 * Shared text, safe entity decoding (S4), quoting, decimal formatting, slugging, grouping and diagnostic helpers.
 */
import type * as Grammar from "../../../Grammar.ts"
import type * as Problem from "../../../Problem.ts"
import { problem } from "../../model/problem.ts"

export type Mut<T> = { -readonly [K in keyof T]: T[K] }
export const opt = <T>(): T | undefined => undefined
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

export const chartQuote = (s: string): string => `"${s.replace(/\\/g, "\\\\").replace(/"/g, "\\\"")}"`
export const escapeQuote = (s: string): string =>
  `"${s.replace(/\\/g, "\\\\").replace(/"/g, "\\\"").replace(/\n/g, "\\n")}"`
export const unquote = (s: string): string =>
  s.length >= 2 && s.startsWith("\"") && s.endsWith("\"") ? s.slice(1, -1).replace(/\\(.)/g, "$1") : s

/** A number written without scientific notation. */
export const written = (v: number): string => {
  const s = String(v)
  return !s.includes("e") ? s : Math.abs(v) >= 1e21 ? BigInt(v).toString() : v.toFixed(20).replace(/\.?0+$/, "")
}

export const brs = (t: string): string => t.replace(/\s*<br\s*\/?>\s*/gi, "\n").trim()

export const cleaner = (report: Grammar.Report) => (t: string, bad: RegExp, what: string): string => {
  if (bad.test(t)) lossy({ report }, `Mermaid holds no ${what} in ${t}`)
  return t.replace(bad, " ").replace(/\s*\n\s*/g, "<br>").trim()
}

export const oneLine = (s: string | undefined): s is string => s !== undefined && s !== "" && !s.includes("\n")
export const slug = (s: string): string => s.trim().replace(/[^\p{L}\p{N}_.-]+/gu, "_").replace(/^-/, "_") || "_"
export const dashSlug = (s: string, fallback = "x"): string =>
  s.trim().replace(/[^\p{L}\p{N}_.-]+/gu, "-").replace(/^-+|-+$/g, "") || fallback

export const uniqueId = (ids: Set<string>, raw: string): string => {
  let id = slug(raw)
  for (let k = 2, first = id; ids.has(id); k++) id = `${first}_${k}`
  ids.add(id)
  return id
}

export const idOf = (raw: string, fallback: string): { readonly id: string; readonly label?: string } => {
  const text = raw.startsWith("\"") ? raw.slice(1, -1) : raw
  if (PLAIN.test(text)) return { id: text }
  return { id: text.replace(/[^\p{L}\p{N}_.-]+/gu, "_").replace(/^[_.-]+|_+$/g, "") || fallback, label: text }
}

export const defined = (o: Record<string, unknown>): Record<string, unknown> | undefined => {
  const given = Object.entries(o).filter(([, v]) => v !== undefined)
  return given.length === 0 ? undefined : Object.fromEntries(given)
}

export const groupBy = <A>(list: ReadonlyArray<A>, key: (a: A) => string): Map<string, Array<A>> =>
  list.reduce((out, a) => (out.get(key(a))?.push(a) ?? out.set(key(a), [a]), out), new Map<string, Array<A>>())

export const tail = <A>(list: ReadonlyArray<A>, held: (a: A) => boolean): number => {
  let cut = list.length
  for (let a = list[cut - 1]; cut > 0 && a !== undefined && held(a); a = list[cut - 1]) cut--
  return cut
}

export const lossy = (cx: { readonly report: Grammar.Report }, message: string, at = "", span?: Problem.Span): void =>
  cx.report(problem("lossy", at, message, span ? { span } : {}))
export const unsupported = (report: Grammar.Report, message: string, at = ""): void =>
  report(problem("unsupported", at, message, { severity: "error" }))
export const warn = (cx: { readonly report: Grammar.Report }, message: string, at = ""): void =>
  cx.report(problem("unsupported", at, message))
export const expected = <S>(cx: Pick<Grammar.Context<S>, "fail">, what: string): undefined =>
  void cx.fail(`expected ${what}`)
