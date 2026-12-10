/**
 * XY chart, part 3 of 4: the diagram type, the model Schema with the Schema-free `drawable` attached, and how a CSV
 * table reads (`Data.csv`): the first column names the rows (its header titles the axis of categories); every other
 * column is a series of bars titled by its header, or a line when the header starts `line:`; an empty cell is a gap.
 * A cell that is not a number stays text, so the Schema reports it at its row and series.
 *
 * ```ts
 * import { XyChart } from "effect-diagram/types/xychart"
 * const model = { series: [{ kind: "bar" }], rows: [{ label: "jan", values: [5] }, { label: "feb", values: [7] }] }
 * const { scene } = yield* Diagram.draw(XyChart)(model) // with Text.layerBuiltin, or your own TextMetrics
 * ```
 *
 * @since 1.0.0
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import { csvNumber } from "@effect-diagram/core/kit/Model"
import * as Array from "effect/Array"
import * as String from "effect/String"
import { drag } from "./drag.ts"
import { describe, drawable } from "./draw.ts"
import { Model } from "./model.ts"

export * from "./model.ts"
export type { XyChart as Model_ } from "./model.ts"

const table = (header: ReadonlyArray<string>, rows: ReadonlyArray<ReadonlyArray<string>>): unknown => {
  const first = String.trim(header[0] ?? "")
  return {
    ...(first === "" ? {} : { x: { title: first } }),
    series: Array.map(header.slice(1), (h) => {
      const m = /^\s*(bar|line)\s*:\s*(.*)$/.exec(h)
      const [kind, title] = m === null ? ["bar", String.trim(h)] : [m[1] ?? "bar", String.trim(m[2] ?? "")]
      return title === "" ? { kind } : { kind, title }
    }),
    rows: Array.map(rows, (r) => ({
      label: String.trim(r[0] ?? ""),
      values: Array.map(header.slice(1), (_, i) => {
        const value = csvNumber(r[i + 1])
        return value === "" ? null : value
      })
    }))
  }
}

export const XyChart = /*#__PURE__*/ (() =>
  Diagram.make(Model, {
    ...drawable,
    describe,
    drag,
    table,
    // dprint-ignore: a table, one row per code
    codes: [
      { code: "xychart/no-series", severity: "warning", summary: "The chart has no bar or line." },
      { code: "xychart/no-rows", severity: "warning", summary: "The chart has no rows." },
      { code: "xychart/values", severity: "warning", summary: "A row with more values than series (the rest are not drawn) or fewer (drawn as gaps).", fix: "cuts the values to one per series or fills them out with gaps" },
      { code: "xychart/notes", severity: "warning", summary: "A row with more or fewer notes than series.", fix: "cuts the notes to one per series or fills them out with empty ones" },
      { code: "xychart/axis", severity: "warning", summary: "An axis with one end and not the other, or a min not below its max.", fix: "swaps the min and max" },
      { code: "xychart/resized", severity: "info", summary: "The chart drawn at another width than it asks for: its room, or the narrowest an XY chart is drawn." },
      { code: "xychart/range", severity: "warning", summary: "A value past the author's value axis, which is widened to hold it, or past ±10³⁰⁰, drawn there." }
    ],
    guide: {
      use: "Values per category: bars to compare, lines for a trend over ordered categories (months, releases).",
      avoid: "Parts of one whole (a pie), values at exact dates on a time line (gantt).",
      example: {
        title: "Sales",
        series: [{ kind: "bar", title: "revenue" }, { kind: "line", title: "target" }],
        rows: [{ label: "Q1", values: [25, 30] }, { label: "Q2", values: [45, 40] }, { label: "Q3", values: [72, 60] }]
      }
    }
  }))()
