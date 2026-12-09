/** Markdown table and millisecond formatters shared by bench reports. */
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"

export const formatMs = (v: unknown): string =>
  !Predicate.isNumber(v)
    ? "n/a"
    : v < 0.1
    ? `${v.toFixed(4)} ms`
    : v < 10
    ? `${v.toFixed(3)} ms`
    : `${v.toFixed(1)} ms`

export const mdTable = (
  head: ReadonlyArray<string>,
  rows: ReadonlyArray<ReadonlyArray<string>>,
  align?: ReadonlyArray<"l" | "r">
): string => {
  const side = (i: number): "l" | "r" =>
    Option.getOrElse(Option.flatMap(Option.fromNullishOr(align), Array.get(i)), () => (i === 0 ? "l" : "r"))
  return Array.join(
    [
      `| ${Array.join(head, " | ")} |`,
      `|${Array.join(Array.map(head, (_, i) => (side(i) === "l" ? "---" : "---:")), "|")}|`,
      ...Array.map(rows, (r) => `| ${Array.join(r, " | ")} |`)
    ],
    "\n"
  )
}
