import * as Schema from "effect/Schema"
import * as Example from "../src/Example.ts"
import { dataJson } from "../src/files.ts"

const { data, value } = dataJson(
  "effect-modules.json",
  Schema.Struct({
    at: Schema.String,
    version: Schema.String,
    graph: Schema.Array(Schema.Struct({ module: Schema.String, imports: Schema.Array(Schema.String) }))
  })
)

// The modules Effect's own `Effect` module reaches through its imports, and every import among them.
const byName = new Map(value.graph.map((m) => [m.module, m.imports]))
const reached = new Set<string>()
const visit = (m: string): void => {
  if (reached.has(m)) return
  reached.add(m)
  for (const next of byName.get(m) ?? []) visit(next)
}
visit("Effect")
const modules = [...reached].sort()
const edges = modules.flatMap((m) => (byName.get(m) ?? []).filter((i) => reached.has(i)).map((i) => `  ${m} --> ${i}`))

export default Example.make({
  id: "flowchart-effect-module-graph",
  title: "What Effect's Effect module imports",
  types: ["flowchart"],
  features: ["stress", "perf"],
  level: 3,
  source: {
    from: "data",
    cite: `effect ${value.version} on npm: the imports between its top-level modules`,
    url: `https://www.npmjs.com/package/effect/v/${value.version}`,
    command: "bun apps/docs/scripts/facts.ts",
    at: value.at,
    licence: "MIT"
  },
  story:
    `The ${modules.length} modules effect ${value.version}'s Effect module reaches, and the ${edges.length} imports among them: a graph too dense to lay out by hand. At 390 px it takes the rail form: one column of modules, each import that cannot run straight down on a lane to the left, clear of the names.`,
  format: "mermaid",
  data: [data],
  text: ["flowchart TB", ...modules.map((m) => `  ${m}["${m}"]`), ...edges].join("\n")
})
