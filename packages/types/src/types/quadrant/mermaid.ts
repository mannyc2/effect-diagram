/**
 * Mermaid `quadrantChart`: the axes' ends, the quadrants' names, styles as `classDef`, and points as `name: [x, y]`.
 *
 * @since 1.0.0
 */
import * as R from "@effect-diagram/core/kit/Mermaid"
import * as K from "@effect-diagram/core/kit/MermaidForm"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import * as F from "@effect-diagram/grammar/Form"
import * as Array from "effect/Array"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as String from "effect/String"
import { QUADRANTS } from "./draw.ts"
import { QuadrantChart } from "./index.ts"

const lines = /*#__PURE__*/ F.of(QuadrantChart)

const KEYWORD = /(?:^|[^a-z])(?:title|acc(?:title|descr)|classdef|quadrantchart|quadrant-[1-4]|[xy]-axis)/i
/** A name: letters, digits, spaces and hyphens as they are, any other text quoted. */
const NAME: F.As = {
  re: "\"[^\"]*\"|\\S.*?",
  read: (raw) => String.replace(String.replace(raw, /^"`([\s\S]*)`"$/, "$1"), /^"([^"]*)"$/, "$1"),
  write: (s) => (/^[\p{L}\p{N}]+(?:[ -]+[\p{L}\p{N}]+)*$/u.test(s) && !KEYWORD.test(s) ? s : `"${s}"`)
}

const HEX = /^#?([\dA-Fa-f]{6}|[\dA-Fa-f]{3})$/
/** Each style: its name in Mermaid and in the model, what it may be, and what goes before and after it. */
const STYLES = [
  ["radius", "radius", /^(\d+)$/, "", ""],
  ["color", "color", HEX, "#", ""],
  ["stroke-color", "strokeColor", HEX, "#", ""],
  ["stroke-width", "strokeWidth", /^(\d+)px$/, "", "px"]
] as const
const style: F.Piece<unknown> = {
  re: "(.*)",
  read: (to, [raw = ""], cx) => {
    for (const said of raw === "" ? [] : String.split(raw, ",")) {
      const [, name, value = ""] = /^\s*([\w-]+)\s*:\s*(\S*)\s*$/.exec(said) ?? []
      const [known] = Array.filter(STYLES, ([key]) => key === name)
      const got = known?.[2].exec(value)?.[1]
      if (!known || got === undefined) return cx.fail(`not a style: ${String.trim(said)}`)
      to[known[1]] = known[3] === "#" ? `#${got}` : Number(got)
    }
  },
  write: (from) =>
    Array.join(
      Array.flatMap(STYLES, ([key, field, , , unit]) =>
        from[field] === undefined ? [] : [`${key}: ${F.str(from[field])}${unit}`]),
      ", "
    )
}

const axis = (word: string, field: "xAxis" | "yAxis"): F.Statement => ({
  line: { re: `${word}\\s+(.*)` },
  read: ([raw = ""], cx) => {
    const [low, high, more] = Array.map(String.split(raw, /\s*--+>\s*/), (s) => NAME.read(String.trim(s)))
    if (more !== undefined) return cx.fail(`an axis has two ends: ${raw}`)
    cx.model[field] = R.defined({ low: low && (high === "" ? `${low} →` : low), high: high || undefined }) ?? {}
  },
  write: ({ line, model, report }) => {
    const { high, low } = Predicate.isObject(model[field]) ? model[field] : {}
    if (low === undefined && high === undefined) return
    if (low === undefined) report(K.unread(`${word} with a high end and no low one`))
    line(`${word} ${NAME.write(F.str(low))}${high === undefined ? "" : ` --> ${NAME.write(F.str(high))}`}`)
  }
})
const quadrant: F.Statement = {
  line: { re: "quadrant-([1-4])\\s+(.*)" },
  read: ([n, raw = ""], cx) => {
    const name = NAME.read(raw)
    if (name !== "") F.merge(cx.model, { quadrants: { [QUADRANTS[Number(n) - 1] ?? ""]: name } })
  },
  write: ({ line, model: { quadrants } }) =>
    Array.forEach(QUADRANTS, (q, i) => {
      const name = Predicate.isObject(quadrants) ? quadrants[q] : undefined
      if (name !== undefined) line(`quadrant-${i + 1} ${NAME.write(F.str(name))}`)
    })
}
const classDef: F.Statement = {
  line: { re: "classDef\\s+(\\S+)\\s+(\\S.*)" },
  read: ([name = "", raw], cx) => {
    const said: F.Fields = {}
    style.read(said, [raw], cx)
    F.merge(cx.model, { classes: { [name]: said } })
  },
  write: (out) => {
    for (const [name, said] of Record.toEntries(Predicate.isObject(out.model["classes"]) ? out.model["classes"] : {})) {
      out.line(`classDef ${name} ${Predicate.isObject(said) ? style.write(said, out) : ""}`)
    }
  }
}

export const grammar: K.Form = /*#__PURE__*/ (() => ({
  keyword: "quadrantChart",
  titled: true,
  expects: "an axis, a quadrant's name, a classDef, or a point (a name, then [x, y] from 0 to 1)",
  lines: K.lines,
  statements: [
    K.meta("line"),
    axis("x-axis", "xAxis"),
    axis("y-axis", "yAxis"),
    quadrant,
    classDef,
    lines.add(
      "points",
      F.line`${F.text("label", NAME)}${F.opt`${K.className}`}: [${F.num("x", "how far across")}, ${
        F.num("y", "how far up")
      }] ${style}`
    )
  ],
  config: { section: "quadrantChart", keys: { chartWidth: "width", chartHeight: "height" } }
}))()

export const mermaid = /*#__PURE__*/ Mermaid.make(QuadrantChart, grammar)
