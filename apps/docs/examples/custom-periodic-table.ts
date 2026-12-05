import * as Schema from "effect/Schema"
import * as Example from "../src/Example.ts"
import { code, data, dataJson } from "../src/files.ts"
import { type Model, PeriodicTable, placeOf } from "./code/custom-periodic-table.ts"

const { data: table, value } = dataJson(
  "pubchem-periodic-table.json",
  Schema.Struct({
    Table: Schema.Struct({
      Columns: Schema.Struct({ Column: Schema.Array(Schema.String) }),
      Row: Schema.Array(Schema.Struct({ Cell: Schema.Array(Schema.String) }))
    })
  })
)

// The rows by their column names, as PubChem lists them.
const columns = value.Table.Columns.Column
const field = (cells: ReadonlyArray<string>, name: string): string => {
  const v = cells[columns.indexOf(name)]
  if (v === undefined || v === "") throw new Error(`custom-periodic-table: a row has no ${name}`)
  return v
}
const rows = value.Table.Row.map(({ Cell }) => ({
  number: Number(field(Cell, "AtomicNumber")),
  symbol: field(Cell, "Symbol"),
  name: field(Cell, "Name"),
  configuration: field(Cell, "ElectronConfiguration"),
  block: field(Cell, "GroupBlock")
}))

// Each category by an id from its name; the look colours each one.
const idOf = (block: string) => block.toLowerCase().replace(/\s+/g, "-")
const blocks = [...new Set(rows.map((r) => r.block))]
const firstOf = (block: string) => Math.min(...rows.filter((r) => r.block === block).map((r) => r.number))
// The noble gases in the order of their numbers, each a period's last element: the cores configurations name.
const cores = rows.filter((r) => r.block === "Noble gas").sort((a, b) => a.number - b.number).map((r) => r.symbol)
// The look's colour for each category, metals first: ten hues set apart around the wheel, so their washes stay apart.
const colours: ReadonlyArray<readonly [block: string, colour: string]> = [
  ["Alkali metal", "#e6194b"],
  ["Alkaline earth metal", "#f58231"],
  ["Transition metal", "#4363d8"],
  ["Post-transition metal", "#3cb44b"],
  ["Metalloid", "#42d4f4"],
  ["Nonmetal", "#ffe119"],
  ["Halogen", "#911eb4"],
  ["Noble gas", "#f032e6"],
  ["Lanthanide", "#9a6324"],
  ["Actinide", "#808080"]
]
const order = colours.map(([b]) => b)
const missing = blocks.filter((b) => !order.includes(b))
if (missing.length > 0) throw new Error(`custom-periodic-table: no colour for ${missing.join(", ")}`)
const model: Model = {
  title: `The periodic table, ${rows.length} elements`,
  categories: order.map((b) => ({ id: idOf(b), label: b })),
  elements: rows.map((r) => ({
    id: r.symbol,
    number: r.number,
    name: r.name,
    category: idOf(r.block),
    ...placeOf(r.configuration, r.block, r.number, firstOf(r.block), cores)
  }))
}

const encode = Schema.encodeSync(Schema.fromJsonString(Schema.Unknown, { space: 2 }))

export default Example.make({
  id: "custom-periodic-table",
  title: "The periodic table as a type",
  types: ["custom"],
  features: ["custom-type", "pin"],
  level: 2,
  source: {
    from: "data",
    cite:
      "PubChem, Periodic Table of Elements (JSON from PUG REST): each element's number, symbol, name, electron configuration and group block",
    url: "https://pubchem.ncbi.nlm.nih.gov/periodic-table/",
    at: "2026-12-04"
  },
  story:
    `PubChem's ${rows.length} elements in a type of their own, each pinned at its period and group and coloured by its category. PubChem gives no period or group, so both come from the element's electron configuration: the period is one past its noble-gas core's ([Kr]4d10, palladium, is period 5); the group counts the period's s and p electrons (a p-block element 10 more) and the d electrons below; noble gases are group 18, and the lanthanides and actinides take the two rows beneath. The colours are the look's: a rule per category, which the type washes so its words read in light and dark. At phone width the table turns, periods across.`,
  format: "json",
  text: encode(model),
  data: [table, data("pubchem-periodic-table.source.json")],
  look: {
    rules: colours.map(([b, fill]) => ({
      when: { type: "periodic", collection: "elements", where: { category: { is: idOf(b) } } },
      set: { fill }
    }))
  },
  diagram: PeriodicTable,
  code: code("custom-periodic-table.ts")
})
