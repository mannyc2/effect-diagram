import * as Array from "effect/Array"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as Example from "../src/Example.ts"
import { dataJson } from "../src/files.ts"

const { data, value } = dataJson(
  "bytes.json",
  Schema.Struct({
    at: Schema.String,
    rows: Schema.Array(Schema.Struct({ entry: Schema.String, measured: Schema.Finite }))
  })
)

// The eight heaviest entries other than the types and the test kits, in kB (1,000 B) to one decimal.
const rows = Array.filter(
  value.rows,
  (r) => !String.startsWith(r.entry, "./types/") && !String.startsWith(r.entry, "./testing")
).sort((a, b) => b.measured - a.measured).slice(0, 8)
const name = (entry: string): string => (entry === "." ? "root" : String.slice(entry, 2))
const kb = (bytes: number): string => (bytes / 1000).toFixed(1)

export default Example.make({
  id: "xychart-bytes-vs-budget",
  title: "The heaviest entries, gzipped",
  types: ["xychart"],
  features: ["mermaid"],
  level: 1,
  source: {
    from: "own",
    cite: "each entry built alone by bench/lib/bytes.ts: minified for a browser, Effect outside, gzipped at level 6",
    command: "bun apps/docs/scripts/facts.ts",
    at: value.at
  },
  story:
    "A bar for each of the eight heaviest entries, the types and the test kits left out: each entry bundled on its own, minified for a browser with Effect outside, and gzipped.",
  format: "mermaid",
  data: [data],
  text: Array.join([
    "xychart",
    "title \"kB gzipped\"",
    `x-axis [${Array.join(Array.map(rows, (r) => name(r.entry)), ", ")}]`,
    `bar "measured" [${Array.join(Array.map(rows, (r) => kb(r.measured)), ", ")}]`
  ], "\n")
})
