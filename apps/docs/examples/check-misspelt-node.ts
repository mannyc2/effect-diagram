import * as String from "effect/String"
import * as Example from "../src/Example.ts"
import gate from "./flowchart-ready-gate.ts"

// The ready gate's flow, with the edge into the laws stage misspelt.
const edge = "  - { from: tests, to: laws }"
if (!String.includes(gate.text, edge)) {
  throw new Error(`flowchart-ready-gate no longer has the edge ${String.trim(edge)}`)
}

export default Example.make({
  id: "check-misspelt-node",
  title: "An edge to a node that isn't there",
  types: ["flowchart"],
  features: ["yaml", "check", "fix"],
  level: 1,
  source: { ...gate.source, cite: `${gate.source.cite}, with one id misspelt` },
  story:
    "The ready gate's flow with laws typed as lasw: the problem names the edge by its ends, /edges/tests->lasw/to, and carries the JSON Patch that points it at the nearest id. Drawn anyway, the edge is left out.",
  format: "yaml",
  text: String.replace(gate.text, edge, "  - { from: tests, to: lasw }"),
  ...(gate.data === undefined ? {} : { data: gate.data }),
  problems: ["dangling-ref"]
})
