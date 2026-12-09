import * as Array from "effect/Array"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as Example from "../src/Example.ts"
import { dataJson } from "../src/files.ts"

const { data, value } = dataJson(
  "activitystreams-core.json",
  Schema.Struct({
    url: Schema.String,
    fetched: Schema.String,
    licence: Schema.String,
    types: Schema.Array(Schema.Struct({
      name: Schema.String,
      extends: Schema.optionalKey(Schema.Array(Schema.String)),
      disjointWith: Schema.optionalKey(Schema.Array(Schema.String)),
      properties: Schema.Array(Schema.Struct({ name: Schema.String, range: Schema.String }))
    }))
  })
)

// Each type a class holding its own properties, each with its range (Collection's items without the range's
// "| Ordered List of [ Object | Link ]", which OrderedCollection's name says), under the types it extends. Object and
// Link are disjoint: the vocabulary says so on both, and one note on Link says it here.
const member = (p: { readonly name: string; readonly range: string }): string =>
  `${p.name}: ${String.replace(p.range, / \| Ordered List of .*$/, "")}`
const notes = Array.flatMap(
  value.types,
  (t) => t.name === "Link" ? Array.map(t.disjointWith ?? [], (d) => ({ for: t.name, text: `disjoint with ${d}` })) : []
)
// A YAML double-quoted scalar: a member holds `|` and `:`. A `\` or `"` gets a `\` before it (`$&` is the match).
const quote = (s: string): string => `"${String.replace(s, /[\\"]/g, "\\$&")}"`

export default Example.make({
  id: "class-activitystreams",
  title: "ActivityStreams 2.0's eight core types and their properties",
  types: ["class"],
  features: ["yaml"],
  level: 2,
  source: {
    from: "spec",
    cite: "W3C Activity Vocabulary (Recommendation, 23 May 2017), §2 Core Types and §4 Properties",
    url: value.url,
    at: value.fetched,
    licence: value.licence
  },
  story:
    "The types every ActivityStreams document is built from: Object and Link, which nothing is both of; Activity and Collection on Object, IntransitiveActivity on Activity, the ordered and paged collections on Collection, each with the properties the vocabulary gives it and their ranges.",
  format: "yaml",
  data: [data],
  text: Array.join([
    "title: ActivityStreams 2.0 core types",
    "classes:",
    ...Array.flatMap(value.types, (t) => [
      `  - id: ${t.name}`,
      ...(t.properties.length === 0
        ? []
        : ["    members:", ...Array.map(t.properties, (p) => `      - ${quote(member(p))}`)])
    ]),
    "relations:",
    ...Array.flatMap(
      value.types,
      (t) => Array.map(t.extends ?? [], (e) => `  - { from: ${e}, to: ${t.name}, tail: triangle }`)
    ),
    "notes:",
    ...Array.map(notes, (n, i) => `  - { id: n${i + 1}, for: ${n.for}, text: ${quote(n.text)} }`)
  ], "\n")
})
