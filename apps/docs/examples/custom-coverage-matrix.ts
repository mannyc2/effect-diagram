import * as Schema from "effect/Schema"
import * as Example from "../src/Example.ts"
import { code, dataJson } from "../src/files.ts"
import { keys } from "../src/types.ts"
import { Grid, Model } from "./code/custom-grid.ts"

const { data, value } = dataJson(
  "catalog-coverage.json",
  Schema.Struct({
    at: Schema.String,
    groups: Schema.Array(
      Schema.Struct({ group: Schema.String, rows: Schema.Finite, types: Schema.Record(Schema.String, Schema.Finite) })
    )
  })
)

// A type to a row and a feature group to a column; each cell the catalog rows of that group that draw that type.
const id = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-")
const model: Model = {
  title: "The catalog's feature rows, by type and group",
  unit: "rows",
  rows: keys.map((key) => ({ id: key, label: key })),
  columns: value.groups.map((g) => ({ id: id(g.group), label: g.group })),
  cells: value.groups.flatMap((g) =>
    keys.map((key) => ({ id: `${key}.${id(g.group)}`, row: key, column: id(g.group), value: g.types[key] ?? 0 }))
  )
}
const empty = keys.filter((key) => value.groups.every((g) => (g.types[key] ?? 0) === 0))

export default Example.make({
  id: "custom-coverage-matrix",
  title: "This catalog's coverage, types by feature group",
  types: ["custom"],
  features: ["custom-type", "test"],
  level: 3,
  source: {
    from: "own",
    cite: "apps/docs/src/catalog.json, the rows of its feature groups (catalog §B)",
    command: "bun --conditions=@effect-diagram/source apps/docs/scripts/features.ts",
    at: value.at
  },
  story:
    `The docs drawing their own plan: ${keys.length} types against ${value.groups.length} feature groups, each cell the rows that name that type (the rows for all 33 or any type aside). The empty rows are the gaps: ${empty.length} types no feature row draws yet. Wide, each column carries its group's name; narrow, the columns are numbered and a key names them.`,
  format: "json",
  text: Schema.encodeSync(Schema.fromJsonString(Model, { space: 2 }))(model),
  data: [data],
  code: code("custom-grid.ts"),
  diagram: Grid
})
