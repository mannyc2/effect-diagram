import * as Array from "effect/Array"
import * as Schema from "effect/Schema"
import * as Example from "../src/Example.ts"
import { dataJson } from "../src/files.ts"

const { data, value } = dataJson(
  "src-lines.json",
  Schema.Struct({
    at: Schema.String,
    areas: Schema.Array(Schema.Struct({ area: Schema.String, lines: Schema.Finite }))
  })
)

// package.json exports each top-level module, the types, ui, testing and the font module; internal/* maps to null.
const hidden = new Set(["internal", "engines"])

export default Example.make({
  id: "sankey-src-public-internal",
  title: "Where the source's lines are, exported or not",
  types: ["sankey"],
  features: ["mermaid"],
  level: 1,
  source: {
    from: "own",
    cite: "wc -l over packages/effect-diagram/src, by folder; package.json exports",
    command: "bun apps/docs/scripts/facts.ts",
    at: value.at
  },
  story:
    "Each folder of src flows into the code an app can import and the code behind it: internal and the engines are reached only through the public modules.",
  format: "mermaid",
  data: [data],
  text: Array.join([
    "---",
    "title: Lines of packages/effect-diagram/src",
    "---",
    "sankey",
    ...Array.map(value.areas, (a) => `${a.area},${hidden.has(a.area) ? "Not exported" : "Exported"},${a.lines}`)
  ], "\n")
})
