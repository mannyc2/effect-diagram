/**
 * A contact sheet: several pictures of a diagram drawn as one, each under its label, such as the diagram at each
 * width a page gives it and at each step of its walk. It is one look for an agent or a reviewer in place of a look
 * at each. A sheet is one SVG document, and a theme is set for a whole document, so both themes take two sheets.
 */
import type { Array as Arr } from "effect"
import * as Mark from "../../model/Mark.ts"
import type { Picture } from "../../model/Mark.ts"
import * as Label from "../../text/Label.ts"

/**
 * One picture on the sheet, and the words above it that say which it is.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Cell = Readonly<{ label: string; picture: Picture }>

/** The room between two cells, across and down, and between a label and its picture. */
const GAP = 32
const UNDER = 8

/**
 * The cells as one picture, in rows of as many columns as asked, one or more, in the order given: a column as wide
 * as its widest cell or label, and a row as tall as its tallest. Each cell's marks are numbered by the cell,
 * `2/node:queue`, and its parts sit under `["cells", 1]`, so no two cells share a mark. The sheet takes the first
 * picture's title, and has none where that has none. Its callers give at least one cell and one column: `Drag.sheet`
 * the diagram as it is, three to a row, and the sheet tool a row at each room or at its own, each as many cells across
 * as the diagram has steps and one.
 *
 * @stability stable
 * @category constructors
 * @since 0.1.0
 */
export const of = (cells: Arr.NonEmptyReadonlyArray<Cell>, columns: number): Picture => {
  const laid = cells.map((cell) => ({ ...cell, words: Label.layout(cell.label, { size: 12, weight: 600, align: "start" }) }))
  const widths = Array.from({ length: Math.min(columns, cells.length) }, (_, column) =>
    Math.max(...laid.filter((_, index) => index % columns === column).map((cell) => Math.max(cell.picture.width, cell.words.width))))
  const heights = Array.from({ length: Math.ceil(cells.length / columns) }, (_, row) =>
    Math.max(...laid.slice(row * columns, (row + 1) * columns).map((cell) => cell.words.height + UNDER + cell.picture.height)))
  const before = (sizes: ReadonlyArray<number>, index: number): number => sizes.slice(0, index).reduce((sum, size) => sum + size + GAP, 0)
  const marks = laid.flatMap((cell, index): ReadonlyArray<Mark.Mark> => {
    const x = before(widths, index % columns)
    const y = before(heights, Math.floor(index / columns))
    const label: Mark.Mark = {
      id: `cell:${index + 1}`,
      role: "sheet-label",
      of: ["cells", index, "label"],
      shape: { type: "text", x, y, width: cell.words.width, height: cell.words.height },
      fill: "fg",
      words: cell.words
    }
    const dy = y + cell.words.height + UNDER
    const moved = cell.picture.marks.map((mark) => ({ ...Mark.move(mark, x, dy), id: `${index + 1}/${mark.id}`, of: ["cells", index, ...mark.of] }))
    return [label, ...moved]
  })
  const named = cells[0].picture.title
  return { ...(named === undefined || named.trim() === "" ? {} : { title: named }), width: before(widths, widths.length) - GAP, height: before(heights, heights.length) - GAP, marks }
}
