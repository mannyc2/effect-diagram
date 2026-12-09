import * as Array from "effect/Array"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as Example from "../src/Example.ts"
import { code, data, dataJson } from "../src/files.ts"
import { Model, Route, RouteNetwork } from "./code/custom-route-strip.ts"

const csv = data("bart-yellow-line.csv")
const { data: about, value: feed } = dataJson(
  "bart-yellow-line.source.json",
  Schema.Struct({
    feed: Schema.Struct({ version: Schema.String, start: Schema.String, end: Schema.String }),
    fetched: Schema.String,
    route: Schema.Struct({ short: Schema.String, long: Schema.String })
  })
)

// seq,station,name,lines: the stations in order, and the other lines at each.
const rows = Array.map(String.split(String.trim(csv.text), "\n").slice(1), (line) => {
  const m = /^(\d+),([A-Z0-9]+),"([^"]+)",(.*)$/.exec(line)
  if (m === null) throw new Error(`bart-yellow-line.csv: a row the example does not read: ${line}`)
  return { id: m[2]!, name: m[3]!, lines: Array.filter(String.split(m[4]!, " "), (l) => l !== "") }
})

const model = {
  title: `Yellow line: ${String.replace(feed.route.long, / Int'l /, " International ")}`,
  stops: Array.map(
    rows,
    (r) => r.lines.length === 0 ? { id: r.id, name: r.name } : { id: r.id, name: r.name, transfers: r.lines }
  ),
  hops: Array.map(rows.slice(1), (r, i) => ({ from: rows[i]!.id, to: r.id }))
}

export default Example.make({
  id: "custom-route-strip",
  title: "BART's Yellow line as a strip of stops",
  types: ["custom"],
  features: ["custom-type", "csv", "room"],
  level: 2,
  source: {
    from: "data",
    cite: `Bay Area Rapid Transit GTFS feed, version ${feed.feed.version} (${feed.feed.start} to ${feed.feed.end})`,
    url: "https://www.bart.gov/schedules/developers/gtfs",
    at: feed.fetched
  },
  story:
    `A type the library doesn't have: ${rows.length} stations from Antioch to Millbrae, each with the lines you can change to, across a wide screen and down a phone.`,
  format: "json",
  text: Result.getOrThrow(Schema.encodeResult(Schema.fromJsonString(Model, { space: 2 }))(model)),
  data: [csv, about],
  code: code("custom-route-strip.ts"),
  diagram: Route,
  also: [{
    caption: "The same model drawn by Diagram.network, from the Schema's parts alone, before the type has a drawing.",
    diagram: RouteNetwork
  }]
})
