/**
 * JSON text as it streams in, read as far as its parts are complete (`Data.partialJson`). Fed chunk by chunk, a reader
 * scans each character once and keeps the longest prefix from the text's first `{` that closes into a value: each
 * string, number and literal whole (a text still open by its whole lines, in a list too), each object in a list whole
 * (a part half written is left for the next chunk), and the lists and objects still open closed. Plain: the caller's
 * `parse` reads the JSON.
 */
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as String from "effect/String"
import * as Problem from "../../Problem.ts"

/**
 * A reader: fed each chunk, it answers the value the text so far reads as when that changed (nothing before the first
 * `{`), with how many lists, objects and texts are still `open` where it ends and an `omitted` warning while any of the
 * text lies outside it, and once the text does not read, a `syntax` error with the last value that did, after which it
 * answers nothing.
 */
export const reader = (parse: (json: string) => Result.Result<unknown, unknown>) => {
  let text = ""
  /** Where the value starts, the text's first `{` (-1 before it), and the next character to scan. */
  let from = -1
  let at = -1
  /** Inside a string; just past its backslash; and whether a string here is a key. */
  let quoted = false
  let escaped = false
  let key = false
  /** The brackets that close what is open, innermost first. */
  let open = ""
  /** The end of the longest prefix that closes into a value (-1 before one), and the brackets that close it. */
  let to = -1
  let shut = ""
  /** Whether the value has closed, or a bracket did not match: nothing past it is scanned. */
  let whole = false
  let last: { readonly said: string; readonly value: unknown; readonly to: number; readonly open: number } | undefined
  /** The prefix up to `i` closes into a value, unless an object in a list is open: a part half written. */
  const mark = (i: number, quote = ""): void => {
    if (String.includes("}]")(open)) return
    to = i
    shut = quote + open
  }
  const scan = (c: string | undefined): void => {
    if (quoted) {
      if (escaped) {
        escaped = false
        if (c === "n" && !key) mark(at + 1, "\"")
      } else if (c === "\\") escaped = true
      else if (c === "\"") {
        quoted = false
        if (!key) mark(at + 1)
      }
    } else if (c === "\"") quoted = true
    else if (c === "{" || c === "[") {
      open = (c === "{" ? "}" : "]") + open
      key = c === "{"
      mark(at + 1)
    } else if (c === "}" || c === "]") {
      open = open[0] === c ? String.slice(open, 1) : ""
      key = false
      whole = open === ""
      mark(at + 1)
    } else if (c === ",") {
      mark(at)
      key = open[0] === "}"
    } else if (c === ":") key = false
  }
  return (chunk: string) => {
    text += chunk
    if (from < 0) at = from = Option.getOrElse(String.indexOf(text, "{"), () => -1)
    if (from < 0 || last?.said === "") return []
    for (; at < text.length && !whole; at++) scan(text[at])
    const json = String.slice(text, from, to) + shut
    const outside = !whole || String.isNonEmpty(String.trim(String.slice(text, 0, from))) ||
      String.isNonEmpty(String.trim(String.slice(text, to)))
    const said = `${json}${outside}`
    if (said === last?.said) return []
    const read = parse(json)
    if (Result.isFailure(read)) {
      const message = `the JSON does not read past character ${last?.to ?? from}: drawn as far as it read`
      last = { said: "", value: last?.value ?? {}, to, open: last?.open ?? shut.length }
      return [{
        value: last.value,
        open: last.open,
        problems: [Problem.make("syntax", "", message)]
      }]
    }
    last = { said, value: read.success, to, open: shut.length }
    const message = `characters ${from} to ${to} of ${text.length} read as JSON so far: drawn from their complete parts`
    const problems: ReadonlyArray<Problem.Problem> = outside ? [Problem.make("omitted", "", message)] : []
    return [{ value: last.value, open: last.open, problems }]
  }
}
