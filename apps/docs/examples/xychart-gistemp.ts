import * as Data from "effect-diagram/Data"
import { XyChart } from "effect-diagram/types/xychart"
import * as Result from "effect/Result"
import * as Example from "../src/Example.ts"
import { data } from "../src/files.ts"

const file = data("gistemp-glb-ts-dsst.csv")

// GISTEMP's file as published: a title line, then a row per year with each month's anomaly, J-D the year's mean.
// The years whose J-D is whole (`***` marks a year not yet over) are read through Data.csv as one series; a
// ten-year mean is worked out from it, and the 1951–1980 base, zero, is the third series, drawn as a rule by the look.
// The text is YAML: Mermaid's lines hold neither a series' id, which the look picks it by, nor a gap (null).
const [, head = "", ...lines] = file.text.trim().split("\n")
const at = head.split(",").indexOf("J-D")
if (at < 0) throw new Error("GISTEMP's file has no J-D column")
const years = lines.map((l) => l.split(",")).filter((r) => /^-?\.?\d/.test(r[at] ?? ""))
const read = Data.csv(XyChart, { columns: { "J-D": "Annual mean" } })(
  ["Year,J-D", ...years.map((r) => `${r[0]},${r[at]}`)].join("\n")
)
if (Result.isFailure(read)) throw read.failure
const annual = read.success.rows.map((r) => r.values[0] ?? 0)
const decade = annual.map((_, i) =>
  i < 9 ? null : Math.round((annual.slice(i - 9, i + 1).reduce((a, b) => a + b, 0) / 10) * 100) / 100
)
const [first, last] = [Number(read.success.rows[0]?.label), Number(read.success.rows.at(-1)?.label)]
const warmest = read.success.rows.reduce((a, b) => ((b.values[0] ?? 0) > (a.values[0] ?? 0) ? b : a))

export default Example.make({
  id: "xychart-gistemp",
  title: "Global temperature anomaly",
  types: ["xychart"],
  features: ["csv", "look"],
  level: 2,
  source: {
    from: "data",
    cite: "NASA GISS Surface Temperature Analysis (GISTEMP v4), global land-ocean means (GLB.Ts+dSST.csv)",
    url: "https://data.giss.nasa.gov/gistemp/",
    at: "2026-12-04",
    licence: "public domain (NASA)"
  },
  story:
    `Each year's global mean against the 1951–1980 mean, from ${first} to ${last}, the last whole year in the file: ${warmest.label} is the warmest, at +${
      warmest.values[0]
    } °C. Data.csv reads the J-D column; the ten-year mean is worked out from it, and the look draws the base as a dashed rule, the yearly line faint and the ten-year mean strong.`,
  format: "yaml",
  data: [file],
  text: [
    "title: Global surface temperature against 1951–1980 (°C)",
    "look:",
    "  rules:",
    "    - when: { collection: series, ids: [annual] }",
    "      set: { stroke: text2 }",
    "    - when: { collection: series, ids: [decade] }",
    "      set: { stroke: danger }",
    "    - when: { collection: series, ids: [base] }",
    "      set: { stroke: text, dash: [4, 4] }",
    `x: { min: ${first}, max: ${last} }`,
    "y: { title: °C }",
    "series:",
    "  - { id: annual, kind: line, title: Annual mean }",
    "  - { id: decade, kind: line, title: Mean of the ten years to then }",
    "  - { id: base, kind: line, title: 1951–1980 mean }",
    "rows:",
    ...read.success.rows.map((r, i) => `  - { label: "${r.label}", values: [${annual[i]}, ${decade[i] ?? "null"}, 0] }`)
  ].join("\n")
})
