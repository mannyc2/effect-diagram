import * as Data from "effect-diagram/Data"
import { XyChart } from "effect-diagram/types/xychart"
import { mermaid } from "effect-diagram/types/xychart/mermaid"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as Example from "../src/Example.ts"
import { data } from "../src/files.ts"

const file = data("co2-mm-mlo.csv")

// NOAA's monthly file as published: comment lines, then year, month, decimal date, the monthly mean and the
// de-seasonalized mean, with the days measured and their spread. Data.csv reads a table of the month and the two
// means, a series each; the month runs as a number across, so 800 months spread evenly and the axis thins its ticks.
const lines = Array.filter(String.split(file.text, "\n"), (l) => l !== "" && !String.startsWith(l, "#"))
const [head = "", ...rows] = lines
const cols = String.split(head, ",")
const col = (name: string) => {
  const i = cols.indexOf(name)
  if (i < 0) throw new Error(`NOAA's file has no column ${name}`)
  return i
}
const date = col("decimal date")
const average = col("average")
const trend = col("deseasonalized")
const read = Data.csv(XyChart, { columns: { average: "Monthly mean", deseasonalized: "Without the seasons" } })(
  Array.join(
    [
      "date,average,deseasonalized",
      ...Array.map(Array.map(rows, (r) => String.split(r, ",")), (r) => `${r[date]},${r[average]},${r[trend]}`)
    ],
    "\n"
  )
)
if (Result.isFailure(read)) throw read.failure
const dates = Array.map(read.success.rows, (r) => globalThis.Number(r.label))
const ppm = Array.map(read.success.rows, (r) => r.values[0] ?? 0)
/** A row's fields, none where there is no row. */
const fields = (row: string | undefined) => (row === undefined ? [] : String.split(row, ","))
const firstRow = fields(rows[0])
const lastRow = fields(rows.at(-1))
const months = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December"
]
const month = (r: ReadonlyArray<string>) => `${months[globalThis.Number(r[1]) - 1] ?? r[1]} ${r[0]}`
const model = {
  ...read.success,
  title: "CO₂ at Mauna Loa",
  description: `Monthly mean CO₂ at Mauna Loa in ppm, ${month(firstRow)} to ${
    month(lastRow)
  }, and the same with the seasons taken out`,
  x: { title: "year", min: Number.ReducerMin.combineAll(dates), max: Number.ReducerMax.combineAll(dates) },
  y: { title: "ppm" },
  series: Array.map(read.success.series, (s) => ({ ...s, kind: "line" as const }))
}

export default Example.make({
  id: "xychart-keeling-curve",
  title: "Carbon dioxide at Mauna Loa",
  types: ["xychart"],
  features: ["csv", "room"],
  level: 2,
  source: {
    from: "data",
    cite: "NOAA Global Monitoring Laboratory, Mauna Loa CO₂ monthly mean (co2_mm_mlo.csv)",
    url: "https://gml.noaa.gov/webdata/ccgg/trends/co2/co2_mm_mlo.csv",
    at: "2026-12-04",
    licence: "public domain (NOAA GML; cite the data providers as the file asks)"
  },
  story: `${ppm.length} monthly means from ${month(firstRow)} (${ppm[0]} ppm) to ${month(lastRow)} (${
    ppm.at(-1)
  } ppm): the seasonal cycle rides on the rise, and the de-seasonalized line beside it is the rise alone. Data.csv reads NOAA's file as published, its comments set aside, into two series over the month as a number; at 390 px the same ${ppm.length} points re-form into a narrower plot with fewer ticks, every word at its size.`,
  format: "mermaid",
  data: [file],
  text: Result.getOrThrow(Schema.encodeResult(mermaid.codec)(model))
})
