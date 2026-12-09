import * as Array from "effect/Array"
import * as Example from "../src/Example.ts"
import { code, data } from "../src/files.ts"
import { recordings } from "./code/genui-answers.ts"

const { chunks, question } = recordings.tour

export default Example.make({
  id: "genui-recorded-tour",
  title: "A recorded answer, replayed with no model call",
  types: ["flowchart"],
  features: ["genui", "test"],
  level: 1,
  source: {
    from: "own",
    cite: `a model-shaped answer to "${question}", recorded by hand in ${chunks.length} chunks (no model called)`,
    at: "7272cace"
  },
  story:
    `The answer to "${question}" arrives in ${chunks.length} chunks, and Diagram.prefixes draws each complete part as it lands: nodes first, then the edges between them. Replayed from the recording, the tour costs nothing, and the same drawings each time make it a test.`,
  format: "json",
  text: Array.join(chunks, ""),
  data: [data("genui-answers.json")],
  code: code("genui-answers.ts")
})
