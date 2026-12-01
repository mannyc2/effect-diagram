/**
 * One legend for every chart: an entry for each of its rows, a swatch in the row's tone and its words after it, a row
 * of one height each, set at the chart's small size. A chart says its entries, the legend is measured before the chart
 * is placed, and its marks are drawn at the top left its frame gives it, so no chart measures or draws a legend its own
 * way. Ids are `legend:<key>:swatch` and `legend:<key>`, of the entry's row and of its words' field. A row's swatch
 * is a box, a short line for a line's row, or a faint box outlined for an area's, and a legend drawn above a foot
 * leaves out the rows that would pass it.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/pie/render.ts, src/diagrams/xychart/render.ts,
 * src/diagrams/radar/render.ts), Copyright (c) 2026 kepano, MIT License; the licence's text is in
 * test/corpus/LICENSE-pele.
 */
import { type Mark, type Of, Path, type Tone, type Words } from "../../model/Mark.ts"
import * as Sanitize from "../picture/Sanitize.ts"
import * as Text from "./Text.ts"

/** A swatch's side, in pixels. */
export const SWATCH = 12

/** A row's least height, in pixels. */
export const ROW = 26

/** The room between a swatch and its words, in pixels. */
export const SPACE = 8

/** How an area's swatch is filled: faintly, under its outline. */
const FAINT = Sanitize.style("fill-opacity:0.4").style

/**
 * One row of a legend: its key, the row it stands for and the field its words come from, its words, its tone, and its
 * swatch, a box in it, a short line, as a line series' is, or a faint box outlined in it, as a radar's curve is.
 */
export type Entry = Readonly<{ key: string; of: Of; field: string; text: string; tone: Tone; swatch?: "box" | "line" | "area" | undefined }>

/** A legend set: each entry with its words and its row's height, and the legend's size. */
export type Legend = Readonly<{ rows: ReadonlyArray<Entry & Readonly<{ words: Words; height: number }>>; width: number; height: number }>

/** The legend of no entries, which takes no room. */
export const NONE: Legend = { rows: [], width: 0, height: 0 }

/** The entries set in the style given, at its start, each row at least `ROW` high and as high as its words and a margin. */
export const make = (entries: ReadonlyArray<Entry>, style: Text.Whole): Legend => {
  const rows = entries.map((entry) => {
    const words = Text.words(entry.text, { ...style, align: "start" })
    return { ...entry, words, height: Math.max(ROW, words.height + 6) }
  })
  return { rows, width: rows.length === 0 ? 0 : Math.max(...rows.map((row) => row.words.width)) + SWATCH + SPACE, height: rows.reduce((sum, row) => sum + row.height, 0) }
}

/** The legend's marks with its top left at a point: each row's swatch, then its words, but a row that would pass `bottom` and those after it. */
export const marks = (legend: Legend, x: number, y: number, bottom = Infinity): ReadonlyArray<Mark> => {
  let down = 0
  return legend.rows.flatMap((row) => {
    const middle = y + down + row.height / 2
    down += row.height
    if (y + down > bottom) return []
    const id = `legend:${row.key}:swatch`
    return [
      row.swatch === "line"
        ? { id, role: "legend-swatch", of: row.of, shape: Path.line([{ x, y: middle }, { x: x + SWATCH, y: middle }]), fill: "none", stroke: row.tone, strokeWidth: 2 }
        : { id, role: "legend-swatch", of: row.of, shape: { type: "box", x, y: middle - SWATCH / 2, width: SWATCH, height: SWATCH, radius: 2 }, fill: row.tone, ...(row.swatch === "area" ? { stroke: row.tone, style: FAINT } : {}) },
      Text.mark(`legend:${row.key}`, "legend", [...row.of, row.field], row.words, { x: x + SWATCH + SPACE, middle, round: false })
    ]
  })
}
