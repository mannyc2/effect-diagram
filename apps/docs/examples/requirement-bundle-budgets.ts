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

// The root entry's byte budget as a requirement. Risk by a stated rule: a last measurement within 1% of the budget
// is high, within 10% medium, else low.
const root = value.rows.find((r) => r.entry === ".")
if (root === undefined) throw new Error("no bytes row for the root entry")
const share = root.measured / root.budget
const risk = share >= 0.99 ? "high" : share >= 0.9 ? "medium" : "low"
const n = (x: number): string => x.toLocaleString("en-US")

export default Example.make({
  id: "requirement-bundle-budgets",
  title: "A byte budget as a requirement",
  types: ["requirement"],
  features: ["mermaid", "test"],
  level: 1,
  source: {
    from: "own",
    cite: "bench/budgets.json bytes.entries; bench/gates/bytes.ts",
    command: "bun apps/docs/scripts/facts.ts",
    at: value.at
  },
  story: `The root entry must weigh at most ${n(root.budget)} B gzipped: the entry satisfies it at ${
    n(root.measured)
  }, and the bytes gate verifies it on every run. Its risk is ${risk}: the last measurement came within ${
    (100 - share * 100).toFixed(2)
  }% of the budget.`,
  format: "mermaid",
  data: [data],
  text: [
    "requirementDiagram",
    "  requirement root {",
    "    id: \"bytes .\"",
    `    text: "the root entry at most ${n(root.budget)} B gzipped"`,
    `    risk: ${risk}`,
    "    verifymethod: test",
    "  }",
    "  element entry {",
    "    type: \"src/index.ts\"",
    "  }",
    "  element gate {",
    "    type: \"bun bench/gates/bytes.ts\"",
    "  }",
    "  entry - satisfies -> root",
    "  gate - verifies -> root"
  ].join("\n")
})
