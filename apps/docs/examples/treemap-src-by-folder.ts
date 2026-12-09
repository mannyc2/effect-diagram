import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Schema from "effect/Schema"
import * as Example from "../src/Example.ts"
import { dataJson } from "../src/files.ts"
import { names } from "../src/types.ts"

const { data, value } = dataJson(
  "src-lines.json",
  Schema.Struct({
    at: Schema.String,
    areas: Schema.Array(Schema.Struct({ area: Schema.String, lines: Schema.Finite })),
    types: Schema.Array(Schema.Struct({ key: Schema.String, model: Schema.Finite, mermaid: Schema.Finite }))
  })
)

// Each folder by lines; the types folder opened into its five largest types and the rest.
const types = Array.map(value.types, (t) => ({ key: t.key, lines: t.model + t.mermaid })).sort((a, b) =>
  b.lines - a.lines
)
const nameOf = (key: string): string => (names as Readonly<Record<string, string>>)[key] ?? key

export default Example.make({
  id: "treemap-src-by-folder",
  title: "The source, by folder",
  types: ["treemap"],
  features: ["mermaid"],
  level: 1,
  source: {
    from: "own",
    cite: "wc -l over packages/effect-diagram/src, by folder and by type",
    command: "bun apps/docs/scripts/facts.ts",
    at: value.at
  },
  story: "Rectangles by lines: the 33 types are half the source, and the five largest types a third of that.",
  // Small cells omit values that do not fit, reported as `omitted`.
  problems: ["omitted"],
  format: "mermaid",
  data: [data],
  text: Array.join([
    "treemap-beta",
    ...Array.map(Array.filter(value.areas, (a) => a.area !== "types"), (a) => `  "${a.area}": ${a.lines}`),
    "  \"types\"",
    ...Array.map(types.slice(0, 5), (t) => `    "${nameOf(t.key)}": ${t.lines}`),
    `    "The other ${types.length - 5}": ${Number.sumAll(Array.map(types.slice(5), (t) => t.lines))}`
  ], "\n")
})
