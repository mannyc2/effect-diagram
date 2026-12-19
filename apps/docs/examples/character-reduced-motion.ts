import * as Array from "effect/Array"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import { Step, Tour } from "../src/character/Script.ts"
import * as Example from "../src/Example.ts"
import tours from "../tours/gallery.json" with { type: "json" }

// The same tour as character-tour, each step as it plays with reduced motion: staged or instant, never skipped.
const tour = Result.getOrThrow(Schema.decodeUnknownResult(Tour)(tours.tours[0]))
const reduced = Step.matchOrElse({
  go: () => "fades out, fades in there",
  say: () => "the same words",
  point: () => "an arrow beside it",
  press: () => "the target pulses",
  react: () => "the face only",
  look: () => "the eyes only"
}, (s) => s._tag)

export default Example.make({
  id: "character-reduced-motion",
  title: "The same tour with reduced motion",
  types: ["timeline"],
  features: ["character", "a11y"],
  level: 1,
  source: {
    from: "own",
    cite: "apps/docs/tours/gallery.json and the character's reduced manner (apps/docs/src/character/Manner.ts)"
  },
  story:
    "Every step of the gallery's tour still happens, to the same end: with less motion, travel becomes a fade and a hop becomes a pulse.",
  format: "mermaid",
  text: Array.join([
    "timeline",
    `  title ${tour.title}, reduced`,
    ...Array.map(tour.steps, (s, i) => `  Step ${i + 1} : ${s._tag} : ${reduced(s)}`)
  ], "\n")
})
