import { Flowchart } from "effect-diagram/types/flowchart"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import * as Example from "../src/Example.ts"
import { code } from "../src/files.ts"
import { keys } from "../src/types.ts"
import { sample, seed } from "./code/testing-property-models.ts"

// The smallest of twelve flowcharts the seed gives that has a node (the fewest nodes, the first of those), as the docs
// read JSON: its type and model.
const flowcharts = Effect.runSync(sample(Flowchart, 12))
const found = flowcharts.filter((m) => m.nodes.length > 0).reduce((a, b) => (b.nodes.length < a.nodes.length ? b : a))
const place = flowcharts.indexOf(found) + 1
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
    `Three random models of each of the ${keys.length} types, drawn from its Schema by Testing.arbitrary: references joined by the checker's own fixes, and only models that check kept. Sampled with seed ${seed}, the same models come every run, so a model that breaks a property is named by the seed and its place; each is drawn at 390 px and none raises an error. Drawn here: the seed's flowchart number ${place}, the smallest with a node (an empty model is valid too). Every string is well-formed UTF-16, so any file or reader can hold it. Its look and its names are as random as the rest; its description is the page's, so that its alt reads as words.`,
  format: "json",
  text: Schema.encodeSync(Schema.fromJsonString(Schema.Unknown, { space: 2 }))({ type: "flowchart", model: shown }),
  code: code("testing-property-models.ts")
})
