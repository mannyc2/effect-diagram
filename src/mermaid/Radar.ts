/**
 * Mermaid's `radar-beta` as a model, and a model back as Mermaid: its title, its axes (`axis id["Label"]`),
 * its curves, each with a value for every axis in order (`curve id["Label"]{1, 2, 3}`) or by axis name
 * (`curve id{a: 1, b: 2}`), and the options `showLegend`, `ticks`, `max`, `min` and `graticule`. Front matter's
 * `config.radar` gives the chart's width and height.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/radar/parser.ts, model.ts), Copyright (c) 2026 kepano, MIT
 * License; the licence's text is in test/corpus/LICENSE-pele.
 */
import { Result, Schema } from "effect"
import * as Reader from "../internal/model/Reader.ts"
import { MAX_TICKS, type Axis, type Curve, type Graticule, type Model, type as radar } from "../types/Radar.ts"
import * as Emit from "../internal/mermaid/Emit.ts"
import * as Run from "../internal/mermaid/chart/Run.ts"
import { type Unread, unread } from "../internal/mermaid/Tokenizer.ts"
import { parseRadar } from "../internal/mermaid/chart/RadarParser.ts"
import * as Source from "./Source.ts"
import * as ConfigSection from "./ConfigSection.ts"
import * as Grammar from "./Grammar.ts"

/** The chart's section of the config: a size of at least 1, drawn at most 4000. */
const RADAR = /* @__PURE__ */ ConfigSection.make("radar", {
  width: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(1)),
  height: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(1))
})

const parse = (src: string, source: Source.Source): Result.Result<Model, Unread> => {
  const parsed = parseRadar(src)
  if (Result.isFailure(parsed)) return Result.fail(parsed.failure)
  const ast = parsed.success
  const axes: Array<Axis> = ast.axes.map((axis) => ({ id: axis.name, ...(axis.label === undefined || axis.label === axis.name ? {} : { label: axis.label }) }))
  const curves: Array<Curve> = []
  for (const curve of ast.curves) {
    const first = curve.entries[0]
    let values: Array<number>
    if (first?.axis === undefined) values = curve.entries.map((entry) => entry.value)
    else {
      if (axes.length === 0) return Result.fail(unread(0, "Axes must be populated before curves for reference entries"))
      const byAxis = new Map<string, number>()
      for (const entry of curve.entries) if (entry.axis !== undefined && !byAxis.has(entry.axis.$refText)) byAxis.set(entry.axis.$refText, entry.value)
      values = []
      for (const axis of axes) {
        const value = byAxis.get(axis.id)
        if (value === undefined) return Result.fail(unread(0, `The curve "${curve.name}" has no value for the axis ${axis.label ?? axis.id}`))
        values.push(value)
      }
    }
    curves.push({ id: curve.name, ...(curve.label === undefined || curve.label === curve.name ? {} : { label: curve.label }), values })
  }
  let ticks: number | undefined
  let min: number | undefined
  let max: number | undefined
  let graticule: Graticule | undefined
  let legend: boolean | undefined
  for (const option of ast.options) {
    if (option.name === "showLegend") legend = option.value
    else if (option.name === "graticule") graticule = option.value
    else if (option.name === "ticks") ticks = Math.min(option.value, MAX_TICKS)
    else if (option.name === "min") min = option.value
    else max = option.value
  }
  const config = RADAR(source.config)
  const heading = ast.title !== undefined && ast.title !== "" ? ast.title : source.title
  return Result.succeed({
    ...(heading === undefined ? {} : { title: heading }),
    ...(ast.accTitle === undefined || ast.accTitle === "" ? {} : { accTitle: ast.accTitle.replace(/^\s+/g, "") }),
    ...(ast.accDescr === undefined || ast.accDescr === "" ? {} : { accDescr: ast.accDescr.replace(/\n\s+/g, "\n") }),
    axes,
    curves,
    ...(ticks === undefined ? {} : { ticks }),
    ...(min === undefined ? {} : { min }),
    ...(max === undefined ? {} : { max }),
    ...(graticule === undefined ? {} : { graticule }),
    ...(legend === undefined ? {} : { legend }),
    ...(config.width === undefined ? {} : { width: Math.min(config.width, 4000) }),
    ...(config.height === undefined ? {} : { height: Math.min(config.height, 4000) })
  })
}

const named = (item: Axis | Curve): string => `${item.id}${item.label === undefined ? "" : `[${Emit.quoteEscaped(item.label)}]`}`

const encode = (model: Model): string => {
  const title = Source.titled(model.title, Source.LANGIUM_TITLE, Emit.configBlock("radar", { width: model.width, height: model.height }))
  return [
    ...title.front,
    "radar-beta",
    ...(title.line === undefined ? [] : [`  title ${title.line}`]),
    ...Emit.accLines(model),
    ...(model.axes.length === 0 ? [] : [`  axis ${model.axes.map(named).join(", ")}`]),
    ...model.curves.map((curve) => `  curve ${named(curve)}{${curve.values.join(", ")}}`),
    ...(model.legend === undefined ? [] : [`  showLegend ${model.legend}`]),
    ...(model.ticks === undefined ? [] : [`  ticks ${model.ticks}`]),
    ...(model.min === undefined ? [] : [`  min ${model.min}`]),
    ...(model.max === undefined ? [] : [`  max ${model.max}`]),
    ...(model.graticule === undefined ? [] : [`  graticule ${model.graticule}`])
  ].join("\n") + "\n"
}

/**
 * Mermaid's `radar-beta`, read into the radar chart's model and written back, with the type it reads into.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const grammar: Grammar.Grammar<Model> = Grammar.make({
  type: radar,
  keywords: [["radar", /^\s*radar-beta/]],
  decode: (text) => Run.readResult("radar", "a radar chart", text, parse),
  encode: Reader.always(encode)
})
