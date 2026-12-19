import * as Data from "effect-diagram/Data"
import { Radar } from "effect-diagram/types/radar"
import { mermaid } from "effect-diagram/types/radar/mermaid"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as Example from "../src/Example.ts"
import { data, dataJson } from "../src/files.ts"

const file = data("owid-electricity-2024.csv")
const { data: note, value } = dataJson("owid-electricity-2024.source.json", Schema.Struct({ fetched: Schema.String }))

// The five countries that generated the most electricity in 2024, each a curve over the six sources' shares. The
// file's columns are picked and renamed into the table `Data.csv` reads for a radar: the axes after the first cell of
// the header, a curve per row.
const [head, ...lines] = String.split(String.trim(file.text), "\n")
const header = String.split(head, ",")
const axes = [["coal", "Coal"], ["gas", "Gas"], ["nuclear", "Nuclear"], ["hydro", "Hydro"], ["wind", "Wind"], [
  "solar",
  "Solar"
]] as const
const column = (name: string) => {
  const i = header.indexOf(name)
  if (i < 0) throw new Error(`the electricity file has no column ${name}`)
  return i
}
const country = column("country")
const generation = column("electricity_generation")
const rows = Array.map(lines, (l) => String.split(l, ","))
  .sort((a, b) => Number(b[generation]) - Number(a[generation]))
  .slice(0, 5)
/** A country's row of the table: its name, then each source's share to one decimal. */
const cells = (r: ReadonlyArray<string>) => [
  r[country] ?? "",
  ...Array.map(axes, ([key]) => Number(r[column(`${key}_share_elec`)]).toFixed(1))
]
const table = Array.join(
  [
    Array.join(["country", ...Array.map(axes, ([, label]) => label)], ","),
    ...Array.map(rows, (r) => Array.join(cells(r), ","))
  ],
  "\n"
)

const read = Effect.runSync(Data.csv(Radar)(table))
const model = { ...read, title: "Share of electricity by source, 2024 (%)", max: 80, ticks: 4 }

export default Example.make({
  id: "radar-energy-mix",
  title: "Electricity mix of the five largest generators",
  types: ["radar"],
  features: ["csv"],
  level: 2,
  source: {
    from: "data",
    cite:
      "Our World in Data energy dataset (Ember; Energy Institute Statistical Review of World Energy): each country's share of electricity by source, 2024",
    url: "https://github.com/owid/energy-data",
    at: value.fetched,
    licence: "CC BY 4.0 (Our World in Data)"
  },
  story: `${
    String.replace(Array.join(Array.map(rows, (r) => r[country] ?? ""), ", "), /, ([^,]+)$/, " and $1")
  }, the five largest generators of 2024, as curves over six sources' shares of their electricity: India and China lean on coal, Russia and the US on gas, Japan on both. The file's columns are picked into a table that Data.csv reads as a radar, a curve per row; the text is the Mermaid the library writes from it.`,
  format: "mermaid",
  data: [file, note],
  text: Result.getOrThrow(Schema.encodeResult(mermaid.codec)(model))
})
