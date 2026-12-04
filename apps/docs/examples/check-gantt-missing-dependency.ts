import * as Schema from "effect/Schema"
import * as Example from "../src/Example.ts"
import { code, dataJson } from "../src/files.ts"

const Release = Schema.Struct({
  start: Schema.String,
  lts: Schema.optionalKey(Schema.String),
  maintenance: Schema.optionalKey(Schema.String),
  end: Schema.String,
  codename: Schema.optionalKey(Schema.String)
})
const { data, value } = dataJson("node-release-schedule.json", Schema.Record(Schema.String, Release))

// The catalog names gantt-node-releases' data; that example is not in this branch, so this one reads the Node.js
// release schedule itself. Each LTS line: Current until it enters LTS, Active LTS after that, then Maintenance.
const lines = ["v20", "v22", "v24"].flatMap((v) => {
  const r = value[v]
  if (r?.lts === undefined || r.maintenance === undefined) throw new Error(`the schedule has no LTS dates for ${v}`)
  return [
    `  section Node.js ${v.slice(1)} (${r.codename ?? ""})`,
    `    Current :${v}c, ${r.start}, ${r.lts}`,
    `    Active LTS :${v}a, after ${v}c, ${r.maintenance}`,
    `    Maintenance :${v}m, after ${v}a, ${r.end}`
  ]
})

export default Example.make({
  id: "check-gantt-missing-dependency",
  title: "A task after one that doesn't exist",
  types: ["gantt"],
  features: ["check"],
  level: 2,
  source: {
    from: "data",
    cite: "Node.js Release Working Group, the release schedule (schedule.json)",
    url: "https://raw.githubusercontent.com/nodejs/Release/main/schedule.json",
    at: "2026-12-03",
    licence: "MIT (nodejs/Release)"
  },
  story:
    "Three Node.js LTS lines, each phase after the last. Misspell one after (v24c as v24curent) and reading stops with a dangling-ref at /tasks/v24a/after/0, its exact line and columns in the text. v24curent is five edits from v24c, more than a third of its length, so the problem offers no retarget: its fix unsets the reference, which salvage makes to draw the rest and check --fix leaves for the author.",
  format: "mermaid",
  text: ["gantt", "  title Node.js LTS release lines", "  dateFormat YYYY-MM-DD", ...lines].join("\n"),
  data: [data],
  code: code("check-gantt-missing-dependency.ts")
})
