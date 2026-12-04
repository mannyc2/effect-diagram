import * as Schema from "effect/Schema"
import * as Example from "../src/Example.ts"
import { dataJson } from "../src/files.ts"

const { data, value } = dataJson(
  "eia-electricity-2023.json",
  Schema.Struct({
    year: Schema.Finite,
    total: Schema.Finite,
    rows: Schema.Array(Schema.Struct({ source: Schema.String, billionKWh: Schema.Finite, group: Schema.String }))
  })
)

// EIA's table at its finest rows, gathered into eight slices: the six largest sources as EIA names them, solar's two
// rows as one, biomass's four as one, and the rest (petroleum, other gases, geothermal, other) as "Other". Pumped
// storage uses more electricity than it makes (a negative row), so a pie cannot hold it: it is left out.
const slices: ReadonlyArray<readonly [string, ReadonlyArray<string>]> = [
  ["Natural gas", ["Natural gas"]],
  ["Nuclear", ["Nuclear"]],
  ["Coal", ["Coal"]],
  ["Wind", ["Wind"]],
  ["Hydropower", ["Hydropower"]],
  ["Solar", ["Photovoltaic", "Solar thermal"]],
  ["Biomass", ["Wood", "Landfill gas", "Municipal solid waste (biogenic)", "Other biomass waste"]],
  ["Other", ["Petroleum liquids", "Petroleum coke", "Other gases", "Geothermal", "Other sources"]]
]
const left = value.rows.filter((r) => r.billionKWh < 0).map((r) => r.source)
const placed = new Set(slices.flatMap(([, rows]) => rows))
const unplaced = value.rows.filter((r) => r.billionKWh >= 0 && !placed.has(r.source)).map((r) => r.source)
if (unplaced.length > 0) throw new Error(`EIA's table has rows no slice holds: ${unplaced.join(", ")}`)
const kwh = (rows: ReadonlyArray<string>) =>
  rows.reduce((n, s) => {
    const row = value.rows.find((r) => r.source === s)
    if (row === undefined) throw new Error(`EIA's table has no row ${s}`)
    return n + row.billionKWh
  }, 0)

// The colours of LLNL's energy flow chart (sankey-us-energy-flow), read from its pixels: one palette for both.
const colours: Readonly<Record<string, string>> = {
  "Natural gas": "#46aaf5",
  Nuclear: "#cc0000",
  Coal: "#696969",
  Wind: "#911291",
  Hydropower: "#0000ff",
  Solar: "#ffd700",
  Biomass: "#90ee90",
  Other: "#b9b9b9"
}

export default Example.make({
  id: "pie-us-electricity",
  title: `US electricity generation by source, ${value.year}`,
  types: ["pie"],
  features: ["mermaid", "look", "contrast"],
  level: 2,
  source: {
    from: "data",
    cite:
      `EIA, "What is U.S. electricity generation by energy source?": utility-scale generation in ${value.year}, from Electric Power Monthly, February 2024 (preliminary)`,
    url: "https://www.eia.gov/tools/faqs/faq.php?id=427&t=3",
    at: "2026-12-04",
    licence: "public domain (U.S. Energy Information Administration)"
  },
  story: `Utility-scale generation for the latest year EIA's page lists, in billion kWh (${
    value.total.toLocaleString("en-US")
  } in all): gas makes more than nuclear and coal together. The look paints each source in the colours of LLNL's energy chart, and the library picks each share's ink against its slice in both schemes: dark on gas's pale blue, light on nuclear's red and coal's grey; the shares too thin for their slices stay in the legend. ${
    left.join(" and ")
  } is left out: it uses more than it makes.`,
  format: "mermaid",
  data: [data],
  text: [
    "---",
    "look:",
    "  rules:",
    ...slices.flatMap(([name]) => [
      `    - when: { collection: slices, ids: ["${name}"] }`,
      `      set: { fill: "${colours[name]}" }`
    ]),
    "---",
    "pie showData",
    `  title Utility-scale generation, ${value.year} (billion kWh)`,
    ...slices.map(([name, rows]) => `  "${name}" : ${kwh(rows)}`)
  ].join("\n")
})
