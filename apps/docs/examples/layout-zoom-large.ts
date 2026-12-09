import * as Array from "effect/Array"
import * as String from "effect/String"
import * as Example from "../src/Example.ts"
import { code } from "../src/files.ts"
import graph from "./flowchart-effect-module-graph.ts"

const modules = new Set(
  Array.flatMap(String.split(graph.text, "\n").slice(1), (l) => String.split(String.trim(l), " --> "))
)

export default Example.make({
  id: "layout-zoom-large",
  title: "Zoom and pin on Effect's module graph",
  types: ["flowchart"],
  features: ["zoom", "pin", "perf"],
  level: 3,
  source: { ...graph.source, cite: `${graph.source.cite} (the data of flowchart-effect-module-graph)` },
  story:
    `Where a large graph stays readable on a phone: rather than shrink ${modules.size} modules' names, the board zooms (+ and 0, a pinch, Control or Command with the wheel) and pins from the keyboard, and neither lays the graph out again.`,
  format: "mermaid",
  text: graph.text,
  ...(graph.problems === undefined ? {} : { problems: graph.problems }),
  ...(graph.data === undefined ? {} : { data: graph.data }),
  code: code("layout-zoom-large.ts")
})
