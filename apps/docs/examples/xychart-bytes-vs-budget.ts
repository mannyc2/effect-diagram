import * as Schema from "effect/Schema"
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
const rows = value.rows.filter((r) => !r.entry.startsWith("./types/") && !r.entry.startsWith("./testing"))
  .sort((a, b) => b.measured - a.measured).slice(0, 8)
const name = (entry: string): string => (entry === "." ? "root" : entry.slice(2))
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
  text: [
    "xychart",
    "title \"kB gzipped\"",
    `x-axis [${rows.map((r) => name(r.entry)).join(", ")}]`,
    `bar "measured" [${rows.map((r) => kb(r.measured)).join(", ")}]`
  ].join("\n")
})
