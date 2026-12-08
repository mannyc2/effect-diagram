/**
 * JSON text as it streams in, read as far as its parts are complete (`Diagram.prefixes`). Fed chunk by chunk, a reader
 * scans each character once and keeps the longest prefix from the text's first `{` that closes into a value: each
 * string, number and literal whole, each element of a list whole (a part half written is left for the next chunk),
 * and the lists and objects still open closed. Plain: the caller's `parse` reads the JSON.
 */
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as String from "effect/String"
import type * as Problem from "../../Problem.ts"
import { problem } from "../model/problem.ts"

/**
 * A reader: fed each chunk, it answers the value the text so far reads as when that changed (nothing before the first
 * `{`), with an `omitted` warning while any of the text lies outside it, and once the text does not read, a `syntax`
 * error with the last value that did, after which it answers nothing.
 */
export const reader = (parse: (json: string) => Result.Result<unknown, unknown>) => {
  let [text, from, at, to, shut] = ["", -1, 0, -1, ""]
  let [quoted, escaped, key, isKey, whole, parts] = [false, false, false, false, false, 0]
  let last: { readonly said: string; readonly value: unknown; readonly to: number } | undefined
  const open: Array<"}" | "]"> = []
  const mark = (i: number) => {
    if (parts === 0) [to, shut] = [i, Array.join(Array.reverse(open), "")]
  }
  const step = (c: string | undefined): void => {
    if (quoted) {
      if (escaped) escaped = false
      else if (c === "\\") escaped = true
      else if (c === "\"") {
        quoted = false
        if (!isKey) mark(at + 1)
      }
    } else if (c === "\"") [quoted, isKey] = [true, key]
    else if (c === "{" || c === "[") {
      // An object in a list is a part: nothing inside it counts until it closes.
      if (c === "{" && open.at(-1) === "]") parts++
      open.push(c === "{" ? "}" : "]")
      key = c === "{"
      mark(at + 1)
    } else if (c === "}" || c === "]") {
      if (open.pop() !== c) {
        parts = 0
        open.length = 0
        to = at + 1
        shut = ""
        whole = true
        return
      }
      if (c === "}" && open.at(-1) === "]") parts--
      key = false
      mark(at + 1)
      whole = open.length === 0
    } else if (c === ",") {
      mark(at)
      key = open.at(-1) === "}"
    } else if (c === ":") key = false
  }
  return (chunk: string) => {
    text += chunk
    if (from < 0) from = at = Option.getOrElse(String.indexOf(text, "{"), () => -1)
    if (from < 0 || last?.said === "") return []
    for (; at < text.length && !whole; at++) step(text[at])
    const json = String.slice(text, from, to) + shut
    const outside = !whole || String.isNonEmpty(String.trim(String.slice(text, 0, from))) ||
      String.isNonEmpty(String.trim(String.slice(text, to)))
    const said = `${json}${outside}`
    if (said === last?.said) return []
    const read = parse(json)
    if (Result.isFailure(read)) {
      const message = `the JSON does not read past character ${last?.to ?? from}: drawn as far as it read`
      last = { said: "", value: last?.value ?? {}, to }
      return [{
        value: last.value,
        problems: [problem("syntax", "", message)]
      }]
    }
    last = { said, value: read.success, to }
    const message = `characters ${from} to ${to} of ${text.length} read as JSON so far: drawn from their complete parts`
    const problems: ReadonlyArray<Problem.Problem> = outside ? [problem("omitted", "", message)] : []
    return [{ value: last.value, problems }]
  }
}
