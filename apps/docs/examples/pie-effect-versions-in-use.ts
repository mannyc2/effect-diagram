import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as Example from "../src/Example.ts"
import { dataJson } from "../src/files.ts"

const { data, value } = dataJson(
  "npm-effect-versions.json",
  Schema.Struct({ fetched: Schema.String, downloads: Schema.Record(Schema.String, Schema.Finite) })
)

// Each version's downloads, gathered by release line (major.minor, pre-releases with their line; the snapshot
// builds, 0.0.0-snapshot-*, with 0.0). The six largest lines are slices, largest first; the rest are one slice.
const lines = new Map<string, number>()
for (const [version, n] of Record.toEntries(value.downloads)) {
  const line = /^(\d+\.\d+)\./.exec(version)?.[1]
  if (line === undefined) throw new Error(`a version npm counts is not semver: ${version}`)
  lines.set(line, (lines.get(line) ?? 0) + n)
}
const ranked = [...lines].sort((a, b) => b[1] - a[1])
const shown = ranked.slice(0, 6)
const rest = ranked.slice(6)
/** The downloads of some release lines, summed. */
const sum = (ls: ReadonlyArray<readonly [string, number]>) => Number.sumAll(Array.map(ls, ([, d]) => d))
const total = sum(ranked)
const millions = (n: number) => `${(n / 1e6).toFixed(1)} million`
const newest =
  Array.filter(Record.keys(value.downloads), (v) => /^\d+\.\d+\.\d+$/.test(v)).sort((a, b) =>
    String.localeCompare(a, b, ["en"], { numeric: true })
  ).at(-1) ?? ""
const share = (n: number) => `${Math.round((n / total) * 100)}%`
const threes = sum(Array.filter(ranked, ([line]) => String.startsWith(line, "3.")))

export default Example.make({
  id: "pie-effect-versions-in-use",
  title: "Which effect versions were downloaded last week",
  types: ["pie"],
  features: ["json"],
  level: 2,
  source: {
    from: "data",
    cite: "npm's downloads API: each version of effect, downloads in the last seven days",
    url: "https://api.npmjs.org/versions/effect/last-week",
    at: value.fetched
  },
  story: `${millions(total)} downloads of effect in a week, by release line: ${shown[0]?.[0]} alone is ${
    share(shown[0]?.[1] ?? 0)
  }, and the 3.x lines together still draw ${share(threes)}. The newest release, ${newest}, had ${
    (value.downloads[newest] ?? 0).toLocaleString("en-US")
  } and sits among the ${rest.length} other lines. A ring: the names and shares in the legend, each share on its slice too where it fits.`,
  format: "json",
  data: [data],
  text: Example.json({
    title: `effect downloads in a week by release line (${millions(total)})`,
    ring: 0.55,
    slices: [
      ...Array.map(shown, ([line, n]) => ({ label: `effect ${line}`, value: n })),
      { label: `${rest.length} other lines`, value: sum(rest) }
    ]
  })
})
