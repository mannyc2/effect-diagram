/** Labels as Mermaid writes them: entities, quotes and escapes, both ways; and ids made from text. */
import * as Number from "effect/Number"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as String from "effect/String"

// dprint-ignore: a table
const ENTITIES: Readonly<Record<string, string>> = {
  quot: "\"", amp: "&", lt: "<", gt: ">", nbsp: " ", apos: "'", num: "#", semi: ";", colon: ":", infin: "∞",
  hearts: "♥", copy: "©", reg: "®", trade: "™", deg: "°", plusmn: "±", times: "×", divide: "÷", larr: "←", rarr: "→",
  uarr: "↑", darr: "↓", harr: "↔", laquo: "«", raquo: "»", mdash: "—", ndash: "–", hellip: "…", bull: "•", middot: "·",
  euro: "€", pound: "£", yen: "¥", cent: "¢", check: "✓", star: "☆"
}
const PLAIN = /^[\p{L}\p{N}_.][\p{L}\p{N}_.-]*$/u
/**
 * `s` with each match of `re` replaced by what `by` makes of it and its groups: `String.prototype.replace` with a
 * replacer, which effect/String's `replace` does not take. The kit's and the types' one place to call it.
 */
export const replaceWith = (s: string, re: RegExp, by: (match: string, ...groups: Array<string>) => string): string =>
  // pattern-exception: PAT-04 — a replacer function (no Effect form: String.replace takes no replacer function)
  // oxlint-disable-next-line effecttsgo/prefer-effect-string
  s.replace(re, by)

/**
 * `s` with Mermaid's entities read: a name, or a character's number in tens or, after an `x`, in sixteens. One that names
 * no character stays as it is.
 */
export const entities = (s: string, re = /#(\w+);/g): string =>
  replaceWith(s, re, (all, e = "") => {
    if (!/^(?:\d+|x[\da-f]+)$/i.test(e)) return Record.has(ENTITIES, e) ? (ENTITIES[e] ?? all) : all
    const n = globalThis.Number(/^x/i.test(e) ? `0${e}` : e)
    return n > 0x10FFFF || Number.between(n, { minimum: 0xD800, maximum: 0xDFFF })
      ? all
      : globalThis.String.fromCodePoint(n)
  })

/** Strips outer quotes and markdown backticks, turns `<br>` into `\n`, and decodes `#entity;` safely. */
export const clean = (raw: string, entity = /#(\w+);/g): string => {
  let t = String.trim(raw)
  // The outer quotes and backticks by index: this runs on every label read.
  if (t.length > 1 && t[0] === "\"" && t[t.length - 1] === "\"") t = String.slice(t, 1, -1)
  if (t.length > 1 && t[0] === "`" && t[t.length - 1] === "`") t = String.slice(t, 1, -1)
  return entities(String.replace(t, /<br\s*\/?>/gi, "\n"), entity)
}

/** `clean` plus HTML/XML `&nbsp;` / `&#123;` entities (used by `block`). */
export const cleanXml = (raw: string): string => clean(raw, /(?:&?#|&(?!x?\d))(\w+);/g)

/**
 * Quotes a label for Mermaid: markdown backticks on emphasis, quotes, `#` and a `\` at the end as entities, and no text
 * as a space, which Mermaid needs.
 */
export const quote = (s: string): string => {
  if (s === "") return "\" \""
  const t = String.replace(String.replace(s, /#(?=\w+;)/g, "#35;"), /"/g, "#quot;")
  return /\*\*|(^|\s)_\S/.test(s)
    ? `"\`${t}\`"`
    : `"${String.replace(String.replace(t, /\n/g, "<br>"), /\\$/, "#92;")}"`
}

/** A label quoted as the chart grammars write it: backslashes and quotes escaped with `\`. */
export const chartQuote = (s: string): string => `"${String.replace(String.replace(s, /\\/g, "\\\\"), /"/g, "\\\"")}"`
/** `chartQuote` with line breaks written as `\n`. */
export const escapeQuote = (s: string): string =>
  `"${String.replace(String.replace(String.replace(s, /\\/g, "\\\\"), /"/g, "\\\""), /\n/g, "\\n")}"`
/** No escape but `\x` for `x`. */
const PLAIN_ESCAPES: Readonly<Record<string, string>> = {}

/**
 * `s` with each `\x` escape undone: `x` as `escapes` maps it (`{ n: "\n" }`), else `x` itself. A `\` before a
 * line break stays as it is unless `breaks`.
 */
export const unescape = (s: string, escapes = PLAIN_ESCAPES, breaks = false): string =>
  String.includes(s, "\\") ? replaceWith(s, breaks ? /\\(.)/gs : /\\(.)/g, (_, c = "") => escapes[c] ?? c) : s

/** The text inside double quotes, its `\` escapes undone unless `plain`; text without quotes as it is. */
export const unquote = (s: string, plain = false): string =>
  s.length < 2 || s[0] !== "\"" || s[s.length - 1] !== "\""
    ? s
    : plain
    ? String.slice(s, 1, -1)
    : unescape(String.slice(s, 1, -1))

/** `<br>` tags, and the spaces round them, as line breaks; trimmed. */
export const brs = (t: string): string => String.trim(String.replace(t, /\s*<br\s*\/?>\s*/gi, "\n"))

/**
 * An id from text: each run of characters an id cannot hold becomes `_`, and a leading `-` too; `_` when nothing is
 * left.
 */
export const slug = (s: string): string =>
  String.replace(String.replace(String.trim(s), /[^\p{L}\p{N}_.-]+/gu, "_"), /^-/, "_") || "_"
/** An id from text: each run of other characters becomes `-`, none at either end; `fallback` when nothing is left. */
export const dashSlug = (s: string, fallback = "x"): string =>
  String.replace(String.replace(String.trim(s), /[^\p{L}\p{N}_.-]+/gu, "-"), /^-+|-+$/g, "") || fallback

/**
 * A part's id from a word that may be quoted: the word itself when it is a plain id, else a slug of it with the text
 * kept as its label (`fallback` when the slug is empty).
 */
export const idOf = (raw: string, fallback: string): { readonly id: string; readonly label?: string } => {
  const text = String.startsWith(raw, "\"") ? String.slice(raw, 1, -1) : raw
  if (PLAIN.test(text)) return { id: text }
  return {
    id: String.replace(String.replace(text, /[^\p{L}\p{N}_.-]+/gu, "_"), /^[_.-]+|_+$/g, "") || fallback,
    label: text
  }
}

/** `o` without its undefined values, or undefined when none is left. */
export const defined = (o: Record<string, unknown>): Record<string, unknown> | undefined => {
  const given = Record.filter(o, Predicate.isNotUndefined)
  return Record.isEmptyRecord(given) ? undefined : given
}
