import * as Schema from "effect/Schema"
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
const minute = (iso: string): string => iso.slice(0, 16)
const lanes = value.merges.filter((m) => /^8[a-f]-/.test(m.lane))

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
  text: [
    "gantt",
    "  title Step 8, 2 December 2026",
    "  dateFormat YYYY-MM-DDTHH:mm",
    "  axisFormat %H:%M",
    "  section Lanes",
    ...lanes.map((m) => `  ${m.subject.replace(/^step 8\w, /, "")} :${m.lane}, ${minute(m.first)}, ${minute(m.merged)}`)
  ].join("\n")
})
