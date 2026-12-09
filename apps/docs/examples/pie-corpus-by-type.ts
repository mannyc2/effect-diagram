import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as Example from "../src/Example.ts"
import { dataJson } from "../src/files.ts"
import { names } from "../src/types.ts"

const { data, value } = dataJson(
  "corpus.json",
  Schema.Struct({
    at: Schema.String,
    corpus: Schema.Array(Schema.Struct({ key: Schema.String, examples: Schema.Finite }))
  })
)

// The six types Mermaid's documentation shows most, and the rest as one slice.
const sorted = [...value.corpus].sort((a, b) => b.examples - a.examples || String.localeCompare(a.key, b.key))
const top = sorted.slice(0, 6)
const rest = sorted.slice(6)
const nameOf = (key: string): string => (names as Readonly<Record<string, string>>)[key] ?? key

export default Example.make({
  id: "pie-corpus-by-type",
  title: "Which types Mermaid's documentation shows most",
  types: ["pie"],
  features: ["mermaid"],
  level: 1,
  source: {
    from: "own",
    cite: "packages/effect-diagram/test/corpus/*-docs.json, the examples of Mermaid's documentation",
    command: "bun apps/docs/scripts/facts.ts",
    at: value.at
  },
  story: `${
    Number.sumAll(Array.map(sorted, (c) => c.examples))
  } examples from Mermaid's documentation, which the corpus test reads: flowcharts lead, and the other ${rest.length} types share one slice.`,
  format: "mermaid",
  data: [data],
  text: Array.join([
    "pie",
    "title Mermaid's documented examples, by type",
    ...Array.map(top, (c) => `"${nameOf(c.key)}" : ${c.examples}`),
    `"The other ${rest.length} types" : ${Number.sumAll(Array.map(rest, (c) => c.examples))}`
  ], "\n")
})
