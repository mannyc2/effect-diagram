import * as Schema from "effect/Schema"
import * as Example from "../src/Example.ts"
import { dataJson } from "../src/files.ts"

const asJson = Schema.encodeSync(Schema.fromJsonString(Schema.Unknown, { space: 2 }))

const Release = Schema.Struct({
  alpha: Schema.optionalKey(Schema.String),
  start: Schema.String,
  lts: Schema.optionalKey(Schema.String),
  maintenance: Schema.optionalKey(Schema.String),
  end: Schema.String,
  codename: Schema.optionalKey(Schema.String)
})
const { data, value } = dataJson("node-release-schedule.json", Schema.Record(Schema.String, Release))

// The release team's file mapped to a model: each line from v20 a section, each of its phases a task from the date the
// file gives to the date the next phase starts. A phase over by the day the file was read is done, the one that day
// falls in active; the today line is that day.
const today = "2026-12-04"
const majors = Object.keys(value).filter((v) => Number(v.slice(1)) >= 20)
const phases = (r: typeof Release.Type): ReadonlyArray<readonly [string, string, string]> => {
  const marks = [
    ["Alpha", r.alpha],
    ["Current", r.start],
    ["Active LTS", r.lts],
    ["Maintenance", r.maintenance]
  ].filter((p): p is [string, string] => p[1] !== undefined)
  if (r.start === undefined || r.end === undefined) throw new Error("a release line with no start or end")
  return marks.map(([name, from], i) => [name, from, marks[i + 1]?.[1] ?? r.end] as const)
}
const sections = majors.map((v) => {
  const r = value[v]!
  return { id: v, name: `Node.js ${v.slice(1)}${r.codename ? ` ${r.codename}` : ""}` }
})
const tasks = majors.flatMap((v) =>
  phases(value[v]!).map(([name, start, end]) => ({
    id: `${v}-${name.toLowerCase().replace(/ /g, "-")}`,
    name,
    section: v,
    start,
    end,
    ...(end <= today ? { done: true } : start <= today ? { active: true } : {})
  }))
)

export default Example.make({
  id: "gantt-node-releases",
  title: "Node.js release lines, from the release team's schedule",
  types: ["gantt"],
  features: ["json", "room"],
  level: 2,
  source: {
    from: "data",
    cite: "Node.js Release Working Group, the release schedule (schedule.json), lines v20 to v27",
    url: "https://raw.githubusercontent.com/nodejs/Release/main/schedule.json",
    at: "2026-12-04",
    licence: "MIT (nodejs/Release)"
  },
  story:
    "Each line's Current, Active LTS and Maintenance phases from the file the release team keeps, with v27's alpha first; odd lines never reach LTS. Phases over by 4 December 2026 are done, the ones that day falls in are active.",
  format: "json",
  data: [data],
  text: asJson(
    { title: "Node.js release lines", dateFormat: "YYYY-MM-DD", axisFormat: "%Y", today, sections, tasks }
  )
})
