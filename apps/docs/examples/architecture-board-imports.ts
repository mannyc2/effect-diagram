import * as Array from "effect/Array"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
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
const folder = (m: string): string =>
  String.startsWith(m, "internal/") ? "internal" : String.startsWith(m, "ui/") ? "ui" : "public"
const id = (m: string): string => String.replace(String.replace(m, /\.ts$/, ""), /\W/g, "_")
const label = (m: string): string => String.replace(String.replace(m, /\.ts$/, ""), /^(internal|ui)\//, "")
const lines = Array.map(view.imports, (i) => `  ${id(view.module)}:L --> R:${id(i)}`)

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
    "ui/BoardView.ts and the six modules it imports, each in its folder: four public modules and two internal ones. Each import takes its line on its right side; where the grid puts another import in the way, the line goes round it by the gaps between the columns and rows.",
  format: "mermaid",
  data: [data],
  text: Array.join([
    "architecture-beta",
    "  group ui(server)[ui]",
    "  group public(cloud)[Public modules]",
    "  group internal(disk)[internal]",
    ...Array.map(shown, (m) => `  service ${id(m)}(server)[${label(m)}] in ${folder(m)}`),
    ...lines
  ], "\n")
})
