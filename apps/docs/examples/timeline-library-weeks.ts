import * as Schema from "effect/Schema"
import * as Example from "../src/Example.ts"
import { dataJson } from "../src/files.ts"

const { data, value } = dataJson(
  "rewrite-merges.json",
  Schema.Struct({
    at: Schema.String,
    merges: Schema.Array(Schema.Struct({ subject: Schema.String, merged: Schema.String }))
  })
)

// Each step's first merge into rewrite, by the day it landed.
const steps = value.merges.flatMap((m) => {
  const step = /^step (\d+[a-f]?), (.+)$/.exec(m.subject)
  return step === null
    ? []
    : [{
      step: step[1]!,
      what: step[2]!.split(/[ (]/).slice(0, 3).join(" ").replace(/,$/, ""),
      day: m.merged.slice(0, 10)
    }]
})
const days = [...new Set(steps.map((s) => s.day))]
const dayName = (day: string): string => `${Number(day.slice(8, 10))} December`

export default Example.make({
  id: "timeline-library-weeks",
  title: "The rewrite, merged step by step",
  types: ["timeline"],
  features: ["mermaid", "room"],
  level: 1,
  source: {
    from: "own",
    cite: "git log --first-parent --merges rewrite",
    command: "bun apps/docs/scripts/facts.ts",
    at: value.at
  },
  story: "Each step of the plan on the day it merged; it runs across on a desktop and down on a phone.",
  format: "mermaid",
  data: [data],
  text: [
    "timeline",
    "  title The rewrite's steps, by the day each merged",
    ...days.flatMap((day) => [
      `  section ${dayName(day)}`,
      ...steps.filter((s) => s.day === day).map((s) => `  Step ${s.step} : ${s.what}`)
    ])
  ].join("\n")
})
