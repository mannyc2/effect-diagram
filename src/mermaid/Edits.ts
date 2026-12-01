/**
 * What changing a text before a grammar reads it moved, so that a place in the text read can be found in the
 * text before: each pass over the text a list of edits, each a stretch of the text before and how many
 * characters took its place, and the line and column a place in the text read is at in the text written.
 *
 * Portions ported from Pele 1.13.0 (src/errors.ts), Copyright (c) 2026 kepano, MIT License; the licence's text is
 * in test/corpus/LICENSE-pele.
 */

/** The text from `from` up to `to` replaced by `length` characters. */
export type Edit = readonly [from: number, to: number, length: number]

/** Where an offset into the text after one pass is in the text before it. One inside a replacement is at the character it replaced, or the last. */
const before = (edits: ReadonlyArray<Edit>, at: number): number => {
  let shift = 0
  for (const [from, to, length] of edits) {
    const start = from - shift
    if (at < start) break
    if (at < start + length) return from + Math.min(at - start, to - from - 1)
    shift += to - from - length
  }
  return at + shift
}

/** Where an offset into the text after every pass is in the text before the first. */
export const inputOffset = (passes: ReadonlyArray<ReadonlyArray<Edit>>, at: number): number =>
  passes.reduceRight((offset, edits) => before(edits, offset), at)

/** A place in a text: its line and column, counting from 1, and its offset. */
export type Place = Readonly<{ line: number; column: number; offset: number }>

/**
 * Where an offset into the text a grammar reads is in the text written, given where each offset of the one is
 * in the other. Jison puts a failure where the text ends just after its last character, on the last line that
 * has one, and so does this.
 */
export const placing = (parsed: string, written: string, find: (at: number) => number) => (at: number): Place => {
  const end = parsed.trimEnd().length
  const offset = at >= end ? find(end - 1) + 1 : find(at)
  const before = written.slice(0, offset)
  return { line: before.split("\n").length, column: offset - before.lastIndexOf("\n"), offset }
}
