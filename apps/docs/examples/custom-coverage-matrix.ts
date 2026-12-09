import * as Array from "effect/Array"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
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
const id = (s: string) => String.replace(String.toLowerCase(s), /[^a-z0-9]+/g, "-")
const model: Model = {
  title: "The catalog's feature rows, by type and group",
  unit: "rows",
  rows: Array.map(keys, (key) => ({ id: key, label: key })),
  columns: Array.map(value.groups, (g) => ({ id: id(g.group), label: g.group })),
  cells: Array.flatMap(
    value.groups,
    (g) =>
      Array.map(
        keys,
        (key) => ({ id: `${key}.${id(g.group)}`, row: key, column: id(g.group), value: g.types[key] ?? 0 })
      )
  )
}
const empty = Array.filter(keys, (key) => Array.every(value.groups, (g) => (g.types[key] ?? 0) === 0))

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
  text: Result.getOrThrow(Schema.encodeResult(Schema.fromJsonString(Model, { space: 2 }))(model)),
  data: [data],
  code: code("custom-grid.ts"),
  diagram: Grid
})
