/** Mermaid's CSS as look rules and back, and the brackets that say a shape. */
import * as Problem from "@effect-diagram/doc/Problem"
import type * as F from "@effect-diagram/grammar/Grammar"
import type * as Look from "@effect-diagram/scene/Look"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as String from "effect/String"
import * as Struct from "effect/Struct"

type Style = { -readonly [K in keyof Look.Style]: Look.Style[K] }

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
// dprint-ignore: a table
const CSS: Readonly<Record<string, string>> = {
  fill: "fill", stroke: "stroke", strokeWidth: "stroke-width", color: "color",
  dash: "stroke-dasharray", opacity: "opacity", weight: "font-weight"
}

/** Mermaid's CSS as a look style: entries missing `:` or unsupported properties are reported `lossy`. */
export const styleOf = (css: string, cx?: Pick<F.Reading, "report">): Style => {
  const out: Style = {}
  const left: Array<string> = []
  for (const raw of String.split(css, /(?<!\\),(?![^(]*\))/)) {
    const part = String.trim(String.replace(raw, /\\,/g, ","))
    if (part === "") continue
    const at = String.indexOf(part, ":")
    if (Option.isNone(at)) {
      left.push(part)
      continue
    }
    const k = String.trim(String.slice(part, 0, at.value))
    const v = String.trim(String.slice(part, at.value + 1))
    const n = Number.parseFloat(v)
    if (k === "fill" || k === "stroke" || k === "color") out[k] = v
    else if (k === "stroke-width" && Number.isFinite(n)) out.strokeWidth = n
    else if (k === "stroke-dasharray") {
      out.dash = Array.filter(Array.map(String.split(v, /[\s,]+/), Number), Number.isFinite)
    } else if (k === "opacity" && Number.isFinite(n)) out.opacity = n
    else if (k === "font-weight") out.weight = v === "bold" || n >= 550 ? 700 : 400
    else left.push(part)
  }
  if (left.length > 0) {
    const all = Array.join(Array.map(left, (p) => `"${p}"`), ", ")
    cx?.report(Problem.make("lossy", "", `the style ${all} is not kept`))
  }
  return out
}

/** A look style as Mermaid's CSS, or `undefined` when Mermaid's lines cannot hold it. */
export const cssOf = (set: Look.Style): string | undefined => {
  if (typeof set.strokeWidth === "string") return undefined
  const out: Array<string> = []
  for (const k of Struct.keys(set)) {
    const v = set[k]
    if (v === undefined) continue
    const name = CSS[k]
    if (!name) return undefined
    const value = typeof v === "object"
      ? Array.join(Array.map(v, (x) => `${x}`), " ")
      : `${v}${k === "strokeWidth" ? "px" : ""}`
    out.push(`${name}:${value}`)
  }
  return out.length === 0 ? undefined : Array.join(out, ",")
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
