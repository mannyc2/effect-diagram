/**
 * Pie, part 4 of 4: the Mermaid grammar and codec. The header (`pie`, `showData`, a title on the same line), `title`,
 * `accTitle`, `accDescr` and `"label" : value` lines; a slice named twice keeps its first value, as Mermaid does,
 * and the repeat is reported `lossy`. Front matter's `config.pie` gives the hole (`donutHole`, held to 0.9), where
 * shares are written (`textPosition`) and the legend's place (`legendPosition`; `right`, the default, is left to the
 * forms). What the model cannot hold (`highlightSlice`, theme variables) is reported `lossy`.
 *
 * @since 1.0.0
 */
import * as Grammar from "../../Grammar.ts"
import * as Text from "../../internal/chartText.ts"
import * as Mermaid from "../../Mermaid.ts"
import { Pie as PieType } from "./index.ts"
import type { Pie } from "./model.ts"

type P = Grammar.Pattern<Pie>
const LEGENDS: ReadonlyArray<NonNullable<Pie["legend"]>> = ["left", "top", "bottom", "center"]

const header: P = {
  pattern: "pie{rest:Rest}",
  slots: {},
  read: (m, v) => {
    const t = /^(showData)?\s*(?:title\b\s*(.*))?$/.exec(String(v["rest"] ?? ""))
    if (t === null) throw new Error(`the pie header does not read: pie${v["rest"]}`)
    return {
      ...m,
      ...(t[1] === undefined ? {} : { showData: true }),
      ...(t[2] === undefined ? {} : { title: t[2].trim() })
    }
  },
  print: (m) => [{ rest: m.showData === true ? " showData" : "" }]
}

const slice: P = {
  pattern: "{label:Label} : {value:Number}",
  slots: {},
  read: (m, v, cx) => {
    const label = String(v["label"])
    if (!m.slices.some((s) => s.label === label)) {
      return { ...m, slices: [...m.slices, { label, value: Number(v["value"]) }] }
    }
    cx.report({
      code: "lossy",
      severity: "info",
      at: "",
      message: `the slice ${label} is named twice; its first value is kept`
    })
    return m
  },
  print: (m) => m.slices.map((s) => ({ label: Text.quote(s.label), value: Text.written(s.value) }))
}

/** The pie grammar. */
export const grammar: Grammar.Grammar<Pie> = /*#__PURE__*/ Grammar.make<Pie>({
  keyword: "pie",
  empty: () => ({ slices: [] }),
  patterns: [header, /*#__PURE__*/ Text.title(), /*#__PURE__*/ Text.accTitle(), /*#__PURE__*/ Text.accDescr(), slice],
  readFront: (m, path, value, report) => {
    const unsupported = (message: string) => report({ code: "unsupported", severity: "warning", at: "", message })
    if (path === "config.pie.donutHole" && typeof value === "number") {
      if (value > 0.9) unsupported(`donutHole ${value} leaves no ring to see; drawn at 0.9`)
      if (value < 0) unsupported(`donutHole ${value} is no hole; drawn as a whole pie`)
      const { ring: _, ...rest } = m
      return value > 0 ? { ...rest, ring: Math.min(value, 0.9) } : rest
    }
    if (path === "config.pie.textPosition" && typeof value === "number") {
      if (value < 0 || value > 1) {
        unsupported(`textPosition ${value} is off the pie; drawn at ${Math.min(Math.max(value, 0), 1)}`)
      }
      return { ...m, labelAt: Math.min(Math.max(value, 0), 1) }
    }
    if (path !== "config.pie.legendPosition" || typeof value !== "string") return undefined
    const legend = LEGENDS.find((l) => l === value)
    return legend !== undefined ? { ...m, legend } : value === "right" ? m : undefined
  },
  writeFront: (m) => Text.front(m, "pie", { donutHole: m.ring, textPosition: m.labelAt, legendPosition: m.legend })
})

/** `pie` text in and out. */
export const mermaid: Mermaid.Codec<Pie> = /*#__PURE__*/ Mermaid.make(PieType, grammar)
