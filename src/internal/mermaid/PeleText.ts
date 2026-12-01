/**
 * What the block and C4 readers share before and after their lexers: the text made ready the way Mermaid
 * makes it (the first line, and entity codes hidden as Codes hides them), and a failure that points into the
 * text.
 *
 * Portions ported from Pele 1.13.0 (src/preprocess.ts), Copyright (c) 2026 kepano, MIT License; the licence's
 * text is in test/corpus/LICENSE-pele.
 */
import * as Problem from "../../model/Problem.ts"
import { encodeEntities, writtenCodes } from "./Codes.ts"
import { type Edit, inputOffset, placing } from "../../mermaid/Edits.ts"
import * as Source from "../../mermaid/Source.ts"

/** The longest text Mermaid reads. */
export const MAX_TEXT = 50000

// ---------------------------------------------------------------------------------------------- failures

/** Why a text can't be read, at an offset into the prepared text. */
export class Failure {
  constructor(
    readonly code: string,
    readonly offset: number,
    readonly what: string,
    readonly why: string,
    readonly fix: string
  ) {}
}

// ---------------------------------------------------------------------------------------------- preparing

export type Prepared = Readonly<{
  /** What the lexer reads: no leading space, entity codes hidden, a line break at the end. */
  parsed: string
  /** What came before it in the source's text, so an offset in `parsed` can be found in the source. */
  before: string
  /** What hiding the codes moved, each pass's edits, so an offset in `parsed` can be found in the text before them. */
  passes: ReadonlyArray<ReadonlyArray<Edit>>
}>

/** The source's text made ready for a lexer the way Mermaid does it, its codes hidden as Codes hides them. */
export const prepare = (source: Source.Source): Prepared => {
  const text = source.text
  const lead = text.length - text.trimStart().length
  const passes: Array<Array<Edit>> = []
  return { before: text.slice(0, lead), parsed: `${encodeEntities(text.slice(lead), passes)}\n`, passes }
}

/**
 * Where an offset into the prepared text is in the source, led back through what hiding the codes moved, so a place
 * after a code is at the column the author sees, and put where the text ends just after its last character, as
 * Jison and the grammars put it.
 */
export const where = (source: Source.Source, prepared: Prepared, offset: number): Problem.At => {
  const { line, column } = placing(prepared.parsed, source.text, (at) => prepared.before.length + inputOffset(prepared.passes, at))(offset)
  return { line, column, source: Source.at(source, line).source }
}

/** A failure as a problem, at the place in the source that its offset into the prepared text falls. */
export const problemAt = (source: Source.Source, prepared: Prepared, failure: Failure): Problem.Problem =>
  Problem.make({ code: failure.code, what: failure.what, why: failure.why, fix: failure.fix, at: where(source, prepared, failure.offset) })

/** What a token's text is called in a message. */
export const quotedText = (text: string, empty: string): string => {
  const flat = writtenCodes(text).replace(/\s+/g, " ").trim()
  if (flat === "") return empty
  return `\`${flat.length > 24 ? `${flat.slice(0, 24)}...` : flat}\``
}
