import type { Model_ as XyChart } from "effect-diagram/types/xychart"
import * as Schema from "effect/Schema"
import * as Example from "../src/Example.ts"
import { code, data } from "../src/files.ts"
import keeling from "./xychart-keeling-curve.ts"

const asJson = Schema.encodeSync(Schema.fromJsonString(Schema.Unknown, { space: 2 }))

const file = data("co2-mm-mlo.csv")

// Annual means (12 monthly averages) every two years from 1995 to 2025, from NOAA's Mauna Loa file: 1995–2015 give
// twenty years of trend, and 2017–2025 are the decade the reader draws before dropping 2025 reveals the real line.
const lines = file.text.split("\n").filter((l) => l !== "" && !l.startsWith("#"))
const [head = "", ...raw] = lines
const cols = head.split(",")
const col = (name: string) => {
  const i = cols.indexOf(name)
  if (i < 0) throw new Error(`NOAA's file has no column ${name}`)
  return i
}
const [yearCol, avgCol] = [col("year"), col("average")]
const byYear = new Map<number, Array<number>>()
for (const line of raw) {
  const parts = line.split(",")
  const year = Number(parts[yearCol])
  const avg = Number(parts[avgCol])
  if (!Number.isFinite(year) || !Number.isFinite(avg)) continue
  const list = byYear.get(year) ?? []
  list.push(avg)
  byYear.set(year, list)
}
const years = Array.from({ length: 16 }, (_, i) => 1995 + i * 2)
const rows = years.map((year) => {
  const values = byYear.get(year)
  if (values === undefined || values.length !== 12) {
    throw new Error(`NOAA's file does not have 12 monthly means for ${year}`)
  }
  const mean = Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 100) / 100
  return { label: String(year), values: [mean] }
})
const start = rows[0]!
const split = rows.find((r) => r.label === "2015")!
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
  text: asJson(model),
  data: [file],
  code: code("drag-xychart-draw-guess.ts"),
  island: "CurveGuess"
})
