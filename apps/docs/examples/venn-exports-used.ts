import * as Array from "effect/Array"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as Example from "../src/Example.ts"
import { dataJson } from "../src/files.ts"

const { data, value } = dataJson(
  "exports-used.json",
  Schema.Struct({
    at: Schema.String,
    modules: Schema.Array(Schema.Struct({ entry: Schema.String, names: Schema.Array(Schema.String) })),
    used: Schema.Struct({
      docs: Schema.Array(Schema.String),
      tests: Schema.Array(Schema.String),
      examples: Schema.Array(Schema.String)
    })
  })
)

// Every runtime name the package's modules export, and which of the three consumers name it. Circles have the
// areas of their counts and each pair overlaps by the names both use; each region is written with the names in it
// and nowhere else.
const all = Array.flatMap(value.modules, (m) => Array.map(m.names, (n) => `${String.slice(m.entry, 2)}.${n}`))
const docs = new Set(value.used.docs)
const tests = new Set(value.used.tests)
const examples = new Set(value.used.examples)
const region = (d: boolean, t: boolean, e: boolean) =>
  Array.filter(all, (n) => docs.has(n) === d && tests.has(n) === t && examples.has(n) === e)
const both = (a: ReadonlySet<string>, b: ReadonlySet<string>) => Array.filter(all, (n) => a.has(n) && b.has(n)).length
const none = region(false, false, false)
const grouped = new Map<string, Array<string>>()
for (const n of none) {
  const m = String.split(n, ".")[0]
  grouped.set(m, [...(grouped.get(m) ?? []), n])
}
const byModule = [...grouped].sort((a, b) => b[1].length - a[1].length)
const [top] = byModule
const names = (ns: ReadonlyArray<string>) => String.replace(Array.join(ns, ", "), /, ([^,]+)$/, " and $1")

export default Example.make({
  id: "venn-exports-used",
  title: "Exports used by docs, tests and examples",
  types: ["venn"],
  features: ["mermaid", "test"],
  level: 2,
  source: {
    from: "own",
    cite:
      "each module entry's runtime exports (package.json exports, the root and the type entries left out); the imports of apps/docs/src, packages/effect-diagram/test and apps/docs/examples",
    command: "bun --conditions=@effect-diagram/source apps/docs/scripts/charts.ts",
    at: value.at
  },
  story:
    `The package's modules export ${all.length} runtime names; a name counts as used where a file imports it or reads it off a namespace (Diagram.draw). The tests name ${tests.size}, the examples ${examples.size} and the docs app ${docs.size}, almost all of them names the tests use too. ${none.length} names are in no circle, untested surface by this count: ${
      top === undefined
        ? ""
        : `${top[1].length} in ${
          top[0]
        } (its tools, their result schemas and its transports, which the package's own CLI and agent test kit call, so tests reach them without naming them)`
    }, and ${names(Array.map(byModule.slice(1), ([m, ns]) => `${ns.length} in ${m}`))}. Only ${
      names(region(true, false, false))
    } is the docs app's alone, and ${names(region(false, false, true))} the examples'.`,
  problems: ["overlap"],
  format: "mermaid",
  data: [data],
  text: Array.join([
    "venn-beta",
    `  title Who uses the ${all.length} public names (${none.length}: no one)`,
    `  set tests["Tests"]:${tests.size}`,
    `  set docs["Docs app"]:${docs.size}`,
    `  set examples["Examples"]:${examples.size}`,
    `  union tests,docs["${region(true, true, false).length}"]:${both(tests, docs)}`,
    `  union tests,examples["${region(false, true, true).length}"]:${both(tests, examples)}`,
    `  union docs,examples:${both(docs, examples)}`,
    `  union tests,docs,examples["${region(true, true, true).length}"]:${region(true, true, true).length}`,
    `  text tests onlyTests["${region(false, true, false).length}"]`
  ], "\n")
})
