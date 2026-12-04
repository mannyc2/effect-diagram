// A CSV file as a chart. `Data.csv` maps a table onto a type's model as its Schema says: for an XY chart the first
// column names the rows (the axis across) and every other column is a series. NOAA's file starts with comment
// lines and gives each year's uncertainty too; those are left out. The mean is drawn as a line over a numeric axis
// from the first year to the last, so the years spread evenly and their ticks thin to fit.
import * as Data from "effect-diagram/Data"
import { XyChart } from "effect-diagram/types/xychart"
import { mermaid } from "effect-diagram/types/xychart/mermaid"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import { data } from "../../src/files.ts"

const rows = data("co2-annmean-mlo.csv").text.split("\n").filter((line) => line !== "" && !line.startsWith("#"))
const table = rows.map((line) => line.split(",").slice(0, 2).join(",")).join("\n")

const read = Data.csv(XyChart, { columns: { mean: "CO₂ (ppm), annual mean" } })(table)
if (Result.isFailure(read)) throw read.failure

const years = read.success.rows.map((r) => Number(r.label))
export const model = {
  ...read.success,
  title: "CO₂ at Mauna Loa",
  x: { ...read.success.x, min: Math.min(...years), max: Math.max(...years) },
  series: read.success.series.map((s) => ({ ...s, kind: "line" as const }))
}

/** The Mermaid the codec writes for it: the example's text, which reads back to the same model. */
export const text = Schema.encodeSync(mermaid.codec)(model)
export const readBack = Schema.decodeSync(mermaid.codec)(text)
