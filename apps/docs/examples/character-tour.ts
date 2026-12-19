import * as Array from "effect/Array"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { Step, Tour } from "../src/character/Script.ts"
import * as Example from "../src/Example.ts"
import tours from "../tours/gallery.json" with { type: "json" }

// The gallery's tour as the score it is: each step and what it names. No model wrote it, and none plays it.
const tour = Result.getOrThrow(Schema.decodeUnknownResult(Tour)(tours.tours[0]))
const what = Step.matchOrElse({
  go: (s) => `${s.by ?? "roll"} to ${s.to}`,
  say: (s) => `says ${s.text.length} characters`,
  point: (s) => `point at ${s.at}`,
  press: (s) => `press at ${s.at}`,
  react: (s) => s.kind
}, (s) => s._tag)

export default Example.make({
  id: "character-tour",
  title: "A tour with no model calls",
  types: ["timeline"],
  features: ["character", "score"],
  level: 1,
  source: { from: "own", cite: "apps/docs/tours/gallery.json: the gallery's tours" },
  story:
    `The gallery's tour, step by step: ${tour.steps.length} steps written by hand, checked when the site builds, played on press.`,
  format: "mermaid",
  text: Array.join([
    "timeline",
    `  title ${tour.title}`,
    ...Array.map(tour.steps, (s, i) => `  Step ${i + 1} : ${s._tag} : ${String.replace(what(s), /:/g, " ")}`)
  ], "\n")
})
