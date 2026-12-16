import type { Model_ as XyChart } from "effect-diagram/types/xychart"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as String from "effect/String"
import * as Example from "../src/Example.ts"
import { code, data } from "../src/files.ts"
import keeling from "./xychart-keeling-curve.ts"

const file = data("co2-mm-mlo.csv")

// Annual means (12 monthly averages) every two years from 1995 to 2025, from NOAA's Mauna Loa file: 1995–2015 give
// twenty years of trend, and 2017–2025 are the decade the reader draws before dropping 2025 reveals the real line.
const lines = Array.filter(String.split(file.text, "\n"), (l) => l !== "" && !String.startsWith(l, "#"))
const [head = "", ...raw] = lines
const cols = String.split(head, ",")
const col = (name: string) => {
  const i = cols.indexOf(name)
  if (i < 0) throw new Error(`NOAA's file has no column ${name}`)
  return i
}
const yearCol = col("year")
const avgCol = col("average")
const byYear = new Map<number, Array<number>>()
for (const line of raw) {
  const parts = String.split(line, ",")
  const year = globalThis.Number(parts[yearCol])
  const avg = globalThis.Number(parts[avgCol])
  if (!globalThis.Number.isFinite(year) || !globalThis.Number.isFinite(avg)) continue
  const list = byYear.get(year) ?? []
  list.push(avg)
  byYear.set(year, list)
}
const years = Array.makeBy(16, (i) => 1995 + i * 2)
const rows = Array.map(years, (year) => {
  const values = byYear.get(year)
  if (values === undefined || values.length !== 12) {
    throw new Error(`NOAA's file does not have 12 monthly means for ${year}`)
  }
  const mean = Number.round(Number.sumAll(values) / values.length, 2)
  return { label: globalThis.String(year), values: [mean] }
})
const start = rows[0]!
const split = Option.getOrThrow(Array.findFirst(rows, (r) => r.label === "2015"))
const end = rows.at(-1)!

const model: XyChart = {
  title: "CO₂ at Mauna Loa, 1995–2025",
  description: `Annual mean CO₂ at Mauna Loa in ppm, 1995 (${start.values[0]} ppm) to 2025 (${end.values[0]} ppm)`,
  x: { title: "year", min: 1995, max: 2025 },
  y: { title: "ppm", min: 355, max: 445 },
  series: [{ id: "annual", kind: "line", title: "Annual mean" }],
  rows
}

export default Example.make({
  id: "drag-xychart-draw-guess",
  title: "Draw your guess of the curve",
  types: ["xychart"],
  features: ["drag", "motion"],
  level: 3,
  source: keeling.source,
  story: `NOAA's Mauna Loa annual means from 1995 (${start.values[0]} ppm) to 2015 (${
    split.values[0]
  } ppm), with the next decade starting flat: drag 2017, 2019, 2021, 2023 and 2025 vertically to draw your guess. Dropping 2025 keeps your curve as "Your guess" and reveals NOAA's measured decade (reaching ${
    end.values[0]
  } ppm in 2025) over a 900 ms transition.`,
  format: "json",
  text: Example.json(model),
  data: [file],
  code: code("drag-xychart-draw-guess.ts"),
  island: "CurveGuess"
})
