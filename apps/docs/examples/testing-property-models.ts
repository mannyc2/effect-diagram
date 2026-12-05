import { Flowchart } from "effect-diagram/types/flowchart"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import * as Example from "../src/Example.ts"
import { code } from "../src/files.ts"
import { keys } from "../src/types.ts"
import { sample, seed, wellFormed } from "./code/testing-property-models.ts"

// The first of twelve flowcharts the seed gives that has a node and whose strings a UTF-8 file can hold, as the docs
// read JSON: its type and model.
const flowcharts = Effect.runSync(sample(Flowchart, 12))
const drawable = (m: (typeof flowcharts)[number]) => wellFormed(m) && m.nodes.length > 0
const found = flowcharts.find(drawable)
const place = flowcharts.findIndex(drawable) + 1
if (found === undefined) throw new Error(`testing-property-models: none of seed ${seed}'s flowcharts is drawable`)
// Its description is the page's: the seed's own is a random string, which the card's alt and the drawing's
// description would read out.
const lines = found.edges.length === 0 ? "no lines" : `${found.edges.length} lines`
const shown = {
  ...found,
  description:
    `A random flowchart from Testing.arbitrary, seed ${seed}, number ${place}: ${found.nodes.length} nodes and ${lines}, random names and a random look.`
}

export default Example.make({
  id: "testing-property-models",
  title: "Seeded valid models for every type",
  types: ["flowchart", ...keys.filter((k) => k !== "flowchart")],
  features: ["test"],
  level: 2,
  source: {
    from: "own",
    cite: `Testing.arbitrary over each type's Schema, sampled with seed ${seed}`,
    command: "bun run test --project docs apps/docs/test/code.test.ts -t testing-property-models",
    at: "e4acdd59"
  },
  story:
    `Three random models of each of the ${keys.length} types, drawn from its Schema by Testing.arbitrary: references joined by the checker's own fixes, and only models that check kept. Sampled with seed ${seed}, the same models come every run, so a model that breaks a property is named by the seed and its place; each is drawn at 390 px and none raises an error. Drawn here: the seed's flowchart number ${place}, the first with a node whose strings a UTF-8 file can hold. Of the ones before it, some hold a lone surrogate in a string, which a UTF-8 file (this page, its snapshot) cannot keep, and some are empty models, which are valid too. Its look and its names are as random as the rest; its description is the page's, so that its alt reads as words.`,
  format: "json",
  text: Schema.encodeSync(Schema.fromJsonString(Schema.Unknown, { space: 2 }))({ type: "flowchart", model: shown }),
  code: code("testing-property-models.ts")
})
