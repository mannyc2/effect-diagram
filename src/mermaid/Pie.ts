/**
 * Mermaid's `pie` as a model, and a model back as Mermaid: its title, accessible words, `showData`, and its
 * slices as `"name" : value`. A slice named twice keeps its first value, as Mermaid does. Front matter's
 * `config.pie` gives the ring's hole (`donutHole`), where the shares are written (`textPosition`) and where
 * the legend is (`legendPosition`).
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/pie/parser.ts, model.ts), Copyright (c) 2026 kepano, MIT
 * License; the licence's text is in test/corpus/LICENSE-pele.
 */
import { Result, Schema } from "effect"
import * as Reader from "../internal/model/Reader.ts"
import type { Model, Slice } from "../types/Pie.ts"
import { LEGENDS, type as pie } from "../types/Pie.ts"
import * as Emit from "../internal/mermaid/Emit.ts"
import * as Run from "../internal/mermaid/chart/Run.ts"
import { LABEL_AT, RING } from "../internal/types/Ranges.ts"
import {
  ACC_DESCR,
  ACC_TITLE,
  Cursor,
  DIRECTIVE,
  keyword,
  NEWLINE,
  SINGLE_LINE_COMMENT,
  STRING,
  TITLE,
  WHITESPACE,
  YAML,
  accDescrValue,
  accTitleValue,
  stringValue,
  titleValue,
  tokenize,
  unread,
  type Unread,
  type Scanner,
  type TokenType
} from "../internal/mermaid/Tokenizer.ts"
import * as Source from "./Source.ts"
import * as ConfigSection from "./ConfigSection.ts"
import * as Grammar from "./Grammar.ts"

/** The pie's section of the config. The legend's place is any value, read as the words it is written as. */
const PIE = /* @__PURE__ */ ConfigSection.make("pie", {
  donutHole: Schema.Finite.check(Schema.isBetween({ minimum: RING.minimum, maximum: RING.maximum, exclusiveMinimum: true })),
  textPosition: Schema.Finite.check(Schema.isBetween({ minimum: LABEL_AT.minimum, maximum: LABEL_AT.maximum })),
  legendPosition: Schema.Unknown
})

enum T {
  showData,
  pie,
  colon,
  number,
  accDescr,
  accTitle,
  title,
  string,
  newline
}

const digits = (src: string, from: number): number => {
  let i = from
  for (let c = src.charCodeAt(i); c >= 48 && c <= 57; c = src.charCodeAt(i)) i++
  return i
}

// Answers as Mermaid's NUMBER_PIE pattern does, without rereading a long run of digits from each of them.
const numberScanner = (): Scanner => {
  let from = 0
  let end = 0
  let fraction = -1
  return (src, p) => {
    const at = src.charCodeAt(p) === 45 ? p + 1 : p
    if (at < from || at >= end) {
      from = at
      end = digits(src, at)
      fraction = -1
      if (end > at && src.charCodeAt(end) === 46) {
        const stop = digits(src, end + 1)
        const length = stop - end - 1
        if (length > 0 && src.charCodeAt(stop) !== 46) fraction = stop
        else if (length > 1) fraction = stop - 1
      }
    }
    if (end === at) return -1
    if (fraction >= 0) return fraction
    if (src.charCodeAt(at) === 48) return src.charCodeAt(at + 1) === 46 ? -1 : at + 1
    if (src.charCodeAt(end) !== 46) return end
    return end - 1 > at ? end - 1 : -1
  }
}

const TOKENS: ReadonlyArray<TokenType> = [
  keyword("showData"),
  keyword("pie"),
  { name: ":", pattern: ":" },
  { name: "NUMBER_PIE", pattern: /(?:-?[0-9]+\.[0-9]+(?!\.))|(?:-?(0|[1-9][0-9]*)(?!\.))/y, scanner: numberScanner, first: "-0123456789" },
  ACC_DESCR,
  ACC_TITLE,
  TITLE,
  STRING,
  NEWLINE,
  WHITESPACE,
  YAML,
  DIRECTIVE,
  SINGLE_LINE_COMMENT
]

const parse = (src: string, source: Source.Source): Result.Result<Model, Unread> => {
  const tokens = tokenize(src, TOKENS, Run.WORDING)
  if (Result.isFailure(tokens)) return Result.fail(tokens.failure)
  const r = new Cursor(tokens.success, TOKENS, Run.WORDING)
  let showData = false
  let title: string | undefined
  let accTitle: string | undefined
  let accDescr: string | undefined
  const slices = new Map<string, Slice>()
  const endOfLine = (): void => {
    if (r.kind === -1) return
    if (r.kind !== T.newline) {
      r.fail("a line break or the end of input")
      return
    }
    while (r.kind === T.newline) r.i++
  }
  while (r.kind === T.newline) r.i++
  r.expect(T.pie)
  showData = r.accept(T.showData)
  while (r.kind !== -1) {
    switch (r.kind) {
      case T.newline:
        r.i++
        break
      case T.accDescr:
        accDescr = accDescrValue(r.take())
        endOfLine()
        break
      case T.accTitle:
        accTitle = accTitleValue(r.take())
        endOfLine()
        break
      case T.title:
        title = titleValue(r.take())
        endOfLine()
        break
      case T.string: {
        const at = r.tokens.starts[r.i] ?? 0
        const label = stringValue(r.take())
        r.expect(T.colon)
        const value = Number(r.expect(T.number))
        if (r.failed) break
        if (value < 0) return Result.fail(unread(at, `"${label}" has the value ${value}. A slice's value must be 0 or more`))
        if (!slices.has(label)) slices.set(label, { label, value })
        endOfLine()
        break
      }
      default:
        r.fail("a section, a title, or a line break")
    }
  }
  if (r.error !== undefined) return Result.fail(r.error)
  const config = PIE(source.config)
  const legendText = String(config.legendPosition ?? "right")
  const legend = LEGENDS.find((place) => place === legendText)
  const heading = title !== undefined && title !== "" ? title : source.title
  return Result.succeed({
    ...(heading === undefined ? {} : { title: heading }),
    ...(accTitle === undefined || accTitle === "" ? {} : { accTitle: accTitle.replace(/^\s+/g, "") }),
    ...(accDescr === undefined || accDescr === "" ? {} : { accDescr: accDescr.replace(/\n\s+/g, "\n") }),
    slices: [...slices.values()],
    ...(showData ? { showData } : {}),
    ...(config.donutHole === undefined ? {} : { ring: config.donutHole }),
    ...(config.textPosition === undefined ? {} : { labelAt: config.textPosition }),
    ...(legend !== undefined && legend !== "right" ? { legend } : {})
  })
}

const written = (value: number): string => {
  const text = String(value)
  return /e/i.test(text) ? value.toFixed(20).replace(/0+$/, "").replace(/\.$/, "") : text
}

const encode = (model: Model): string => {
  const title = Source.titled(
    model.title,
    Source.LANGIUM_TITLE,
    Emit.configBlock("pie", { donutHole: model.ring, textPosition: model.labelAt, legendPosition: model.legend })
  )
  return [
    ...title.front,
    `pie${model.showData === true ? " showData" : ""}`,
    ...(title.line === undefined ? [] : [`    title ${title.line}`]),
    ...Emit.accLines(model, "    "),
    ...model.slices.map((slice) => `    ${Emit.quoteEscaped(slice.label)} : ${written(slice.value)}`)
  ].join("\n") + "\n"
}

/**
 * Mermaid's `pie`, read into the pie chart's model and written back, with the type it reads into.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const grammar: Grammar.Grammar<Model> = Grammar.make({
  type: pie,
  keywords: [["pie", /^\s*pie/]],
  decode: (text) => Run.readResult("pie", "a pie chart", text, parse),
  encode: Reader.always(encode)
})
