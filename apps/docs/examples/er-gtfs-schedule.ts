import * as Array from "effect/Array"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as Example from "../src/Example.ts"
import { dataJson } from "../src/files.ts"

const { data, value } = dataJson(
  "gtfs-schedule.json",
  Schema.Struct({
    url: Schema.String,
    fetched: Schema.String,
    licence: Schema.String,
    files: Schema.Array(Schema.Struct({
      file: Schema.String,
      primaryKey: Schema.NullOr(Schema.String),
      fields: Schema.Array(Schema.Struct({ field: Schema.String, type: Schema.String, presence: Schema.String }))
    }))
  })
)

// Each file an entity with its key fields, the fields that point at another of these files and its required fields.
// A field typed "Foreign ID referencing f.x" is a relationship to f: exactly one f when the field is required, zero
// or one otherwise, and any number of rows on the side that holds the field.
const stem = (file: string): string => String.replace(file, /\.txt$/, "")
const stems = new Set(Array.map(value.files, (f) => stem(f.file)))
const target = (type: string): string | undefined => {
  const to = /^Foreign ID referencing (\w+)\./.exec(type)?.[1]
  return to !== undefined && stems.has(to) ? to : undefined
}
const short = (type: string): string =>
  /ID\b/.test(type)
    ? "ID"
    : type === "Non-negative integer"
    ? "integer"
    : Array.headNonEmpty(String.split(String.toLowerCase(type), " "))
// The files in reading order, each after the files it points at and just before the first that points at it: an
// agency, its routes, the calendar and shapes a trip runs on, the trip, then the stops it makes.
const byStem = new Map(Array.map(value.files, (f) => [stem(f.file), f]))
const pointedAt = new Set(
  Array.flatMap(value.files, (f) => Array.filter(Array.map(f.fields, (x) => target(x.type)), (t) => t !== stem(f.file)))
)
const readingOrder = (): ReadonlyArray<string> => {
  const order: Array<string> = []
  const seen = new Set<string>()
  const visit = (s: string): void => {
    if (seen.has(s)) return
    seen.add(s)
    for (const x of byStem.get(s)?.fields ?? []) visit(target(x.type) ?? s)
    order.push(s)
  }
  for (const f of value.files) if (!pointedAt.has(stem(f.file))) visit(stem(f.file))
  for (const f of value.files) visit(stem(f.file))
  return order
}
const order = readingOrder()
const entities = Array.map(Array.map(order, (s) => byStem.get(s)!), (f) => {
  const keys = String.split(f.primaryKey ?? "", ", ")
  const shown = Array.filter(
    f.fields,
    (x) => keys.includes(x.field) || target(x.type) !== undefined || x.presence === "Required"
  )
  if (shown.length === 0) throw new Error(`${f.file} shows no field`)
  return {
    id: stem(f.file),
    label: f.file,
    attributes: Array.map(shown, (x) => {
      const k = [...(keys.includes(x.field) ? ["PK"] : []), ...(target(x.type) === undefined ? [] : ["FK"])]
      return { type: short(x.type), name: x.field, ...(k.length === 0 ? {} : { keys: k }) }
    })
  }
})
const relationships = Array.flatMap(value.files, (f) =>
  Array.flatMap(f.fields, (x) => {
    const to = target(x.type)
    if (to === undefined) return []
    const one = x.presence === "Required" ? "only-one" : "zero-or-one"
    return [{ from: to, to: stem(f.file), fromCardinality: one, toCardinality: "zero-or-more", label: x.field }]
  }))
const flow = (o: Readonly<Record<string, string | ReadonlyArray<string>>>): string => {
  const pairs = Array.map(
    Record.toEntries(o),
    ([k, v]) => `${k}: ${typeof v === "string" ? v : `[${Array.join(v, ", ")}]`}`
  )
  return `{ ${Array.join(pairs, ", ")} }`
}

export default Example.make({
  id: "er-gtfs-schedule",
  title: "A transit feed's seven core files, keyed as GTFS defines them",
  types: ["er"],
  features: ["yaml"],
  level: 2,
  source: {
    from: "docs",
    cite: "GTFS Schedule Reference, Field Definitions (agency, stops, routes, trips, stop_times, calendar, shapes)",
    url: value.url,
    at: value.fetched,
    licence: value.licence
  },
  story:
    `Seven of the files a GTFS feed holds, with their keys and required fields, and the ${relationships.length} foreign IDs between them: an agency runs routes, a route has trips on a calendar's service, a trip stops in order at stops.`,
  format: "yaml",
  data: [data],
  text: Array.join([
    "title: GTFS Schedule's core files",
    "entities:",
    ...Array.flatMap(entities, (e) => [
      `  - id: ${e.id}`,
      `    label: ${e.label}`,
      "    attributes:",
      ...Array.map(e.attributes, (a) => `      - ${flow(a)}`)
    ]),
    "relationships:",
    ...Array.map(relationships, (r) => `  - ${flow(r)}`)
  ], "\n")
})
