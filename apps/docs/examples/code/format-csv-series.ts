// A CSV file as a chart. `Data.csv` maps a table onto a type's model as its Schema says, in an Effect that needs no
// service and never waits, so `Effect.runSync` runs it as this file loads. For an XY chart the first column names the
// rows (the axis across) and every other column is a series. NOAA's file starts with comment lines and gives each
// year's uncertainty too; those are left out. The mean is drawn as a line over a numeric axis from the first year to
// the last, so the years spread evenly and their ticks thin to fit.
import * as Data from "effect-diagram/Data"
import { XyChart } from "effect-diagram/types/xychart"
import { mermaid } from "effect-diagram/types/xychart/mermaid"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { data } from "../../src/files.ts"

const rows = Array.filter(
  String.split(data("co2-annmean-mlo.csv").text, "\n"),
  (line) => line !== "" && !String.startsWith(line, "#")
)
const table = Array.join(Array.map(rows, (line) => Array.join(String.split(line, ",").slice(0, 2), ",")), "\n")

const read = Effect.runSync(Data.csv(XyChart, { columns: { mean: "CO₂ (ppm), annual mean" } })(table))

const years = Array.map(read.rows, (r) => globalThis.Number(r.label))
export const model = {
  ...read,
  title: "CO₂ at Mauna Loa",
  x: { ...read.x, min: Number.ReducerMin.combineAll(years), max: Number.ReducerMax.combineAll(years) },
  series: Array.map(read.series, (s) => ({ ...s, kind: "line" as const }))
}

/** The Mermaid the codec writes for it: the example's text, which reads back to the same model. */
export const text = Result.getOrThrow(Schema.encodeResult(mermaid.codec)(model))
export const readBack = Result.getOrThrow(Schema.decodeResult(mermaid.codec)(text))
