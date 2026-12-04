import * as Example from "../src/Example.ts"
import { code } from "../src/files.ts"
import misspelt from "./check-misspelt-node.ts"

export default Example.make({
  id: "cli-fix-yaml",
  title: "Fix a diagram file in place",
  types: ["flowchart"],
  features: ["cli", "fix", "yaml"],
  level: 1,
  source: { ...misspelt.source, cite: `${misspelt.source.cite} (the flow of check-misspelt-node)` },
  story:
    "check-misspelt-node's flow, written as JSON because the CLI reads no YAML. check exits 1 with the dangling-ref and its fix; edit --ops fix.json --write applies that patch to the file, and check passes with the edge on laws. check --fix would write the salvaged flow, the edge dropped.",
  format: misspelt.format,
  text: misspelt.text,
  ...(misspelt.data === undefined ? {} : { data: misspelt.data }),
  problems: ["dangling-ref"],
  code: code("cli-fix-yaml.ts")
})
