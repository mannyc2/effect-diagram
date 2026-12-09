import * as Array from "effect/Array"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as Example from "../src/Example.ts"
import { dataJson } from "../src/files.ts"

const { data, value } = dataJson(
  "rewrite-merges.json",
  Schema.Struct({
    at: Schema.String,
    merges: Schema.Array(
      Schema.Struct({ lane: Schema.String, subject: Schema.String, first: Schema.String, merged: Schema.String })
    )
  })
)

// Step 8's six lanes, each from its first commit to its merge into rewrite, in the time zone the commits were made.
const minute = (iso: string): string => String.slice(iso, 0, 16)
const lanes = Array.filter(value.merges, (m) => /^8[a-f]-/.test(m.lane))

export default Example.make({
  id: "gantt-rewrite-lanes",
  title: "Step 8's six lanes, side by side",
  types: ["gantt"],
  features: ["mermaid"],
  level: 1,
  source: {
    from: "own",
    cite: "git log --first-parent --merges rewrite",
    command: "bun apps/docs/scripts/facts.ts",
    at: value.at
  },
  story:
    "The 32 types beyond the flowchart were built in six lanes at once: each bar runs from a lane's first commit to its merge.",
  format: "mermaid",
  data: [data],
  text: Array.join([
    "gantt",
    "  title Step 8, 2 December 2026",
    "  dateFormat YYYY-MM-DDTHH:mm",
    "  axisFormat %H:%M",
    "  section Lanes",
    ...Array.map(
      lanes,
      (m) => `  ${String.replace(m.subject, /^step 8\w, /, "")} :${m.lane}, ${minute(m.first)}, ${minute(m.merged)}`
    )
  ], "\n")
})
