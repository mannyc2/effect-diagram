/**
 * Mermaid `pie`: `showData` and a title after the keyword, then slices as `"label" : value`.
 *
 * @since 1.0.0
 */
import * as R from "@effect-diagram/core/kit/Mermaid"
import * as K from "@effect-diagram/core/kit/MermaidForm"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import * as Problem from "@effect-diagram/doc/Problem"
import * as F from "@effect-diagram/grammar/Form"
import * as Number from "effect/Number"
import { Pie } from "./index.ts"

const lines = /*#__PURE__*/ F.of(Pie)
const TITLE: F.As = { re: ".*", read: globalThis.String, write: globalThis.String }
const LABEL: F.As = {
  re: "\"(?:[^\"\\\\]|\\\\.)*\"|[^\\s\"][^\"]*?",
  read: (raw) => R.unquote(raw),
  write: R.chartQuote
}

/** A share of the radius, said in config as `key`: one past its range is drawn at `why`'s end of it. */
const share = (field: string, maximum: number, why: (v: number) => string): K.Setting => ({
  read: (m, v, report) => {
    if (typeof v !== "number") return undefined
    const drawn = Number.clamp(v, { minimum: 0, maximum })
    if (drawn !== v) report(Problem.make("unsupported", "", why(v)))
    return drawn === 0 && field === "ring" ? m : { ...m, [field]: drawn }
  },
  write: (m) => m[field]
})

const slice =
  /*#__PURE__*/ (() => lines.add("slices", F.line`${F.text("label", LABEL)} : ${F.num("value", "a value")}`))()

export const grammar: K.Form = /*#__PURE__*/ (() => ({
  keyword: "pie",
  header: F.line`pie${F.opt` ${F.words("showData", [[true, "showData"]])}`}${F.opt` title ${{
    ...F.text("title", TITLE),
    write: () => undefined
  }}`}`,
  titled: true,
  expects: "a slice, such as \"Dogs\" : 386, or a title",
  lines: K.lines,
  statements: [
    K.meta("line"),
    {
      ...slice,
      read: (got, cx) => {
        const label = LABEL.read(F.str(got[0]))
        if (cx.find("slices", label) === undefined) return slice.read(got, cx)
        cx.report(K.lossy(`the slice ${label} is named twice; its first value is kept`))
      }
    }
  ],
  config: {
    section: "pie",
    keys: {
      donutHole: share(
        "ring",
        0.9,
        (v) =>
          v < 0
            ? `donutHole ${v} is no hole; drawn as a whole pie`
            : `donutHole ${v} leaves no ring to see; drawn at 0.9`
      ),
      textPosition: share("labelAt", 1, (v) => `textPosition ${v} is off the pie; drawn at ${v < 0 ? 0 : 1}`),
      legendPosition: { field: "legend", unless: "right" }
    }
  }
}))()

export const mermaid = /*#__PURE__*/ Mermaid.make(Pie, grammar)
