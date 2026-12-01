/**
 * What a phone does to each type's words (REDESIGN.md at f57f40e5a, decision 4). Each of Mermaid's documented examples in
 * `test/corpus` is drawn twice by the library: once with no room given, and once with the room a phone's column
 * gives, 358 pixels, a 390-pixel phone with 16-pixel margins. With the room, a type that can draw narrower does, as
 * `Type.At`'s `room` asks. A picture still wider than the column is scaled down to fit it, and its words with it.
 * A picture's words are the median size of the words its marks carry, and each type's row is the median over its
 * examples.
 */
import { Result } from "effect"
import { readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
import type { Mark } from "effect-diagram"
import { renderMermaid } from "../bench/mermaid.ts"

/** A 390-pixel phone's column, with 16-pixel margins. */
export const COLUMN = 358

export type Row = Readonly<{
  /** The type's name, as its first line names it. */
  type: string
  examples: number
  /** The size its words are drawn at with no room given, in pixels. */
  size: number
  /** The size they show at in a phone's column, given its room and scaled to fit it. */
  phone: number
}>

const median = (values: ReadonlyArray<number>): number => {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor((sorted.length - 1) / 2)] ?? Number.NaN
}

const tenth = (value: number): number => Math.round(value * 10) / 10

/** The median size of a picture's words, or undefined for a picture with none. */
const wordsOf = (picture: Mark.Picture): number | undefined => {
  const sizes = picture.marks.flatMap((mark) => (mark.words === undefined ? [] : [mark.words.size]))
  return sizes.length === 0 ? undefined : median(sizes)
}

/** Each type of the corpus, with its examples drawn with no room and in a phone's column. */
export const phone = (root: string): ReadonlyArray<Row> => {
  const folder = join(root, "test/corpus")
  const ending = "-docs.json"
  return readdirSync(folder)
    .filter((name) => name.endsWith(ending))
    .sort()
    .flatMap((name): ReadonlyArray<Row> => {
      const parsed: unknown = JSON.parse(readFileSync(join(folder, name), "utf8"))
      const texts = Array.isArray(parsed) ? parsed.filter((each): each is string => typeof each === "string") : []
      const drawn = texts.flatMap((text) => {
        const wide = renderMermaid(text)
        const narrow = renderMermaid(text, { room: COLUMN })
        if (Result.isFailure(wide) || Result.isFailure(narrow)) return []
        const size = wordsOf(wide.success.picture)
        const shown = wordsOf(narrow.success.picture)
        if (size === undefined || shown === undefined) return []
        const fit = Math.min(1, COLUMN / narrow.success.picture.width)
        return [{ type: wide.success.type.name, size, phone: shown * fit }]
      })
      const first = drawn[0]
      if (first === undefined) return []
      return [
        {
          type: first.type,
          examples: drawn.length,
          size: tenth(median(drawn.map((each) => each.size))),
          phone: tenth(median(drawn.map((each) => each.phone)))
        }
      ]
    })
}
