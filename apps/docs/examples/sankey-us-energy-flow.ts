import * as Array from "effect/Array"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as Example from "../src/Example.ts"
import { data, dataJson } from "../src/files.ts"

const flows = data("llnl-energy-2024.csv")
const { data: note, value } = dataJson(
  "llnl-energy-2024.source.json",
  Schema.Struct({ fetched: Schema.String, boxes: Schema.Record(Schema.String, Schema.Finite) })
)

// Mermaid's sankey text is CSV already: the file's rows are the diagram's lines, under the look. Each box takes the
// colour LLNL's chart gives it (read from the chart's pixels), and each band its source's, as the chart draws them.
const rows = String.split(String.trim(flows.text), "\n")
if (rows[0] !== "source,target,value") throw new Error("the flows file no longer starts source,target,value")
const names = new Set(Array.flatMap(rows.slice(1), (r) => String.split(r, ",").slice(0, 2)))
const colours: ReadonlyArray<readonly [string, ReadonlyArray<string>]> = [
  ["#ffd700", ["Solar"]],
  ["#cc0000", ["Nuclear"]],
  ["#0000ff", ["Hydro"]],
  ["#911291", ["Wind"]],
  ["#915a12", ["Geothermal"]],
  ["#46aaf5", ["Natural Gas"]],
  ["#696969", ["Coal"]],
  ["#90ee90", ["Biomass"]],
  ["#006000", ["Petroleum"]],
  ["#e69a37", ["Net Electricity Imports", "Electricity Generation"]],
  ["#ffbbc7", ["Residential", "Commercial", "Industrial", "Transportation"]],
  ["#b9b9b9", ["Rejected Energy"]],
  ["#616161", ["Energy Services"]]
]
const coloured = new Set(Array.flatMap(colours, ([, ids]) => ids))
const missing = Array.filter(names, (n) => !coloured.has(n))
if (missing.length > 0) throw new Error(`no colour for ${Array.join(missing, ", ")}`)
const rejected = value.boxes["Rejected Energy"] ?? 0
const services = value.boxes["Energy Services"] ?? 0

export default Example.make({
  id: "sankey-us-energy-flow",
  title: "US energy flow in 2024",
  types: ["sankey"],
  features: ["csv", "look"],
  level: 2,
  source: {
    from: "data",
    cite:
      "LLNL, Estimated U.S. Energy Consumption in 2024: 94.6 Quads (LLNL-MI-410527), based on DOE/EIA SEDS (2026); transcribed from the chart",
    url: "https://flowcharts.llnl.gov/commodities/energy",
    at: value.fetched,
    licence: "credit to Lawrence Livermore National Laboratory and the Department of Energy, as the chart asks"
  },
  story:
    `Sources to sectors to services and rejected energy, in quads: the Sankey LLNL publishes every year. LLNL gives it as a picture, so its ${
      rows.length - 1
    } labelled bands were read off by hand into a CSV; Mermaid's sankey text is that CSV, and the front matter's look gives each box LLNL's colour. Of 94.6 quads, ${rejected} were rejected as heat and ${services} did work.`,
  format: "mermaid",
  // The sectors' bars have bands on both sides and between them, so their labels find no spot clear of the bands at
  // any width: the overlap the library reports.
  problems: ["overlap"],
  data: [flows, note],
  text: Array.join([
    "---",
    "look:",
    "  rules:",
    ...Array.flatMap(colours, ([fill, ids]) => [
      `    - when: { collection: nodes, ids: [${Array.join(Array.map(ids, (id) => `"${id}"`), ", ")}] }`,
      `      set: { fill: "${fill}" }`
    ]),
    "---",
    "sankey-beta",
    "",
    ...rows.slice(1)
  ], "\n")
})
