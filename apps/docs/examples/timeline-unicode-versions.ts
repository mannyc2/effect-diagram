import * as Array from "effect/Array"
import * as Schema from "effect/Schema"
import * as Example from "../src/Example.ts"
import { dataJson } from "../src/files.ts"

const { data, value } = dataJson(
  "unicode-versions.json",
  Schema.Struct({
    versions: Schema.Array(Schema.Struct({ version: Schema.String, year: Schema.NullOr(Schema.Finite) }))
  })
)

// The table lists newest first; a timeline reads oldest first, a decade to a period and each version with its year.
// 2.1.0 has no year in the table, so it has no place.
const dated = Array.flatMap(value.versions, (v) => v.year === null ? [] : [{ version: v.version, year: v.year }])
  .reverse()
const decade = (year: number) => `${Math.floor(year / 10) * 10}s`
const decades = [...new Set(Array.map(dated, (v) => decade(v.year)))]

export default Example.make({
  id: "timeline-unicode-versions",
  title: "Every Unicode version, decade by decade",
  types: ["timeline"],
  features: ["mermaid", "room"],
  level: 2,
  source: {
    from: "spec",
    cite: "Unicode Consortium, Enumerated Versions of The Unicode Standard: each release and its year of record",
    url: "https://www.unicode.org/versions/enumeratedversions.html",
    at: "2026-12-04"
  },
  story: `${dated.length} versions, from 1.0.0 in 1991 to ${dated.at(-1)?.version} in ${
    dated.at(-1)?.year
  }: point releases crowd the nineties, and every year since 2014 has had a version. Four decades across on a desktop, one long column on a phone.`,
  format: "mermaid",
  data: [data],
  text: Array.join([
    "timeline",
    "  title The Unicode Standard, version by version",
    ...Array.map(decades, (d) => {
      const versions = Array.filter(dated, (v) => decade(v.year) === d)
      return `  ${d} : ${Array.join(Array.map(versions, (v) => `${v.version}, ${v.year}`), " : ")}`
    })
  ], "\n")
})
