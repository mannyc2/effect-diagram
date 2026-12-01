/**
 * A node's rows laid out: its label as a header, then each compartment under a line, its rows one under
 * another and their cells in columns that line up across the whole node. A class's attributes and methods
 * are two compartments of one cell a row; an entity's attributes are one compartment of a type, a name, its
 * keys and a comment. What `GraphMarks` draws and what a layout sizes a node with rows by.
 */
import type { NodeRow } from "../../model/Diagram.ts"
import * as Label from "../../text/Label.ts"
import type { Box, Words } from "../../model/Mark.ts"
import type * as Measure from "../text/Measure.ts"

export const ROWS = { size: 12, row: 20, pad: 10, header: 10, compartment: 6, gap: 14, empty: 10 } as const

export type Cell = Readonly<{ words: Words; box: Box }>

export type Laid = Readonly<{
  /** The header's box, the label in it. */
  header: Box
  /** The y of the line over each compartment. */
  lines: ReadonlyArray<number>
  /** Each compartment's rows, each row's cells. */
  cells: ReadonlyArray<ReadonlyArray<ReadonlyArray<Cell>>>
  /** The size the node takes to hold it all. */
  width: number
  height: number
}>

const wordsOf = (cell: string, measure: Measure.Measure | undefined, resolve: Label.Resolve): Words =>
  Label.layout(cell, { size: ROWS.size, measure, ...resolve, align: "start" })

/** The widest each column's cells are, across every row of every compartment. */
const columnsOf = (rows: ReadonlyArray<ReadonlyArray<ReadonlyArray<Words>>>): ReadonlyArray<number> => {
  const widths: Array<number> = []
  rows.forEach((compartment) =>
    compartment.forEach((row) =>
      row.forEach((words, index) => {
        widths[index] = Math.max(widths[index] ?? 0, words.width)
      })
    )
  )
  return widths
}

/** A row's height: a line's, or its tallest cell's, as a formula's that a page's `math` typeset. */
const heightOf = (row: ReadonlyArray<Words>): number => Math.max(ROWS.row, ...row.map((words) => Math.ceil(words.height)))

/**
 * The rows of a node whose label takes `label`, laid out in the box given, or at their own size from its corner.
 * A page's icons and formulas are set in the cells, and a row grows to a cell that's taller than a line.
 */
export const layout = (
  rows: ReadonlyArray<ReadonlyArray<NodeRow>>,
  label: Words,
  at: Box | undefined,
  measure: Measure.Measure | undefined,
  resolve: Label.Resolve = {}
): Laid => {
  const words = rows.map((compartment) => compartment.map((row) => row.cells.map((cell) => wordsOf(cell, measure, resolve))))
  const columns = columnsOf(words)
  const used = columns.reduce((sum, width) => sum + width, 0) + Math.max(0, columns.length - 1) * ROWS.gap
  const headerHeight = label.height + ROWS.header * 2
  const compartmentHeight = (compartment: ReadonlyArray<ReadonlyArray<Words>>): number =>
    compartment.length === 0 ? ROWS.empty : compartment.reduce((sum, row) => sum + heightOf(row), 0) + ROWS.compartment * 2
  const height = headerHeight + words.reduce((sum, compartment) => sum + compartmentHeight(compartment), 0)
  const width = Math.max(label.width + ROWS.pad * 2, used + ROWS.pad * 2)
  const box = at ?? { x: 0, y: 0, width, height }
  const header = { x: box.x, y: box.y, width: box.width, height: headerHeight }
  const lines: Array<number> = []
  let top = box.y + headerHeight
  const cells = words.map((compartment) => {
    lines.push(top)
    let y = top + (compartment.length === 0 ? 0 : ROWS.compartment)
    top += compartmentHeight(compartment)
    return compartment.map((row) => {
      let left = box.x + ROWS.pad
      const height = heightOf(row)
      const laid = row.map((cell, column) => {
        const cellBox = { x: left, y, width: Math.max(cell.width, columns[column] ?? 0), height }
        left += (columns[column] ?? 0) + ROWS.gap
        return { words: cell, box: cellBox }
      })
      y += height
      return laid
    })
  })
  return { header, lines, cells, width, height }
}

/** The size a node with rows takes, its label set at the size given, with a page's icons and formulas where it gives them. */
export const size = (
  rows: ReadonlyArray<ReadonlyArray<NodeRow>>,
  label: string,
  options: Readonly<{ measure?: Measure.Measure | undefined; size?: number | undefined; weight?: number | undefined }> & Label.Resolve = {}
): Readonly<{ width: number; height: number }> => {
  const resolve: Label.Resolve = { icons: options.icons, math: options.math }
  const words = Label.layout(label, { size: options.size ?? 14, measure: options.measure, ...resolve, weight: options.weight ?? 600 })
  const laid = layout(rows, words, undefined, options.measure, resolve)
  return { width: laid.width, height: laid.height }
}
