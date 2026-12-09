import * as Array from "effect/Array"
import * as Example from "../src/Example.ts"
import { code, data } from "../src/files.ts"
import { recordings } from "./code/genui-answers.ts"

const { chunks, question } = recordings.stress

export default Example.make({
  id: "genui-stress",
  title: "A malformed answer, mended as it streams",
  types: ["flowchart"],
  features: ["genui", "perf", "stress"],
  level: 3,
  source: {
    from: "own",
    cite: `a model-shaped answer to "${question}" with three mistakes, recorded by hand in ${chunks.length} chunks`,
    at: "7272cace"
  },
  story:
    "An answer with three mistakes in it: two nodes named read, a field typed lable, an edge to a node it never wrote. Streamed chunk by chunk, every prefix still draws; at the end salvage has renamed the second read, dropped the edge to paint, and kept the problems, each with its pointer, for the next turn.",
  format: "json",
  text: Array.join(chunks, ""),
  data: [data("genui-answers.json")],
  problems: ["unknown-field", "duplicate-id", "dangling-ref"],
  code: code("genui-answers.ts")
})
