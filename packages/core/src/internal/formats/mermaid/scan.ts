/**
 * Shared logical line splitters, zero-throw RFC 4180 CSV reader, comma splitter, and `@{ ... }` metadata helpers.
 */
import type * as Grammar from "@effect-diagram/grammar/Grammar"
import * as Array from "effect/Array"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as String from "effect/String"
import { clean, quote } from "./text.ts"

/** Joins logical lines while `more(current)` holds. */
export const joinLines = (text: string, more: (line: string) => boolean): Array<Grammar.Line> => {
  const raw = String.split(text, /\r?\n/)
  const out: Array<Grammar.Line> = []
  for (let i = 0; i < raw.length; i++) {
    const start = i
    let t = raw[i] ?? ""
    while (more(t) && i + 1 < raw.length) t += `\n${raw[++i]}`
    out.push({ line: start + 1, text: t, endLine: i + 1 })
  }
  return out
}

const splitBracedLine = (t: string, line: number, stripComments: boolean, out: Array<Grammar.Line>): void => {
  let [start, quoted] = [0, false]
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

/** Splits `{` and `}` outside double quotes (`\"`/`\\`-aware, ignoring `%%` outside quotes); optional `%%` strip. */
export const braced = (text: string, stripComments = false): Array<Grammar.Line> => {
  const raw = String.split(text, /\r?\n/)
  const out: Array<Grammar.Line> = []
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

/** Single-row RFC 4180 CSV splitter returning `Result.fail` on an unclosed quote. */
export const csvRow = (row: string): Result.Result<Array<string>, string> => {
  const out: Array<string> = []
  let [cell, quoted, was] = ["", false, false]
  for (let i = 0; i < row.length; i++) {
    const c = row[i] ?? ""
    if (quoted && c === "\"" && row[i + 1] === "\"") [cell, i] = [cell + "\"", i + 1]
    else if (c === "\"") [quoted, was] = [!quoted, true]
    else if (c === "," && !quoted) [out[out.length], cell, was] = [was ? cell : String.trim(cell), "", false]
    else cell += c
  }
  if (quoted) return Result.fail(`a quote is not closed: ${String.slice(row, 0, 60)}`)
  out.push(was ? cell : String.trim(cell))
  return Result.succeed(out)
}

/** Splits `a, "b, c", d` at commas outside double quotes (respecting `\"` escapes). */
export const splitComma = (inside: string): Array<string> => {
  const out: Array<string> = []
  let [cur, quoted] = ["", false]
  for (let i = 0; i < inside.length; i++) {
    const c = inside[i] ?? ""
    if (quoted && c === "\\" && i + 1 < inside.length) cur += c + (inside[++i] ?? "")
    else if (c === "," && !quoted) [out[out.length], cur] = [String.trim(cur), ""]
    else {
      if (c === "\"") quoted = !quoted
      cur += c
    }
  }
  if (String.trim(cur) !== "" || out.length > 0) out.push(String.trim(cur))
  return out
}

/** The `key: value` pairs inside `@{ … }` (a value quoted, or up to the next comma), each value cleaned (`clean`). */
export const metaOf = (t: string): Map<string, string> =>
  new Map(
    Array.map([...String.matchAll(t, /(\w+)\s*:\s*("[^"]*"|[^,]*?)\s*(?:,|$)/g)], ([, k = "", v = ""]) => [k, clean(v)])
  )

/**
 * `@{ … }` metadata to write: `first` as given, then each pair as `key: "value"` (`quote`); empty when there is
 * nothing.
 */
export const formatMeta = (pairs: Readonly<Record<string, string>> = {}, first: ReadonlyArray<string> = []): string => {
  const all = [...first, ...Array.map(Record.toEntries(pairs), ([k, v]) => `${k}: ${quote(v)}`)]
  return all.length === 0 ? "" : `@{ ${Array.join(all, ", ")} }`
}
