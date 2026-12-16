import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as String from "effect/String"
import * as Example from "../src/Example.ts"
import { code } from "../src/files.ts"
import { changes, ghosts, question } from "./code/genui-ghost-diagram.ts"

const seen = changes(Effect.runSync(ghosts))
const first = seen[0]
const last = seen.at(-1)
if (first?.example === undefined || last?.example === undefined || seen.length < 2) {
  throw new Error("genui-ghost-diagram: the question no longer turns the ghost from one type to another")
}
const count = String.split(question, " ").length

export default Example.make({
  id: "genui-ghost-diagram",
  title: "A diagram forms as you type",
  types: ["flowchart", "sankey"],
  features: ["genui"],
  level: 2,
  source: {
    from: "own",
    cite:
      "Agent.guide over the 33 types' guide lines, and a question written from this site's pages (flowchart-format-render, the plain guide): the docs keep no record of real questions",
    at: "bdce1dc2"
  },
  story:
    `"${question}", typed word by word. After each word Agent.guide ranks the types by the words their guide lines share with the question so far, and the first type's own example, read and checked, is drawn as a ghost of the picture to come. "${first.word}" brings ${first.type}'s example, which holds for ${
      last.words - first.words
    } words; "${last.word}", word ${last.words} of ${count}, brings ${last.type}'s, which holds to the end. No model is called: the ghost is the type's example, not an answer.`,
  format: "lines",
  text: last.example,
  also: Array.map(seen.slice(0, -1), (g) => ({
    caption: `The ghost after "${Array.join(String.split(question, " ").slice(0, g.words), " ")}": ${g.type}'s example`,
    text: g.example ?? ""
  })),
  code: code("genui-ghost-diagram.ts")
})
