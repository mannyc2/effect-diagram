import * as String from "effect/String"
import * as Example from "../src/Example.ts"
import { code } from "../src/files.ts"
import { yaml } from "./code/mcp-schema-write.ts"
import versions from "./gantt-python-versions.ts"

export default Example.make({
  id: "mcp-schema-write",
  title: "An agent writes a model from the Schema",
  types: ["gantt"],
  features: ["mcp", "yaml"],
  level: 2,
  source: versions.source,
  story:
    "An agent asks guide for the gantt's JSON Schema, then writes the model in YAML in the fields it names: Python's release cycles from gantt-python-versions, so every date is the source's. The verbs take JSON, Mermaid or the line form, and a YAML text sent as it is reads as no diagram, so the agent's tool reads it with Data.codec and sends the model; check finds no problems and draw describes it in words. The text here is what the agent wrote.",
  format: "yaml",
  text: String.trimEnd(yaml),
  code: code("mcp-schema-write.ts")
})
