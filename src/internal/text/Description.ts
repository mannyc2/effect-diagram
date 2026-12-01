/**
 * A picture's description read into blocks, for a page to write as its own elements, so a screen reader hears the
 * words and not the signs that mark them up, and as plain words, for an SVG's `<desc>`, which no page writes. A type
 * writes its description in Markdown, the one text the command line and an agent read; this reads the part of it the
 * types write: headings, paragraphs, lists with items under items, by dashes or by numbers, tables, and words marked
 * strong. Any other line is a paragraph's words. A page reaches both through what draws them: a still board writes
 * the blocks as its elements for a screen reader (`Board.elements`), and `Svg.render` the words in its `<desc>`.
 *
 * NOTE: the other way was for each type to give its description as blocks, and the Markdown to be written from
 * them. That's one more value in every type, for the same words. To take it, give `Type.describe` this module's
 * `Block`s and write the Markdown from them where `describe` is called.
 *
 * @since 0.1.0
 */

/**
 * A piece of a block's words: strong where the Markdown marks it so, between two `**`, and plain otherwise.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Run = Readonly<{ text: string; strong: boolean }>

/**
 * An item of a list: its words, the items under it, and the number it's written with in a numbered list, such as a
 * flowchart's steps.
 *
 * NOTE: the other way was a list's own `ordered` and `start`. Then the items under an item, which are no list of
 * their own here, couldn't say which kind they are. To take it, give `List` the two and `Item` a list for its items.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Item = Readonly<{ runs: ReadonlyArray<Run>; items: ReadonlyArray<Item>; number?: number }>

/**
 * A block of a description: a heading of a level from 1, a paragraph, a list, or a table, its head's cells and
 * each row's.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Block =
  | Readonly<{ _tag: "Heading"; level: number; runs: ReadonlyArray<Run> }>
  | Readonly<{ _tag: "Paragraph"; runs: ReadonlyArray<Run> }>
  | Readonly<{ _tag: "List"; items: ReadonlyArray<Item> }>
  | Readonly<{ _tag: "Table"; head: ReadonlyArray<ReadonlyArray<Run>>; rows: ReadonlyArray<ReadonlyArray<ReadonlyArray<Run>>> }>

/**
 * A text's runs: what two `**` mark strong, and the rest plain. A last `**` with no other is the text's own.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const runs = (text: string): ReadonlyArray<Run> => {
  const parts = text.split("**")
  if (parts.length % 2 === 0) parts.splice(-2, 2, `${parts.at(-2)}**${parts.at(-1)}`)
  return parts.flatMap((part, at) => (part === "" ? [] : [{ text: part, strong: at % 2 === 1 }]))
}

const HEADING = /^(#{1,6}) (.*)$/
const ITEM = /^( *)(-|\d+\.) (.*)$/
const ROW = /^\|.*\|$/
const RULE = /^\|[\s|:-]+\|$/

/** A table row's cells, split at each pipe the row doesn't escape. */
const cells = (row: string): ReadonlyArray<ReadonlyArray<Run>> =>
  row.slice(1, -1).split(/(?<!\\)\|/).map((cell) => runs(cell.trim().replaceAll("\\|", "|")))

/** An item's line as read: its depth, its words, and its number where it's written with one. */
type Line = { depth: number; text: string; number: number | undefined }

/** A list's items, each line's depth its indent at two spaces a level, under the item before it that's less deep. */
const listOf = (lines: ReadonlyArray<Line>): ReadonlyArray<Item> => {
  const top: Array<Item> = []
  const open: Array<{ depth: number; items: Array<Item> }> = []
  for (const { depth, text, number } of lines) {
    while ((open.at(-1)?.depth ?? -1) >= depth) open.pop()
    const item = { runs: runs(text), items: [], ...(number === undefined ? {} : { number }) }
    ;(open.at(-1)?.items ?? top).push(item)
    open.push({ depth, items: item.items })
  }
  return top
}

/** The block being read: a paragraph's lines, a list's items, or a table's rows. */
type Open =
  | { _tag: "Paragraph"; lines: Array<string> }
  | { _tag: "List"; items: Array<Line> }
  | { _tag: "Table"; rows: Array<ReadonlyArray<ReadonlyArray<Run>>> }

/**
 * The blocks of a description written in the types' Markdown, a line at a time: a blank line ends a block, a heading,
 * an item or a table's row starts one, and a line that's none of them goes on the item before it, or on a
 * paragraph. An item is a dash's or a number's with a full stop, and a list of the other kind after a list starts a
 * list of its own, as Markdown reads it. A block with no words, such as an empty title's `****`, is left out.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const blocks = (text: string): ReadonlyArray<Block> => {
  const out: Array<Block> = []
  let open: Open | undefined
  const close = (): void => {
    if (open?._tag === "Paragraph") {
      const said = runs(open.lines.join("\n"))
      if (said.length > 0) out.push({ _tag: "Paragraph", runs: said })
    } else if (open?._tag === "List") out.push({ _tag: "List", items: listOf(open.items) })
    else if (open?._tag === "Table") {
      const [head = [], ...rows] = open.rows
      out.push({ _tag: "Table", head, rows })
    }
    open = undefined
  }
  for (const line of text.split("\n")) {
    const heading = HEADING.exec(line)
    const item = ITEM.exec(line)
    if (line.trim() === "") close()
    else if (heading !== null) {
      close()
      out.push({ _tag: "Heading", level: (heading[1] ?? "#").length, runs: runs(heading[2] ?? "") })
    } else if (ROW.test(line)) {
      if (open?._tag !== "Table") {
        close()
        open = { _tag: "Table", rows: [] }
      }
      if (!RULE.test(line)) open.rows.push(cells(line))
    } else if (item !== null) {
      const depth = Math.floor((item[1] ?? "").length / 2)
      const number = item[2] === "-" ? undefined : Number.parseInt(item[2] ?? "", 10)
      if (open?._tag !== "List" || (depth === 0 && (open.items[0]?.number === undefined) !== (number === undefined))) {
        close()
        open = { _tag: "List", items: [] }
      }
      open.items.push({ depth, text: (item[3] ?? "").trim(), number })
    } else if (open?._tag === "List") {
      const last = open.items.at(-1)
      if (last !== undefined) last.text = `${last.text}\n${line}`
    } else {
      if (open?._tag !== "Paragraph") {
        close()
        open = { _tag: "Paragraph", lines: [] }
      }
      open.lines.push(line)
    }
  }
  close()
  return out
}

/** The words of a run of runs, with no sign of what's strong. */
const said = (runs: ReadonlyArray<Run>): string => runs.map((run) => run.text).join("")

/** A list's items, each on a line of its own after its number where it has one, and the items under it after it. */
const itemLines = (items: ReadonlyArray<Item>): ReadonlyArray<string> =>
  items.flatMap((item) => [`${item.number === undefined ? "" : `${item.number}. `}${said(item.runs)}`, ...itemLines(item.items)])

/** A table's row as words: each cell after its column's head, an empty cell left out. */
const rowSaid = (head: ReadonlyArray<ReadonlyArray<Run>>, row: ReadonlyArray<ReadonlyArray<Run>>): string =>
  row.flatMap((cell, at) => {
    const words = said(cell)
    const named = said(head[at] ?? [])
    return words === "" ? [] : [named === "" ? words : `${named}: ${words}`]
  }).join("; ")

/**
 * A description written in the types' Markdown, as plain words, for a text no page writes as elements, an SVG's
 * `<desc>`: each heading and paragraph, each item of a list with the items under it after it, a numbered item after
 * its number, which says its place, and each row of a table, cell by cell after its column's head, with no other
 * sign that marks any of it up. A screen reader hears it after the picture's title. Each is a paragraph of its own,
 * a blank line between, so the words read again as a description say the same, as an SVG read back and written
 * again does: a `**` with no other, as in C4's "bigbank-api*** x8", stays in its own paragraph and pairs with none
 * in another.
 *
 * NOTE: the other way for a table was its head and then each row, a line of cells each, as a page draws it. Then a
 * screen reader would hear a row's values with no column's name, a line after the names. To take it, give `words`
 * the head's cells as a row of its own and each row's cells alone.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const words = (text: string): string =>
  blocks(text)
    .flatMap((block): ReadonlyArray<string> => {
      switch (block._tag) {
        case "Heading":
        case "Paragraph":
          return [said(block.runs)]
        case "List":
          return itemLines(block.items)
        case "Table":
          return block.rows.map((row) => rowSaid(block.head, row))
      }
    })
    .join("\n\n")
