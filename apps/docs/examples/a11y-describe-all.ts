import * as Array from "effect/Array"
import * as String from "effect/String"
import * as Example from "../src/Example.ts"
import { code } from "../src/files.ts"
import { describeAll } from "./code/a11y-describe-all.ts"
import flowchart from "./flowchart-format-render.ts"
import gantt from "./gantt-rewrite-lanes.ts"
import kanban from "./kanban-rewrite-plan.ts"
import pie from "./pie-corpus-by-type.ts"
import sequence from "./sequence-mcp-tool-call.ts"
import state from "./state-promise.ts"

// Six of the 33 types' one-liners, each description as the page says it to a screen reader: its first line, with
// the semicolons between labels written as commas (Mermaid ends a statement at a semicolon).
const said = describeAll([flowchart, sequence, state, gantt, pie, kanban])
const first = (s: string) => String.replace(Array.headNonEmpty(String.split(s, "\n")), /;/g, ",")

export default Example.make({
  id: "a11y-describe-all",
  title: "What each type says to a screen reader",
  types: ["sequence"],
  features: ["a11y"],
  level: 1,
  source: { from: "own", cite: "Diagram.describe over each type's one-liner on this site", at: "446f5d1d" },
  story:
    "Diagram.describe gives every drawing its accessible description: the type's own words where it has them (counts, ranges, names), else the catalog's. Six types' one-liners are here; the code describes all 33.",
  format: "mermaid",
  text: Array.join([
    "sequenceDiagram",
    "  participant page as The page",
    "  participant reader as A screen reader",
    ...Array.map(said, (d) => `  page->>reader: ${d.type}: ${first(d.said)}`)
  ], "\n"),
  code: code("a11y-describe-all.ts")
})
