import { Flowchart } from "effect-diagram/types/flowchart"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import * as Example from "../src/Example.ts"
import { code } from "../src/files.ts"
import { keys } from "../src/types.ts"
import { sample, seed } from "./code/testing-property-models.ts"

// The first of twelve flowcharts the seed gives that has a node, as the docs read JSON: its type and model.
const flowcharts = Effect.runSync(sample(Flowchart, 12))
const drawable = (m: (typeof flowcharts)[number]) => m.nodes.length > 0
const shown = flowcharts.find(drawable)
const place = flowcharts.findIndex(drawable) + 1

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
    `Three random models of each of the ${keys.length} types, drawn from its Schema by Testing.arbitrary: references joined by the checker's own fixes, and only models that check kept. Sampled with seed ${seed}, the same models come every run, so a model that breaks a property is named by the seed and its place; each is drawn at 390 px and none raises an error. Drawn here: the seed's flowchart number ${place}, the first with a node (an empty model is valid too). Every string is well-formed UTF-16, so any file or reader can hold it. Its look and its names are as random as the rest.`,
  format: "json",
  // The model is random: its line V asks to span -52 ranks, drawn at 1 and said.
  problems: ["unhonored"],
  text: Schema.encodeSync(Schema.fromJsonString(Schema.Unknown, { space: 2 }))({ type: "flowchart", model: shown }),
  code: code("testing-property-models.ts")
})
