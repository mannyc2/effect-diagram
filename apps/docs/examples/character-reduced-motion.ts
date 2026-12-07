import * as Schema from "effect/Schema"
import { Tour } from "../src/character/Script.ts"
import * as Example from "../src/Example.ts"
import tours from "../tours/gallery.json" with { type: "json" }

// The same tour as character-tour, each step as it plays with reduced motion: staged or instant, never skipped.
const tour = Schema.decodeUnknownSync(Tour)(tours.tours[0])
const reduced: Readonly<Record<string, string>> = {
  go: "fades out, fades in there",
  say: "the same words",
  point: "an arrow beside it",
  press: "the target pulses",
  react: "the face only",
  look: "the eyes only"
}

export default Example.make({
  id: "character-reduced-motion",
  title: "The same tour with reduced motion",
  types: ["timeline"],
  features: ["character", "a11y"],
  level: 1,
  source: {
    from: "own",
    cite: "apps/docs/tours/gallery.json and the reduced form of each verb (apps/docs/src/character/Verbs.ts)"
  },
  story:
    "Every step of the gallery's tour still happens, to the same end: with less motion, travel becomes a fade and a hop becomes a pulse.",
  format: "mermaid",
  text: [
    "timeline",
    `  title ${tour.title}, reduced`,
    ...tour.steps.map((s, i) => `  Step ${i + 1} : ${s._tag} : ${reduced[s._tag] ?? s._tag}`)
  ].join("\n")
})
