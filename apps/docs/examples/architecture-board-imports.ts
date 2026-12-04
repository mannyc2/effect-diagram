import * as Schema from "effect/Schema"
import * as Example from "../src/Example.ts"
import { dataJson } from "../src/files.ts"

const { data, value } = dataJson(
  "board-imports.json",
  Schema.Struct({
    at: Schema.String,
    modules: Schema.Array(Schema.Struct({ module: Schema.String, imports: Schema.Array(Schema.String) }))
  })
)

// The board's view and what it imports, each in its folder.
const view = value.modules[0]!
const shown = [view.module, ...view.imports]
const folder = (m: string): string => (m.startsWith("internal/") ? "internal" : m.startsWith("ui/") ? "ui" : "public")
const id = (m: string): string => m.replace(/\.ts$/, "").replace(/\W/g, "_")
const label = (m: string): string => m.replace(/\.ts$/, "").replace(/^(internal|ui)\//, "")
const lines = view.imports.map((i) => `  ${id(view.module)}:L --> R:${id(i)}`)

export default Example.make({
  id: "architecture-board-imports",
  title: "What the board's view imports",
  types: ["architecture"],
  features: ["mermaid"],
  level: 1,
  source: {
    from: "own",
    cite: "the value imports of packages/effect-diagram/src/ui/BoardView.ts and of each module it imports",
    command: "bun apps/docs/scripts/facts.ts",
    at: value.at
  },
  story:
    "ui/BoardView.ts and the six modules it imports, each in its folder: four public modules and two internal ones. Each import takes its line on its right side, where the grid puts another import, and the library reports each line that runs through a service it does not join.",
  problems: ["overlap"],
  format: "mermaid",
  data: [data],
  text: [
    "architecture-beta",
    "  group ui(server)[ui]",
    "  group public(cloud)[Public modules]",
    "  group internal(disk)[internal]",
    ...shown.map((m) => `  service ${id(m)}(server)[${label(m)}] in ${folder(m)}`),
    ...lines
  ].join("\n")
})
