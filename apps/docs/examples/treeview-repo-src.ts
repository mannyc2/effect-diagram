import * as Array from "effect/Array"
import * as Schema from "effect/Schema"
import * as Example from "../src/Example.ts"
import { dataJson } from "../src/files.ts"

const { data, value } = dataJson(
  "src-tree.json",
  Schema.Struct({
    at: Schema.String,
    tree: Schema.Array(
      Schema.Struct({
        name: Schema.String,
        lines: Schema.optionalKey(Schema.Finite),
        children: Schema.optionalKey(Schema.Finite)
      })
    )
  })
)

// Folders first, each with how many entries it holds; the public modules after, each with its lines.
const folders = Array.filter(value.tree, (t) => t.children !== undefined)
const files = Array.filter(value.tree, (t) => t.lines !== undefined)

export default Example.make({
  id: "treeview-repo-src",
  title: "The library's src folder",
  types: ["treeview"],
  features: ["mermaid"],
  level: 1,
  source: {
    from: "own",
    cite: "ls packages/effect-diagram/src",
    command: "bun apps/docs/scripts/facts.ts",
    at: value.at
  },
  story:
    `src as a file explorer shows it: ${folders.length} folders, then the ${files.length} files that are the package's entries, each with its lines.`,
  format: "mermaid",
  data: [data],
  text: Array.join([
    "treeView-beta",
    "  src/",
    ...Array.map(folders, (f) => `    ${f.name} ## ${f.children} entries`),
    ...Array.map(files, (f) => `    ${f.name} ## ${f.lines} lines`)
  ], "\n")
})
