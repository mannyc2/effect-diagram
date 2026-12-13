import * as Example from "../src/Example.ts"
import { code } from "../src/files.ts"
import { model } from "./code/check-limits.ts"
import graph from "./flowchart-effect-module-graph.ts"

const parts = model.nodes.length + model.edges.length

export default Example.make({
  id: "check-limits",
  title: "An input past the limits",
  types: ["flowchart"],
  features: ["check", "perf"],
  level: 3,
  source: graph.source,
  story:
    `The library's module graph (flowchart-effect-module-graph: ${model.nodes.length} modules and ${model.edges.length} imports, ${parts} parts) read and drawn under tighter budgets. Allowed 100 parts, the read fails TooLarge (${parts} of 100) before any layout; allowed 2,000 characters, it fails on the text's ${graph.text.length}; given 20,000 units of layout work, the drawing fails BudgetExceeded at once, and the total drawing shows that as a too-large problem and an empty scene. A limit is a typed answer, never a hang; the defaults (2,000 parts, 200,000 characters) hold the graph, drawn here.`,
  format: "mermaid",
  text: graph.text,
  problems: [...(graph.problems ?? [])],
  code: code("check-limits.ts")
})
