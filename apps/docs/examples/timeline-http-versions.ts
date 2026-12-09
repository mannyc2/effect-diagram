import * as Array from "effect/Array"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as Example from "../src/Example.ts"
import { dataJson } from "../src/files.ts"

const { data, value } = dataJson(
  "http-rfcs.json",
  Schema.Struct({
    rfcs: Schema.Array(Schema.Struct({ rfc: Schema.Finite, title: Schema.String, published: Schema.String }))
  })
)

// Each RFC by the year the RFC Editor gives, named for the version it defines, read off the titles' four shapes.
const named = (title: string): string => {
  const m = /^Hypertext Transfer Protocol -- (HTTP\/[\d.]+)$/.exec(title) ??
    /^Hypertext Transfer Protocol \((HTTP\/[\d.]+)\): .+$/.exec(title) ??
    /^Hypertext Transfer Protocol Version \d \((HTTP\/\d)\)$/.exec(title) ??
    /^(HTTP\/[\d.]+|HTTP Semantics)$/.exec(title)
  if (m === null) throw new Error(`an RFC title of no known shape: ${title}`)
  return m[1]!
}
const years = [...new Set(Array.map(value.rfcs, (r) => String.slice(r.published, -4)))]

export default Example.make({
  id: "timeline-http-versions",
  title: "HTTP from 1.0 to 3, RFC by RFC",
  types: ["timeline"],
  features: ["yaml"],
  level: 1,
  source: {
    from: "spec",
    cite: "RFC Editor, each RFC's record: RFC 1945, 2068, 2616, 7230, 7540, 9110, 9112, 9113 and 9114",
    url: "https://www.rfc-editor.org/rfc/rfc9110",
    at: "2026-12-04"
  },
  story:
    "HTTP/1.0 and 1.1 in the nineties, 1.1 written again in 2014, HTTP/2 a year later, and in June 2022 one RFC for the semantics and one for each of 1.1, 2 and 3.",
  format: "yaml",
  data: [data],
  text: Array.join([
    "title: HTTP, by the RFCs that define it",
    "periods:",
    ...Array.flatMap(years, (year) => [
      `  - name: "${year}"`,
      "    events:",
      ...Array.map(
        Array.filter(value.rfcs, (r) => String.endsWith(r.published, year)),
        (r) => `      - "${named(r.title)}, RFC ${r.rfc}"`
      )
    ])
  ], "\n")
})
