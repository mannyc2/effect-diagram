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
// The folders, each drawn as its group where it holds a module shown.
const groups = Array.filter(
  [
    ["ui", "  group ui(server)[ui]"],
    ["public", "  group public(cloud)[Public modules]"],
    ["internal", "  group internal(disk)[internal]"]
  ] as const,
  ([key]) => Array.some(shown, (m) => folder(m) === key)
)

export default Example.make({
  id: "architecture-board-imports",
  title: "What the board's view imports",
  types: ["architecture"],
  features: ["mermaid"],
  level: 1,
  source: {
    from: "own",
    cite:
      "the value imports of packages/board/src/BoardView.ts (effect-diagram/BoardView) and of each module it imports",
    command: "bun apps/docs/scripts/facts.ts board-imports.json",
    at: value.at
  },
  story:
    "BoardView.ts, the board's view, and the two modules it imports, each in its folder: the view is a public module, and its component and its definition are in ui.",
  format: "mermaid",
  data: [data],
  text: Array.join([
    "architecture-beta",
    ...Array.map(groups, ([, group]) => group),
    ...Array.map(shown, (m) => `  service ${id(m)}(server)[${label(m)}] in ${folder(m)}`),
    ...lines
  ], "\n")
})
