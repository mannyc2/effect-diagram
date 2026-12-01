/**
 * What every chart reader does around its parser: read the front matter, directives and comments with
 * `Source.read`, hand the parser the text with a line break after it, and make a failure a problem at its
 * line and column in the text the author wrote.
 */
import { Result } from "effect"
import * as Problem from "../../../model/Problem.ts"
import * as Source from "../../../mermaid/Source.ts"
import { type Unread, unread, type Wording } from "../Tokenizer.ts"

export type Options = Readonly<{
  /**
   * Hand the parser the text without front matter, and with each line a directive or comment blanked as an
   * empty line, for a grammar in which spaces mean something, such as the treemap's indentation. A failure's
   * line is still the line of the text the author wrote.
   */
  closed?: boolean
}>

/** The text a parser reads, and how many lines were dropped from its start. */
const parsed = (source: Source.Source, options: Options): Readonly<{ src: string; dropped: number }> => {
  if (options.closed !== true) return { src: source.text + "\n", dropped: 0 }
  const dropped = source.firstLine - 1
  const original = source.original.split("\n")
  const lines = source.text.split("\n").slice(dropped).map((line, index) => (line.trim() === "" && (original[dropped + index] ?? "").trim() !== "" ? "" : line))
  return { src: lines.join("\n") + "\n", dropped }
}

const UNRECOGNIZED = "unrecognized"

/** Text at the offset that is no part of the chart: the boundary says so in the chart's words. */
export const unrecognized = (offset: number): Unread => unread(offset, "", undefined, UNRECOGNIZED)

/** Chevrotain's words, as Mermaid's chart parsers say them. */
export const WORDING: Wording = {
  unknown: (_, at) => unrecognized(at),
  expected: (at, expected, found) => unread(at, `Expecting ${expected} but found ${found ?? "end of input"}.`)
}

const failureOf = (type: string, chart: string, source: Source.Source, src: string, dropped: number, error: Unread): Problem.InvalidDiagram => {
  const lexical = error.code === UNRECOGNIZED
  const found = Problem.atOffset(src, error.offset)
  const at = { ...found, line: found.line + dropped, source: source.original.split("\n")[found.line - 1 + dropped] ?? found.source }
  return Problem.InvalidDiagram.make({
    problems: [
      Problem.make({
        code: `${type}-${lexical ? UNRECOGNIZED : "syntax"}`,
        what: lexical ? `This text isn't part of ${chart}` : error.message,
        why: `${chart.charAt(0).toUpperCase()}${chart.slice(1)} can't be drawn from text it can't read`,
        fix: lexical ? "Delete the text, or write it as the chart's syntax asks" : "Write the line as the chart's syntax asks",
        at
      })
    ]
  })
}

/**
 * The text read by the chart's parser, or the problem that kept it from being read. `type` is one lowercase word,
 * such as `xychart`, that starts the problem's code: `<type>-syntax`, or `<type>-unrecognized` for text that is no
 * part of the chart. `chart` is the chart in words, with its article, as its type names it, such as `an xy chart`:
 * the problem's words say it whole, as no rule makes it from `type`.
 */
export const readResult = <A>(
  type: string,
  chart: string,
  text: string,
  parse: (src: string, source: Source.Source) => Result.Result<A, Unread>,
  options: Options = {}
): Result.Result<A, Problem.InvalidDiagram> => {
  const source = Source.read(text)
  const { src, dropped } = parsed(source, options)
  return Result.mapError(parse(src, source), (error) => failureOf(type, chart, source, src, dropped, error))
}

/** The offset of the start of a line of the text, counting from 1. */
export const lineStart = (text: string, line: number): number => {
  let offset = 0
  for (let index = 1; index < line; index++) {
    const next = text.indexOf("\n", offset)
    if (next === -1) return text.length
    offset = next + 1
  }
  return offset
}
