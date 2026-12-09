import * as Array from "effect/Array"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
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
const steps = Array.flatMap(value.merges, (m) => {
  const step = /^step (\d+[a-f]?), (.+)$/.exec(m.subject)
  return step === null
    ? []
    : [{
      step: step[1]!,
      what: String.replace(Array.join(String.split(step[2]!, /[ (]/).slice(0, 3), " "), /,$/, ""),
      day: String.slice(m.merged, 0, 10)
    }]
})
const days = [...new Set(Array.map(steps, (s) => s.day))]
const dayName = (day: string): string => `${Number(String.slice(day, 8, 10))} December`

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
  text: Array.join([
    "timeline",
    "  title The rewrite's steps, by the day each merged",
    ...Array.flatMap(days, (day) => [
      `  section ${dayName(day)}`,
      ...Array.map(Array.filter(steps, (s) => s.day === day), (s) => `  Step ${s.step} : ${s.what}`)
    ])
  ], "\n")
})
