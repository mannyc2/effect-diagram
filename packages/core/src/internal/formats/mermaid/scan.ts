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

const splitBracedLine = (t: string, line: number, stripComments: boolean, out: Array<F.Line>): void => {
  let start = 0
  let quoted = false
  const push = (end: number) => {
    const slice = String.slice(t, start, end)
    if (String.trim(slice) !== "") out.push({ line, column: start + 1, endLine: line, text: slice })
    start = end
  }
  // The regex first: most lines have no brace and no `%%`, and need no trimming.
  if (
    (/[{}]/.test(t) || (stripComments && String.includes(t, "%%"))) && !String.startsWith(String.trimStart(t), "%%")
  ) {
    for (let j = 0; j < t.length; j++) {
      const c = t[j] ?? ""
      if (quoted && c === "\\") j++
      else if (c === "\"") quoted = !quoted
      else if (quoted) continue
      else if (c === "%" && t[j + 1] === "%") {
        if (stripComments && t[j + 2] !== "{") {
          push(j)
          return
        }
        break
      } else if (c === "{") push(j + 1)
      else if (c === "}") {
        push(j)
        push(j + 1)
      }
    }
  }
  push(t.length)
}

/** Whether a line opens an `accDescr { … }` block it does not close: `joinLines` runs it on to its `}`. */
export const opensDescr = (t: string): boolean => /^\s*accDescr\s*\{/.test(t) && !String.includes(t, "}")

/** Logical lines that run an `accDescr { … }` block on to its `}`, every other line as it is. */
export const descrLines = (text: string): Array<F.Line> => joinLines(text, opensDescr)

/** Splits `{` and `}` outside double quotes (`\"`/`\\`-aware, ignoring `%%` outside quotes); optional `%%` strip. */
export const braced = (text: string, stripComments = false): Array<F.Line> => {
  const raw = String.split(text, /\r?\n/)
  const out: Array<F.Line> = []
  for (let i = 0; i < raw.length; i++) {
    let t = raw[i] ?? ""
    const line = i + 1
    if (/^\s*accDescr\s*\{/.test(t)) {
      while (!String.includes(t, "}") && i + 1 < raw.length) t += "\n" + raw[++i]
      out.push({ line, endLine: i + 1, text: t })
    } else splitBracedLine(t, line, stripComments, out)
  }
  return out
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
