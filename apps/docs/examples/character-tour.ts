import * as Schema from "effect/Schema"
import { Tour } from "../src/character/Script.ts"
import * as Example from "../src/Example.ts"
import tours from "../tours/index.json" with { type: "json" }

// The home page's tour as the score it is: each step and what it names. No model wrote it, and none plays it.
const home = Schema.decodeUnknownSync(Tour)(tours.tours[0])
const what = (s: (typeof home.steps)[number]): string => {
  switch (s._tag) {
    case "go":
      return `${s.by ?? "roll"} to ${s.to}`
    case "say":
      return `says ${s.text.length} characters`
    case "point":
    case "press":
      return `${s._tag} at ${s.at}`
    case "react":
      return s.kind
    default:
      return s._tag
  }
}

export default Example.make({
  id: "character-tour",
  title: "A tour with no model calls",
  types: ["timeline"],
  features: ["character", "score"],
  level: 1,
  source: { from: "own", cite: "apps/docs/tours/index.json: the home page's tours" },
  story:
    `The home page's tour, step by step: ${home.steps.length} steps written by hand, checked when the site builds, played on press.`,
  format: "mermaid",
  text: [
    "timeline",
    `  title ${home.title}`,
    ...home.steps.map((s, i) => `  Step ${i + 1} : ${s._tag} : ${what(s).replace(/:/g, " ")}`)
  ].join("\n")
})
