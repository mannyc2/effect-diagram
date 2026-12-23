/** Mermaid's CSS as look rules and back, and the brackets that say a shape. */
import * as Problem from "@effect-diagram/doc/Problem"
import * as F from "@effect-diagram/grammar/Grammar"
import type * as Look from "@effect-diagram/scene/Look"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as String from "effect/String"
import * as Struct from "effect/Struct"

/**
 * A node's shape by its brackets, as flowchart and block write them: opening, closing and shape, the longest openings
 * first so a reader can try them in order.
 */
// dprint-ignore: longest opening brackets first (shared by `flowchart` and `block`)
export const BRACKETS: ReadonlyArray<readonly [string, string, string]> = [
  ["(((", ")))", "dbl-circ"], ["((", "))", "circle"], ["([", "])", "stadium"], ["(", ")", "round"],
  ["[[", "]]", "subroutine"], ["[(", ")]", "cylinder"], ["[/", "/]", "parallelogram"], ["[/", "\\]", "trap-b"],
  ["[\\", "\\]", "lean-l"], ["[\\", "/]", "trap-t"], ["[", "]", "box"], ["{{", "}}", "hexagon"],
  ["{", "}", "diamond"], [">", "]", "odd"]
]
const text = (v: string): unknown => v
const number = (v: string): unknown =>
  Option.getOrUndefined(Option.filter(Option.some(Number.parseFloat(v)), Number.isFinite))
/** Each field of a style as CSS: its name there, how its value reads (undefined: it does not), and its unit. */
const CSS: Readonly<Record<string, readonly [string, (v: string) => unknown, string?]>> = {
  fill: ["fill", text],
  stroke: ["stroke", text],
  strokeWidth: ["stroke-width", number, "px"],
  color: ["color", text],
  dash: ["stroke-dasharray", (v) => Array.filter(Array.map(String.split(v, /[\s,]+/), Number), Number.isFinite)],
  opacity: ["opacity", number],
  weight: ["font-weight", (v) => (v === "bold" || Number.parseFloat(v) >= 550 ? 700 : 400)]
}

/** Mermaid's CSS as a look style: entries missing `:` or unsupported properties are reported `lossy`. */
export const styleOf = (css: string, cx?: Pick<F.Reading, "report">): F.Fields => {
  const out: F.Fields = {}
  const left: Array<string> = []
  for (const raw of String.split(css, /(?<!\\),(?![^(]*\))/)) {
    const part = String.trim(String.replace(raw, /\\,/g, ","))
    const [, name, said = ""] = /^([^:]*?)\s*:\s*(.*)$/s.exec(part) ?? []
    const [field = "", [, read] = []] = Array.filter(Record.toEntries(CSS), ([, [css]]) => css === name)[0] ?? []
    const v = read?.(said)
    if (v !== undefined) out[field] = v
    else if (part !== "") left.push(`"${part}"`)
  }
  if (left.length > 0) cx?.report(Problem.make("lossy", "", `the style ${Array.join(left, ", ")} is not kept`))
  return out
}

/** A look style as Mermaid's CSS, or `undefined` when Mermaid's lines cannot hold it. */
export const cssOf = (set: Look.Style): string | undefined => {
  const out = Array.flatMap(Record.toEntries<string, unknown>(set), ([k, v]) => {
    const [name, , unit = ""] = CSS[k] ?? []
    // A width that is a token has no number for Mermaid.
    const said = name === undefined || (unit !== "" && typeof v === "string") ? undefined : `${name}:`
    return v === undefined
      ? []
      : [said && said + (Array.isArray(v) ? Array.join(Array.map(v, F.str), " ") : `${F.str(v)}${unit}`)]
  })
  return out.length > 0 && Array.every(out, Predicate.isNotUndefined) ? Array.join(out, ",") : undefined
}

/**
 * A look override split for writing: its trailing rules that Mermaid's lines can hold, as those lines (`line`), and the
 * rest, which front matter carries.
 */
export const carry = (look: Look.Override | undefined, line: (r: Look.Rule) => string | undefined) => {
  const rules = look?.rules ?? []
  let cut = rules.length
  for (let r = rules[cut - 1]; r !== undefined && line(r) !== undefined; r = rules[cut - 1]) cut--
  const { rules: _, ...restLook } = look ?? {}
  const front = cut === 0 ? restLook : { ...restLook, rules: rules.slice(0, cut) }
  return {
    lines: Array.filter(Array.map(rules.slice(cut), (r) => line(r)), Predicate.isNotUndefined),
    look: Struct.keys(front).length === 0 ? undefined : front
  }
}
