/** A text cut into the lines a form reads, and `@{ … }` metadata. */
import type * as F from "@effect-diagram/grammar/Grammar"
import * as Array from "effect/Array"
import * as Record from "effect/Record"
import * as String from "effect/String"
import { clean, quote } from "./text.ts"

/** Joins logical lines while `more(current)` holds. */
export const joinLines = (text: string, more: (line: string) => boolean): Array<F.Line> => {
  const raw = String.split(text, /\r?\n/)
  const out: Array<F.Line> = []
  for (let i = 0; i < raw.length; i++) {
    const start = i
    let t = raw[i] ?? ""
    while (more(t) && i + 1 < raw.length) t += `\n${raw[++i]}`
    out.push({ line: start + 1, text: t, endLine: i + 1 })
  }
  return out
}

/** Whether a line opens an `accDescr { … }` block it does not close: `joinLines` runs it on to its `}`. */
export const opensDescr = (t: string): boolean => /^\s*accDescr\s*\{/.test(t) && !String.includes(t, "}")

/** Logical lines that run an `accDescr { … }` block on to its `}`, every other line as it is. */
export const descrLines = (text: string): Array<F.Line> => joinLines(text, opensDescr)

/** A `}`, or what stands before one, up to a `{` or a `%%` comment with it; quotes hold any of them. */
const BRACED = /\}|((?:"(?:\\.?|[^"\\])*(?:"|$)|%(?!%)|[^{}"%])*)(\{|%%.*)?/g

/** Lines cut after each `{` and round each `}` outside quotes; with `stripComments`, less what follows a `%%`. */
export const braced = (text: string, stripComments = false): Array<F.Line> => {
  const said = Array.filter(descrLines(text), (l) => String.hasNonWhitespace(l.text))
  return Array.flatMap(said, (l) => {
    if (/^\s*accDescr\s*\{/.test(l.text)) return [l]
    if (!/[{}]|%%/.test(l.text)) return [{ ...l, column: 1 }]
    return Array.flatMap(
      [...String.matchAll(l.text, BRACED)],
      ({ 0: all, 1: before = "", 2: end = "", index = 0 }) => {
        const text = stripComments && /^%%(?!\{)/.test(end) ? before : all
        return String.trim(text) === "" ? [] : [{ ...l, column: index + 1, text }]
      }
    )
  })
}

const PAIRS = /(\w+)\s*:\s*("(?:[^"\\]|\\.)*"|[^,]*?)\s*(?:,|$)/g

/** The `key: value` pairs inside `@{ … }` (a value quoted, or up to the next comma), each value cleaned (`clean`). */
export const metaOf = (t: string): Map<string, string> =>
  new Map(Array.map([...String.matchAll(t, PAIRS)], ([, k = "", v = ""]) => [k, clean(v)]))

/**
 * `@{ … }` metadata to write: `first` as given, then each pair as `key: "value"` (`quote`); empty when there is
 * nothing.
 */
export const formatMeta = (pairs: Readonly<Record<string, string>> = {}, first: ReadonlyArray<string> = []): string => {
  const all = [...first, ...Array.map(Record.toEntries(pairs), ([k, v]) => `${k}: ${quote(v)}`)]
  return all.length === 0 ? "" : `@{ ${Array.join(all, ", ")} }`
}
