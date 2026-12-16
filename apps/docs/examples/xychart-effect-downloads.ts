import * as Schema from "effect/Schema"
import * as Example from "../src/Example.ts"
import { code, dataJson } from "../src/files.ts"
import { text, weekly } from "./code/xychart-effect-downloads.ts"

const { data, value } = dataJson(
  "npm-effect-downloads.json",
  Schema.Struct({
    fetched: Schema.String,
    start: Schema.String,
    end: Schema.String,
    package: Schema.String,
    downloads: Schema.Array(Schema.Struct({ day: Schema.String, downloads: Schema.Finite }))
  })
)
const weeks = weekly(value)
const first = weeks[0]
const last = weeks.at(-1)
const millions = (n: number) => (n / 1e6).toFixed(1)

export default Example.make({
  id: "xychart-effect-downloads",
  title: "Weekly downloads of effect over a year",
  types: ["xychart"],
  features: ["json", "effect"],
  level: 3,
  source: {
    from: "data",
    cite: "npm's downloads API: effect's downloads per day over the last year",
    url: "https://api.npmjs.org/downloads/range/last-year/effect",
    at: value.fetched
  },
  story:
    `${value.downloads.length} days of real counts, from ${value.start} to ${value.end}, read by an Effect program: HttpClient asks npm's API, a status that is not 2xx fails, and the answer is decoded by its Schema before the days are summed into ${weeks.length} weeks. The week to ${first?.end} had ${
      millions(first?.total ?? 0)
    } million downloads; the week to ${last?.end}, ${
      millions(last?.total ?? 0)
    } million. The program runs on the answer npm gave, committed, through a client that serves it: nothing is fetched.`,
  format: "mermaid",
  data: [data],
  text,
  code: code("xychart-effect-downloads.ts")
})
