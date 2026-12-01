/**
 * Mermaid's `quadrantChart` as a model, and a model back as Mermaid: its title, the two axes' ends, the four
 * quadrants' names, and each point as `Name: [x, y]` with an optional class (`Name:::class`) and styles
 * (`radius`, `color`, `stroke-color`, `stroke-width`), and `classDef` for styles points share. Front matter's
 * `config.quadrantChart` gives the chart's width and height.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/quadrant), Copyright (c) 2026 kepano, MIT License; the
 * licence's text is in test/corpus/LICENSE-pele.
 */
import { Array, Result, Schema } from "effect"
import * as Reader from "../internal/model/Reader.ts"
import type { Ends, Model, Point, Quadrants, Style } from "../types/Quadrant.ts"
import { QUADRANTS, type as quadrantChart } from "../types/Quadrant.ts"
import * as Emit from "../internal/mermaid/Emit.ts"
import * as Jison from "../internal/mermaid/Jison.ts"
import { type Unread, unread } from "../internal/mermaid/Tokenizer.ts"
import * as Run from "../internal/mermaid/chart/Run.ts"
import * as Source from "./Source.ts"
import * as ConfigSection from "./ConfigSection.ts"
import * as Grammar from "./Grammar.ts"

/** The chart's section of the config: a size of 0 or more, drawn from 100 to 4000, rounded. */
const QUADRANT = /* @__PURE__ */ ConfigSection.make("quadrantChart", {
  chartWidth: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0)),
  chartHeight: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0))
})

// ---------------------------------------------------------------------------------------------- lexer

const rule = Jison.rule

const RULES: ReadonlyArray<Jison.Rule> = [
  rule("title", /[^\n]*/, { token: "title_value", leave: true }),
  rule("acc_title", /[^\n]*/, { token: "acc_title_value", leave: true }),
  rule("acc_descr", /[^\n]*/, { token: "acc_descr_value", leave: true }),
  rule("acc_descr_multiline", /\}/, { leave: true }),
  rule("acc_descr_multiline", /[^}]+/, { token: "acc_descr_multiline_value" }),
  rule("acc_descr_multiline", /$/, { token: "acc_descr_multiline_value" }),
  rule("string", /"/, { leave: true }),
  rule("string", /[^"]+/, { token: "STR" }),
  rule("string", /$/, { token: "STR" }),
  rule("md_string", /`"/, { leave: true }),
  rule("md_string", /[^`"]+/, { token: "MD_STR" }),
  rule("class_name", /\w+/, { token: "class_name", leave: true }),
  // Mermaid's `(1)|(0(.\d+)?)`, where `.` is any character within a line.
  rule("point_start", /1|0(?:.\d+)?/, { token: "point_x", enter: "point_x" }),
  rule("point_start", /\s*\] */, { leave: true }),
  rule("point_x", /\s*,\s*/, { leave: true, enter: "point_y" }),
  rule("point_y", /1|0(?:.\d+)?/, { token: "point_y", leave: true }),
  rule("INITIAL", /%%[^\n]*/, {}),
  rule("INITIAL", /[\n\r]+/, { token: "NEWLINE" }),
  rule("INITIAL", /title\b/, { token: "title", enter: "title" }),
  rule("INITIAL", /accTitle\s*:\s*/, { token: "acc_title", enter: "acc_title" }),
  rule("INITIAL", /accDescr\s*:\s*/, { token: "acc_descr", enter: "acc_descr" }),
  rule("INITIAL", /accDescr\s*\{\s*/, { enter: "acc_descr_multiline" }),
  rule("INITIAL", / *x-axis */, { token: "X-AXIS" }),
  rule("INITIAL", / *y-axis */, { token: "Y-AXIS" }),
  rule("INITIAL", / *--+> */, { token: "AXIS-TEXT-DELIMITER" }),
  rule("INITIAL", / *quadrant-1 */, { token: "QUADRANT_1" }),
  rule("INITIAL", / *quadrant-2 */, { token: "QUADRANT_2" }),
  rule("INITIAL", / *quadrant-3 */, { token: "QUADRANT_3" }),
  rule("INITIAL", / *quadrant-4 */, { token: "QUADRANT_4" }),
  rule("INITIAL", / *quadrantChart */, { token: "QUADRANT" }),
  rule("INITIAL", /classDef\b/, { token: "CLASSDEF" }),
  rule("INITIAL", /"`/, { enter: "md_string" }),
  rule("INITIAL", /"/, { enter: "string" }),
  rule("INITIAL", /:::/, { enter: "class_name" }),
  rule("INITIAL", /\s*:\s*\[\s*/, { token: "point_start", enter: "point_start" }),
  rule("INITIAL", /[a-zA-Z]+/, { token: "ALPHA" }),
  rule("INITIAL", /[^\x00-\x7f]+/, { token: "UNICODE_TEXT" }),
  rule("INITIAL", /[0-9]+/, { token: "NUM" }),
  rule("INITIAL", /:/, { token: "COLON" }),
  rule("INITIAL", /\+/, { token: "PLUS" }),
  rule("INITIAL", /,/, { token: "COMMA" }),
  rule("INITIAL", /=/, { token: "EQUALS" }),
  rule("INITIAL", /\*/, { token: "MULT" }),
  rule("INITIAL", /#/, { token: "BRKT" }),
  rule("INITIAL", /_/, { token: "UNDERSCORE" }),
  rule("INITIAL", /\./, { token: "DOT" }),
  rule("INITIAL", /&/, { token: "AMP" }),
  rule("INITIAL", /-/, { token: "MINUS" }),
  rule("INITIAL", /[ \t\v\f]/, { token: "SPACE" }),
  rule("INITIAL", /;/, { token: "SEMI" }),
  rule("INITIAL", /[!$%'`?\\/]/, { token: "PUNCTUATION" }),
  rule("INITIAL", /$/, { token: "EOF" })
]

const lex = Jison.lexer(RULES, { anyCase: true })

// ---------------------------------------------------------------------------------------------- parser

const WORD = new Set(["PUNCTUATION", "AMP", "NUM", "ALPHA", "COMMA", "PLUS", "EQUALS", "MULT", "DOT", "BRKT", "UNDERSCORE", "UNICODE_TEXT"])
const ID = new Set(["ALPHA", "NUM", "MINUS", "COMMA", "COLON", "AMP", "BRKT", "MULT", "UNICODE_TEXT"])
const STYLE = new Set(["ALPHA", "NUM", "COLON", "SPACE", "BRKT", "MINUS"])
const EOL = new Set(["NEWLINE", "SEMI", "EOF"])
const TEXT_TOKENS = "'STR', 'MD_STR', 'ALPHA', 'NUM', 'UNICODE_TEXT', 'PUNCTUATION'"

const RE_NUMBER = /^\d+$/
const RE_HEX = /^#?([\dA-Fa-f]{6}|[\dA-Fa-f]{3})$/
const RE_PIXELS = /^\d+px$/

const hex = (color: string): string => (color.startsWith("#") ? color : `#${color}`)

const keyValue = (style: string): readonly [string, string] => {
  const s = style.trim()
  const colon = s.indexOf(":")
  if (colon === -1) return [s, "undefined"]
  const rest = s.slice(colon + 1).trimStart()
  const next = rest.indexOf(":")
  return [s.slice(0, colon).trimEnd(), next === -1 ? rest : rest.slice(0, next).trimEnd()]
}

const parseStyles = (styles: ReadonlyArray<string>, at: number): Result.Result<Style, Unread> => {
  let radius: number | undefined
  let color: string | undefined
  let strokeColor: string | undefined
  let strokeWidth: number | undefined
  for (const style of styles) {
    const [key, value] = keyValue(style)
    if (key === "radius") {
      if (!RE_NUMBER.test(value)) return Result.fail(unread(at, `value for ${key} ${value} is invalid, please use a valid number`))
      radius = parseInt(value, 10)
    } else if (key === "color") {
      if (!RE_HEX.test(value)) return Result.fail(unread(at, `value for ${key} ${value} is invalid, please use a valid hex code`))
      color = hex(value)
    } else if (key === "stroke-color") {
      if (!RE_HEX.test(value)) return Result.fail(unread(at, `value for ${key} ${value} is invalid, please use a valid hex code`))
      strokeColor = hex(value)
    } else if (key === "stroke-width") {
      if (!RE_PIXELS.test(value)) return Result.fail(unread(at, `value for ${key} ${value} is invalid, please use a valid number of pixels (eg. 10px)`))
      strokeWidth = parseInt(value, 10)
    } else {
      return Result.fail(unread(at, `style named ${key} is not supported.`))
    }
  }
  return Result.succeed({
    ...(radius === undefined ? {} : { radius }),
    ...(color === undefined ? {} : { color }),
    ...(strokeColor === undefined ? {} : { strokeColor }),
    ...(strokeWidth === undefined ? {} : { strokeWidth })
  })
}

const nonEmpty = (value: string | undefined): string | undefined => (value === undefined || value === "" ? undefined : value)

const endsOf = (low: string | undefined, high: string | undefined): Ends | undefined => {
  const a = nonEmpty(low)
  const b = nonEmpty(high)
  return a === undefined && b === undefined ? undefined : { ...(a === undefined ? {} : { low: a }), ...(b === undefined ? {} : { high: b }) }
}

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
    const isText = (name: string): boolean => name === "STR" || name === "MD_STR" || WORD.has(name)
    const readText = (): Result.Result<string, Unread> => {
      if (!isText(now().name)) return fail(TEXT_TOKENS)
      let s = tokens[i++]?.text ?? ""
      while (WORD.has(now().name) || now().name === "SPACE" || now().name === "MINUS") s += tokens[i++]?.text ?? ""
      return Result.succeed(s)
    }
    const readStyles = (): Result.Result<ReadonlyArray<string>, Unread> => {
      const out: Array<string> = []
      for (;;) {
        if (!STYLE.has(now().name)) return fail("'ALPHA', 'NUM', 'COLON', 'SPACE', 'BRKT', 'MINUS'")
        let s = tokens[i++]?.text ?? ""
        while (STYLE.has(now().name)) s += tokens[i++]?.text ?? ""
        out.push(s.trim())
        if (now().name !== "COMMA") return Result.succeed(out)
        i++
      }
    }

    let title = source.title
    let accTitle: string | undefined
    let accDescr: string | undefined
    let xLeft: string | undefined
    let xRight: string | undefined
    let yBottom: string | undefined
    let yTop: string | undefined
    const quadrantLabels: Array<string | undefined> = [undefined, undefined, undefined, undefined]
    const points: Array<Point> = []
    const classes: Record<string, Style> = {}

    while (EOL.has(now().name) || now().name === "SPACE") i++
    yield* expect("QUADRANT")

    while (now().name !== Jison.END) {
      while (now().name === "SPACE") i++
      const token = now()
      const name = token.name
      switch (name) {
        case "CLASSDEF": {
          const begin = token.at
          i++
          yield* expect("SPACE")
          if (!ID.has(now().name)) return yield* fail("'ALPHA', 'NUM', 'UNICODE_TEXT'")
          let id = tokens[i++]?.text ?? ""
          while (ID.has(now().name)) id += tokens[i++]?.text ?? ""
          yield* expect("SPACE")
          classes[id] = yield* parseStyles(yield* readStyles(), begin)
          break
        }
        case "X-AXIS":
        case "Y-AXIS": {
          i++
          let from = yield* readText()
          let to: string | undefined
          if (now().name === "AXIS-TEXT-DELIMITER") {
            i++
            if (isText(now().name)) to = yield* readText()
            else from += " ⟶ "
          }
          if (name === "X-AXIS") {
            xLeft = from.trim()
            if (to !== undefined) xRight = to.trim()
          } else {
            yBottom = from.trim()
            if (to !== undefined) yTop = to.trim()
          }
          break
        }
        case "QUADRANT_1":
        case "QUADRANT_2":
        case "QUADRANT_3":
        case "QUADRANT_4": {
          i++
          quadrantLabels[Number(name.slice(-1)) - 1] = (yield* readText()).trim()
          break
        }
        case "title":
          i++
          title = (yield* expect("title_value")).trim()
          break
        case "acc_title":
          i++
          accTitle = (yield* expect("acc_title_value")).trim().replace(/^\s+/g, "")
          break
        case "acc_descr":
          i++
          accDescr = (yield* expect("acc_descr_value")).trim().replace(/\n\s+/g, "\n")
          break
        case "acc_descr_multiline_value":
          i++
          accDescr = token.text.trim().replace(/\n\s+/g, "\n")
          break
        default:
          if (isText(name)) {
            const begin = token.at
            const label = (yield* readText()).trim()
            const className = now().name === "class_name" ? (tokens[i++]?.text ?? "") : ""
            yield* expect("point_start")
            const x = Number(yield* expect("point_x"))
            const y = Number(yield* expect("point_y"))
            const style = STYLE.has(now().name) ? yield* parseStyles(yield* readStyles(), begin) : {}
            points.push({ label, x, y, ...(className === "" ? {} : { class: className }), ...style })
          }
      }
      if (!EOL.has(now().name)) return yield* fail("'NEWLINE', 'SEMI', 'EOF'")
      i++
    }

    const config = QUADRANT(source.config)
    const quadrants: Quadrants = Object.fromEntries(QUADRANTS.flatMap((key, index) => {
      const value = nonEmpty(quadrantLabels[index])
      return value === undefined ? [] : [[key, value] as const]
    }))
    const xAxis = endsOf(xLeft, xRight)
    const yAxis = endsOf(yBottom, yTop)
    return {
      ...(title === undefined ? {} : { title }),
      ...(accTitle === undefined || accTitle === "" ? {} : { accTitle }),
      ...(accDescr === undefined || accDescr === "" ? {} : { accDescr }),
      ...(xAxis === undefined ? {} : { xAxis }),
      ...(yAxis === undefined ? {} : { yAxis }),
      ...(Object.keys(quadrants).length === 0 ? {} : { quadrants }),
      points,
      ...(Object.keys(classes).length === 0 ? {} : { classes }),
      ...(config.chartWidth === undefined ? {} : { width: Math.round(Math.max(100, Math.min(config.chartWidth, 4000))) }),
      ...(config.chartHeight === undefined ? {} : { height: Math.round(Math.max(100, Math.min(config.chartHeight, 4000))) })
    }
  })

// ---------------------------------------------------------------------------------------------- encode

const styleText = (style: Style): ReadonlyArray<string> => [
  ...(style.radius === undefined ? [] : [`radius: ${style.radius}`]),
  ...(style.color === undefined ? [] : [`color: ${style.color}`]),
  ...(style.strokeColor === undefined ? [] : [`stroke-color: ${style.strokeColor}`]),
  ...(style.strokeWidth === undefined ? [] : [`stroke-width: ${style.strokeWidth}px`])
]

const encode = (model: Model): string => {
  const title = Source.titled(model.title, /^\s|\s$/, Emit.configBlock("quadrantChart", { chartWidth: model.width, chartHeight: model.height }))
  const axis = (name: string, value: Ends | undefined): ReadonlyArray<string> =>
    value === undefined ? [] : [`  ${name} ${value.low ?? ""}${value.high === undefined ? "" : ` --> ${value.high}`}`.trimEnd()]
  return [
    ...title.front,
    "quadrantChart",
    ...(title.line === undefined ? [] : [`  title ${title.line}`]),
    ...Emit.accLines(model),
    ...axis("x-axis", model.xAxis),
    ...axis("y-axis", model.yAxis),
    ...QUADRANTS.flatMap((name, index) => (model.quadrants?.[name] === undefined ? [] : [`  quadrant-${index + 1} ${model.quadrants[name]}`])),
    ...model.points.map((point) => {
      const own = styleText(point)
      return `  ${point.label}${point.class === undefined ? "" : `:::${point.class}`}: [${point.x}, ${point.y}]${own.length === 0 ? "" : ` ${own.join(", ")}`}`
    }),
    ...Object.entries(model.classes ?? {}).map(([name, style]) => `  classDef ${name} ${styleText(style).join(", ")}`)
  ].join("\n") + "\n"
}

/**
 * Mermaid's `quadrantChart`, read into the quadrant chart's model and written back, with the type it reads into.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const grammar: Grammar.Grammar<Model> = Grammar.make({
  type: quadrantChart,
  keywords: [["quadrantChart", /^\s*quadrantChart/]],
  decode: (text) => Run.readResult("quadrant", "a quadrant chart", text, parse),
  encode: Reader.always(encode)
})
