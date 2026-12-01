/**
 * What a type's words are written with: the title it says a diagram by, which its picture and its description both
 * take, so each type gives its own name and no rule of its own for when to say it, the heading its description opens
 * with, a description written whole from its heading, its paragraphs and its lists, and the one way a number is
 * written for a reader, in a description and in a mark's words and title alike.
 */
import * as Label from "../../text/Label.ts"

/**
 * The line a description opens with: its title as a Markdown heading of the first level, which a board writes as the
 * figure's heading and the sections under it a level down, and an SVG's `<desc>` says as the first of its words.
 *
 * NOTE: the other way was the title in bold, as eight types and the flowchart's words wrote it. Then a board wrote it
 * as a paragraph, with no heading over the `##` sections other types write. To take it, return `**${title}**`.
 */
export const heading = (title: string): string => `# ${title}`

/** A paragraph, a table or a list of a description, or false or undefined where there's none. */
export type Block = string | false | undefined

/** What a description says, from its title down. */
export type Doc = Readonly<{
  /** The heading's words: the diagram's own title, or the type's name. */
  title: string
  /** The diagram's accessible description, its first paragraph where it says anything, its codes and breaks read. */
  about?: string | undefined
  /** What the description says first, each with a blank line after it. */
  paragraphs: ReadonlyArray<Block>
  /** What it says after, its tables and lists, with a blank line between each and none after the last. */
  lists?: ReadonlyArray<Block> | undefined
}>

const written = (blocks: ReadonlyArray<Block>): ReadonlyArray<string> => blocks.filter((block): block is string => typeof block === "string")

/**
 * A description written whole: its heading, the paragraphs, each followed by a blank line, and then its tables and
 * lists, a blank line between each. So a description with nothing to list ends with a line break, and one with a list
 * ends with the list's last line.
 */
export const doc = (said: Doc): string => {
  const about = said.about === undefined || Label.blank(said.about) ? [] : [Label.decode(said.about)]
  const head = [heading(said.title), ...about, ...written(said.paragraphs)].map((paragraph) => `${paragraph}\n`).join("\n")
  return head + written(said.lists ?? []).map((list) => `\n${list}`).join("\n")
}

/**
 * A diagram's title as words say it: the first of the texts given that says something in words, as `Label.saying`
 * reads them, its codes and breaks read as a label's are, or the type's name where none does. A type gives its own
 * title and its accessible title in the order it reads them.
 */
export const titleOf = (name: string, ...texts: ReadonlyArray<string | undefined>): string => Label.decode(Label.saying(...texts) ?? name)

/**
 * A number written for a reader: rounded to `digits` after the point, two where none are given, with no zeros after
 * its last digit and no point after a whole number. A Wardley map's place, from 0 to 100, is written whole.
 */
export const num = (value: number, digits = 2): string => {
  const text = value.toFixed(digits)
  return text.includes(".") ? text.replace(/0+$/, "").replace(/\.$/, "") : text
}

/** A share of a whole, from 0 to 1, as a whole percentage: one above nothing that rounds to none is `<1%`. */
export const percent = (share: number): string => {
  const value = share * 100
  return value > 0 && value < 1 ? "<1%" : `${num(value, 0)}%`
}
