import * as Schema from "effect/Schema"
import * as Example from "../src/Example.ts"
import { dataJson } from "../src/files.ts"

const { data, value } = dataJson(
  "bytes.json",
  Schema.Struct({
    at: Schema.String,
    rows: Schema.Array(Schema.Struct({ entry: Schema.String, budget: Schema.Finite, measured: Schema.Finite }))
  })
)

// The eight heaviest entries other than the types and the test kits, in kB (1,000 B) to one decimal.
const rows = value.rows.filter((r) => !r.entry.startsWith("./types/") && !r.entry.startsWith("./testing"))
  .sort((a, b) => b.measured - a.measured).slice(0, 8)
const name = (entry: string): string => (entry === "." ? "root" : entry.slice(2))
const kb = (bytes: number): string => (bytes / 1000).toFixed(1)

export default Example.make({
  id: "xychart-bytes-vs-budget",
  title: "The heaviest entries against their budgets",
  types: ["xychart"],
  features: ["mermaid"],
  level: 1,
  source: {
    from: "own",
    cite: "bench/budgets.json bytes.entries, measured by bench/gates/bytes.ts",
    command: "bun apps/docs/scripts/facts.ts",
    at: value.at
  },
  story:
    "Bars for each entry's gzipped bytes, a line for its budget: every budget is its first measurement plus a margin, so the bars sit just under the line.",
  format: "mermaid",
  data: [data],
  text: [
    "xychart",
    "title \"kB gzipped, measured and budgeted\"",
    `x-axis [${rows.map((r) => name(r.entry)).join(", ")}]`,
    `bar "measured" [${rows.map((r) => kb(r.measured)).join(", ")}]`,
    `line "budget" [${rows.map((r) => kb(r.budget)).join(", ")}]`
  ].join("\n")
})
