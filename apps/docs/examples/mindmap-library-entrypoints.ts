import * as Array from "effect/Array"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as Example from "../src/Example.ts"
import { dataJson } from "../src/files.ts"

const { data, value } = dataJson(
  "exports.json",
  Schema.Struct({ at: Schema.String, exports: Schema.Array(Schema.String), typeEntries: Schema.Finite })
)

// Each entry by what the first line of its module's documentation says it does. An entry the package gains is placed
// here by hand: one this list does not name stops the example, below.
const groups: ReadonlyArray<readonly [string, ReadonlyArray<string>]> = [
  ["The model", [
    "./Diagram",
    "./Types",
    "./Part",
    "./Problem",
    "./Patch",
    "./Order",
    "./Story",
    "./Kernel",
    "./GraphView",
    "./Digest"
  ]],
  ["Text in and out", ["./Mermaid", "./Data", "./Grammar"]],
  ["Layout", ["./Layout", "./Solver", "./Elk", "./Fit", "./Scale", "./Time", "./Track"]],
  ["Paint", [
    "./Scene",
    "./Visual",
    "./Look",
    "./Pen",
    "./Color",
    "./Geometry",
    "./Camera",
    "./Viewport",
    "./Units",
    "./Text",
    "./FontFiles",
    "./fonts/geist"
  ]],
  ["Files", ["./Svg", "./Png", "./Frames", "./Video", "./Assets"]],
  ["Boards and drags", [
    "./Board",
    "./Board/EventLog",
    "./BoardView",
    "./Drag",
    "./DragTesting",
    "./DragTarget",
    "./Stage",
    "./ToolState",
    "./A11y",
    "./ui"
  ]],
  ["Motion", [
    "./Motion",
    "./Transition",
    "./Morph",
    "./Curve",
    "./Spring",
    "./Signal",
    "./Player",
    "./FrameClock",
    "./Preferences",
    "./Mix"
  ]],
  ["Actors on a page", [
    "./Actor",
    "./Page",
    "./Script",
    "./ScriptTesting",
    "./Film",
    "./Host",
    "./HostTesting",
    "./Manner",
    "./Move",
    "./Pose",
    "./Position",
    "./View"
  ]],
  ["For programs, agents and tests", [
    "./Layers",
    "./Agent",
    "./AgUi",
    "./Cli",
    "./Observe",
    "./testing",
    "./testing/agent",
    "./testing/Ecosystem",
    "./testing/text",
    "./ui/testing"
  ]]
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
