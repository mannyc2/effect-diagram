/**
 * Mermaid's `xychart` (or `xychart-beta`) as a model, and a model back as Mermaid: its title, its
 * orientation, the axes (`x-axis "Title" [a, b, c]`, `x-axis "Title" 0 --> 10`, `y-axis "Title" 0 --> 100`),
 * and bars and lines (`bar "Name" [1, 2, 3]`, `line [4, 5 "a point's label"]`). Front matter's
 * `config.xyChart` gives the size, whether bar values are shown, whether the legend is, and the orientation.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/xychart), Copyright (c) 2026 kepano, MIT License; the
 * licence's text is in test/corpus/LICENSE-pele.
 */
import { Array, Result, Schema } from "effect"
import * as Reader from "../internal/model/Reader.ts"
import { isBand, isRange, type Axis, type Band, type Model, type Range, type Series, type as xychart } from "../types/XyChart.ts"
import * as Emit from "../internal/mermaid/Emit.ts"
import * as Jison from "../internal/mermaid/Jison.ts"
import { type Unread, unread } from "../internal/mermaid/Tokenizer.ts"
import * as Run from "../internal/mermaid/chart/Run.ts"
import * as Source from "./Source.ts"
import * as ConfigSection from "./ConfigSection.ts"
import * as Grammar from "./Grammar.ts"

/** The chart's section of the config. A size over 0 is drawn from 100 to 4000, rounded. */
const XYCHART = /* @__PURE__ */ ConfigSection.make("xyChart", {
  width: Schema.Finite.check(Schema.isGreaterThan(0)),
  height: Schema.Finite.check(Schema.isGreaterThan(0)),
  chartOrientation: Schema.Literal("horizontal"),
  showDataLabel: Schema.Boolean,
  showLegend: Schema.Boolean
})

// ---------------------------------------------------------------------------------------------- lexer

const rule = Jison.rule
const MAIN = "INITIAL axis_data axis_band_data data data_inner"

const RULES: ReadonlyArray<Jison.Rule> = [
  rule("string", /"/, { leave: true }),
  rule("string", /[^"]+/, { token: "STR" }),
  rule("string", /$/, { token: "STR" }),
  rule("acc_title", /[^\n]*/, { token: "acc_title_value", leave: true }),
  rule("acc_descr", /[^\n]*/, { token: "acc_descr_value", leave: true }),
  rule("acc_descr_multiline", /\}/, { leave: true }),
  rule("acc_descr_multiline", /[^}]+/, { token: "acc_descr_multiline_value" }),
  rule("acc_descr_multiline", /$/, { token: "acc_descr_multiline_value" }),
  rule(MAIN, /%%[^\n]*/, {}),
  // Only a line break directly after an axis or series ends it; one after spaces is skipped with them.
  rule("axis_data data", /\r?\n/, { token: "NEWLINE", leave: true }),
  rule(MAIN, /[\n\r]+/, { token: "NEWLINE" }),
  rule(MAIN, /title\b/, { token: "title" }),
  rule(MAIN, /accTitle\s*:\s*/, { token: "acc_title", enter: "acc_title" }),
  rule(MAIN, /accDescr\s*:\s*/, { token: "acc_descr", enter: "acc_descr" }),
  rule(MAIN, /accDescr\s*\{\s*/, { enter: "acc_descr_multiline" }),
  rule(MAIN, /xychart-beta\b/, { token: "XYCHART" }),
  rule(MAIN, /xychart\b/, { token: "XYCHART" }),
  rule(MAIN, /x-axis\b/, { token: "X_AXIS", enter: "axis_data" }),
  rule(MAIN, /y-axis\b/, { token: "Y_AXIS", enter: "axis_data" }),
  rule(MAIN, /vertical/, { token: "CHART_ORIENTATION" }),
  rule(MAIN, /horizontal/, { token: "CHART_ORIENTATION" }),
  rule(MAIN, /line\b/, { token: "LINE", enter: "data" }),
  rule(MAIN, /bar\b/, { token: "BAR", enter: "data" }),
  rule("axis_data", /\[/, { token: "SQUARE_BRACES_START", enter: "axis_band_data" }),
  rule("data", /\[/, { token: "SQUARE_BRACES_START", enter: "data_inner" }),
  rule("INITIAL axis_band_data data_inner", /\[/, { token: "SQUARE_BRACES_START" }),
  rule("data_inner axis_band_data", /\]/, { token: "SQUARE_BRACES_END", leave: true }),
  rule("INITIAL axis_data data", /\]/, { token: "SQUARE_BRACES_END" }),
  rule("axis_data", /-->/, { token: "ARROW_DELIMITER" }),
  rule("axis_data data_inner", /[+-]?(?:\d+(?:\.\d+)?|\.\d+)/, { token: "NUMBER_WITH_DECIMAL" }),
  rule(MAIN, /"/, { enter: "string" }),
  rule(MAIN, /[a-zA-Z]+/, { token: "ALPHA" }),
  rule(MAIN, /[0-9]+/, { token: "NUM" }),
  rule(MAIN, /\s+/, {}),
  rule(MAIN, /:/, { token: "COLON" }),
  rule(MAIN, /\+/, { token: "PLUS" }),
  rule(MAIN, /,/, { token: "COMMA" }),
  rule(MAIN, /=/, { token: "EQUALS" }),
  rule(MAIN, /\*/, { token: "MULT" }),
  rule(MAIN, /#/, { token: "BRKT" }),
  rule(MAIN, /_/, { token: "UNDERSCORE" }),
  rule(MAIN, /\./, { token: "DOT" }),
  rule(MAIN, /&/, { token: "AMP" }),
  rule(MAIN, /-/, { token: "MINUS" }),
  rule(MAIN, /;/, { token: "SEMI" }),
  rule(MAIN, /$/, { token: "EOF" })
]

const lex = Jison.lexer(RULES, { anyCase: true })

// ---------------------------------------------------------------------------------------------- parser

const WORD = new Set(["AMP", "NUM", "ALPHA", "PLUS", "EQUALS", "MULT", "DOT", "BRKT", "MINUS", "UNDERSCORE"])
const EOL = new Set(["NEWLINE", "SEMI", "EOF"])

const parse = (src: string, source: Source.Source): Result.Result<Model, Unread> =>
  Result.gen(function*() {
    const tokens = lex(src)
    const last = Array.lastNonEmpty(tokens)
    let i = 0
    const now = (): Jison.Token => tokens[i] ?? last
    const fail = (expected: string): Result.Result<never, Unread> => {
      const token = now()
      if (token.name === Jison.ERROR) return Result.fail(Run.unrecognized(token.at))
      return Result.fail(unread(token.at, `Expecting ${expected}, got '${token.name}'`))
    }
    const expect = (name: string): Result.Result<string, Unread> =>
      now().name === name ? Result.succeed(tokens[i++]?.text ?? "") : fail(`'${name}'`)
    const isText = (name: string): boolean => name === "STR" || WORD.has(name)
    const readText = (): Result.Result<string, Unread> => {
      const first = now().name
      if (!isText(first)) return fail("'STR', 'ALPHA', 'NUM'")
      let s = tokens[i++]?.text ?? ""
      if (first !== "STR") while (WORD.has(now().name)) s += tokens[i++]?.text ?? ""
      return Result.succeed(s)
    }
    const readRange = (): Result.Result<readonly [number, number], Unread> =>
      Result.gen(function*() {
        const min = Number(yield* expect("NUMBER_WITH_DECIMAL"))
        yield* expect("ARROW_DELIMITER")
        return [min, Number(yield* expect("NUMBER_WITH_DECIMAL"))] as const
      })
    const readPoints = (): Result.Result<ReadonlyArray<Readonly<{ value: number; label: string }>>, Unread> =>
      Result.gen(function*() {
        const out: Array<Readonly<{ value: number; label: string }>> = []
        yield* expect("SQUARE_BRACES_START")
        for (;;) {
          const value = Number(yield* expect("NUMBER_WITH_DECIMAL"))
          const label = now().name === "STR" ? (tokens[i++]?.text ?? "") : ""
          out.push({ value, label })
          if (now().name !== "COMMA") break
          i++
        }
        yield* expect("SQUARE_BRACES_END")
        return out
      })

    let title = source.title
    let accTitle: string | undefined
    let accDescr: string | undefined
    let rawOrientation: "vertical" | "horizontal" | undefined
    let xKind: "band" | "linear" = "band"
    let xTitle = ""
    let xCategories: Array<string> = []
    let xMin = 0
    let xMax = 0
    let hasSetX = false
    let derivedX = false
    let yTitle = ""
    let yMin = Infinity
    let yMax = -Infinity
    let hasSetY = false
    const series: Array<Series> = []

    const addPlot = (kind: "line" | "bar", rawTitle: string, data: ReadonlyArray<Readonly<{ value: number; label: string }>>): void => {
      let values = data.map((point) => point.value)
      if (values.length > 0) {
        if (!hasSetX) {
          xKind = "linear"
          xMin = 1
          xMax = values.length
          hasSetX = true
          derivedX = true
        }
        if (xKind === "band" && values.length > xCategories.length) values = values.slice(0, xCategories.length)
        if (!hasSetY) {
          for (const value of values) {
            if (value < yMin) yMin = value
            if (value > yMax) yMax = value
          }
        }
      }
      const plotTitle = rawTitle.trim()
      const hasLabels = kind === "line" && data.some((point) => point.label.trim() !== "")
      series.push({
        kind,
        ...(plotTitle === "" ? {} : { title: plotTitle }),
        values,
        ...(hasLabels ? { labels: data.slice(0, values.length).map((point) => point.label.trim()) } : {})
      })
    }

    for (;;) {
      if (EOL.has(now().name)) i++
      else if (now().name !== "XYCHART") break
      else {
        i++
        if (now().name === "CHART_ORIENTATION") {
          rawOrientation = (tokens[i++]?.text ?? "") === "horizontal" ? "horizontal" : "vertical"
        }
      }
    }

    while (now().name !== Jison.END) {
      const token = now()
      i++
      switch (token.name) {
        case "title":
          title = (yield* readText()).trim()
          break
        case "X_AXIS":
        case "Y_AXIS": {
          const heading = isText(now().name) ? (yield* readText()).trim() : undefined
          if (token.name === "X_AXIS" && now().name === "SQUARE_BRACES_START") {
            const categories: Array<string> = []
            do {
              i++
              categories.push((yield* readText()).trim())
            } while (now().name === "COMMA")
            yield* expect("SQUARE_BRACES_END")
            xKind = "band"
            xCategories = categories
            hasSetX = true
            derivedX = false
          } else if (now().name === "NUMBER_WITH_DECIMAL" || heading === undefined) {
            const [min, max] = yield* readRange()
            if (token.name === "X_AXIS") {
              xKind = "linear"
              xMin = min
              xMax = max
              hasSetX = true
              derivedX = false
            } else {
              yMin = min
              yMax = max
              hasSetY = true
            }
          }
          if (token.name === "X_AXIS") xTitle = heading ?? ""
          else yTitle = heading ?? ""
          break
        }
        case "LINE":
        case "BAR": {
          const heading = now().name === "SQUARE_BRACES_START" ? "" : yield* readText()
          addPlot(token.name === "LINE" ? "line" : "bar", heading, yield* readPoints())
          break
        }
        case "acc_title":
          accTitle = (yield* expect("acc_title_value")).trim().replace(/^\s+/g, "")
          break
        case "acc_descr":
          accDescr = (yield* expect("acc_descr_value")).trim().replace(/\n\s+/g, "\n")
          break
        case "acc_descr_multiline_value":
          accDescr = token.text.trim().replace(/\n\s+/g, "\n")
          break
        default:
          i--
          return yield* fail("'title', 'X_AXIS', 'Y_AXIS', 'LINE', 'BAR', 'acc_title', 'acc_descr', 'acc_descr_multiline_value'")
      }
      while (EOL.has(now().name)) i++
    }

    const config = XYCHART(source.config)
    const titled = (text: string): { title?: string } => (text === "" ? {} : { title: text })
    const xAxis: Axis | Band | Range | undefined = derivedX
      ? xTitle === "" ? undefined : { title: xTitle }
      : xKind === "band"
        ? hasSetX ? { ...titled(xTitle), categories: xCategories } : xTitle === "" ? undefined : { title: xTitle }
        : { ...titled(xTitle), min: xMin, max: xMax }
    const yAxis: Axis | Range | undefined = hasSetY
      ? { ...titled(yTitle), min: yMin, max: yMax }
      : yTitle === "" ? undefined : { title: yTitle }
    const orientation = rawOrientation ?? config.chartOrientation
    return {
      ...(title === undefined ? {} : { title }),
      ...(accTitle === undefined || accTitle === "" ? {} : { accTitle }),
      ...(accDescr === undefined || accDescr === "" ? {} : { accDescr }),
      ...(orientation === undefined ? {} : { orientation }),
      ...(xAxis === undefined ? {} : { xAxis }),
      ...(yAxis === undefined ? {} : { yAxis }),
      series,
      ...(config.showDataLabel === true ? { showValues: true } : {}),
      ...(config.showLegend === false ? { legend: false } : {}),
      ...(config.width === undefined ? {} : { width: Math.round(Math.min(Math.max(config.width, 100), 4000)) }),
      ...(config.height === undefined ? {} : { height: Math.round(Math.min(Math.max(config.height, 100), 4000)) })
    }
  })

// ---------------------------------------------------------------------------------------------- encode

/** A string as Mermaid's lexer reads one: the characters up to the next quote, a backslash among them as itself. */
const quote = (text: string): string => `"${text.replace(/"/g, '\\"')}"`

const named = (title: string | undefined): string => (title === undefined ? "" : `${quote(title)} `)

const encode = (model: Model): string => {
  const title = Source.titled(
    model.title,
    /^\s|\s$|"/,
    Emit.configBlock("xyChart", {
      width: model.width,
      height: model.height,
      showDataLabel: model.showValues === true ? true : undefined,
      showLegend: model.legend === false ? false : undefined
    })
  )
  const x = model.xAxis
  const y = model.yAxis
  const xLine = x === undefined ? [] : isBand(x) ? [`  x-axis ${named(x.title)}[${x.categories.map(quote).join(", ")}]`] : isRange(x) ? [`  x-axis ${named(x.title)}${x.min} --> ${x.max}`] : x.title === undefined ? [] : [`  x-axis ${quote(x.title)}`]
  const yLine = y === undefined ? [] : "min" in y ? [`  y-axis ${named(y.title)}${y.min} --> ${y.max}`] : y.title === undefined ? [] : [`  y-axis ${quote(y.title)}`]
  return [
    ...title.front,
    `xychart${model.orientation === undefined ? "" : ` ${model.orientation}`}`,
    ...(title.line === undefined ? [] : [`  title ${quote(title.line)}`]),
    ...Emit.accLines(model),
    ...xLine,
    ...yLine,
    ...model.series.map((item) => {
      const values = item.values.map((value, i) => `${value}${item.labels?.[i] === undefined || item.labels[i] === "" ? "" : ` ${quote(item.labels[i] ?? "")}`}`)
      return `  ${item.kind} ${named(item.title)}[${values.join(", ")}]`
    })
  ].join("\n") + "\n"
}

/**
 * Mermaid's `xychart` or `xychart-beta`, read into the xy chart's model and written back, with the type it reads
 * into.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const grammar: Grammar.Grammar<Model> = Grammar.make({
  type: xychart,
  keywords: [["xychart", /^\s*xychart(-beta)?/]],
  decode: (text) => Run.readResult("xychart", "an xy chart", text, parse),
  encode: Reader.always(encode)
})
