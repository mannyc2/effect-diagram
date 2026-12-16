/**
 * JSON text as it streams in, read as far as its parts are complete (`Diagram.prefixes`). Fed chunk by chunk, a reader
 * scans each character once and keeps the longest prefix from the text's first `{` that closes into a value: each
 * string, number and literal whole, each element of a list whole (a part half written is left for the next chunk),
 * and the lists and objects still open closed. Plain: the caller's `parse` reads the JSON.
 */
import * as Problem from "@effect-diagram/doc/Problem"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as String from "effect/String"

/** Where a reader's scan of the text has got to. */
interface Scan {
  /** The text fed so far. */
  text: string
  /** Where the value starts: the text's first `{`, or -1 before it. */
  from: number
  /** The next character to scan. */
  at: number
  /** The end of the longest prefix that closes into a value (-1 before one), and the brackets that close it. */
  to: number
  shut: string
  /** Inside a string; just past its backslash; and whether the string is a key. */
  quoted: boolean
  escaped: boolean
  isKey: boolean
  /** Whether the next string is a key. */
  key: boolean
  /** Whether the value has closed, or a bracket did not match: nothing past it is scanned. */
  whole: boolean
  /** How many objects in lists are open: a part half written, so no prefix ends inside one. */
  parts: number
  /** The brackets still open, innermost last. */
  readonly open: Array<"}" | "]">
}

/** The prefix up to `i` closes into a value (unless a part is half written): the brackets open close it. */
const mark = (scan: Scan, i: number): void => {
  if (scan.parts > 0) return
  scan.to = i
  scan.shut = Array.join(Array.reverse(scan.open), "")
}

/** Scans one character `c`, at `scan.at`. */
const scanChar = (scan: Scan, c: string | undefined): void => {
  const { at, open } = scan
  if (scan.quoted) {
    if (scan.escaped) scan.escaped = false
    else if (c === "\\") scan.escaped = true
    else if (c === "\"") {
      scan.quoted = false
      if (!scan.isKey) mark(scan, at + 1)
    }
  } else if (c === "\"") {
    scan.quoted = true
    scan.isKey = scan.key
  } else if (c === "{" || c === "[") {
    // An object in a list is a part: nothing inside it counts until it closes.
    if (c === "{" && open.at(-1) === "]") scan.parts++
    open.push(c === "{" ? "}" : "]")
    scan.key = c === "{"
    mark(scan, at + 1)
  } else if (c === "}" || c === "]") {
    if (open.pop() !== c) {
      scan.parts = 0
      open.length = 0
      scan.to = at + 1
      scan.shut = ""
      scan.whole = true
      return
    }
    if (c === "}" && open.at(-1) === "]") scan.parts--
    scan.key = false
    mark(scan, at + 1)
    scan.whole = open.length === 0
  } else if (c === ",") {
    mark(scan, at)
    scan.key = open.at(-1) === "}"
  } else if (c === ":") scan.key = false
}

/**
 * A reader: fed each chunk, it answers the value the text so far reads as when that changed (nothing before the first
 * `{`), with an `omitted` warning while any of the text lies outside it, and once the text does not read, a `syntax`
 * error with the last value that did, after which it answers nothing.
 */
export const reader = (parse: (json: string) => Result.Result<unknown, unknown>) => {
  const scan: Scan = {
    text: "",
    from: -1,
    at: 0,
    to: -1,
    shut: "",
    quoted: false,
    escaped: false,
    isKey: false,
    key: false,
    whole: false,
    parts: 0,
    open: []
  }
  let last: { readonly said: string; readonly value: unknown; readonly to: number } | undefined
  return (chunk: string) => {
    scan.text += chunk
    const { text } = scan
    if (scan.from < 0) {
      scan.from = Option.getOrElse(String.indexOf(text, "{"), () => -1)
      scan.at = scan.from
    }
    const { from } = scan
    if (from < 0 || last?.said === "") return []
    for (; scan.at < text.length && !scan.whole; scan.at++) scanChar(scan, text[scan.at])
    const { to } = scan
    const json = String.slice(text, from, to) + scan.shut
    const outside = !scan.whole || String.isNonEmpty(String.trim(String.slice(text, 0, from))) ||
      String.isNonEmpty(String.trim(String.slice(text, to)))
    const said = `${json}${outside}`
    if (said === last?.said) return []
    const read = parse(json)
    if (Result.isFailure(read)) {
      const message = `the JSON does not read past character ${last?.to ?? from}: drawn as far as it read`
      last = { said: "", value: last?.value ?? {}, to }
      return [{
        value: last.value,
        problems: [Problem.make("syntax", "", message)]
      }]
    }
    last = { said, value: read.success, to }
    const message = `characters ${from} to ${to} of ${text.length} read as JSON so far: drawn from their complete parts`
    const problems: ReadonlyArray<Problem.Problem> = outside ? [Problem.make("omitted", "", message)] : []
    return [{ value: last.value, problems }]
  }
}
