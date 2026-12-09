import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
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
const rows = Array.map(value.Table.Row, ({ Cell }) => ({
  number: globalThis.Number(field(Cell, "AtomicNumber")),
  symbol: field(Cell, "Symbol"),
  name: field(Cell, "Name"),
  configuration: field(Cell, "ElectronConfiguration"),
  block: field(Cell, "GroupBlock")
}))

// Each category by an id from its name; the look colours each one.
const idOf = (block: string) => String.replace(String.toLowerCase(block), /\s+/g, "-")
const blocks = [...new Set(Array.map(rows, (r) => r.block))]
const firstOf = (block: string) =>
  Number.ReducerMin.combineAll(Array.map(Array.filter(rows, (r) => r.block === block), (r) => r.number))
// The noble gases in the order of their numbers, each a period's last element: the cores configurations name.
const nobleGases = Array.filter(rows, (r) => r.block === "Noble gas")
const cores = Array.map(Array.sortWith(nobleGases, (r) => r.number, Number.Order), (r) => r.symbol)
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
const order = Array.map(colours, ([b]) => b)
const missing = Array.filter(blocks, (b) => !order.includes(b))
if (missing.length > 0) throw new Error(`custom-periodic-table: no colour for ${Array.join(missing, ", ")}`)
const model: Model = {
  title: `The periodic table, ${rows.length} elements`,
  categories: Array.map(order, (b) => ({ id: idOf(b), label: b })),
  elements: Array.map(rows, (r) => ({
    id: r.symbol,
    number: r.number,
    name: r.name,
    category: idOf(r.block),
    ...placeOf(r.configuration, r.block, r.number, firstOf(r.block), cores)
  }))
}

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
  text: Example.json(model),
  data: [table, data("pubchem-periodic-table.source.json")],
  look: {
    rules: Array.map(colours, ([b, fill]) => ({
      when: { type: "periodic", collection: "elements", where: { category: { is: idOf(b) } } },
      set: { fill }
    }))
  },
  diagram: PeriodicTable,
  code: code("custom-periodic-table.ts")
})
