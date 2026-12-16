import * as Array from "effect/Array"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as Example from "../src/Example.ts"
import { dataJson } from "../src/files.ts"

const { data, value } = dataJson(
  "effect-npm-times.json",
  Schema.Struct({ time: Schema.Record(Schema.String, Schema.String) })
)

// The registry's own timestamps: the betas and release candidates as two spans, from the first to the last of each,
// then every 4.x release as a milestone in its minor's section, each on the day (UTC) npm recorded it.
const day = (iso: string) => String.slice(iso, 0, 10)
const versions = Record.toEntries(value.time).sort((a, b) => String.localeCompare(a[1], b[1]))
const span = (tag: string) => {
  const found = Array.filter(versions, ([v]) => String.includes(v, `-${tag}.`))
  const first = found[0]
  const last = found.at(-1)
  if (first === undefined || last === undefined) throw new Error(`no 4.x ${tag} in the registry's times`)
  return { start: day(first[1]), end: day(last[1]), count: found.length }
}
const beta = span("beta")
const rc = span("rc")
const releases = Array.filter(versions, ([v]) => /^4\.\d+\.\d+$/.test(v))
const minors = [...new Set(Array.map(releases, ([v]) => Array.join(String.split(v, ".").slice(0, 2), ".")))]

export default Example.make({
  id: "gantt-effect-v4-releases",
  title: "Effect 4, release by release",
  types: ["gantt"],
  features: ["json"],
  level: 1,
  source: {
    from: "data",
    cite: "the npm registry's document for effect, its `time` of each 4.x version",
    url: "https://registry.npmjs.org/effect",
    at: "2026-12-04"
  },
  story:
    `${beta.count} betas and ${rc.count} release candidates, then ${releases.length} releases from 4.0.0 on 1 October 2026 to 4.2.0 on 2 December, each on the day npm recorded it.`,
  format: "json",
  data: [data],
  text: Example.json(
    {
      title: "Effect 4 on npm",
      dateFormat: "YYYY-MM-DD",
      axisFormat: "%b",
      sections: [
        { id: "pre", name: "Pre-releases" },
        ...Array.map(minors, (m) => ({ id: `v${String.replace(m, ".", "-")}`, name: m }))
      ],
      tasks: [
        { id: "beta", name: `${beta.count} betas`, section: "pre", start: beta.start, end: beta.end, done: true },
        { id: "rc", name: `${rc.count} release candidates`, section: "pre", start: rc.start, end: rc.end, done: true },
        ...Array.map(releases, ([v, at]) => ({
          id: `v${String.replace(v, /\./g, "-")}`,
          name: v,
          section: `v${Array.join(String.split(v, ".").slice(0, 2), "-")}`,
          start: day(at),
          duration: "0d",
          milestone: true
        }))
      ]
    }
  )
})
