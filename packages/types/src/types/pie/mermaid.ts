/**
 * Pie, part 4 of 4: the Mermaid grammar and codec. The header (`pie`, `showData`, optional inline `title`), `title`,
 * `accTitle`, `accDescr`, `"label" : value` lines, and `config.pie` front matter.
 *
 * @since 1.0.0
 */
import * as R from "@effect-diagram/core/kit/Mermaid"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import * as Grammar from "@effect-diagram/grammar/Grammar"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as String from "effect/String"
import { Pie as PieType } from "./index.ts"
import type { Pie } from "./model.ts"

const LEGENDS: ReadonlyArray<NonNullable<Pie["legend"]>> = ["left", "top", "bottom", "center"]

const header: Grammar.Pattern<Pie> = {
  pattern: "pie{rest:Rest}",
  read: (m, v, cx) => {
    const t = /^(showData)?\s*(?:title\b\s*(.*))?$/.exec(globalThis.String(v["rest"] ?? ""))
    if (t === null) return cx.fail(`the pie header does not read: pie${Grammar.text(v, "rest")}`)
    return {
      ...m,
      ...(t[1] === undefined ? {} : { showData: true }),
      ...(t[2] === undefined ? {} : { title: String.trim(t[2]) })
    }
  }
}

const slice: Grammar.Pattern<Pie> = {
  pattern: "{label:Label} : {value:Number}",
  read: (m, v, cx) => {
    const label = globalThis.String(v["label"])
    if (!Array.some(m.slices, (s) => s.label === label)) {
      return { ...m, slices: [...m.slices, { label, value: globalThis.Number(v["value"]) }] }
    }
    R.lossy(cx, `the slice ${label} is named twice; its first value is kept`)
  }
}

/** The pie grammar. */
export const grammar: Grammar.Grammar<Pie> = /*#__PURE__*/ Grammar.make<Pie>({
  keyword: "pie",
  empty: () => ({ slices: [] }),
  header,
  patterns: [
    /*#__PURE__*/ R.title(),
    /*#__PURE__*/ R.accTitle(true),
    /*#__PURE__*/ R.accDescr(true),
    slice
  ],
  front: {
    section: "pie",
    fields: {
      donutHole: {
        read: (m, value, report) => {
          if (typeof value !== "number") return undefined
          if (value > 0.9) R.warn({ report }, `donutHole ${value} leaves no ring to see; drawn at 0.9`)
          if (value < 0) R.warn({ report }, `donutHole ${value} is no hole; drawn as a whole pie`)
          const { ring: _, ...rest } = m
          return value > 0 ? { ...rest, ring: Math.min(value, 0.9) } : rest
        },
        write: (m) => m.ring
      },
      textPosition: {
        read: (m, value, report) => {
          if (typeof value !== "number") return undefined
          const clamped = Number.clamp(value, { minimum: 0, maximum: 1 })
          if (clamped !== value) R.warn({ report }, `textPosition ${value} is off the pie; drawn at ${clamped}`)
          return { ...m, labelAt: clamped }
        },
        write: (m) => m.labelAt
      },
      legendPosition: /*#__PURE__*/ R.oneOf("legend", LEGENDS, "right")
    },
    write: (m) => R.chartFront(m)
  },
  write: (m, w) => {
    w.line(`pie${m.showData === true ? " showData" : ""}`)
    R.writeChartMeta(m, w)
    for (const s of m.slices) w.line(`${R.chartQuote(s.label)} : ${R.written(s.value)}`)
  }
})

/** `pie` text in and out. */
export const mermaid: Mermaid.Codec<Pie> = /*#__PURE__*/ Mermaid.make(PieType, grammar)
