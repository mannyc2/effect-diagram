import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as Example from "../src/Example.ts"
import { dataJson } from "../src/files.ts"
import { names } from "../src/types.ts"

const { data, value } = dataJson(
  "src-lines.json",
  Schema.Struct({
    at: Schema.String,
    types: Schema.Array(Schema.Struct({ key: Schema.String, model: Schema.Finite, mermaid: Schema.Finite }))
  })
)

// Five of the types the plan names first, each by the lines of its Mermaid reader and of everything else.
const keys = ["flowchart", "sequence", "class", "state", "gantt"]
const rows = Array.map(
  keys,
  (k) => Option.getOrThrowWith(Array.findFirst(value.types, (x) => x.key === k), () => new Error(`no lines for ${k}`))
)
const nameOf = (key: string): string => (names as Readonly<Record<string, string>>)[key] ?? key

export default Example.make({
  id: "radar-types-two-files",
  title: "Where five types keep their code",
  types: ["radar"],
  features: ["mermaid"],
  level: 1,
  source: {
    from: "own",
    cite: "wc -l over src/types/<type>: mermaid.ts against the rest",
    command: "bun apps/docs/scripts/facts.ts",
    at: value.at
  },
  story:
    "Each type's lines in its Mermaid reader against its model and drawing: the flowchart's grammar outweighs its model, gantt's scheduling outweighs its grammar.",
  format: "mermaid",
  data: [data],
  text: Array.join([
    "radar-beta",
    "title Lines per type",
    `axis ${Array.join(Array.map(rows, (t) => `${t.key}["${nameOf(t.key)}"]`), ", ")}`,
    `curve model["Model and drawing"]{${Array.join(Array.map(rows, (t) => `${t.model}`), ", ")}}`,
    `curve reader["Mermaid reader"]{${Array.join(Array.map(rows, (t) => `${t.mermaid}`), ", ")}}`
  ], "\n")
})
