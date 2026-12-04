import * as Schema from "effect/Schema"
import * as Example from "../src/Example.ts"
import { dataJson } from "../src/files.ts"
import { keys, names } from "../src/types.ts"

const { data, value } = dataJson(
  "diagram-types-three-tools.json",
  Schema.Struct({
    mermaid: Schema.Struct({
      version: Schema.String,
      fetched: Schema.String,
      pages: Schema.Array(Schema.Struct({ slug: Schema.String, title: Schema.String }))
    }),
    pele: Schema.Struct({ version: Schema.String, entries: Schema.Array(Schema.String) })
  })
)

// Each tool's names for its types, brought to this library's keys: lower case, "Diagram" dropped, and the few
// names that differ more said here. A name that maps to no key of ours stays as the tool writes it.
const renamed: Readonly<Record<string, string>> = {
  entityrelationship: "er",
  userjourney: "journey",
  swimlanes: "swimlane",
  quadrantchart: "quadrant"
}
const keyOf = (name: string) => {
  const plain = name.toLowerCase().replace(/diagram$/, "")
  return renamed[plain] ?? plain
}
const ours: ReadonlySet<string> = new Set(keys)
const mermaid = new Set(value.mermaid.pages.map((p) => keyOf(p.slug)))
const pele = new Set(value.pele.entries.map(keyOf))
const all = [...new Set([...mermaid, ...pele, ...ours])]
const region = (m: boolean, p: boolean, o: boolean) =>
  all.filter((k) => mermaid.has(k) === m && pele.has(k) === p && ours.has(k) === o)
const nameOf = (k: string) =>
  (names as Readonly<Record<string, string>>)[k] ?? value.mermaid.pages.find((p) => keyOf(p.slug) === k)?.title ?? k
const [shared, notMermaid, onlyMermaid] = [
  region(true, true, true),
  region(false, true, true),
  region(true, false, false)
]
const said = new Set([...shared, ...notMermaid, ...onlyMermaid])
const unsaid = all.filter((k) => !said.has(k))
if (unsaid.length > 0) throw new Error(`a type falls in a region the drawing leaves empty: ${unsaid.join(", ")}`)
const list = (ks: ReadonlyArray<string>) => ks.map(nameOf).join(", ")

export default Example.make({
  id: "venn-types-three-tools",
  title: "Which diagram types each tool draws",
  types: ["venn"],
  features: ["mermaid"],
  level: 2,
  source: {
    from: "docs",
    cite:
      `Mermaid ${value.mermaid.version}'s documentation (its Diagram Syntax list); pele ${value.pele.version} on npm (its dist/esm/diagrams entries); this library's 33 types`,
    url: "https://mermaid.js.org/syntax/flowchart.html",
    at: value.mermaid.fetched
  },
  story:
    `Mermaid's documentation lists ${mermaid.size} types, Pele ships ${pele.size} and effect-diagram draws ${ours.size}: ${shared.length} are in all three. Pele and this library draw the same ${pele.size}, Mermaid's list less ${
      list(onlyMermaid)
    } and with ${
      list(notMermaid).replace(/, ([^,]+)$/, " and $1")
    } besides (Mermaid has an info diagram, but its list does not show it).`,
  format: "mermaid",
  data: [data],
  text: [
    "venn-beta",
    "  title Diagram types by tool",
    `  set mermaid["Mermaid ${value.mermaid.version} docs"]`,
    `  set pele["Pele ${value.pele.version}"]`,
    "  set ours[\"effect-diagram\"]",
    `  union mermaid,pele,ours["${shared.length} types"]`,
    `  union pele,ours["${list(notMermaid)}"]`,
    `  text mermaid zenuml["${list(onlyMermaid)}"]`
  ].join("\n")
})
