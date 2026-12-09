import * as Array from "effect/Array"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as Example from "../src/Example.ts"
import { dataJson } from "../src/files.ts"

const { data, value } = dataJson(
  "exports.json",
  Schema.Struct({ at: Schema.String, exports: Schema.Array(Schema.String), typeEntries: Schema.Finite })
)

// Each entry by what the first line of its module's documentation says it does.
const groups: ReadonlyArray<readonly [string, ReadonlyArray<string>]> = [
  ["The model", ["./Diagram", "./Types", "./Part", "./Problem", "./Patch", "./Kernel", "./GraphView"]],
  ["Text in and out", ["./Mermaid", "./Data", "./Grammar"]],
  ["Layout", ["./Layout", "./Fit", "./Scale", "./Track"]],
  ["Paint", ["./Look", "./Text", "./FontFiles", "./fonts/geist", "./Scene"]],
  ["Files", ["./Svg", "./Png"]],
  ["Live", ["./Board", "./Drag", "./Motion", "./ui"]],
  ["For agents and tests", ["./Agent", "./Cli", "./testing", "./testing/agent", "./ui/testing"]]
]
const grouped = new Set(Array.flatMap(groups, ([, entries]) => entries))
const loose = Array.filter(value.exports, (e) => e !== "." && !grouped.has(e))
if (loose.length > 0) throw new Error(`entries the mindmap does not place: ${Array.join(loose, ", ")}`)
const id = (entry: string): string => String.replace(String.slice(entry, 2), /\W/g, "_")

export default Example.make({
  id: "mindmap-library-entrypoints",
  title: "Every entry point of the package",
  types: ["mindmap"],
  features: ["mermaid"],
  level: 1,
  source: {
    from: "own",
    cite: "packages/effect-diagram/package.json exports",
    command: "bun apps/docs/scripts/facts.ts",
    at: value.at
  },
  story: `The ${
    value.exports.length - 1
  } entries beside the root, grouped by the first line of each module's own documentation, and the types' ${value.typeEntries}.`,
  format: "mermaid",
  data: [data],
  text: Array.join([
    "mindmap",
    "  root((\"effect-diagram\"))",
    ...Array.flatMap(groups, ([group, entries], i) => [
      `    g${i}["${group}"]`,
      ...Array.map(entries, (e) => `      ${id(e)}["${String.slice(e, 2)}"]`)
    ]),
    `    types["33 types, ${value.typeEntries} entries"]`
  ], "\n")
})
